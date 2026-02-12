# 실전 가이드: Simplex BFT 통합

> Simplex BFT를 실제 애플리케이션에 통합하는 단계별 가이드

## 목차

1. [시작하기 전에](#시작하기-전에)
2. [Automaton Trait 구현](#automaton-trait-구현)
3. [Application 구현](#application-구현)
4. [Block 정의](#block-정의)
5. [네트워크 통합](#네트워크-통합)
6. [설정 옵션](#설정-옵션)
7. [합의 상태 모니터링](#합의-상태-모니터링)
8. [디버깅 가이드](#디버깅-가이드)
9. [성능 최적화](#성능-최적화)
10. [Best Practices](#best-practices)

## 시작하기 전에

### 의존성 추가

`Cargo.toml`에 다음을 추가:

```toml
[dependencies]
commonware-consensus = "0.1"
commonware-p2p = "0.1"
commonware-cryptography = "0.1"
commonware-storage = "0.1"

tokio = { version = "1", features = ["full"] }
anyhow = "1"
tracing = "0.1"
```

### 필수 이해사항

Simplex를 통합하기 전에 이해해야 할 것:

- ✅ Async/await in Rust (tokio)
- ✅ BFT 합의 기본 개념 ([이론 설명](./theory.md) 참고)
- ✅ 블록체인 기본 (블록, 트랜잭션, 상태)
- ✅ 암호화 서명 (Ed25519 또는 BLS)

## Automaton Trait 구현

`Automaton`은 합의 프로토콜의 핵심 state machine입니다.

### 기본 구조

```rust
use commonware_consensus::{Automaton, Application, Block, Certificate, View};
use std::collections::HashMap;

pub struct MyAutomaton<A: Application> {
    // 현재 view
    current_view: View,

    // Validator 정보
    validators: Vec<PublicKey>,
    my_public_key: PublicKey,
    my_secret_key: SecretKey,

    // 투표 수집
    notarize_votes: HashMap<View, HashMap<PublicKey, Signature>>,
    nullify_votes: HashMap<View, HashMap<PublicKey, Signature>>,
    finalize_votes: HashMap<View, HashMap<PublicKey, Signature>>,

    // 사용자 애플리케이션
    application: A,

    // Certificate 저장
    certificates: HashMap<View, Certificate>,

    // Write-ahead log
    wal: WriteAheadLog,
}

impl<A: Application> MyAutomaton<A> {
    pub fn new(
        validators: Vec<PublicKey>,
        my_keypair: (PublicKey, SecretKey),
        application: A,
        wal: WriteAheadLog,
    ) -> Self {
        Self {
            current_view: 0,
            validators,
            my_public_key: my_keypair.0,
            my_secret_key: my_keypair.1,
            notarize_votes: HashMap::new(),
            nullify_votes: HashMap::new(),
            finalize_votes: HashMap::new(),
            application,
            certificates: HashMap::new(),
            wal,
        }
    }

    fn quorum_size(&self) -> usize {
        // 2f+1 where n = 3f+1
        (self.validators.len() * 2 + 2) / 3
    }
}
```

### Automaton Trait 구현

```rust
impl<A: Application> Automaton for MyAutomaton<A> {
    type Block = A::Block;
    type Application = A;

    fn view(&self) -> View {
        self.current_view
    }

    fn advance_view(&mut self, new_view: View) {
        assert!(new_view > self.current_view, "View must increase");

        tracing::info!(
            old_view = self.current_view,
            new_view = new_view,
            "Advancing to new view"
        );

        self.current_view = new_view;

        // 이전 view 데이터 정리 (선택적)
        self.cleanup_old_views(new_view);
    }

    async fn handle_notarize(
        &mut self,
        msg: Notarize<Self::Block>,
    ) -> Result<Option<Certificate>> {
        // 1. 기본 검증
        if msg.view != self.current_view {
            return Ok(None); // 이전 view 무시
        }

        // 2. 서명 검증
        if !self.verify_signature(&msg)? {
            return Err(Error::InvalidSignature);
        }

        // 3. Validator 확인
        if !self.validators.contains(&msg.sender) {
            return Err(Error::UnknownValidator);
        }

        // 4. 블록 검증 (Application에게 위임)
        if !self.application.verify(&msg.block).await? {
            return Err(Error::InvalidBlock);
        }

        // 5. 투표 추가
        let votes = self.notarize_votes
            .entry(msg.view)
            .or_insert_with(HashMap::new);

        votes.insert(msg.sender, msg.signature);

        // 6. WAL에 기록
        self.wal.append(WalEntry::Notarize(msg)).await?;

        // 7. Quorum 확인
        if votes.len() >= self.quorum_size() {
            let cert = self.create_certificate(msg.view, votes)?;

            tracing::info!(
                view = msg.view,
                block = ?msg.block.hash(),
                "Certificate created"
            );

            self.certificates.insert(msg.view, cert.clone());

            // 8. 다음 view로 전환
            self.advance_view(msg.view + 1);

            return Ok(Some(cert));
        }

        Ok(None)
    }

    async fn handle_nullify(&mut self, msg: Nullify) -> Result<Option<Certificate>> {
        // Notarize와 유사한 로직
        if msg.view != self.current_view {
            return Ok(None);
        }

        if !self.verify_nullify_signature(&msg)? {
            return Err(Error::InvalidSignature);
        }

        let votes = self.nullify_votes
            .entry(msg.view)
            .or_insert_with(HashMap::new);

        votes.insert(msg.sender, msg.signature);

        self.wal.append(WalEntry::Nullify(msg)).await?;

        // n-f quorum (2f+1)
        if votes.len() >= self.quorum_size() {
            let cert = self.create_nullify_certificate(msg.view, votes)?;

            tracing::warn!(
                view = msg.view,
                "View nullified (leader timeout)"
            );

            self.certificates.insert(msg.view, cert.clone());
            self.advance_view(msg.view + 1);

            return Ok(Some(cert));
        }

        Ok(None)
    }

    async fn handle_finalize(&mut self, msg: Finalize<Self::Block>) -> Result<()> {
        // Finalization 투표 수집
        if !self.verify_finalize_signature(&msg)? {
            return Err(Error::InvalidSignature);
        }

        let votes = self.finalize_votes
            .entry(msg.view)
            .or_insert_with(HashMap::new);

        votes.insert(msg.sender, msg.signature);

        // Quorum 도달 시 블록 실행
        if votes.len() >= self.quorum_size() {
            let block = self.get_block(msg.block_hash).await?;

            tracing::info!(
                view = msg.view,
                block = ?msg.block_hash,
                "Block finalized, executing..."
            );

            // Application에게 블록 실행 위임
            self.application.execute(block).await?;
        }

        Ok(())
    }

    fn leader(&self, view: View) -> PublicKey {
        // Round-robin 리더 선출
        let index = (view as usize) % self.validators.len();
        self.validators[index]
    }
}
```

### Helper 메서드

```rust
impl<A: Application> MyAutomaton<A> {
    fn verify_signature(&self, msg: &Notarize<A::Block>) -> Result<bool> {
        let message = self.notarize_message(&msg.block, msg.view);
        Ok(ed25519_dalek::verify(
            &msg.sender,
            &message,
            &msg.signature,
        ).is_ok())
    }

    fn create_certificate(
        &self,
        view: View,
        votes: &HashMap<PublicKey, Signature>,
    ) -> Result<Certificate> {
        // 암호화 방식에 따라 다름
        match self.crypto_scheme {
            CryptoScheme::Ed25519 => {
                // Individual signatures
                Ok(Certificate::Individual(votes.clone()))
            }
            CryptoScheme::BLS => {
                // Aggregate signatures
                let agg_sig = self.aggregate_bls_signatures(votes.values())?;
                Ok(Certificate::Aggregated(agg_sig))
            }
        }
    }

    fn cleanup_old_views(&mut self, current: View) {
        // 오래된 view 데이터 제거 (메모리 절약)
        let cutoff = current.saturating_sub(10);

        self.notarize_votes.retain(|&v, _| v >= cutoff);
        self.nullify_votes.retain(|&v, _| v >= cutoff);
        self.finalize_votes.retain(|&v, _| v >= cutoff);
    }

    async fn get_block(&self, hash: Hash) -> Result<A::Block> {
        // Storage 또는 캐시에서 블록 조회
        self.application.get_block(hash).await
    }

    fn notarize_message(&self, block: &A::Block, view: View) -> Vec<u8> {
        // 서명할 메시지 구성
        let mut msg = Vec::new();
        msg.extend_from_slice(b"NOTARIZE");
        msg.extend_from_slice(&view.to_le_bytes());
        msg.extend_from_slice(block.hash().as_bytes());
        msg
    }
}
```

## Application 구현

`Application`은 사용자 정의 블록 로직을 구현합니다.

### 예제: 간단한 상태 머신

```rust
use commonware_consensus::Application;

pub struct MyApplication {
    // 현재 상태
    state: HashMap<String, u64>,

    // 블록 스토리지
    blocks: HashMap<Hash, MyBlock>,

    // Pending 트랜잭션
    mempool: Vec<Transaction>,

    // 블록 높이
    height: u64,
}

#[async_trait]
impl Application for MyApplication {
    type Block = MyBlock;

    async fn propose(&mut self, view: View) -> Result<Self::Block> {
        tracing::debug!(view = view, "Proposing new block");

        // 1. Mempool에서 트랜잭션 선택
        let transactions: Vec<Transaction> = self.mempool
            .iter()
            .take(1000) // 최대 1000개
            .cloned()
            .collect();

        // 2. 부모 블록 결정
        let parent_hash = if self.height == 0 {
            Hash::zero()
        } else {
            self.get_block_by_height(self.height - 1)?.hash()
        };

        // 3. 블록 생성
        let block = MyBlock {
            height: self.height,
            parent: parent_hash,
            timestamp: SystemTime::now(),
            transactions,
            proposer: self.my_public_key,
        };

        // 4. 블록 저장 (로컬)
        self.blocks.insert(block.hash(), block.clone());

        tracing::info!(
            height = block.height,
            tx_count = block.transactions.len(),
            hash = ?block.hash(),
            "Block proposed"
        );

        Ok(block)
    }

    async fn verify(&self, block: &Self::Block) -> Result<bool> {
        tracing::debug!(
            height = block.height,
            hash = ?block.hash(),
            "Verifying block"
        );

        // 1. 기본 검증
        if block.height != self.height {
            tracing::warn!("Invalid block height");
            return Ok(false);
        }

        // 2. 부모 블록 확인
        if block.height > 0 {
            if !self.blocks.contains_key(&block.parent) {
                tracing::warn!("Parent block not found");
                return Ok(false);
            }
        }

        // 3. 트랜잭션 검증
        for tx in &block.transactions {
            if !self.verify_transaction(tx).await? {
                tracing::warn!(tx = ?tx, "Invalid transaction");
                return Ok(false);
            }
        }

        // 4. Timestamp 검증 (drift 허용)
        let now = SystemTime::now();
        let block_time = block.timestamp;

        if block_time > now + Duration::from_secs(60) {
            tracing::warn!("Block timestamp too far in future");
            return Ok(false);
        }

        Ok(true)
    }

    async fn execute(&mut self, block: Self::Block) -> Result<()> {
        tracing::info!(
            height = block.height,
            tx_count = block.transactions.len(),
            "Executing block"
        );

        // 1. 트랜잭션 적용
        for tx in &block.transactions {
            self.apply_transaction(tx)?;
        }

        // 2. 상태 업데이트
        self.height = block.height + 1;

        // 3. Mempool에서 실행된 트랜잭션 제거
        self.mempool.retain(|tx| !block.transactions.contains(tx));

        // 4. 블록 영구 저장
        self.persist_block(&block).await?;

        tracing::info!(
            height = block.height,
            new_height = self.height,
            "Block executed"
        );

        Ok(())
    }

    async fn certify(&self, block: &Self::Block) -> Result<()> {
        // 선택적: Erasure coding 사용 시
        // 모든 샤드가 재구성 가능한지 확인

        tracing::debug!(
            height = block.height,
            "Certifying block (optional)"
        );

        // 이 예제에서는 추가 검증 없음
        Ok(())
    }
}

impl MyApplication {
    async fn verify_transaction(&self, tx: &Transaction) -> Result<bool> {
        // 서명 검증
        if !tx.verify_signature()? {
            return Ok(false);
        }

        // 잔액 확인
        let balance = self.state.get(&tx.sender).unwrap_or(&0);
        if *balance < tx.amount {
            return Ok(false);
        }

        Ok(true)
    }

    fn apply_transaction(&mut self, tx: &Transaction) -> Result<()> {
        // 간단한 transfer 로직
        let sender_balance = self.state.get(&tx.sender).unwrap_or(&0);
        let receiver_balance = self.state.get(&tx.receiver).unwrap_or(&0);

        self.state.insert(tx.sender.clone(), sender_balance - tx.amount);
        self.state.insert(tx.receiver.clone(), receiver_balance + tx.amount);

        Ok(())
    }

    async fn persist_block(&self, block: &MyBlock) -> Result<()> {
        // Database에 블록 저장
        // (구현 생략)
        Ok(())
    }
}
```

## Block 정의

`Block` trait을 구현하여 커스텀 블록 구조를 정의합니다.

```rust
use commonware_consensus::Block;
use serde::{Deserialize, Serialize};
use sha2::{Sha256, Digest};

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct MyBlock {
    pub height: u64,
    pub parent: Hash,
    pub timestamp: SystemTime,
    pub transactions: Vec<Transaction>,
    pub proposer: PublicKey,
}

impl Block for MyBlock {
    fn hash(&self) -> Hash {
        let mut hasher = Sha256::new();

        hasher.update(&self.height.to_le_bytes());
        hasher.update(self.parent.as_bytes());
        hasher.update(&self.timestamp_as_secs().to_le_bytes());

        for tx in &self.transactions {
            hasher.update(tx.hash().as_bytes());
        }

        hasher.update(self.proposer.as_bytes());

        Hash::from(hasher.finalize().as_slice())
    }

    fn parent(&self) -> Option<Hash> {
        if self.height == 0 {
            None
        } else {
            Some(self.parent)
        }
    }

    fn height(&self) -> u64 {
        self.height
    }

    fn encode(&self) -> Vec<u8> {
        bincode::serialize(self).expect("Serialization failed")
    }

    fn decode(data: &[u8]) -> Result<Self> {
        bincode::deserialize(data).map_err(|e| Error::DecodeFailed(e.to_string()))
    }
}

impl MyBlock {
    fn timestamp_as_secs(&self) -> u64 {
        self.timestamp
            .duration_since(SystemTime::UNIX_EPOCH)
            .unwrap()
            .as_secs()
    }
}
```

### Transaction 구조

```rust
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Transaction {
    pub sender: String,
    pub receiver: String,
    pub amount: u64,
    pub nonce: u64,
    pub signature: Signature,
}

impl Transaction {
    pub fn hash(&self) -> Hash {
        let mut hasher = Sha256::new();
        hasher.update(self.sender.as_bytes());
        hasher.update(self.receiver.as_bytes());
        hasher.update(&self.amount.to_le_bytes());
        hasher.update(&self.nonce.to_le_bytes());
        Hash::from(hasher.finalize().as_slice())
    }

    pub fn verify_signature(&self) -> Result<bool> {
        let message = self.hash();
        // Ed25519 서명 검증
        Ok(ed25519_dalek::verify(
            &self.sender_public_key(),
            message.as_bytes(),
            &self.signature,
        ).is_ok())
    }
}
```

## 네트워크 통합

Simplex를 네트워크 스택과 연결합니다.

### Relay Trait 구현

```rust
use commonware_p2p::{Network, PeerId};
use commonware_consensus::Relay;

pub struct MyRelay {
    network: Network,
    message_rx: mpsc::Receiver<(PublicKey, Message)>,
}

#[async_trait]
impl Relay for MyRelay {
    async fn broadcast(&self, msg: Message) -> Result<()> {
        let encoded = msg.encode();

        tracing::debug!(
            size = encoded.len(),
            msg_type = ?msg.message_type(),
            "Broadcasting message"
        );

        self.network.broadcast(encoded).await?;
        Ok(())
    }

    async fn send(&self, peer: PublicKey, msg: Message) -> Result<()> {
        let encoded = msg.encode();

        tracing::debug!(
            peer = ?peer,
            size = encoded.len(),
            "Sending message to peer"
        );

        self.network.send(peer, encoded).await?;
        Ok(())
    }

    fn messages(&self) -> impl Stream<Item = (PublicKey, Message)> {
        // mpsc 채널을 Stream으로 변환
        tokio_stream::wrappers::ReceiverStream::new(self.message_rx)
    }
}

impl MyRelay {
    pub fn new(network: Network) -> Self {
        let (tx, rx) = mpsc::channel(1000);

        // 네트워크에서 메시지 수신하는 백그라운드 태스크
        let network_clone = network.clone();
        tokio::spawn(async move {
            while let Some((peer, data)) = network_clone.receive().await {
                match Message::decode(&data) {
                    Ok(msg) => {
                        let _ = tx.send((peer, msg)).await;
                    }
                    Err(e) => {
                        tracing::warn!(error = ?e, "Failed to decode message");
                    }
                }
            }
        });

        Self {
            network,
            message_rx: rx,
        }
    }
}
```

## 설정 옵션

Simplex의 다양한 설정 옵션을 구성합니다.

### 기본 설정

```rust
use std::time::Duration;

#[derive(Clone, Debug)]
pub struct ConsensusConfig {
    /// View timeout (3Δ)
    pub view_timeout: Duration,

    /// Certificate propagation delay
    pub cert_delay: Duration,

    /// 암호화 방식
    pub crypto_scheme: CryptoScheme,

    /// Validator set
    pub validators: Vec<PublicKey>,

    /// 내 키페어
    pub keypair: (PublicKey, SecretKey),

    /// Write-ahead log 경로
    pub wal_path: PathBuf,

    /// Mempool 크기
    pub mempool_size: usize,

    /// 블록당 최대 트랜잭션 수
    pub max_tx_per_block: usize,
}

impl Default for ConsensusConfig {
    fn default() -> Self {
        Self {
            view_timeout: Duration::from_millis(600), // 3Δ (Δ=200ms)
            cert_delay: Duration::from_millis(100),
            crypto_scheme: CryptoScheme::Ed25519,
            validators: vec![],
            keypair: (PublicKey::default(), SecretKey::default()),
            wal_path: PathBuf::from("./data/wal"),
            mempool_size: 10_000,
            max_tx_per_block: 1_000,
        }
    }
}

#[derive(Clone, Debug)]
pub enum CryptoScheme {
    Ed25519,
    BLS12381Multisig,
    BLS12381Threshold,
}
```

### 설정 예제

```rust
let config = ConsensusConfig {
    view_timeout: Duration::from_millis(600),
    cert_delay: Duration::from_millis(100),
    crypto_scheme: CryptoScheme::Ed25519,
    validators: vec![
        PublicKey::from_hex("aabbcc...")?,
        PublicKey::from_hex("ddeeff...")?,
        PublicKey::from_hex("112233...")?,
        // 총 3f+1 개
    ],
    keypair: my_keypair,
    wal_path: PathBuf::from("/data/consensus/wal"),
    mempool_size: 50_000,
    max_tx_per_block: 2_000,
};
```

### 동적 Validator Set

```rust
pub trait ValidatorSet {
    fn get_validators(&self, view: View) -> Vec<PublicKey>;
    fn update_validators(&mut self, new_validators: Vec<PublicKey>);
}

pub struct DynamicValidatorSet {
    current: Vec<PublicKey>,
    pending: Option<(View, Vec<PublicKey>)>,
}

impl DynamicValidatorSet {
    pub fn schedule_update(&mut self, at_view: View, new_validators: Vec<PublicKey>) {
        self.pending = Some((at_view, new_validators));
    }

    pub fn apply_if_ready(&mut self, current_view: View) {
        if let Some((view, validators)) = &self.pending {
            if current_view >= *view {
                self.current = validators.clone();
                self.pending = None;

                tracing::info!(
                    view = current_view,
                    validator_count = self.current.len(),
                    "Validator set updated"
                );
            }
        }
    }
}
```

## 합의 상태 모니터링

Simplex의 진행 상황을 모니터링합니다.

### Monitor Trait 구현

```rust
use commonware_consensus::Monitor;

pub struct ConsensusMonitor {
    metrics: Arc<Metrics>,
}

impl Monitor for ConsensusMonitor {
    fn on_view_change(&self, old_view: View, new_view: View) {
        self.metrics.view.set(new_view as i64);

        tracing::info!(
            old_view = old_view,
            new_view = new_view,
            "View changed"
        );

        // Prometheus 메트릭
        self.metrics.view_changes.inc();
    }

    fn on_certificate(&self, cert: Certificate) {
        self.metrics.certificates.inc();

        tracing::debug!(
            view = cert.view,
            cert_type = ?cert.cert_type(),
            "Certificate created"
        );
    }

    fn on_finalize(&self, block: Hash, view: View) {
        self.metrics.finalized_blocks.inc();

        tracing::info!(
            block = ?block,
            view = view,
            "Block finalized"
        );

        // 레이턴시 측정
        if let Some(proposal_time) = self.metrics.get_proposal_time(&block) {
            let latency = SystemTime::now()
                .duration_since(proposal_time)
                .unwrap_or_default();

            self.metrics.finality_latency
                .observe(latency.as_secs_f64());
        }
    }

    fn on_timeout(&self, view: View) {
        self.metrics.timeouts.inc();

        tracing::warn!(
            view = view,
            "View timeout (Byzantine or slow leader)"
        );
    }
}
```

### Metrics 구조

```rust
use prometheus::{IntCounter, IntGauge, Histogram, Registry};

pub struct Metrics {
    pub view: IntGauge,
    pub view_changes: IntCounter,
    pub certificates: IntCounter,
    pub finalized_blocks: IntCounter,
    pub timeouts: IntCounter,
    pub finality_latency: Histogram,

    proposal_times: Arc<RwLock<HashMap<Hash, SystemTime>>>,
}

impl Metrics {
    pub fn new(registry: &Registry) -> Result<Self> {
        Ok(Self {
            view: IntGauge::new("consensus_view", "Current view")?,
            view_changes: IntCounter::new("consensus_view_changes", "Total view changes")?,
            certificates: IntCounter::new("consensus_certificates", "Total certificates")?,
            finalized_blocks: IntCounter::new("consensus_finalized_blocks", "Finalized blocks")?,
            timeouts: IntCounter::new("consensus_timeouts", "View timeouts")?,
            finality_latency: Histogram::with_opts(
                HistogramOpts::new("consensus_finality_latency_seconds", "Block finality latency")
                    .buckets(vec![0.1, 0.2, 0.5, 1.0, 2.0, 5.0])
            )?,
            proposal_times: Arc::new(RwLock::new(HashMap::new())),
        })
    }

    pub fn record_proposal(&self, block: Hash, time: SystemTime) {
        self.proposal_times.write().unwrap().insert(block, time);
    }

    pub fn get_proposal_time(&self, block: &Hash) -> Option<SystemTime> {
        self.proposal_times.read().unwrap().get(block).copied()
    }
}
```

### 대시보드 예제

```rust
pub async fn consensus_dashboard(monitor: Arc<ConsensusMonitor>) {
    let mut interval = tokio::time::interval(Duration::from_secs(10));

    loop {
        interval.tick().await;

        println!("=== Consensus Status ===");
        println!("View: {}", monitor.metrics.view.get());
        println!("Finalized Blocks: {}", monitor.metrics.finalized_blocks.get());
        println!("Timeouts: {}", monitor.metrics.timeouts.get());
        println!("Avg Finality Latency: {:.2}s",
            monitor.metrics.finality_latency.get_sample_sum() /
            monitor.metrics.finality_latency.get_sample_count() as f64
        );
        println!();
    }
}
```

## 디버깅 가이드

Simplex 통합 시 자주 발생하는 문제와 해결책입니다.

### 문제 1: 합의가 진행되지 않음

**증상**:
```
WARN View timeout (Byzantine or slow leader)
WARN View timeout (Byzantine or slow leader)
...
```

**원인**:
- 네트워크 파티션
- Byzantine 리더
- 블록 검증 실패
- Quorum 미달

**디버깅**:

```rust
// 상세 로깅 활성화
tracing::subscriber::set_global_default(
    tracing_subscriber::fmt()
        .with_max_level(tracing::Level::DEBUG)
        .finish()
)?;

// Automaton에 디버그 정보 추가
impl MyAutomaton {
    pub fn debug_state(&self) {
        tracing::debug!(
            view = self.current_view,
            notarize_votes = self.notarize_votes.get(&self.current_view).map(|v| v.len()),
            nullify_votes = self.nullify_votes.get(&self.current_view).map(|v| v.len()),
            quorum_size = self.quorum_size(),
            "Automaton state"
        );
    }
}
```

**해결책**:

1. **네트워크 연결 확인**:
```rust
async fn check_network_connectivity(relay: &MyRelay) {
    for validator in &config.validators {
        match relay.ping(validator).await {
            Ok(latency) => println!("✅ {} - {}ms", validator, latency.as_millis()),
            Err(e) => println!("❌ {} - {}", validator, e),
        }
    }
}
```

2. **Validator set 확인**:
```rust
assert!(config.validators.len() >= 4, "Need at least 4 validators (3f+1 where f=1)");
assert!(config.validators.len() % 3 == 1, "Validator count must be 3f+1");
```

3. **블록 검증 로깅**:
```rust
async fn verify(&self, block: &Self::Block) -> Result<bool> {
    if block.height != self.height {
        tracing::warn!(
            expected = self.height,
            actual = block.height,
            "Block height mismatch"
        );
        return Ok(false);
    }

    // 각 검증 단계 로깅
    // ...
}
```

### 문제 2: 서명 검증 실패

**증상**:
```
ERROR Invalid signature from validator=0xaabbcc...
```

**원인**:
- 잘못된 키페어
- 메시지 형식 불일치
- 시간 동기화 문제 (timestamp 포함 시)

**디버깅**:

```rust
fn verify_signature(&self, msg: &Notarize<A::Block>) -> Result<bool> {
    let message = self.notarize_message(&msg.block, msg.view);

    tracing::debug!(
        sender = ?msg.sender,
        view = msg.view,
        block = ?msg.block.hash(),
        message_hex = hex::encode(&message),
        signature_hex = hex::encode(&msg.signature),
        "Verifying signature"
    );

    let result = ed25519_dalek::verify(&msg.sender, &message, &msg.signature);

    if result.is_err() {
        tracing::error!(
            sender = ?msg.sender,
            "Signature verification failed"
        );
    }

    Ok(result.is_ok())
}
```

**해결책**:

1. **메시지 형식 표준화**:
```rust
fn notarize_message(&self, block: &A::Block, view: View) -> Vec<u8> {
    // 고정된 형식 사용
    let mut msg = Vec::with_capacity(8 + 8 + 32);
    msg.extend_from_slice(b"NOTARIZE");
    msg.extend_from_slice(&view.to_le_bytes());
    msg.extend_from_slice(block.hash().as_bytes());
    msg
}
```

2. **키 검증**:
```rust
fn test_keypair() {
    let (pk, sk) = generate_keypair();
    let message = b"test";
    let signature = sign(&sk, message);

    assert!(verify(&pk, message, &signature).is_ok());
}
```

### 문제 3: 메모리 누수

**증상**:
```
메모리 사용량이 계속 증가
```

**원인**:
- 오래된 view 데이터 정리 안 함
- Certificate 무제한 저장
- 블록 캐시 제한 없음

**해결책**:

```rust
impl MyAutomaton {
    fn cleanup_old_views(&mut self, current: View) {
        let retention = 100; // 최근 100 view만 유지
        let cutoff = current.saturating_sub(retention);

        self.notarize_votes.retain(|&v, _| v >= cutoff);
        self.nullify_votes.retain(|&v, _| v >= cutoff);
        self.finalize_votes.retain(|&v, _| v >= cutoff);
        self.certificates.retain(|&v, _| v >= cutoff);

        tracing::debug!(
            current_view = current,
            cutoff_view = cutoff,
            "Cleaned up old view data"
        );
    }
}

// LRU 캐시 사용
use lru::LruCache;

struct MyApplication {
    block_cache: LruCache<Hash, MyBlock>,
    // ...
}

impl MyApplication {
    fn new() -> Self {
        Self {
            block_cache: LruCache::new(1000), // 최대 1000 블록
            // ...
        }
    }
}
```

### 문제 4: 느린 블록 검증

**증상**:
```
블록 검증에 200ms 이상 소요
```

**해결책**:

```rust
async fn verify(&self, block: &Self::Block) -> Result<bool> {
    // 병렬 검증
    let (sig_result, tx_result, state_result) = tokio::join!(
        self.verify_signature(&block),
        self.verify_transactions(&block),
        self.verify_state_transition(&block),
    );

    Ok(sig_result? && tx_result? && state_result?)
}

// Lazy verification
async fn handle_notarize(&mut self, msg: Notarize) -> Result<Option<Certificate>> {
    // Quorum 도달 전까지 전체 검증 지연
    if self.notarize_votes.get(&msg.view).map(|v| v.len()).unwrap_or(0) < self.quorum_size() - 1 {
        // 기본 검증만 (빠름)
        if !self.basic_verify(&msg.block)? {
            return Err(Error::InvalidBlock);
        }
    } else {
        // 전체 검증 (느림)
        if !self.application.verify(&msg.block).await? {
            return Err(Error::InvalidBlock);
        }
    }

    // ...
}
```

## 성능 최적화

### 1. Certificate 크기 최적화

```rust
// BLS Threshold 서명 사용
let config = ConsensusConfig {
    crypto_scheme: CryptoScheme::BLS12381Threshold,
    // ...
};

// 크기 비교:
// Ed25519 Individual: 64 bytes * (2f+1) = ~4 KB (100 validators)
// BLS Threshold: 96 bytes (고정)
```

### 2. 네트워크 최적화

```rust
// Compression
use flate2::Compression;

impl Relay {
    async fn broadcast(&self, msg: Message) -> Result<()> {
        let encoded = msg.encode();

        // 큰 메시지만 압축
        let data = if encoded.len() > 1024 {
            compress(&encoded, Compression::fast())?
        } else {
            encoded
        };

        self.network.broadcast(data).await
    }
}

// Batching
struct BatchedRelay {
    pending: Vec<Message>,
    flush_interval: Duration,
}

impl BatchedRelay {
    async fn run(&mut self) {
        let mut interval = tokio::time::interval(self.flush_interval);

        loop {
            select! {
                _ = interval.tick() => {
                    self.flush_pending().await;
                }
            }
        }
    }

    async fn flush_pending(&mut self) {
        if self.pending.is_empty() {
            return;
        }

        let batch = std::mem::take(&mut self.pending);
        let encoded = encode_batch(&batch);

        self.network.broadcast(encoded).await;
    }
}
```

### 3. 스토리지 최적화

```rust
// Write-ahead log batching
struct BatchedWal {
    buffer: Vec<WalEntry>,
    buffer_size: usize,
    file: tokio::fs::File,
}

impl BatchedWal {
    async fn append(&mut self, entry: WalEntry) -> Result<()> {
        self.buffer.push(entry);

        if self.buffer.len() >= self.buffer_size {
            self.flush().await?;
        }

        Ok(())
    }

    async fn flush(&mut self) -> Result<()> {
        if self.buffer.is_empty() {
            return Ok(());
        }

        let batch = std::mem::take(&mut self.buffer);
        let encoded = bincode::serialize(&batch)?;

        self.file.write_all(&encoded).await?;
        self.file.sync_data().await?;

        Ok(())
    }
}
```

## Best Practices

### 1. 에러 처리

```rust
#[derive(Debug, thiserror::Error)]
pub enum ConsensusError {
    #[error("Invalid signature from {0}")]
    InvalidSignature(PublicKey),

    #[error("Block verification failed: {0}")]
    InvalidBlock(String),

    #[error("Network error: {0}")]
    Network(#[from] NetworkError),

    #[error("Storage error: {0}")]
    Storage(#[from] StorageError),
}

// 복구 가능한 에러 처리
async fn handle_message(&mut self, msg: Message) -> Result<()> {
    match self.process_message(msg).await {
        Ok(()) => Ok(()),
        Err(ConsensusError::InvalidSignature(pk)) => {
            // 로깅하고 계속
            tracing::warn!(peer = ?pk, "Invalid signature, ignoring");
            Ok(())
        }
        Err(e) => {
            // 치명적 에러는 전파
            Err(e)
        }
    }
}
```

### 2. 테스트

```rust
#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_consensus_happy_path() {
        // 4개 validator setup
        let validators = create_test_validators(4);

        // 블록 제안
        let leader = &validators[0];
        let block = leader.propose_block().await.unwrap();

        // 투표 수집
        for validator in &validators {
            validator.vote_for(block.clone()).await.unwrap();
        }

        // Certificate 생성 확인
        assert!(leader.has_certificate(&block).await);

        // 다음 view 전환 확인
        assert_eq!(leader.view().await, 1);
    }

    #[tokio::test]
    async fn test_byzantine_leader_timeout() {
        let validators = create_test_validators(4);

        // Byzantine 리더는 제안 안 함
        let byzantine_leader = &validators[0];

        // Timeout 대기
        tokio::time::sleep(Duration::from_millis(600)).await;

        // Nullify 투표 확인
        for validator in &validators[1..] {
            assert!(validator.has_nullify_vote(0).await);
        }

        // View 전환 확인
        assert_eq!(validators[1].view().await, 1);
    }
}
```

### 3. 로깅

```rust
use tracing::{info, warn, error, debug, instrument};

impl MyAutomaton {
    #[instrument(skip(self, msg), fields(
        view = msg.view,
        block = ?msg.block.hash(),
        sender = ?msg.sender
    ))]
    async fn handle_notarize(&mut self, msg: Notarize) -> Result<Option<Certificate>> {
        debug!("Processing notarize message");

        // ...

        if let Some(cert) = certificate {
            info!("Certificate created");
            Ok(Some(cert))
        } else {
            debug!(
                votes = self.notarize_votes.get(&msg.view).map(|v| v.len()).unwrap_or(0),
                quorum = self.quorum_size(),
                "Waiting for more votes"
            );
            Ok(None)
        }
    }
}
```

### 4. 설정 검증

```rust
impl ConsensusConfig {
    pub fn validate(&self) -> Result<()> {
        // Validator count 검증
        if self.validators.len() < 4 {
            return Err(Error::InsufficientValidators);
        }

        if self.validators.len() % 3 != 1 {
            return Err(Error::InvalidValidatorCount);
        }

        // Timeout 검증
        if self.view_timeout < Duration::from_millis(100) {
            return Err(Error::TimeoutTooShort);
        }

        // 내 키가 validator set에 있는지 확인
        if !self.validators.contains(&self.keypair.0) {
            return Err(Error::NotInValidatorSet);
        }

        Ok(())
    }
}
```

### 5. Graceful Shutdown

```rust
pub struct ConsensusEngine {
    automaton: MyAutomaton,
    shutdown_tx: broadcast::Sender<()>,
}

impl ConsensusEngine {
    pub async fn run(&mut self) -> Result<()> {
        let mut shutdown_rx = self.shutdown_tx.subscribe();

        loop {
            select! {
                msg = self.relay.messages().next() => {
                    if let Some((sender, msg)) = msg {
                        self.handle_message(sender, msg).await?;
                    }
                }

                _ = shutdown_rx.recv() => {
                    tracing::info!("Shutdown signal received");
                    self.shutdown().await?;
                    break;
                }
            }
        }

        Ok(())
    }

    async fn shutdown(&mut self) -> Result<()> {
        tracing::info!("Flushing WAL...");
        self.automaton.wal.flush().await?;

        tracing::info!("Saving state...");
        self.automaton.save_state().await?;

        tracing::info!("Consensus engine stopped");
        Ok(())
    }
}
```

## 다음 단계

축하합니다! 이제 Simplex BFT를 애플리케이션에 통합할 준비가 되었습니다.

**추가 학습 자료**:

- **[README](./README.md)**: Simplex 개요로 돌아가기
- **[코드 분석](./code-analysis.md)**: 내부 구현 세부사항
- **[이론 설명](./theory.md)**: BFT 이론과 증명

**커뮤니티**:

- [Commonware GitHub](https://github.com/commonwarexyz)
- [Simplex Blog](https://simplex.blog/)
- [Decentralized Thoughts](https://decentralizedthoughts.github.io/)

**프로덕션 체크리스트**:

- [ ] 충분한 테스트 (단위, 통합, 엔드-투-엔드)
- [ ] 모니터링 및 알람 설정
- [ ] 장애 복구 시나리오 테스트
- [ ] 성능 벤치마크 (목표: 블록 시간 `<300ms`)
- [ ] 보안 감사 (특히 서명 검증)
- [ ] 문서화 (운영 가이드, 트러블슈팅)
- [ ] 백업 및 복구 프로세스
- [ ] Canary 배포 전략
