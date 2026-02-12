# Best Practices: 프로덕션 준비 가이드

이 문서는 Commonware 기반 블록체인을 **프로덕션 환경에 배포**하기 위한 모범 사례, 최적화 기법, 보안 고려사항을 다룹니다.

---

## 목차

1. [보안 고려사항](#보안-고려사항)
2. [성능 최적화](#성능-최적화)
3. [모니터링 및 디버깅](#모니터링-및-디버깅)
4. [프로덕션 배포 체크리스트](#프로덕션-배포-체크리스트)
5. [일반적인 함정과 해결책](#일반적인-함정과-해결책)

---

## 보안 고려사항

### 1. 키 관리 (Key Management)

#### 절대 하지 말아야 할 것

```rust
// ❌ 나쁜 예: 코드에 하드코딩
const VALIDATOR_KEY: &str = "0x1234567890abcdef...";

// ❌ 나쁜 예: 평문으로 설정 파일 저장
[validator]
private_key = "0x1234567890abcdef..."
```

#### 권장 방법

```rust
// ✅ 좋은 예: 환경 변수 사용
use std::env;

fn load_validator_key() -> Result<PrivateKey> {
    let key_hex = env::var("VALIDATOR_PRIVATE_KEY")
        .expect("VALIDATOR_PRIVATE_KEY not set");

    // Hex를 바이트로 변환 후 키 로드
    PrivateKey::from_hex(&key_hex)
}

// ✅ 좋은 예: 하드웨어 보안 모듈 (HSM) 사용
use hsm::HardwareSecurityModule;

fn load_validator_key_from_hsm() -> Result<PrivateKey> {
    let hsm = HsmClient::connect()?;
    hsm.get_key("validator-key-id")
}

// ✅ 좋은 예: 암호화된 키스토어
use keystore::EncryptedKeystore;

fn load_validator_key_secure() -> Result<PrivateKey> {
    let password = rpassword::prompt_password("Enter keystore password: ")?;
    let keystore = EncryptedKeystore::open("validator.keystore")?;
    keystore.decrypt_key(&password)
}
```

#### 키 순환 (Key Rotation)

```rust
pub struct KeyRotationManager {
    current_key: PrivateKey,
    next_key: Option<PrivateKey>,
    rotation_height: u64,
}

impl KeyRotationManager {
    /// 새 키 준비 (미리 공지)
    pub fn prepare_rotation(&mut self, new_key: PrivateKey, at_height: u64) {
        self.next_key = Some(new_key);
        self.rotation_height = at_height;

        tracing::info!(
            rotation_height = at_height,
            "Key rotation scheduled"
        );
    }

    /// 지정된 높이에서 키 교체
    pub fn maybe_rotate(&mut self, current_height: u64) -> bool {
        if current_height >= self.rotation_height {
            if let Some(next_key) = self.next_key.take() {
                // 이전 키를 안전하게 소거
                self.current_key.zeroize();
                self.current_key = next_key;

                tracing::info!(height = current_height, "Key rotated");
                return true;
            }
        }
        false
    }
}
```

### 2. 네트워크 보안

#### Authenticated Connections (필수)

```rust
use commonware_cryptography::{Handshake, TLS};

pub async fn establish_secure_connection(
    addr: SocketAddr,
    our_key: &PrivateKey,
) -> Result<SecureStream> {
    // 1. TLS 1.3 연결
    let mut stream = TcpStream::connect(addr).await?;

    // 2. 상호 인증 (Mutual TLS)
    let handshake = Handshake::new(our_key);
    let (secure_stream, peer_pubkey) = handshake.authenticate(&mut stream).await?;

    // 3. 피어 공개키 검증 (whitelist)
    if !is_authorized_peer(&peer_pubkey) {
        bail!("Unauthorized peer: {}", peer_pubkey);
    }

    tracing::info!(
        peer = %addr,
        pubkey = %peer_pubkey,
        "Secure connection established"
    );

    Ok(secure_stream)
}

fn is_authorized_peer(pubkey: &PublicKey) -> bool {
    // Validator 집합 또는 whitelist 확인
    AUTHORIZED_VALIDATORS.contains(pubkey)
}
```

#### Rate Limiting (DoS 방지)

```rust
use governor::{Quota, RateLimiter};
use std::num::NonZeroU32;

pub struct NetworkRateLimiter {
    /// 피어별 트랜잭션 제출 제한
    tx_limiter: RateLimiter<SocketAddr>,

    /// 피어별 블록 제안 제한
    block_limiter: RateLimiter<SocketAddr>,

    /// 글로벌 메시지 제한
    global_limiter: RateLimiter<()>,
}

impl NetworkRateLimiter {
    pub fn new() -> Self {
        Self {
            // 피어당 초당 100 트랜잭션
            tx_limiter: RateLimiter::keyed(
                Quota::per_second(NonZeroU32::new(100).unwrap())
            ),

            // 피어당 초당 10 블록 제안
            block_limiter: RateLimiter::keyed(
                Quota::per_second(NonZeroU32::new(10).unwrap())
            ),

            // 글로벌 초당 10,000 메시지
            global_limiter: RateLimiter::direct(
                Quota::per_second(NonZeroU32::new(10_000).unwrap())
            ),
        }
    }

    pub async fn check_transaction(&self, peer: SocketAddr) -> Result<()> {
        if self.tx_limiter.check_key(&peer).is_err() {
            bail!("Transaction rate limit exceeded for peer: {}", peer);
        }

        if self.global_limiter.check().is_err() {
            bail!("Global rate limit exceeded");
        }

        Ok(())
    }
}
```

### 3. 입력 검증 (Input Validation)

#### 트랜잭션 검증 강화

```rust
impl MyBlockchain {
    pub fn validate_transaction_strict(&self, tx: &Transaction) -> Result<()> {
        // 1. 기본 필드 검증
        if tx.amount == 0 {
            bail!("Zero amount transaction");
        }

        if tx.from == tx.to {
            bail!("Self-transfer not allowed");
        }

        // 2. 크기 제한
        let tx_size = tx.encode().len();
        if tx_size > MAX_TRANSACTION_SIZE {
            bail!("Transaction too large: {} bytes", tx_size);
        }

        // 3. 서명 검증 (constant-time)
        if !tx.verify() {
            bail!("Invalid signature");
        }

        // 4. Nonce 검증 (replay 공격 방지)
        let expected_nonce = self.get_nonce(&tx.from)?;
        if tx.nonce != expected_nonce {
            bail!("Invalid nonce: expected {}, got {}", expected_nonce, tx.nonce);
        }

        // 5. 금액 오버플로우 체크
        let sender_balance = self.get_balance(&tx.from)?;
        if sender_balance.checked_sub(tx.amount).is_none() {
            bail!("Insufficient balance");
        }

        let receiver_balance = self.get_balance(&tx.to)?;
        if receiver_balance.checked_add(tx.amount).is_none() {
            bail!("Receiver balance overflow");
        }

        // 6. 수수료 검증
        if tx.fee < self.min_fee() {
            bail!("Fee too low: {} < {}", tx.fee, self.min_fee());
        }

        Ok(())
    }
}

const MAX_TRANSACTION_SIZE: usize = 10 * 1024; // 10 KB
```

### 4. Consensus 보안

#### Equivocation Detection (이중 서명 탐지)

```rust
use std::collections::HashMap;

pub struct EquivocationDetector {
    /// 높이별 서명된 블록 추적
    signed_blocks: HashMap<u64, HashMap<PublicKey, Hash>>,
}

impl EquivocationDetector {
    pub fn check_equivocation(
        &mut self,
        height: u64,
        validator: PublicKey,
        block_hash: Hash,
    ) -> Result<()> {
        let height_map = self.signed_blocks.entry(height).or_insert_with(HashMap::new);

        if let Some(existing_hash) = height_map.get(&validator) {
            if *existing_hash != block_hash {
                // Equivocation 발견!
                tracing::error!(
                    height,
                    validator = %validator,
                    block1 = %existing_hash,
                    block2 = %block_hash,
                    "EQUIVOCATION DETECTED"
                );

                // Slashing 로직 실행 또는 증거 수집
                self.report_equivocation(height, validator, *existing_hash, block_hash)?;

                bail!("Validator {} equivocated at height {}", validator, height);
            }
        } else {
            height_map.insert(validator, block_hash);
        }

        Ok(())
    }

    fn report_equivocation(
        &self,
        height: u64,
        validator: PublicKey,
        hash1: Hash,
        hash2: Hash,
    ) -> Result<()> {
        // 증거를 영구 저장하고 다른 노드에 전파
        // 실제 구현: slashing, validator 제거 등
        Ok(())
    }
}
```

---

## 성능 최적화

### 1. Parallel Primitive 활용

#### 병렬 트랜잭션 검증

```rust
use commonware_parallel::{ParallelIterator, par_iter};
use rayon::prelude::*;

impl MyBlockchain {
    /// 병렬로 트랜잭션 검증
    pub fn verify_transactions_parallel(&self, txs: &[Transaction]) -> Result<()> {
        // Rayon을 사용한 병렬 검증
        let results: Vec<_> = txs.par_iter()
            .map(|tx| self.validate_transaction(tx))
            .collect();

        // 실패한 트랜잭션 확인
        for (i, result) in results.iter().enumerate() {
            if let Err(e) = result {
                bail!("Transaction {} validation failed: {}", i, e);
            }
        }

        Ok(())
    }

    /// 병렬 서명 검증 (BLS aggregation)
    pub fn verify_signatures_batch(&self, txs: &[Transaction]) -> Result<()> {
        use commonware_cryptography::BLS;

        // 모든 서명과 메시지 수집
        let signatures: Vec<_> = txs.iter().map(|tx| &tx.signature).collect();
        let messages: Vec<_> = txs.iter().map(|tx| tx.signable_message()).collect();
        let pubkeys: Vec<_> = txs.iter().map(|tx| &tx.from).collect();

        // 배치 검증 (단일 pairing 연산으로)
        BLS::verify_batch(&signatures, &messages, &pubkeys)?;

        Ok(())
    }
}
```

#### 병렬 State 업데이트

```rust
use std::sync::Arc;
use parking_lot::RwLock;

pub struct ParallelState {
    /// 계정 상태를 shard로 분할
    shards: Vec<Arc<RwLock<HashMap<PublicKey, u64>>>>,
    num_shards: usize,
}

impl ParallelState {
    pub fn new(num_shards: usize) -> Self {
        let mut shards = Vec::with_capacity(num_shards);
        for _ in 0..num_shards {
            shards.push(Arc::new(RwLock::new(HashMap::new())));
        }

        Self { shards, num_shards }
    }

    fn shard_index(&self, pubkey: &PublicKey) -> usize {
        // 공개키를 해시하여 shard 결정
        let hash = pubkey.hash();
        (hash.as_u64() % self.num_shards as u64) as usize
    }

    /// 병렬 트랜잭션 실행 (non-conflicting)
    pub fn execute_transactions_parallel(&self, txs: Vec<Transaction>) -> Result<()> {
        // 1. Shard별로 트랜잭션 그룹화
        let mut shard_txs: Vec<Vec<Transaction>> = vec![vec![]; self.num_shards];

        for tx in txs {
            let from_shard = self.shard_index(&tx.from);
            let to_shard = self.shard_index(&tx.to);

            if from_shard == to_shard {
                // 같은 shard 내 트랜잭션
                shard_txs[from_shard].push(tx);
            } else {
                // Cross-shard 트랜잭션 (순차 실행 필요)
                // 단순화를 위해 여기서는 생략
            }
        }

        // 2. 각 shard를 병렬로 처리
        shard_txs.par_iter()
            .enumerate()
            .try_for_each(|(shard_id, txs)| {
                let mut shard = self.shards[shard_id].write();

                for tx in txs {
                    self.execute_in_shard(&mut shard, tx)?;
                }

                Ok::<_, anyhow::Error>(())
            })?;

        Ok(())
    }

    fn execute_in_shard(
        &self,
        shard: &mut HashMap<PublicKey, u64>,
        tx: &Transaction,
    ) -> Result<()> {
        let sender_balance = shard.get(&tx.from).copied().unwrap_or(0);
        if sender_balance < tx.amount {
            bail!("Insufficient balance");
        }

        shard.insert(tx.from, sender_balance - tx.amount);

        let receiver_balance = shard.get(&tx.to).copied().unwrap_or(0);
        shard.insert(tx.to, receiver_balance + tx.amount);

        Ok(())
    }
}
```

### 2. 메모리 최적화

#### 객체 풀 (Object Pooling)

```rust
use crossbeam_queue::ArrayQueue;
use std::sync::Arc;

pub struct TransactionPool {
    pool: Arc<ArrayQueue<Transaction>>,
}

impl TransactionPool {
    pub fn new(capacity: usize) -> Self {
        Self {
            pool: Arc::new(ArrayQueue::new(capacity)),
        }
    }

    /// 트랜잭션 재사용
    pub fn acquire(&self) -> Transaction {
        self.pool.pop().unwrap_or_else(Transaction::default)
    }

    /// 풀에 반환
    pub fn release(&self, mut tx: Transaction) {
        // 민감 정보 소거
        tx.zeroize();

        let _ = self.pool.push(tx);
    }
}
```

#### Zero-Copy Serialization

```rust
use commonware_codec::{Encode, Decode};
use bytes::{Bytes, BytesMut};

pub fn serialize_zero_copy(block: &Block) -> Bytes {
    // BytesMut를 사용하여 메모리 복사 최소화
    let mut buf = BytesMut::with_capacity(block.encoded_size());
    block.encode_into(&mut buf);
    buf.freeze()
}

pub fn deserialize_zero_copy(bytes: Bytes) -> Result<Block> {
    // 역직렬화 시 메모리 복사 없이 참조 사용
    Block::decode_from(&bytes)
}
```

### 3. 네트워크 최적화

#### Message Batching

```rust
pub struct MessageBatcher {
    pending: Vec<Message>,
    max_batch_size: usize,
    flush_interval: Duration,
    last_flush: Instant,
}

impl MessageBatcher {
    pub fn add(&mut self, msg: Message) -> Option<Vec<Message>> {
        self.pending.push(msg);

        // 배치가 가득 찼거나 시간 초과
        if self.pending.len() >= self.max_batch_size
            || self.last_flush.elapsed() > self.flush_interval
        {
            return Some(self.flush());
        }

        None
    }

    fn flush(&mut self) -> Vec<Message> {
        self.last_flush = Instant::now();
        std::mem::take(&mut self.pending)
    }
}
```

#### Compression

```rust
use flate2::Compress;
use flate2::write::GzEncoder;

pub fn compress_block(block: &Block) -> Result<Vec<u8>> {
    let encoded = block.encode();

    // 블록 크기가 크면 압축
    if encoded.len() > 1024 {
        let mut encoder = GzEncoder::new(Vec::new(), Compression::fast());
        encoder.write_all(&encoded)?;
        Ok(encoder.finish()?)
    } else {
        Ok(encoded)
    }
}
```

---

## 모니터링 및 디버깅

### 1. Metrics 수집

#### Prometheus 통합

```rust
use prometheus::{Counter, Histogram, Registry};

pub struct BlockchainMetrics {
    /// 블록 처리 시간
    block_processing_time: Histogram,

    /// 트랜잭션 처리량
    transactions_processed: Counter,

    /// 컨센서스 라운드 시간
    consensus_round_time: Histogram,

    /// 네트워크 메시지 수
    network_messages: Counter,
}

impl BlockchainMetrics {
    pub fn new(registry: &Registry) -> Result<Self> {
        let block_processing_time = Histogram::with_opts(
            prometheus::HistogramOpts::new(
                "block_processing_seconds",
                "Time to process a block"
            ).buckets(vec![0.01, 0.05, 0.1, 0.2, 0.5, 1.0])
        )?;
        registry.register(Box::new(block_processing_time.clone()))?;

        let transactions_processed = Counter::with_opts(
            prometheus::CounterOpts::new(
                "transactions_total",
                "Total transactions processed"
            )
        )?;
        registry.register(Box::new(transactions_processed.clone()))?;

        Ok(Self {
            block_processing_time,
            transactions_processed,
            consensus_round_time: /* ... */,
            network_messages: /* ... */,
        })
    }

    pub fn record_block_processing(&self, duration: Duration) {
        self.block_processing_time.observe(duration.as_secs_f64());
    }
}
```

### 2. 구조화된 로깅

```rust
use tracing::{info, warn, error, instrument};

#[instrument(skip(self, block), fields(height = block.header.height))]
pub async fn process_block(&mut self, block: Block) -> Result<()> {
    let start = Instant::now();

    info!(
        height = block.header.height,
        txs = block.transactions.len(),
        "Processing block"
    );

    match self.execute_block(&block).await {
        Ok(_) => {
            let duration = start.elapsed();

            info!(
                height = block.header.height,
                duration_ms = duration.as_millis(),
                "Block processed successfully"
            );

            self.metrics.record_block_processing(duration);
            Ok(())
        }
        Err(e) => {
            error!(
                height = block.header.height,
                error = %e,
                "Block processing failed"
            );

            Err(e)
        }
    }
}
```

### 3. Health Checks

```rust
use axum::{Router, routing::get, Json};
use serde::Serialize;

#[derive(Serialize)]
pub struct HealthStatus {
    healthy: bool,
    height: u64,
    peers: usize,
    syncing: bool,
}

pub async fn health_check(state: Arc<BlockchainState>) -> Json<HealthStatus> {
    let status = HealthStatus {
        healthy: state.is_healthy(),
        height: state.latest_height(),
        peers: state.peer_count(),
        syncing: state.is_syncing(),
    };

    Json(status)
}

pub fn create_monitoring_server() -> Router {
    Router::new()
        .route("/health", get(health_check))
        .route("/metrics", get(prometheus_metrics))
}
```

---

## 프로덕션 배포 체크리스트

### Phase 1: 배포 전 (Pre-Deployment)

#### 보안
- [ ] 개인키를 안전하게 저장 (HSM, encrypted keystore)
- [ ] TLS 인증서 설정 (Let's Encrypt 등)
- [ ] Firewall 규칙 설정 (필요한 포트만 개방)
- [ ] Rate limiting 활성화
- [ ] 입력 검증 강화

#### 성능
- [ ] 벤치마크 테스트 완료 (목표 TPS 달성)
- [ ] 메모리 프로파일링 (누수 없음)
- [ ] CPU 사용률 최적화
- [ ] 네트워크 대역폭 테스트

#### 테스트
- [ ] 단위 테스트 100% 통과
- [ ] 통합 테스트 완료
- [ ] Byzantine 시나리오 테스트
- [ ] Chaos engineering (네트워크 파티션, 노드 장애)
- [ ] Stress test (높은 부하)

#### 모니터링
- [ ] Prometheus 메트릭 수집 설정
- [ ] Grafana 대시보드 구성
- [ ] 알림 규칙 설정 (PagerDuty, Slack)
- [ ] 로그 수집 (ELK stack, Loki)

### Phase 2: 초기 배포 (Initial Deployment)

#### 인프라
- [ ] 충분한 서버 리소스 (CPU, RAM, Disk)
- [ ] 고가용성 설정 (최소 3개 validator)
- [ ] 백업 및 복구 전략
- [ ] DDoS 보호 (Cloudflare, AWS Shield)

#### 설정
- [ ] Genesis 파일 검증
- [ ] Validator 키 분산 저장
- [ ] 네트워크 파라미터 최적화
- [ ] 시간 동기화 (NTP)

#### 문서화
- [ ] 운영 매뉴얼 작성
- [ ] 장애 대응 플레이북
- [ ] API 문서
- [ ] 사용자 가이드

### Phase 3: 운영 중 (Post-Deployment)

#### 일일 점검
- [ ] 노드 상태 확인 (높이, 피어 수)
- [ ] 메트릭 대시보드 검토
- [ ] 로그 에러 확인
- [ ] 디스크 사용량 모니터링

#### 주간 점검
- [ ] 성능 트렌드 분석
- [ ] 보안 업데이트 확인
- [ ] 백업 검증
- [ ] 장애 리뷰 (post-mortem)

#### 월간 점검
- [ ] 용량 계획 (scaling)
- [ ] 보안 감사
- [ ] 의존성 업데이트
- [ ] 재해 복구 훈련

---

## 일반적인 함정과 해결책

### 1. 메모리 누수

**문제**:
```rust
// ❌ 블록을 무한정 메모리에 보관
let mut all_blocks = Vec::new();
loop {
    let block = receive_block().await?;
    all_blocks.push(block); // 메모리 증가
}
```

**해결책**:
```rust
// ✅ 최근 N개 블록만 캐시
use lru::LruCache;

let mut block_cache = LruCache::new(NonZeroUsize::new(1000).unwrap());
loop {
    let block = receive_block().await?;

    // 오래된 블록은 자동 제거
    block_cache.put(block.header.height, block);

    // 디스크에 영구 저장
    storage.persist_block(&block)?;
}
```

### 2. Consensus Stall (합의 중단)

**문제**: 네트워크 파티션으로 인한 합의 중단

**해결책**:
```rust
pub struct ConsensusTimeoutManager {
    base_timeout: Duration,
    max_timeout: Duration,
    current_timeout: Duration,
}

impl ConsensusTimeoutManager {
    pub fn on_timeout(&mut self) {
        // Exponential backoff
        self.current_timeout = std::cmp::min(
            self.current_timeout * 2,
            self.max_timeout,
        );

        tracing::warn!(
            timeout_ms = self.current_timeout.as_millis(),
            "Consensus timeout, backing off"
        );
    }

    pub fn on_success(&mut self) {
        // Reset to base timeout
        self.current_timeout = self.base_timeout;
    }
}
```

### 3. Transaction Spam

**문제**: 악의적인 노드가 무효 트랜잭션을 대량 전송

**해결책**:
```rust
pub struct AntiSpamFilter {
    /// 피어별 거부된 트랜잭션 수
    rejected_txs: HashMap<SocketAddr, usize>,

    /// Ban threshold
    ban_threshold: usize,
}

impl AntiSpamFilter {
    pub fn on_invalid_tx(&mut self, peer: SocketAddr) -> bool {
        let count = self.rejected_txs.entry(peer).or_insert(0);
        *count += 1;

        if *count >= self.ban_threshold {
            tracing::warn!(peer = %peer, "Banning peer for spam");
            return true; // Ban peer
        }

        false
    }
}
```

### 4. State Bloat

**문제**: 상태 크기가 계속 증가

**해결책**:
```rust
pub struct StatePruner {
    /// 최근 N개 블록의 상태만 유지
    retention_period: u64,
}

impl StatePruner {
    pub fn prune_old_state(&mut self, current_height: u64) -> Result<()> {
        if current_height < self.retention_period {
            return Ok(());
        }

        let prune_before = current_height - self.retention_period;

        // 오래된 상태 제거
        self.storage.prune_state_before(prune_before)?;

        tracing::info!(
            pruned_before = prune_before,
            "State pruned"
        );

        Ok(())
    }
}
```

### 5. Clock Skew (시계 불일치)

**문제**: 노드 간 시간이 다를 때 블록 타임스탬프 불일치

**해결책**:
```rust
pub struct ClockSyncChecker {
    max_drift: Duration,
}

impl ClockSyncChecker {
    pub fn verify_timestamp(&self, block_timestamp: u64) -> Result<()> {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)?
            .as_secs();

        let diff = if block_timestamp > now {
            block_timestamp - now
        } else {
            now - block_timestamp
        };

        if diff > self.max_drift.as_secs() {
            bail!(
                "Block timestamp drift too large: {} seconds",
                diff
            );
        }

        Ok(())
    }
}

// NTP 동기화 권장
// sudo apt-get install ntp
// sudo systemctl enable ntp
```

---

## 추가 리소스

### 프로덕션 사례 연구

- Alto 운영 가이드 (문서 작성 예정)
- Validator 운영 매뉴얼 (문서 작성 예정)

### 보안 감사

- [OWASP Blockchain Security](https://owasp.org/www-project-blockchain/)
- [Trail of Bits Blockchain Security Guide](https://github.com/crytic/building-secure-contracts)

### 성능 벤치마킹

- Commonware 벤치마크 스위트 (문서 작성 예정)
- TPS 측정 도구 (문서 작성 예정)

---

## 요약

프로덕션 준비를 위한 핵심 원칙:

1. **보안 우선**: 키 관리, 인증, 입력 검증
2. **성능 최적화**: 병렬화, 메모리 효율성
3. **관찰 가능성**: 메트릭, 로그, 알림
4. **복원력**: 장애 시나리오 대비, 백업
5. **점진적 개선**: 지속적 모니터링 및 최적화

**다음 단계**: [Alto Walkthrough](../alto-walkthrough/README.md)에서 실제 프로덕션 구현 분석

---

**완성도 체크리스트**:
- [ ] 보안 체크리스트 완료
- [ ] 성능 최적화 적용
- [ ] 모니터링 설정 완료
- [ ] 배포 체크리스트 검토
- [ ] 일반적인 함정 방지 코드 적용
