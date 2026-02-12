# Broadcast Primitive 코드 분석

이 문서는 Commonware의 broadcast primitive 구현을 상세히 분석합니다. 실제 코드 구조, trait 정의, 그리고 내부 동작 원리를 다룹니다.

## 목차

1. [전체 구조](#전체-구조)
2. [Broadcaster Trait](#broadcaster-trait)
3. [Engine 구현](#engine-구현)
4. [Mailbox 시스템](#mailbox-시스템)
5. [LRU 기반 중복 제거](#lru-기반-중복-제거)
6. [메시지 라우팅](#메시지-라우팅)
7. [백프레셔 처리](#백프레셔-처리)

---

## 전체 구조

### 모듈 구성

```
broadcast/
├── src/
│   ├── lib.rs           // 공개 API 및 trait 정의
│   ├── engine.rs        // 브로드캐스트 엔진 구현
│   ├── mailbox.rs       // 메시지 수신 처리
│   ├── lru.rs           // LRU 캐시 구현
│   ├── buffer.rs        // 메시지 버퍼링
│   └── types.rs         // 공통 타입 정의
└── Cargo.toml
```

### 의존성 그래프

```
broadcast
    ├─→ commonware-runtime (비동기 실행)
    ├─→ commonware-p2p (피어 관리)
    ├─→ commonware-stream (메시지 전송)
    ├─→ commonware-cryptography (해싱, 서명)
    └─→ commonware-codec (직렬화)
```

---

## Broadcaster Trait

### Trait 정의

```rust
/// 메시지 브로드캐스팅을 위한 핵심 인터페이스
pub trait Broadcaster: Send + Sync {
    /// 모든 연결된 피어에게 메시지 전파
    fn broadcast(&self, message: Vec<u8>) -> impl Future<Output = Result<(), Error>>;

    /// 수신 메시지를 위한 채널 생성
    fn subscribe(&self) -> Receiver<Vec<u8>>;

    /// 연결된 피어 수 조회
    fn peer_count(&self) -> usize;

    /// 통계 정보 조회
    fn stats(&self) -> BroadcastStats;
}
```

### 사용 예제

```rust
use commonware_broadcast::{Broadcaster, Engine};

async fn broadcast_example<B: Broadcaster>(broadcaster: &B) -> Result<()> {
    // 메시지 브로드캐스트
    let message = bincode::serialize(&MyMessage {
        id: 123,
        data: vec![1, 2, 3],
    })?;

    broadcaster.broadcast(message).await?;

    // 통계 확인
    let stats = broadcaster.stats();
    println!("Sent: {}, Received: {}", stats.sent, stats.received);

    Ok(())
}
```

### 반환 타입: BroadcastStats

```rust
#[derive(Debug, Clone)]
pub struct BroadcastStats {
    /// 전송한 메시지 수
    pub sent: u64,

    /// 수신한 메시지 수
    pub received: u64,

    /// 중복으로 무시된 메시지 수
    pub duplicates: u64,

    /// 버퍼에서 제거된 메시지 수
    pub evicted: u64,

    /// 현재 버퍼 크기
    pub buffer_size: usize,

    /// LRU 캐시 사용량
    pub cache_size: usize,
}
```

---

## Engine 구현

### 구조체 정의

```rust
/// 브로드캐스트 엔진 구현
pub struct Engine<R, N>
where
    R: Runner + Spawner + Clock,
    N: Network,
{
    /// Runtime 인스턴스
    runtime: R,

    /// P2P 네트워크
    network: N,

    /// 구성 옵션
    config: Config,

    /// LRU 캐시 (메시지 중복 제거)
    seen_messages: Arc<Mutex<LruCache<Hash, ()>>>,

    /// 송신 버퍼
    send_buffer: Arc<Mutex<VecDeque<Vec<u8>>>>,

    /// 수신 채널
    receivers: Arc<Mutex<Vec<Sender<Vec<u8>>>>>,

    /// 통계 정보
    stats: Arc<AtomicStats>,
}
```

### 생성 및 초기화

```rust
impl<R, N> Engine<R, N>
where
    R: Runner + Spawner + Clock,
    N: Network,
{
    /// 새로운 브로드캐스트 엔진 생성
    pub fn new(runtime: R, network: N, config: Config) -> Self {
        let seen_messages = Arc::new(Mutex::new(
            LruCache::new(config.lru_capacity)
        ));

        let send_buffer = Arc::new(Mutex::new(
            VecDeque::with_capacity(config.buffer_size)
        ));

        let engine = Self {
            runtime: runtime.clone(),
            network,
            config,
            seen_messages,
            send_buffer,
            receivers: Arc::new(Mutex::new(Vec::new())),
            stats: Arc::new(AtomicStats::new()),
        };

        // 백그라운드 태스크 시작
        runtime.spawn(engine.run_send_loop());
        runtime.spawn(engine.run_receive_loop());

        engine
    }
}
```

### Configuration

```rust
#[derive(Debug, Clone)]
pub struct Config {
    /// LRU 캐시 용량 (메시지 해시 수)
    pub lru_capacity: usize,

    /// 송신 버퍼 크기
    pub buffer_size: usize,

    /// 재전송 간격
    pub retry_interval: Duration,

    /// 최대 재시도 횟수
    pub max_retries: u32,

    /// 메시지 TTL (Time-To-Live)
    pub message_ttl: Duration,

    /// 백프레셔 임계값 (버퍼 사용률 %)
    pub backpressure_threshold: f32,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            lru_capacity: 10_000,
            buffer_size: 1_000,
            retry_interval: Duration::from_millis(100),
            max_retries: 3,
            message_ttl: Duration::from_secs(60),
            backpressure_threshold: 0.8,
        }
    }
}
```

---

## Mailbox 시스템

### Mailbox 구조

```rust
/// 메시지 수신 및 처리를 담당하는 Mailbox
pub struct Mailbox<R>
where
    R: Runner,
{
    /// Runtime
    runtime: R,

    /// 수신 채널
    receiver: Receiver<Vec<u8>>,

    /// 메시지 핸들러
    handler: Box<dyn MessageHandler>,

    /// 처리된 메시지 카운터
    processed: AtomicU64,
}
```

### MessageHandler Trait

```rust
/// 수신 메시지를 처리하는 핸들러
pub trait MessageHandler: Send + Sync {
    /// 메시지 처리
    fn handle(&self, message: Vec<u8>) -> impl Future<Output = Result<()>>;

    /// 메시지 검증
    fn validate(&self, message: &[u8]) -> bool;

    /// 메시지 우선순위 결정
    fn priority(&self, message: &[u8]) -> Priority;
}
```

### 메시지 수신 루프

```rust
impl<R> Mailbox<R>
where
    R: Runner + Clock,
{
    /// 메시지 수신 루프 실행
    pub async fn run(&self) -> Result<()> {
        loop {
            // 메시지 수신
            let message = match self.receiver.recv().await {
                Some(msg) => msg,
                None => break, // 채널 닫힘
            };

            // 메시지 검증
            if !self.handler.validate(&message) {
                tracing::warn!("Invalid message received");
                continue;
            }

            // 우선순위 확인
            let priority = self.handler.priority(&message);

            // 메시지 처리
            match self.handler.handle(message).await {
                Ok(()) => {
                    self.processed.fetch_add(1, Ordering::Relaxed);
                    tracing::debug!("Message processed (priority: {:?})", priority);
                }
                Err(e) => {
                    tracing::error!("Failed to handle message: {}", e);
                }
            }
        }

        Ok(())
    }
}
```

### 우선순위 큐

```rust
/// 메시지 우선순위
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Priority {
    Critical = 0,  // 합의 메시지
    High = 1,      // 블록
    Normal = 2,    // 트랜잭션
    Low = 3,       // 상태 공유
}

/// 우선순위 큐를 사용한 메시지 처리
pub struct PriorityMailbox<R>
where
    R: Runner,
{
    queues: [VecDeque<Vec<u8>>; 4], // 각 우선순위별 큐
    runtime: R,
}

impl<R> PriorityMailbox<R>
where
    R: Runner,
{
    /// 우선순위에 따라 메시지 처리
    async fn process_by_priority(&mut self) -> Result<()> {
        for priority in 0..4 {
            while let Some(message) = self.queues[priority].pop_front() {
                self.process_message(message, Priority::from(priority)).await?;

                // 다른 우선순위도 확인 (starvation 방지)
                if priority > 0 && !self.queues[0].is_empty() {
                    break;
                }
            }
        }
        Ok(())
    }
}
```

---

## LRU 기반 중복 제거

### LRU 캐시 구현

```rust
use lru::LruCache;
use commonware_cryptography::{Hasher, Blake3};

/// 메시지 중복 제거를 위한 LRU 캐시
pub struct MessageDeduplicator {
    /// 메시지 해시 캐시
    cache: Mutex<LruCache<Hash, MessageMetadata>>,

    /// 해시 함수
    hasher: Blake3,
}

impl MessageDeduplicator {
    /// 새로운 중복 제거기 생성
    pub fn new(capacity: usize) -> Self {
        Self {
            cache: Mutex::new(LruCache::new(capacity)),
            hasher: Blake3::new(),
        }
    }

    /// 메시지가 이미 본 것인지 확인
    pub fn is_duplicate(&self, message: &[u8]) -> bool {
        let hash = self.hasher.hash(message);
        let mut cache = self.cache.lock().unwrap();

        if cache.contains(&hash) {
            // 이미 본 메시지
            true
        } else {
            // 새로운 메시지, 캐시에 추가
            cache.put(hash, MessageMetadata {
                first_seen: Instant::now(),
                count: 1,
            });
            false
        }
    }

    /// 메시지를 다시 받았을 때 메타데이터 업데이트
    pub fn mark_seen(&self, message: &[u8]) {
        let hash = self.hasher.hash(message);
        let mut cache = self.cache.lock().unwrap();

        if let Some(metadata) = cache.get_mut(&hash) {
            metadata.count += 1;
        }
    }
}

#[derive(Debug, Clone)]
struct MessageMetadata {
    /// 처음 본 시간
    first_seen: Instant,

    /// 받은 횟수
    count: u32,
}
```

### 해시 함수 선택

```rust
/// 메시지 해싱 전략
pub trait MessageHasher {
    fn hash(&self, message: &[u8]) -> Hash;
}

/// Blake3 해시 (기본)
pub struct Blake3Hasher;

impl MessageHasher for Blake3Hasher {
    fn hash(&self, message: &[u8]) -> Hash {
        let mut hasher = blake3::Hasher::new();
        hasher.update(message);
        Hash::from(hasher.finalize().as_bytes())
    }
}

/// 빠른 해시 (비암호학적)
pub struct FastHasher;

impl MessageHasher for FastHasher {
    fn hash(&self, message: &[u8]) -> Hash {
        use std::collections::hash_map::DefaultHasher;
        use std::hash::{Hash as StdHash, Hasher};

        let mut hasher = DefaultHasher::new();
        message.hash(&mut hasher);
        Hash::from_u64(hasher.finish())
    }
}
```

### 메모리 최적화

```rust
/// 메모리 효율적인 해시 저장
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct CompactHash([u8; 16]); // 32바이트 대신 16바이트 사용

impl From<[u8; 32]> for CompactHash {
    fn from(full_hash: [u8; 32]) -> Self {
        // 앞 16바이트만 사용 (충돌 확률 여전히 낮음)
        let mut compact = [0u8; 16];
        compact.copy_from_slice(&full_hash[..16]);
        CompactHash(compact)
    }
}

/// 메모리 사용량 계산
impl MessageDeduplicator {
    /// 현재 메모리 사용량 (bytes)
    pub fn memory_usage(&self) -> usize {
        let cache = self.cache.lock().unwrap();
        let entry_size = std::mem::size_of::<CompactHash>()
            + std::mem::size_of::<MessageMetadata>();
        cache.len() * entry_size
    }
}
```

---

## 메시지 라우팅

### 라우팅 전략

```rust
/// 메시지 라우팅 전략
pub trait RoutingStrategy: Send + Sync {
    /// 메시지를 전송할 피어 선택
    fn select_peers(&self, peers: &[PeerId], message: &[u8]) -> Vec<PeerId>;
}

/// 모든 피어에게 전송
pub struct FloodRouting;

impl RoutingStrategy for FloodRouting {
    fn select_peers(&self, peers: &[PeerId], _message: &[u8]) -> Vec<PeerId> {
        peers.to_vec()
    }
}

/// 랜덤 k개 피어에게 전송 (Gossip)
pub struct GossipRouting {
    fanout: usize,
}

impl RoutingStrategy for GossipRouting {
    fn select_peers(&self, peers: &[PeerId], _message: &[u8]) -> Vec<PeerId> {
        use rand::seq::SliceRandom;
        let mut rng = rand::thread_rng();

        let mut selected = peers.to_vec();
        selected.shuffle(&mut rng);
        selected.truncate(self.fanout);
        selected
    }
}

/// 트리 기반 라우팅
pub struct TreeRouting {
    /// 자식 피어 목록
    children: Vec<PeerId>,
}

impl RoutingStrategy for TreeRouting {
    fn select_peers(&self, _peers: &[PeerId], _message: &[u8]) -> Vec<PeerId> {
        self.children.clone()
    }
}
```

### 송신 루프

```rust
impl<R, N> Engine<R, N>
where
    R: Runner + Spawner + Clock,
    N: Network,
{
    /// 송신 루프 실행
    async fn run_send_loop(self: Arc<Self>) -> Result<()> {
        loop {
            // 버퍼에서 메시지 가져오기
            let message = {
                let mut buffer = self.send_buffer.lock().unwrap();
                buffer.pop_front()
            };

            let message = match message {
                Some(msg) => msg,
                None => {
                    // 버퍼가 비어있으면 대기
                    self.runtime.sleep(Duration::from_millis(10)).await;
                    continue;
                }
            };

            // 피어 선택
            let peers = self.network.connected_peers();
            let selected = self.config.routing_strategy.select_peers(&peers, &message);

            // 각 피어에게 전송
            for peer_id in selected {
                let message = message.clone();
                let network = self.network.clone();
                let stats = self.stats.clone();

                self.runtime.spawn(async move {
                    match network.send(peer_id, message).await {
                        Ok(()) => {
                            stats.sent.fetch_add(1, Ordering::Relaxed);
                        }
                        Err(e) => {
                            tracing::error!("Failed to send to {}: {}", peer_id, e);
                        }
                    }
                });
            }
        }
    }
}
```

---

## 백프레셔 처리

### 백프레셔 전략

```rust
/// 백프레셔 처리 전략
pub enum BackpressureStrategy {
    /// 버퍼가 가득 차면 차단
    Block,

    /// 오래된 메시지 제거
    DropOldest,

    /// 낮은 우선순위 메시지 제거
    DropLowPriority,

    /// 전송 속도 제한
    RateLimit { rate: u32 },
}
```

### Block 전략

```rust
impl<R, N> Engine<R, N>
where
    R: Runner + Clock,
    N: Network,
{
    /// 버퍼에 공간이 생길 때까지 대기
    async fn broadcast_with_block(&self, message: Vec<u8>) -> Result<()> {
        loop {
            let mut buffer = self.send_buffer.lock().unwrap();

            if buffer.len() < self.config.buffer_size {
                buffer.push_back(message);
                return Ok(());
            }

            // 버퍼가 가득 차면 해제하고 대기
            drop(buffer);
            self.runtime.sleep(Duration::from_millis(10)).await;
        }
    }
}
```

### DropOldest 전략

```rust
impl<R, N> Engine<R, N>
where
    R: Runner,
    N: Network,
{
    /// 오래된 메시지를 제거하고 새 메시지 추가
    fn broadcast_with_drop_oldest(&self, message: Vec<u8>) -> Result<()> {
        let mut buffer = self.send_buffer.lock().unwrap();

        if buffer.len() >= self.config.buffer_size {
            // 가장 오래된 메시지 제거
            buffer.pop_front();
            self.stats.evicted.fetch_add(1, Ordering::Relaxed);

            tracing::warn!("Buffer full, dropped oldest message");
        }

        buffer.push_back(message);
        Ok(())
    }
}
```

### RateLimit 전략

```rust
use governor::{Quota, RateLimiter};
use std::num::NonZeroU32;

pub struct RateLimitedBroadcaster<R, N>
where
    R: Runner + Clock,
    N: Network,
{
    engine: Engine<R, N>,
    limiter: RateLimiter<NotKeyed, InMemoryState, DefaultClock>,
}

impl<R, N> RateLimitedBroadcaster<R, N>
where
    R: Runner + Clock,
    N: Network,
{
    pub fn new(engine: Engine<R, N>, rate: u32) -> Self {
        let quota = Quota::per_second(NonZeroU32::new(rate).unwrap());
        let limiter = RateLimiter::direct(quota);

        Self { engine, limiter }
    }

    pub async fn broadcast(&self, message: Vec<u8>) -> Result<()> {
        // 전송률 제한 대기
        self.limiter.until_ready().await;

        // 메시지 전송
        self.engine.broadcast(message).await
    }
}
```

### 동적 백프레셔

```rust
/// 버퍼 사용률에 따라 동적으로 전략 변경
impl<R, N> Engine<R, N>
where
    R: Runner + Clock,
    N: Network,
{
    async fn broadcast_with_dynamic_backpressure(
        &self,
        message: Vec<u8>,
        priority: Priority,
    ) -> Result<()> {
        let buffer = self.send_buffer.lock().unwrap();
        let usage = buffer.len() as f32 / self.config.buffer_size as f32;
        drop(buffer);

        match usage {
            // 50% 미만: 정상 전송
            u if u < 0.5 => {
                self.enqueue_message(message).await
            }

            // 50-80%: 낮은 우선순위 메시지만 제한
            u if u < 0.8 => {
                if priority <= Priority::Normal {
                    self.enqueue_message(message).await
                } else {
                    Err(Error::Backpressure)
                }
            }

            // 80% 이상: Critical만 허용
            _ => {
                if priority == Priority::Critical {
                    self.broadcast_with_drop_oldest(message)
                } else {
                    Err(Error::Backpressure)
                }
            }
        }
    }
}
```

---

## 성능 최적화

### 배치 처리

```rust
/// 여러 메시지를 배치로 전송
impl<R, N> Engine<R, N>
where
    R: Runner + Spawner,
    N: Network,
{
    async fn broadcast_batch(&self, messages: Vec<Vec<u8>>) -> Result<()> {
        let peers = self.network.connected_peers();

        // 피어별로 메시지 그룹화
        for peer_id in peers {
            let messages = messages.clone();
            let network = self.network.clone();

            self.runtime.spawn(async move {
                // 한 번에 전송
                network.send_batch(peer_id, messages).await
            });
        }

        Ok(())
    }
}
```

### 압축

```rust
use flate2::Compression;
use flate2::write::GzEncoder;

/// 큰 메시지 압축
fn compress_message(message: &[u8], threshold: usize) -> Vec<u8> {
    if message.len() < threshold {
        return message.to_vec();
    }

    let mut encoder = GzEncoder::new(Vec::new(), Compression::fast());
    encoder.write_all(message).unwrap();
    encoder.finish().unwrap()
}
```

---

## 테스트

### 단위 테스트

```rust
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_lru_deduplication() {
        let dedup = MessageDeduplicator::new(100);
        let message = b"test message";

        // 첫 번째: 새로운 메시지
        assert!(!dedup.is_duplicate(message));

        // 두 번째: 중복
        assert!(dedup.is_duplicate(message));
    }

    #[tokio::test]
    async fn test_broadcast() {
        let runtime = TokioRuntime::new();
        let network = MockNetwork::new();
        let config = Config::default();

        let engine = Engine::new(runtime, network, config);

        // 메시지 브로드캐스트
        engine.broadcast(b"hello".to_vec()).await.unwrap();

        // 통계 확인
        let stats = engine.stats();
        assert_eq!(stats.sent, 1);
    }
}
```

---

## 요약

Broadcast primitive의 핵심 구성요소:

1. **Broadcaster Trait**: 공개 API 인터페이스
2. **Engine**: 실제 브로드캐스트 로직 구현
3. **Mailbox**: 메시지 수신 및 처리
4. **LRU Cache**: 메시지 중복 제거
5. **Routing**: 효율적 메시지 전파
6. **Backpressure**: 과부하 방지

이러한 구성요소들이 협력하여 신뢰성 있고 확장 가능한 브로드캐스트 시스템을 제공합니다.

---

**다음**: [theory.md](./theory.md)에서 브로드캐스트 프로토콜의 이론적 배경을 학습하세요.
