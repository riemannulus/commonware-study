# Alto Code Walkthrough

이 문서는 Alto blockchain의 주요 코드 흐름과 구현 세부사항을 단계별로 설명합니다.

## 프로젝트 구조 개요

```
alto/
├── chain/src/
│   ├── lib.rs          # 36,923 bytes - 주요 설정 및 초기화
│   ├── engine.rs       # 14,523 bytes - Consensus engine
│   ├── application.rs  #  3,141 bytes - State machine
│   ├── indexer.rs      #  7,417 bytes - Block indexing
│   └── utils.rs        #    857 bytes - 유틸리티
├── types/src/
│   └── lib.rs          # 공유 type 정의
├── client/             # Client interface
├── explorer/           # UI visualization
├── inspector/          # Monitoring tool
└── indexer/            # Query service
```

## 1. Main Entry Point 분석

### lib.rs - Configuration 및 초기화

#### Config Structure

```rust
/// Alto node의 전체 설정
pub struct Config {
    // 암호화 자료
    pub private_key: PrivateKey,           // BLS12-381 private key
    pub polynomial_share: PolynomialShare,  // DKG threshold share

    // 네트워크 설정
    pub port: u16,                          // P2P listening port
    pub metrics_port: u16,                  // Prometheus metrics
    pub worker_threads: usize,              // Runtime worker 수

    // Peer 관리
    pub allowed_peers: Vec<PublicKey>,      // Authorized validators
    pub bootstrappers: Vec<SocketAddr>,     // Initial peer discovery

    // Queue 설정
    pub message_backlog: usize,             // 기본: 16,384
    pub mailbox_size: usize,                // 기본: 16,384
    pub signature_threads: usize,           // 기본: 2
    pub deque_size: usize,                  // 기본: 10
}
```

#### 초기화 과정

```rust
/// Node 초기화 및 시작
pub async fn start(config: Config) -> Result<()> {
    // 1. Runtime 초기화
    let runtime = commonware_runtime::Builder::new()
        .worker_threads(config.worker_threads)
        .build()?;

    // 2. Validator 등록 (Oracle)
    let oracle = register_validators(&config)?;

    // 3. 5개 communication channel 설정
    let (pending_tx, pending_rx) = mpsc::channel(config.mailbox_size);
    let (recovered_tx, recovered_rx) = mpsc::channel(config.mailbox_size);
    let (resolution_tx, resolution_rx) = mpsc::channel(config.mailbox_size);
    let (broadcast_tx, broadcast_rx) = mpsc::channel(config.mailbox_size);
    let (backfill_tx, backfill_rx) = mpsc::channel(config.mailbox_size);

    // 4. Storage 초기화
    let storage = init_storage(&config)?;

    // 5. P2P Network 설정
    let network = init_network(&config, oracle)?;

    // 6. 4개 Actor 생성
    let buffer_engine = BufferEngine::new(pending_tx, config.message_backlog);
    let marshal_actor = Marshal::new(storage, recovered_rx, resolution_rx);
    let consensus_engine = ConsensusEngine::new(
        config.private_key,
        config.polynomial_share,
        network,
        broadcast_tx,
    );
    let application = Application::genesis();

    // 7. 모든 Actor 시작 (fail-stop semantics)
    runtime.try_join_all(vec![
        buffer_engine.run(),
        marshal_actor.run(),
        consensus_engine.run(),
        application.run(),
    ]).await?;

    Ok(())
}
```

#### Validator 등록

```rust
/// Validator set 초기화
fn register_validators(config: &Config) -> Result<Oracle> {
    let mut oracle = Oracle::new();

    // Allowed peers를 validator set에 추가
    for (index, public_key) in config.allowed_peers.iter().enumerate() {
        let validator = Validator {
            index: index as u64,
            public_key: *public_key,
            stake: 1, // Equal stake for simplicity
        };
        oracle.register(validator)?;
    }

    // Threshold 계산: 2f + 1 (f = max Byzantine faults)
    let f = (oracle.len() - 1) / 3;
    oracle.set_threshold(2 * f + 1)?;

    Ok(oracle)
}
```

## 2. Engine 구현 (engine.rs)

### 4개 Actor Architecture

```rust
/// Consensus engine의 핵심 - 4개 concurrent actor
pub struct Engine<A: Application> {
    buffer: BufferEngine,
    marshal: Marshal,
    consensus: ConsensusEngine,
    application: A,
}

impl<A: Application> Engine<A> {
    /// 모든 actor 시작
    pub async fn run(self) -> Result<()> {
        // Concurrent execution with fail-stop
        tokio::try_join!(
            self.buffer.run(),
            self.marshal.run(),
            self.consensus.run(),
            self.application.run(),
        )?;
        Ok(())
    }
}
```

### Buffer Engine (Ingress)

```rust
/// Transaction 및 message의 진입점
pub struct BufferEngine {
    /// Incoming message queue
    pending: mpsc::Sender<Message>,

    /// Priority queue for consensus messages
    priority_queue: PriorityQueue<Message>,

    /// Normal queue for user transactions
    normal_queue: VecDeque<Message>,

    /// Maximum backlog before dropping
    max_backlog: usize,
}

impl BufferEngine {
    /// Message 수신 및 큐잉
    pub async fn handle_message(&mut self, msg: Message) -> Result<()> {
        // Priority 확인
        if msg.is_consensus_critical() {
            // Consensus vote, notarization, finalization
            self.priority_queue.push(msg, Priority::High);
        } else {
            // User transaction
            if self.normal_queue.len() < self.max_backlog {
                self.normal_queue.push_back(msg);
            } else {
                // Drop message (backpressure)
                return Err(Error::QueueFull);
            }
        }

        // Forward to marshal
        self.flush_queues().await
    }

    /// Queue에서 marshal로 forwarding
    async fn flush_queues(&mut self) -> Result<()> {
        // Priority 먼저
        while let Some(msg) = self.priority_queue.pop() {
            self.pending.send(msg).await?;
        }

        // Normal queue
        while let Some(msg) = self.normal_queue.pop_front() {
            self.pending.send(msg).await?;
        }

        Ok(())
    }
}
```

### Marshal Actor (Coordinator)

```rust
/// Application state와 consensus 간 bridge
pub struct Marshal {
    /// Immutable archive: height → finalization
    finalizations: HashMap<u64, Finalization>,

    /// Immutable archive: height → block
    blocks: HashMap<u64, Block>,

    /// Freezer storage backend
    freezer: Freezer,

    /// Communication channels
    recovered_blocks: mpsc::Receiver<Block>,
    resolution_requests: mpsc::Receiver<ResolutionRequest>,
}

impl Marshal {
    /// Finalized block 처리
    pub async fn handle_finalization(
        &mut self,
        block: Block,
        finalization: Finalization,
    ) -> Result<()> {
        let height = block.height;

        // 1. Archive에 저장 (in-memory)
        self.finalizations.insert(height, finalization.clone());
        self.blocks.insert(height, block.clone());

        // 2. Freezer에 persist
        self.freeze_block(height, block, finalization).await?;

        // 3. 오래된 block pruning (선택적)
        self.prune_old_blocks(height).await?;

        Ok(())
    }

    /// Freezer에 block 저장
    async fn freeze_block(
        &mut self,
        height: u64,
        block: Block,
        finalization: Finalization,
    ) -> Result<()> {
        // Serialize
        let block_data = bincode::serialize(&block)?;
        let finalization_data = bincode::serialize(&finalization)?;

        // Compress (optional)
        let compressed_block = compress(&block_data)?;
        let compressed_finalization = compress(&finalization_data)?;

        // Write to freezer tables
        self.freezer.write_block(height, compressed_block).await?;
        self.freezer.write_finalization(height, compressed_finalization).await?;

        Ok(())
    }

    /// Block 조회 (resolution)
    pub async fn resolve_block(&self, height: u64) -> Result<Block> {
        // 1. In-memory archive 확인
        if let Some(block) = self.blocks.get(&height) {
            return Ok(block.clone());
        }

        // 2. Freezer에서 로드
        let compressed = self.freezer.read_block(height).await?;
        let block_data = decompress(&compressed)?;
        let block: Block = bincode::deserialize(&block_data)?;

        Ok(block)
    }
}
```

### Consensus Engine (Simplex BFT)

```rust
/// Simplex consensus protocol 구현
pub struct ConsensusEngine {
    /// Current view (epoch + height)
    view: View,

    /// Cryptographic material
    private_key: PrivateKey,
    polynomial_share: PolynomialShare,

    /// Network communication
    network: Network,
    broadcast: mpsc::Sender<Vote>,

    /// Consensus state
    pending_proposals: HashMap<Digest, Block>,
    notarizations: HashMap<Digest, Vec<Signature>>,
    finalizations: HashMap<Digest, Vec<Signature>>,

    /// Configuration
    leader_timeout: Duration,
    notarization_timeout: Duration,
}

impl ConsensusEngine {
    /// Consensus round 실행
    pub async fn run_round(&mut self) -> Result<Block> {
        // 1. Leader election (random)
        let leader = self.elect_leader()?;

        // 2. Proposal phase
        let proposal = if self.is_leader(leader) {
            // Leader: propose block
            let block = self.propose_block().await?;
            self.broadcast_proposal(block.clone()).await?;
            block
        } else {
            // Validator: wait for proposal
            self.wait_for_proposal().await?
        };

        // 3. Notarization phase
        let notarization = self.run_notarization(proposal.clone()).await?;

        // 4. Finalization phase
        let finalization = self.run_finalization(proposal.clone(), notarization).await?;

        // 5. Commit
        self.commit_block(proposal, finalization).await?;

        Ok(proposal)
    }

    /// Leader election (random seed)
    fn elect_leader(&self) -> Result<ValidatorIndex> {
        // Deterministic randomness from view
        let seed = self.view.to_seed();
        let index = seed % self.validator_count();
        Ok(index)
    }

    /// Notarization round
    async fn run_notarization(&mut self, block: Block) -> Result<Notarization> {
        // 1. Sign block
        let vote = self.sign_vote(Kind::Notarization, block.digest())?;

        // 2. Broadcast vote
        self.broadcast.send(vote.clone()).await?;

        // 3. Collect votes (threshold)
        let votes = self.collect_votes(
            Kind::Notarization,
            block.digest(),
            self.notarization_timeout,
        ).await?;

        // 4. Aggregate signatures
        let notarization = self.aggregate_signatures(votes)?;

        // 5. Verify threshold
        if notarization.signers.len() >= self.threshold() {
            Ok(notarization)
        } else {
            Err(Error::InsufficientVotes)
        }
    }

    /// Finalization round
    async fn run_finalization(
        &mut self,
        block: Block,
        notarization: Notarization,
    ) -> Result<Finalization> {
        // Similar to notarization but second round
        let vote = self.sign_vote(Kind::Finalization, block.digest())?;
        self.broadcast.send(vote.clone()).await?;

        let votes = self.collect_votes(
            Kind::Finalization,
            block.digest(),
            self.leader_timeout,
        ).await?;

        let finalization = self.aggregate_signatures(votes)?;

        if finalization.signers.len() >= self.threshold() {
            Ok(finalization)
        } else {
            Err(Error::InsufficientVotes)
        }
    }

    /// BLS threshold signature aggregation
    fn aggregate_signatures(&self, votes: Vec<Vote>) -> Result<Signature> {
        use commonware_cryptography::bls12381_threshold;

        let mut aggregated = Signature::default();

        for vote in votes {
            // Verify individual signature
            if !vote.verify(&self.public_keys) {
                continue; // Skip invalid
            }

            // Aggregate
            aggregated = bls12381_threshold::aggregate(
                &aggregated,
                &vote.signature,
            )?;
        }

        Ok(aggregated)
    }
}
```

## 3. Application 구현 (application.rs)

### Minimal State Machine

```rust
/// Alto의 minimal application logic
pub struct Application {
    /// Genesis block
    genesis: Block,
}

impl Application {
    /// Genesis state 생성
    pub fn genesis() -> Self {
        use sha2::{Sha256, Digest};

        // Genesis digest: SHA256("commonware is neat")
        let mut hasher = Sha256::new();
        hasher.update(b"commonware is neat");
        let genesis_digest = hasher.finalize();

        let genesis = Block {
            parent: genesis_digest.into(),
            height: 0,
            timestamp: 0,
        };

        Self { genesis }
    }

    /// 새 block 제안
    pub fn propose(&self, parent: &Block) -> Result<Block> {
        // Monotonic time 보장
        let now = current_timestamp();
        if now <= parent.timestamp {
            return Err(Error::InvalidTimestamp);
        }

        Ok(Block {
            parent: parent.digest(),
            height: parent.height + 1,
            timestamp: now,
        })
    }
}
```

### Block Validation

```rust
/// Block 검증 로직
pub struct VerifyingApplication {
    app: Application,
    synchrony_bound: Duration,
}

impl VerifyingApplication {
    const SYNCHRONY_BOUND: Duration = Duration::from_millis(500);

    /// Block 검증
    pub fn verify(&self, block: &Block, parent: &Block) -> Result<()> {
        // 1. Height 검증
        if block.height != parent.height + 1 {
            return Err(Error::InvalidHeight);
        }

        // 2. Parent digest 검증
        if block.parent != parent.digest() {
            return Err(Error::InvalidParent);
        }

        // 3. Temporal ordering 검증
        if block.timestamp <= parent.timestamp {
            return Err(Error::TimestampRegression);
        }

        // 4. Synchrony bound 검증
        let now = current_timestamp();
        let max_timestamp = now + Self::SYNCHRONY_BOUND.as_millis() as u64;
        if block.timestamp > max_timestamp {
            return Err(Error::FutureTimestamp);
        }

        Ok(())
    }
}
```

### Reporter Interface

```rust
/// Finalization 보고
pub trait Reporter {
    /// Finalized block 로깅
    fn report_finalized(&self, height: u64, block: &Block);
}

/// Console reporter 구현
pub struct ConsoleReporter;

impl Reporter for ConsoleReporter {
    fn report_finalized(&self, height: u64, block: &Block) {
        println!(
            "Finalized block at height {}: digest={:?}, timestamp={}",
            height,
            block.digest(),
            block.timestamp
        );
    }
}
```

## 4. Types 구현 (types/src/lib.rs)

### Core Types

```rust
/// Block 구조
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Block {
    /// Parent block의 digest
    pub parent: Digest,

    /// Block height (0부터 시작)
    pub height: u64,

    /// Unix timestamp (milliseconds)
    pub timestamp: u64,
}

impl Block {
    /// Block의 digest 계산
    pub fn digest(&self) -> Digest {
        use sha2::{Sha256, Digest as _};

        let mut hasher = Sha256::new();
        hasher.update(&self.parent.0);
        hasher.update(&self.height.to_le_bytes());
        hasher.update(&self.timestamp.to_le_bytes());

        Digest(hasher.finalize().into())
    }
}
```

### Consensus Proofs

```rust
/// Notarization proof
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Notarization {
    /// Aggregated signature
    pub signature: Signature,

    /// Bitmap of signers
    pub signers: BitVec,
}

/// Finalization proof
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Finalization {
    /// Aggregated signature
    pub signature: Signature,

    /// Bitmap of signers
    pub signers: BitVec,
}

/// Notarized block
#[derive(Clone, Debug)]
pub struct Notarized {
    pub block: Block,
    pub notarization: Notarization,
}

/// Finalized block
#[derive(Clone, Debug)]
pub struct Finalized {
    pub block: Block,
    pub finalization: Finalization,
}
```

### Message Types

```rust
/// Consensus message kind
#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
#[repr(u8)]
pub enum Kind {
    Seed = 0,
    Notarization = 1,
    Finalization = 2,
}

/// Consensus vote
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Vote {
    pub kind: Kind,
    pub block_digest: Digest,
    pub signature: Signature,
    pub validator_index: u64,
}
```

### Constants

```rust
/// Protocol constants
pub mod constants {
    /// Namespace for signature domain separation
    pub const NAMESPACE: &[u8] = b"_ALTO";

    /// Current epoch (no reconfiguration)
    pub const EPOCH: u64 = 0;

    /// Epoch length (infinite - first epoch only)
    pub const EPOCH_LENGTH: u64 = u64::MAX;
}
```

## 5. 주요 Flow 코드 예제

### Transaction 처리 Flow

```rust
/// End-to-end transaction flow
pub async fn process_transaction(
    buffer: &BufferEngine,
    tx: Transaction,
) -> Result<Receipt> {
    // 1. Buffer에 submit
    buffer.submit(Message::Transaction(tx)).await?;

    // 2. Marshal이 수신
    // (자동으로 pending queue에서 처리)

    // 3. Consensus round에 포함 대기
    // (leader가 다음 block에 포함)

    // 4. Block notarization
    // (validators vote)

    // 5. Block finalization
    // (second round of voting)

    // 6. Storage에 commit
    // (freezer에 persist)

    // 7. Receipt 반환
    Ok(Receipt {
        block_height: ...,
        transaction_index: ...,
        status: Status::Finalized,
    })
}
```

### Block Production 전체 Flow

```rust
/// Leader의 block production
pub async fn produce_block(engine: &mut ConsensusEngine) -> Result<Finalized> {
    // 1. Pending transactions 가져오기
    let transactions = engine.get_pending_transactions().await?;

    // 2. Parent block 가져오기
    let parent = engine.get_latest_finalized().await?;

    // 3. Application에서 새 block 제안
    let proposed = engine.application.propose(&parent, transactions)?;

    // 4. Validation
    engine.application.verify(&proposed, &parent)?;

    // 5. Proposal broadcast
    engine.broadcast_proposal(proposed.clone()).await?;

    // 6. Notarization 수집
    let notarization = engine.collect_notarizations(&proposed).await?;

    // 7. Finalization 수집
    let finalization = engine.collect_finalizations(&proposed).await?;

    // 8. Finalized block 생성
    let finalized = Finalized {
        block: proposed,
        finalization,
    };

    // 9. Marshal에 전달
    engine.marshal.handle_finalization(finalized.clone()).await?;

    Ok(finalized)
}
```

### Signature Aggregation 상세

```rust
/// BLS threshold signature aggregation
pub fn aggregate_votes(
    votes: Vec<Vote>,
    threshold: usize,
    public_keys: &[PublicKey],
) -> Result<Signature> {
    use commonware_cryptography::bls12381_threshold::{
        aggregate, verify_aggregate,
    };

    // 1. Signature 수집
    let mut signatures = Vec::new();
    let mut signers = BitVec::new();

    for vote in votes {
        // Individual verification
        let pk = &public_keys[vote.validator_index as usize];
        if !vote.signature.verify(pk, &vote.block_digest) {
            continue; // Skip invalid
        }

        signatures.push(vote.signature);
        signers.set(vote.validator_index as usize, true);
    }

    // 2. Threshold 확인
    if signatures.len() < threshold {
        return Err(Error::InsufficientSignatures);
    }

    // 3. Aggregate
    let aggregated = aggregate(&signatures)?;

    // 4. Aggregate verification
    let signer_pks: Vec<_> = signers
        .iter()
        .enumerate()
        .filter_map(|(i, bit)| if bit { Some(&public_keys[i]) } else { None })
        .collect();

    if !verify_aggregate(&aggregated, &signer_pks, &vote.block_digest)? {
        return Err(Error::InvalidAggregateSignature);
    }

    Ok(aggregated)
}
```

## 6. 테스트 예제

### Deterministic Testing

```rust
#[tokio::test]
async fn test_consensus_happy_path() {
    use commonware_runtime::deterministic;

    // Deterministic executor with seeded randomness
    let mut executor = deterministic::Executor::new(12345);

    // 5 validators setup
    let validators = (0..5)
        .map(|i| setup_validator(i))
        .collect::<Vec<_>>();

    // Network simulation
    let network = SimulatedNetwork::new()
        .latency(Duration::from_millis(10))
        .jitter(Duration::from_millis(2))
        .success_rate(0.99);

    // Connect validators
    for i in 0..5 {
        for j in i+1..5 {
            network.connect(validators[i].id, validators[j].id);
        }
    }

    // Run consensus rounds
    executor.run(async {
        let mut height = 0;

        for _ in 0..10 {
            // Each validator runs a round
            let results = futures::future::join_all(
                validators.iter_mut().map(|v| v.run_round())
            ).await;

            // Verify all finalized same block
            let finalized_blocks: Vec<_> = results
                .into_iter()
                .map(|r| r.unwrap())
                .collect();

            let first = &finalized_blocks[0];
            for block in &finalized_blocks[1..] {
                assert_eq!(block.digest(), first.digest());
                assert_eq!(block.height, height + 1);
            }

            height += 1;
        }
    }).await.unwrap();
}
```

### Byzantine Fault Testing

```rust
#[tokio::test]
async fn test_byzantine_resilience() {
    // 5 validators: 4 honest, 1 Byzantine (f=1, threshold=3)
    let mut validators = setup_validators(5);

    // Byzantine validator: double vote
    validators[4].set_behavior(ByzantineBehavior::DoubleVote);

    // Run round
    let results = run_consensus_round(&mut validators).await;

    // Verify: honest validators still reach consensus
    let honest_results: Vec<_> = results[..4].to_vec();
    assert_all_equal(honest_results);

    // Byzantine vote should be ignored
    assert!(results[4].is_err());
}
```

## 7. Configuration 예제

### Development Configuration

```rust
/// Local development setup
pub fn dev_config() -> Config {
    Config {
        private_key: generate_test_key(0),
        polynomial_share: test_share(0),

        port: 8080,
        metrics_port: 9090,
        worker_threads: 4,

        allowed_peers: vec![
            test_public_key(1),
            test_public_key(2),
            test_public_key(3),
            test_public_key(4),
        ],
        bootstrappers: vec![
            "127.0.0.1:8081".parse().unwrap(),
            "127.0.0.1:8082".parse().unwrap(),
        ],

        message_backlog: 16384,
        mailbox_size: 16384,
        signature_threads: 2,
        deque_size: 10,
    }
}
```

### Production Configuration

```rust
/// Production deployment setup
pub fn prod_config() -> Config {
    Config {
        private_key: load_from_keystore("validator.key")?,
        polynomial_share: load_polynomial_share("validator.share")?,

        port: 26656,
        metrics_port: 9090,
        worker_threads: num_cpus::get(),

        allowed_peers: load_validator_set("validators.json")?,
        bootstrappers: load_bootstrappers("bootstrap.json")?,

        message_backlog: 65536,      // Larger for production
        mailbox_size: 65536,
        signature_threads: 4,         // More CPU cores
        deque_size: 100,
    }
}
```

## 8. 확장 포인트

### Custom Application Logic 추가

```rust
/// Custom state machine 구현
pub struct CustomApplication {
    state: HashMap<Account, Balance>,
    nonces: HashMap<Account, u64>,
}

impl CustomApplication {
    /// Transaction 실행
    pub fn execute_transaction(
        &mut self,
        tx: &Transaction,
    ) -> Result<()> {
        // 1. Nonce 검증
        let current_nonce = self.nonces.get(&tx.sender).unwrap_or(&0);
        if tx.nonce != *current_nonce + 1 {
            return Err(Error::InvalidNonce);
        }

        // 2. Balance 확인
        let sender_balance = self.state.get(&tx.sender).unwrap_or(&0);
        if *sender_balance < tx.amount {
            return Err(Error::InsufficientBalance);
        }

        // 3. State update
        *self.state.get_mut(&tx.sender).unwrap() -= tx.amount;
        *self.state.entry(tx.recipient).or_insert(0) += tx.amount;
        *self.nonces.entry(tx.sender).or_insert(0) += 1;

        Ok(())
    }
}
```

### Custom Consensus Parameters

```rust
/// Consensus tuning
pub struct ConsensusConfig {
    /// Leader timeout (block proposal deadline)
    pub leader_timeout: Duration,

    /// Notarization timeout (voting deadline)
    pub notarization_timeout: Duration,

    /// View change timeout (leader rotation)
    pub view_change_timeout: Duration,

    /// Maximum block size
    pub max_block_size: usize,

    /// Target block time
    pub target_block_time: Duration,
}

impl Default for ConsensusConfig {
    fn default() -> Self {
        Self {
            leader_timeout: Duration::from_millis(200),
            notarization_timeout: Duration::from_millis(100),
            view_change_timeout: Duration::from_millis(500),
            max_block_size: 1_000_000,  // 1MB
            target_block_time: Duration::from_millis(200),
        }
    }
}
```

## 9. Metrics 및 Monitoring

### Prometheus Metrics

```rust
use prometheus::{Counter, Histogram, Gauge};

/// Alto metrics
pub struct Metrics {
    /// Block production rate
    pub blocks_produced: Counter,

    /// Block finalization latency
    pub finalization_latency: Histogram,

    /// Current height
    pub current_height: Gauge,

    /// Pending transactions
    pub pending_transactions: Gauge,

    /// Vote success rate
    pub vote_success_rate: Gauge,
}

impl Metrics {
    pub fn record_finalization(&self, latency: Duration) {
        self.blocks_produced.inc();
        self.finalization_latency.observe(latency.as_secs_f64());
    }
}
```

### Logging

```rust
use tracing::{info, warn, error};

/// Structured logging
pub fn log_consensus_event(event: ConsensusEvent) {
    match event {
        ConsensusEvent::ProposalReceived { height, leader } => {
            info!(
                height = height,
                leader = leader,
                "Received block proposal"
            );
        }
        ConsensusEvent::Notarized { height, signatures } => {
            info!(
                height = height,
                signatures = signatures,
                "Block notarized"
            );
        }
        ConsensusEvent::Finalized { height, latency } => {
            info!(
                height = height,
                latency_ms = latency.as_millis(),
                "Block finalized"
            );
        }
        ConsensusEvent::ViewChange { old_view, new_view } => {
            warn!(
                old_view = old_view,
                new_view = new_view,
                "View change triggered"
            );
        }
    }
}
```

## 요약

Alto의 코드는 다음 원칙을 따릅니다:

1. **Actor-based concurrency**: 4개의 독립적 actor가 message passing으로 조율
2. **Fail-stop semantics**: 어떤 component 실패도 전체 시스템 중단
3. **Immutable archives**: Finalized data는 불변
4. **Threshold cryptography**: BLS12-381 기반 aggregate signatures
5. **Minimal state machine**: Consensus mechanism에 집중, application logic은 확장 가능

이 구조는 Commonware primitives를 실전에서 조합하는 명확한 template을 제공합니다.

## 참고 자료

- [Alto GitHub Repository](https://github.com/commonwarexyz/alto)
- [Commonware Documentation](https://commonware.xyz/)
- [Architecture 문서](./architecture.md)
