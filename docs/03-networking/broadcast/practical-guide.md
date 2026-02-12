# Broadcast Primitive 실전 가이드

이 문서는 Commonware broadcast primitive를 실제 애플리케이션에 통합하는 방법, 구성 최적화, 그리고 일반적인 문제 해결 방법을 다룹니다.

## 목차

1. [기본 설정](#기본-설정)
2. [브로드캐스트 네트워크 구성](#브로드캐스트-네트워크-구성)
3. [버퍼 크기 최적화](#버퍼-크기-최적화)
4. [메시지 전파 처리](#메시지-전파-처리)
5. [Consensus와 통합](#consensus와-통합)
6. [성능 튜닝](#성능-튜닝)
7. [모니터링 및 디버깅](#모니터링-및-디버깅)
8. [일반적인 문제와 해결책](#일반적인-문제와-해결책)

---

## 기본 설정

### 의존성 추가

```toml
# Cargo.toml
[dependencies]
commonware-runtime = "0.1"
commonware-p2p = "0.1"
commonware-stream = "0.1"
commonware-broadcast = "0.1"
commonware-cryptography = "0.1"
commonware-codec = "0.1"

tokio = { version = "1", features = ["full"] }
tracing = "0.1"
serde = { version = "1", features = ["derive"] }
```

### 최소 예제

```rust
use commonware_runtime::tokio::TokioRuntime;
use commonware_p2p::Network;
use commonware_broadcast::{Engine, Broadcaster, Config};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    // Runtime 초기화
    let runtime = TokioRuntime::new();

    // P2P 네트워크 설정
    let network = Network::new(runtime.clone(), network_config);

    // Broadcast 엔진 생성
    let broadcast_config = Config::default();
    let broadcaster = Engine::new(runtime.clone(), network, broadcast_config);

    // 메시지 브로드캐스트
    let message = b"Hello, network!".to_vec();
    broadcaster.broadcast(message).await?;

    // 메시지 수신
    let mut receiver = broadcaster.subscribe();
    while let Some(message) = receiver.recv().await {
        println!("Received: {:?}", message);
    }

    Ok(())
}
```

---

## 브로드캐스트 네트워크 구성

### Config 구조체

```rust
use commonware_broadcast::{Config, RoutingStrategy, BackpressureStrategy};
use std::time::Duration;

let config = Config {
    // LRU 캐시 용량 (메시지 중복 제거)
    lru_capacity: 10_000,

    // 송신 버퍼 크기
    buffer_size: 1_000,

    // 재전송 간격
    retry_interval: Duration::from_millis(100),

    // 최대 재시도 횟수
    max_retries: 3,

    // 메시지 TTL
    message_ttl: Duration::from_secs(60),

    // 백프레셔 임계값 (80%)
    backpressure_threshold: 0.8,

    // 라우팅 전략
    routing_strategy: RoutingStrategy::Gossip { fanout: 10 },

    // 백프레셔 전략
    backpressure_strategy: BackpressureStrategy::DropOldest,
};
```

### 네트워크 크기별 권장 설정

#### 소규모 네트워크 (10-100 노드)

```rust
let config = Config {
    lru_capacity: 1_000,
    buffer_size: 500,
    retry_interval: Duration::from_millis(50),
    max_retries: 3,
    message_ttl: Duration::from_secs(30),
    backpressure_threshold: 0.8,
    routing_strategy: RoutingStrategy::Flood,
    backpressure_strategy: BackpressureStrategy::Block,
};
```

**특징**:
- Flooding으로 최소 지연
- 작은 버퍼로 메모리 절약
- Block 전략으로 메시지 손실 방지

#### 중규모 네트워크 (100-1,000 노드)

```rust
let config = Config {
    lru_capacity: 10_000,
    buffer_size: 2_000,
    retry_interval: Duration::from_millis(100),
    max_retries: 3,
    message_ttl: Duration::from_secs(60),
    backpressure_threshold: 0.8,
    routing_strategy: RoutingStrategy::Gossip {
        fanout: 10,
    },
    backpressure_strategy: BackpressureStrategy::DropOldest,
};
```

**특징**:
- Gossip으로 효율적 전파
- 중간 크기 버퍼
- DropOldest로 과부하 관리

#### 대규모 네트워크 (1,000+ 노드)

```rust
let config = Config {
    lru_capacity: 50_000,
    buffer_size: 5_000,
    retry_interval: Duration::from_millis(200),
    max_retries: 2,
    message_ttl: Duration::from_secs(120),
    backpressure_threshold: 0.7,
    routing_strategy: RoutingStrategy::Hybrid {
        primary: Box::new(TreeRouting::new()),
        secondary: Box::new(GossipRouting::new(8)),
    },
    backpressure_strategy: BackpressureStrategy::DropLowPriority,
};
```

**특징**:
- Hybrid 라우팅으로 확장성
- 큰 LRU 캐시로 중복 제거
- 우선순위 기반 백프레셔

### 라우팅 전략 선택

```rust
// 1. Flooding (모든 피어에게 전송)
let routing = RoutingStrategy::Flood;

// 2. Gossip (랜덤 k개 피어)
let routing = RoutingStrategy::Gossip { fanout: 10 };

// 3. Tree (계층적)
let routing = RoutingStrategy::Tree {
    children: vec![peer1, peer2, peer3],
};

// 4. Hybrid (복합)
let routing = RoutingStrategy::Hybrid {
    primary: Box::new(RoutingStrategy::Tree { /* ... */ }),
    secondary: Box::new(RoutingStrategy::Gossip { fanout: 5 }),
};

// 5. Custom (사용자 정의)
struct CustomRouting;

impl RoutingStrategy for CustomRouting {
    fn select_peers(&self, peers: &[PeerId], message: &[u8]) -> Vec<PeerId> {
        // 커스텀 로직
        // 예: 지리적으로 가까운 피어 선택
        peers.iter()
            .filter(|p| is_geographically_close(p))
            .take(10)
            .cloned()
            .collect()
    }
}

let routing = RoutingStrategy::Custom(Box::new(CustomRouting));
```

---

## 버퍼 크기 최적화

### 버퍼 크기 계산

```rust
/// 적절한 버퍼 크기 계산
fn calculate_buffer_size(
    msg_rate: u32,        // 초당 메시지 수
    avg_msg_size: usize,  // 평균 메시지 크기 (bytes)
    latency: Duration,    // 예상 전송 지연
) -> usize {
    // 지연 시간 동안 도착할 메시지 수
    let latency_secs = latency.as_secs_f64();
    let expected_messages = (msg_rate as f64 * latency_secs).ceil() as usize;

    // 2배 버퍼로 여유 확보
    expected_messages * 2
}

// 예시
let buffer_size = calculate_buffer_size(
    100,                          // 100 msg/s
    1024,                         // 1 KB per message
    Duration::from_millis(100),   // 100ms latency
);

println!("Recommended buffer size: {}", buffer_size); // ~20
```

### 메모리 사용량 추정

```rust
/// 메모리 사용량 계산
fn estimate_memory_usage(config: &Config, avg_msg_size: usize) -> usize {
    // LRU 캐시: 각 해시 32 bytes
    let lru_memory = config.lru_capacity * 32;

    // 송신 버퍼: 메시지 크기 × 버퍼 크기
    let buffer_memory = config.buffer_size * avg_msg_size;

    // 기타 오버헤드 (~10%)
    let overhead = (lru_memory + buffer_memory) / 10;

    lru_memory + buffer_memory + overhead
}

// 예시
let memory = estimate_memory_usage(&config, 1024);
println!("Estimated memory: {} MB", memory / 1_048_576);
```

### 동적 버퍼 조정

```rust
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};

struct AdaptiveBuffer {
    buffer: Mutex<VecDeque<Vec<u8>>>,
    capacity: AtomicUsize,
    min_capacity: usize,
    max_capacity: usize,
}

impl AdaptiveBuffer {
    fn new(initial: usize, min: usize, max: usize) -> Self {
        Self {
            buffer: Mutex::new(VecDeque::with_capacity(initial)),
            capacity: AtomicUsize::new(initial),
            min_capacity: min,
            max_capacity: max,
        }
    }

    /// 부하에 따라 버퍼 크기 조정
    fn adjust_capacity(&self, utilization: f32) {
        let current = self.capacity.load(Ordering::Relaxed);

        let new_capacity = if utilization > 0.9 {
            // 90% 이상 사용: 증가
            (current * 3 / 2).min(self.max_capacity)
        } else if utilization < 0.3 {
            // 30% 미만 사용: 감소
            (current * 2 / 3).max(self.min_capacity)
        } else {
            current
        };

        if new_capacity != current {
            self.capacity.store(new_capacity, Ordering::Relaxed);
            tracing::info!("Buffer capacity adjusted: {} -> {}", current, new_capacity);
        }
    }

    /// 주기적 조정 태스크
    async fn run_adjustment_loop(&self, interval: Duration) {
        loop {
            tokio::time::sleep(interval).await;

            let buffer = self.buffer.lock().unwrap();
            let capacity = self.capacity.load(Ordering::Relaxed);
            let utilization = buffer.len() as f32 / capacity as f32;
            drop(buffer);

            self.adjust_capacity(utilization);
        }
    }
}
```

---

## 메시지 전파 처리

### 메시지 타입 정의

```rust
use serde::{Serialize, Deserialize};
use commonware_cryptography::{Signature, PublicKey};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum BroadcastMessage {
    /// 트랜잭션
    Transaction {
        id: [u8; 32],
        data: Vec<u8>,
        signature: Signature,
    },

    /// 블록
    Block {
        height: u64,
        hash: [u8; 32],
        transactions: Vec<[u8; 32]>,
        proposer: PublicKey,
    },

    /// 합의 메시지
    Consensus {
        round: u64,
        step: ConsensusStep,
        vote: Vote,
    },

    /// 상태 공유
    StateUpdate {
        key: Vec<u8>,
        value: Vec<u8>,
        timestamp: u64,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum ConsensusStep {
    Propose,
    Prevote,
    Precommit,
}
```

### 메시지 핸들러 구현

```rust
use commonware_broadcast::MessageHandler;

pub struct MyMessageHandler {
    tx_pool: Arc<TransactionPool>,
    blockchain: Arc<Blockchain>,
    consensus: Arc<ConsensusEngine>,
}

impl MessageHandler for MyMessageHandler {
    async fn handle(&self, message: Vec<u8>) -> Result<()> {
        // 메시지 디코딩
        let msg: BroadcastMessage = bincode::deserialize(&message)?;

        match msg {
            BroadcastMessage::Transaction { id, data, signature } => {
                // 서명 검증
                if !self.verify_signature(&data, &signature) {
                    return Err(Error::InvalidSignature);
                }

                // 트랜잭션 풀에 추가
                self.tx_pool.add(id, data).await?;
                tracing::debug!("Transaction {} added to pool", hex::encode(id));
            }

            BroadcastMessage::Block { height, hash, transactions, proposer } => {
                // 블록 검증
                self.blockchain.verify_block(height, &hash, &transactions)?;

                // 블록체인에 추가
                self.blockchain.add_block(height, hash, transactions).await?;
                tracing::info!("Block {} added at height {}", hex::encode(hash), height);
            }

            BroadcastMessage::Consensus { round, step, vote } => {
                // 합의 엔진에 전달
                self.consensus.handle_vote(round, step, vote).await?;
            }

            BroadcastMessage::StateUpdate { key, value, timestamp } => {
                // 상태 업데이트
                self.update_state(key, value, timestamp).await?;
            }
        }

        Ok(())
    }

    fn validate(&self, message: &[u8]) -> bool {
        // 기본 검증: 디코딩 가능한지 확인
        bincode::deserialize::<BroadcastMessage>(message).is_ok()
    }

    fn priority(&self, message: &[u8]) -> Priority {
        // 메시지 타입에 따라 우선순위 결정
        match bincode::deserialize::<BroadcastMessage>(message) {
            Ok(BroadcastMessage::Consensus { .. }) => Priority::Critical,
            Ok(BroadcastMessage::Block { .. }) => Priority::High,
            Ok(BroadcastMessage::Transaction { .. }) => Priority::Normal,
            Ok(BroadcastMessage::StateUpdate { .. }) => Priority::Low,
            Err(_) => Priority::Low,
        }
    }
}
```

### 메시지 전송

```rust
/// 트랜잭션 브로드캐스트
pub async fn broadcast_transaction(
    broadcaster: &impl Broadcaster,
    tx: Transaction,
) -> Result<()> {
    let message = BroadcastMessage::Transaction {
        id: tx.id,
        data: tx.data,
        signature: tx.signature,
    };

    let encoded = bincode::serialize(&message)?;
    broadcaster.broadcast(encoded).await?;

    tracing::info!("Transaction {} broadcasted", hex::encode(tx.id));
    Ok(())
}

/// 블록 브로드캐스트
pub async fn broadcast_block(
    broadcaster: &impl Broadcaster,
    block: Block,
) -> Result<()> {
    let message = BroadcastMessage::Block {
        height: block.height,
        hash: block.hash,
        transactions: block.transactions,
        proposer: block.proposer,
    };

    let encoded = bincode::serialize(&message)?;
    broadcaster.broadcast(encoded).await?;

    tracing::info!("Block {} broadcasted at height {}",
                   hex::encode(block.hash), block.height);
    Ok(())
}
```

---

## Consensus와 통합

### Consensus 메시지 브로드캐스팅

```rust
use commonware_consensus::{ConsensusEngine, Vote, Proposal};

pub struct ConsensusIntegration<R, N>
where
    R: Runner + Spawner + Clock,
    N: Network,
{
    consensus: Arc<ConsensusEngine<R>>,
    broadcaster: Arc<Engine<R, N>>,
}

impl<R, N> ConsensusIntegration<R, N>
where
    R: Runner + Spawner + Clock,
    N: Network,
{
    /// 제안 브로드캐스트
    pub async fn broadcast_proposal(&self, proposal: Proposal) -> Result<()> {
        let message = BroadcastMessage::Consensus {
            round: proposal.round,
            step: ConsensusStep::Propose,
            vote: Vote::Proposal(proposal),
        };

        let encoded = bincode::serialize(&message)?;
        self.broadcaster.broadcast(encoded).await?;

        Ok(())
    }

    /// 투표 브로드캐스트
    pub async fn broadcast_vote(&self, round: u64, vote: Vote) -> Result<()> {
        let step = match vote {
            Vote::Prevote(_) => ConsensusStep::Prevote,
            Vote::Precommit(_) => ConsensusStep::Precommit,
            _ => return Err(Error::InvalidVote),
        };

        let message = BroadcastMessage::Consensus { round, step, vote };

        let encoded = bincode::serialize(&message)?;
        self.broadcaster.broadcast(encoded).await?;

        Ok(())
    }

    /// Consensus 메시지 수신 루프
    pub async fn run_consensus_receiver(&self) -> Result<()> {
        let mut receiver = self.broadcaster.subscribe();

        while let Some(message) = receiver.recv().await {
            // 메시지 디코딩
            let msg: BroadcastMessage = bincode::deserialize(&message)?;

            // Consensus 메시지만 처리
            if let BroadcastMessage::Consensus { round, step, vote } = msg {
                match step {
                    ConsensusStep::Propose => {
                        if let Vote::Proposal(proposal) = vote {
                            self.consensus.handle_proposal(round, proposal).await?;
                        }
                    }
                    ConsensusStep::Prevote => {
                        self.consensus.handle_prevote(round, vote).await?;
                    }
                    ConsensusStep::Precommit => {
                        self.consensus.handle_precommit(round, vote).await?;
                    }
                }
            }
        }

        Ok(())
    }
}
```

### Reliable Consensus Broadcasting

```rust
/// Consensus 메시지는 신뢰성 있게 전파
pub struct ReliableConsensusbroadcaster<R, N>
where
    R: Runner + Spawner + Clock,
    N: Network,
{
    broadcaster: Arc<Engine<R, N>>,
    runtime: R,
}

impl<R, N> ReliableConsensusbroadcaster<R, N>
where
    R: Runner + Spawner + Clock,
    N: Network,
{
    /// 신뢰성 있는 브로드캐스트 (ACK 기반)
    pub async fn reliable_broadcast(&self, message: Vec<u8>) -> Result<()> {
        let message_hash = blake3::hash(&message);
        let n = self.broadcaster.peer_count();
        let required_acks = (n * 2 / 3) + 1; // 2/3 + 1

        // 1단계: 브로드캐스트
        self.broadcaster.broadcast(message.clone()).await?;

        // 2단계: ACK 수집
        let mut acks = HashSet::new();
        let timeout = Duration::from_secs(5);
        let start = Instant::now();

        while acks.len() < required_acks && start.elapsed() < timeout {
            // ACK 대기 (실제 구현에서는 네트워크 계층에서 처리)
            self.runtime.sleep(Duration::from_millis(10)).await;
        }

        if acks.len() < required_acks {
            // 3단계: 재전송
            tracing::warn!("Insufficient ACKs, retrying broadcast");
            self.broadcaster.broadcast(message).await?;
        }

        Ok(())
    }
}
```

---

## 성능 튜닝

### 프로파일링

```rust
use std::time::Instant;

pub struct BroadcastMetrics {
    pub total_sent: AtomicU64,
    pub total_received: AtomicU64,
    pub total_duplicates: AtomicU64,
    pub avg_latency: AtomicU64,
}

impl BroadcastMetrics {
    /// 메시지 전송 시간 측정
    pub async fn measure_broadcast<F, Fut>(
        &self,
        broadcaster: F,
    ) -> Result<Duration>
    where
        F: FnOnce() -> Fut,
        Fut: Future<Output = Result<()>>,
    {
        let start = Instant::now();
        broadcaster().await?;
        let latency = start.elapsed();

        // 평균 지연 업데이트
        self.avg_latency.store(latency.as_micros() as u64, Ordering::Relaxed);

        Ok(latency)
    }

    /// 통계 출력
    pub fn print_stats(&self) {
        println!("Broadcast Statistics:");
        println!("  Sent: {}", self.total_sent.load(Ordering::Relaxed));
        println!("  Received: {}", self.total_received.load(Ordering::Relaxed));
        println!("  Duplicates: {}", self.total_duplicates.load(Ordering::Relaxed));
        println!("  Avg Latency: {} μs", self.avg_latency.load(Ordering::Relaxed));
    }
}
```

### 병렬 처리 최적화

```rust
use commonware_parallel::Parallel;

pub struct ParallelBroadcaster<R, N>
where
    R: Runner + Spawner + Clock,
    N: Network,
{
    broadcaster: Arc<Engine<R, N>>,
    parallel: Parallel,
}

impl<R, N> ParallelBroadcaster<R, N>
where
    R: Runner + Spawner + Clock,
    N: Network,
{
    /// 병렬 메시지 검증
    pub async fn verify_and_broadcast(&self, messages: Vec<Vec<u8>>) -> Result<()> {
        // 병렬로 서명 검증
        let verified = self.parallel.execute(messages, |message| {
            verify_signature(&message)
        }).await?;

        // 검증된 메시지만 브로드캐스트
        for message in verified {
            self.broadcaster.broadcast(message).await?;
        }

        Ok(())
    }
}
```

### 배치 처리

```rust
/// 여러 메시지를 배치로 처리
pub struct BatchBroadcaster<R, N>
where
    R: Runner + Spawner + Clock,
    N: Network,
{
    broadcaster: Arc<Engine<R, N>>,
    batch_size: usize,
    batch_timeout: Duration,
}

impl<R, N> BatchBroadcaster<R, N>
where
    R: Runner + Spawner + Clock,
    N: Network,
{
    /// 배치 브로드캐스트
    pub async fn broadcast_batch(&self, messages: Vec<Vec<u8>>) -> Result<()> {
        // 메시지를 배치로 분할
        for chunk in messages.chunks(self.batch_size) {
            // 배치 메시지 생성
            let batch = BatchMessage {
                messages: chunk.to_vec(),
            };

            let encoded = bincode::serialize(&batch)?;
            self.broadcaster.broadcast(encoded).await?;

            // 다음 배치 전 대기
            tokio::time::sleep(self.batch_timeout).await;
        }

        Ok(())
    }
}
```

---

## 모니터링 및 디버깅

### 로깅

```rust
use tracing::{info, warn, error, debug};

// 트레이싱 초기화
tracing_subscriber::fmt()
    .with_max_level(tracing::Level::DEBUG)
    .init();

// 브로드캐스트 로깅
async fn broadcast_with_logging(
    broadcaster: &impl Broadcaster,
    message: Vec<u8>,
) -> Result<()> {
    debug!("Broadcasting message of size {} bytes", message.len());

    let start = Instant::now();
    match broadcaster.broadcast(message.clone()).await {
        Ok(()) => {
            let latency = start.elapsed();
            info!("Message broadcasted successfully in {:?}", latency);
            Ok(())
        }
        Err(e) => {
            error!("Failed to broadcast message: {}", e);
            Err(e)
        }
    }
}
```

### 메트릭 수집

```rust
use prometheus::{Counter, Histogram, Registry};

pub struct BroadcastMonitor {
    messages_sent: Counter,
    messages_received: Counter,
    duplicates: Counter,
    latency: Histogram,
    buffer_utilization: Histogram,
}

impl BroadcastMonitor {
    pub fn new(registry: &Registry) -> Self {
        Self {
            messages_sent: Counter::new("broadcast_messages_sent", "Total messages sent")
                .unwrap(),
            messages_received: Counter::new("broadcast_messages_received", "Total messages received")
                .unwrap(),
            duplicates: Counter::new("broadcast_duplicates", "Duplicate messages")
                .unwrap(),
            latency: Histogram::new(
                histogram_opts!("broadcast_latency", "Message latency")
            ).unwrap(),
            buffer_utilization: Histogram::new(
                histogram_opts!("broadcast_buffer_utilization", "Buffer utilization")
            ).unwrap(),
        }
    }

    pub fn record_broadcast(&self, latency: Duration) {
        self.messages_sent.inc();
        self.latency.observe(latency.as_secs_f64());
    }

    pub fn record_receive(&self, is_duplicate: bool) {
        self.messages_received.inc();
        if is_duplicate {
            self.duplicates.inc();
        }
    }

    pub fn record_buffer_utilization(&self, utilization: f64) {
        self.buffer_utilization.observe(utilization);
    }
}
```

### 디버그 도구

```rust
/// 브로드캐스트 상태 덤프
pub fn dump_broadcast_state(broadcaster: &impl Broadcaster) {
    let stats = broadcaster.stats();

    println!("=== Broadcast State ===");
    println!("Sent: {}", stats.sent);
    println!("Received: {}", stats.received);
    println!("Duplicates: {} ({:.2}%)",
             stats.duplicates,
             stats.duplicates as f64 / stats.received as f64 * 100.0);
    println!("Evicted: {}", stats.evicted);
    println!("Buffer: {}/{}", stats.buffer_size, /* capacity */);
    println!("Cache: {}/{}", stats.cache_size, /* capacity */);
    println!("Peers: {}", broadcaster.peer_count());
}

/// 메시지 흐름 추적
#[derive(Debug)]
pub struct MessageTrace {
    pub id: [u8; 32],
    pub sent_at: Instant,
    pub received_at: Vec<(PeerId, Instant)>,
}

impl MessageTrace {
    pub fn latency_to_peer(&self, peer_id: &PeerId) -> Option<Duration> {
        self.received_at
            .iter()
            .find(|(p, _)| p == peer_id)
            .map(|(_, t)| t.duration_since(self.sent_at))
    }

    pub fn avg_latency(&self) -> Duration {
        let total: Duration = self.received_at
            .iter()
            .map(|(_, t)| t.duration_since(self.sent_at))
            .sum();

        total / self.received_at.len() as u32
    }
}
```

---

## 일반적인 문제와 해결책

### 1. 메시지 폭풍 (Message Storm)

**증상**: 네트워크가 메시지로 넘쳐남, CPU 사용률 100%

**원인**:
- 중복 제거 실패
- 재전송 루프
- 백프레셔 미작동

**해결**:

```rust
// LRU 캐시 크기 증가
let config = Config {
    lru_capacity: 50_000, // 10,000 → 50,000
    ..Default::default()
};

// 전송률 제한
use governor::{Quota, RateLimiter};

let quota = Quota::per_second(NonZeroU32::new(100).unwrap());
let limiter = RateLimiter::direct(quota);

async fn rate_limited_broadcast(
    broadcaster: &impl Broadcaster,
    limiter: &RateLimiter,
    message: Vec<u8>,
) -> Result<()> {
    limiter.until_ready().await;
    broadcaster.broadcast(message).await
}
```

### 2. 높은 지연

**증상**: 메시지 전달이 느림 (>500ms)

**원인**:
- 네트워크 혼잡
- 비효율적 라우팅
- 큰 메시지 크기

**해결**:

```rust
// Gossip fanout 증가
let config = Config {
    routing_strategy: RoutingStrategy::Gossip {
        fanout: 15, // 10 → 15
    },
    ..Default::default()
};

// 메시지 압축
use flate2::write::GzEncoder;

fn compress_if_large(message: Vec<u8>, threshold: usize) -> Vec<u8> {
    if message.len() > threshold {
        let mut encoder = GzEncoder::new(Vec::new(), Compression::fast());
        encoder.write_all(&message).unwrap();
        encoder.finish().unwrap()
    } else {
        message
    }
}
```

### 3. 메모리 누수

**증상**: 메모리 사용량이 계속 증가

**원인**:
- LRU 캐시 무한 증가
- 버퍼 오버플로우
- 미처리 메시지 누적

**해결**:

```rust
// 주기적 정리
async fn cleanup_loop(broadcaster: Arc<impl Broadcaster>) {
    loop {
        tokio::time::sleep(Duration::from_secs(60)).await;

        // 통계 확인
        let stats = broadcaster.stats();

        if stats.cache_size > config.lru_capacity * 9 / 10 {
            tracing::warn!("Cache nearly full, consider increasing capacity");
        }

        if stats.buffer_size > config.buffer_size * 8 / 10 {
            tracing::warn!("Buffer high, backpressure may activate");
        }
    }
}

// 메시지 TTL 적용
let config = Config {
    message_ttl: Duration::from_secs(60), // 60초 후 자동 제거
    ..Default::default()
};
```

### 4. 파티션 후 동기화 실패

**증상**: 네트워크 복구 후 일부 노드가 메시지 못 받음

**원인**:
- Reliable broadcast 미사용
- 재연결 후 동기화 로직 없음

**해결**:

```rust
/// 파티션 복구 후 동기화
pub async fn sync_after_partition(
    broadcaster: &impl Broadcaster,
    peer_id: PeerId,
) -> Result<()> {
    // 1. 피어의 마지막 본 메시지 ID 조회
    let last_seen = query_last_seen_message(peer_id).await?;

    // 2. 그 이후 메시지 수집
    let missing_messages = get_messages_after(last_seen).await?;

    // 3. 누락된 메시지 전송
    for message in missing_messages {
        broadcaster.broadcast(message).await?;
    }

    tracing::info!("Synced {} messages to peer {}",
                   missing_messages.len(), peer_id);

    Ok(())
}
```

### 5. 불공평한 메시지 전파

**증상**: 일부 노드는 항상 늦게 받음

**원인**:
- 고정 라우팅 토폴로지
- 피어 선택 편향

**해결**:

```rust
/// 공평한 Gossip 라우팅
pub struct FairGossipRouting {
    last_selected: Mutex<HashMap<PeerId, Instant>>,
    fanout: usize,
}

impl RoutingStrategy for FairGossipRouting {
    fn select_peers(&self, peers: &[PeerId], _message: &[u8]) -> Vec<PeerId> {
        let mut last_selected = self.last_selected.lock().unwrap();
        let now = Instant::now();

        // 오래 선택 안 된 피어 우선
        let mut sorted: Vec<_> = peers.iter()
            .map(|p| {
                let last = last_selected.get(p)
                    .map(|t| now.duration_since(*t))
                    .unwrap_or(Duration::MAX);
                (p, last)
            })
            .collect();

        sorted.sort_by_key(|(_, d)| std::cmp::Reverse(*d));

        let selected: Vec<_> = sorted.iter()
            .take(self.fanout)
            .map(|(p, _)| **p)
            .collect();

        // 선택 시간 업데이트
        for peer_id in &selected {
            last_selected.insert(*peer_id, now);
        }

        selected
    }
}
```

---

## 요약

### 체크리스트

통합 전 확인 사항:

- [ ] 네트워크 크기에 맞는 Config 선택
- [ ] 적절한 라우팅 전략 선택
- [ ] 버퍼 크기 계산 및 설정
- [ ] 메시지 핸들러 구현
- [ ] 우선순위 정의
- [ ] 백프레셔 전략 설정
- [ ] 로깅 및 모니터링 설정

### 성능 목표

| 메트릭 | 소규모 | 중규모 | 대규모 |
|--------|--------|--------|--------|
| 지연 | `<50ms` | `<100ms` | `<200ms` |
| 처리량 | 1K msg/s | 5K msg/s | 10K msg/s |
| 중복률 | `<5%` | `<10%` | `<15%` |
| 메모리 | `<10 MB` | `<50 MB` | `<200 MB` |

### 다음 단계

1. [README.md](./README.md)로 돌아가 개요 복습
2. [code-analysis.md](./code-analysis.md)에서 구현 상세 확인
3. [theory.md](./theory.md)에서 이론적 배경 학습
4. 실제 프로젝트에 통합 시작

---

**학습 완료**: Broadcast primitive를 실제 애플리케이션에 통합할 준비가 되었습니다!
