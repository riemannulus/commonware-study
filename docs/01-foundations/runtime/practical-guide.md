# Runtime Primitive 실전 가이드

이 문서는 Commonware Runtime을 실제 프로젝트에서 사용하는 방법을 다룹니다.

## 목차

1. [Runtime 선택 가이드](#runtime-선택-가이드)
2. [기본 사용 패턴](#기본-사용-패턴)
3. [통합 패턴](#통합-패턴)
4. [일반적인 함정과 해결책](#일반적인-함정과-해결책)
5. [성능 최적화](#성능-최적화)
6. [테스팅 전략](#테스팅-전략)
7. [프로덕션 배포](#프로덕션-배포)

## Runtime 선택 가이드

### 의사결정 트리

```
프로덕션 환경인가?
├─ Yes → Tokio Runtime
│         ├─ 실제 네트워크 I/O
│         ├─ 실제 시간 흐름
│         └─ 멀티스레드 병렬 실행
│
└─ No → 테스트/개발 환경
         └─ Deterministic Runtime
             ├─ 결정론적 시간
             ├─ 재현 가능한 실행
             └─ 빠른 테스트 실행
```

### 시나리오별 권장사항

| 시나리오 | Runtime | 이유 |
|---------|---------|------|
| **프로덕션 노드** | Tokio | 실제 네트워크, 최대 성능 |
| **단위 테스트** | Deterministic | 빠른 실행, 결정론적 |
| **통합 테스트** | Deterministic | 멀티노드 시뮬레이션 |
| **벤치마크** | Tokio | 실제 성능 측정 |
| **로컬 개발** | Tokio | 실제 환경과 동일 |
| **CI/CD 테스트** | Deterministic | 빠른 테스트, 재현성 |

### 구성 예시

```rust
// main.rs - 프로덕션
use commonware_runtime::tokio::TokioRuntime;

fn main() {
    let runtime = TokioRuntime::with_config(RuntimeConfig {
        worker_threads: Some(num_cpus::get()),
        thread_name: Some("commonware-worker"),
        stack_size: Some(2 * 1024 * 1024), // 2MB
    });

    runtime.block_on(async {
        run_blockchain_node().await
    });
}

// tests/integration.rs - 테스트
use commonware_runtime::deterministic::DeterministicRuntime;

#[test]
fn test_consensus() {
    let runtime = DeterministicRuntime::new();

    runtime.block_on(async {
        test_consensus_scenario().await
    });
}
```

## 기본 사용 패턴

### 패턴 1: 단일 비동기 작업 실행

```rust
use commonware_runtime::{Runner, TokioRuntime};

fn main() {
    let runtime = TokioRuntime::new();

    // Future를 완료까지 블로킹 실행
    let result = runtime.block_on(async {
        fetch_and_process_data().await
    });

    println!("Result: {:?}", result);
}

async fn fetch_and_process_data() -> Result<Data, Error> {
    let raw = fetch_from_network().await?;
    let processed = process(raw).await?;
    Ok(processed)
}
```

**사용 시점**:
- main 함수에서 async 런타임 시작
- CLI 도구
- 단순한 비동기 작업 실행

### 패턴 2: 여러 작업 병렬 실행

```rust
use commonware_runtime::{Runner, Spawner};
use futures::future::join_all;

async fn parallel_verification<S: Spawner>(
    spawner: &S,
    transactions: Vec<Transaction>,
) -> Vec<bool> {
    // 각 트랜잭션을 별도 작업으로 스폰
    let handles: Vec<_> = transactions
        .into_iter()
        .map(|tx| {
            spawner.spawn_with_handle(async move {
                verify_transaction(tx).await
            })
        })
        .collect();

    // 모든 결과 수집
    join_all(handles)
        .await
        .into_iter()
        .map(|r| r.unwrap_or(false))
        .collect()
}
```

**사용 시점**:
- 독립적인 작업들을 병렬 처리
- I/O 병목 최소화
- CPU 멀티코어 활용

### 패턴 3: 타임아웃과 함께 실행

```rust
use commonware_runtime::Clock;
use std::time::Duration;

async fn fetch_with_timeout<C: Clock>(
    clock: &C,
    peer: PeerId,
) -> Result<Block, Error> {
    match clock.timeout(
        Duration::from_secs(5),
        fetch_block_from_peer(peer),
    ).await {
        Ok(block) => Ok(block),
        Err(_) => {
            log::warn!("Timeout fetching from peer {}", peer);
            Err(Error::Timeout)
        }
    }
}
```

**사용 시점**:
- 네트워크 요청
- 합의 프로토콜 라운드
- 외부 서비스 호출

### 패턴 4: 주기적 작업 (Heartbeat)

```rust
use commonware_runtime::{Spawner, Clock};
use std::time::Duration;

fn spawn_heartbeat<S, C>(spawner: &S, clock: &C, peer: PeerId)
where
    S: Spawner,
    C: Clock + Clone + Send + 'static,
{
    let clock = clock.clone();
    spawner.spawn(async move {
        loop {
            // 30초마다 heartbeat 전송
            clock.sleep(Duration::from_secs(30)).await;

            if let Err(e) = send_heartbeat(peer).await {
                log::error!("Failed to send heartbeat: {}", e);
                break;
            }
        }
    });
}
```

**사용 시점**:
- 피어 연결 유지
- 주기적 상태 동기화
- 메트릭 수집

### 패턴 5: 백그라운드 작업 관리

```rust
use commonware_runtime::Spawner;
use tokio::sync::mpsc;

struct BackgroundWorker {
    tx: mpsc::Sender<Task>,
}

impl BackgroundWorker {
    fn new<S: Spawner>(spawner: &S) -> Self {
        let (tx, mut rx) = mpsc::channel(100);

        spawner.spawn(async move {
            while let Some(task) = rx.recv().await {
                if let Err(e) = process_task(task).await {
                    log::error!("Task failed: {}", e);
                }
            }
        });

        Self { tx }
    }

    async fn submit(&self, task: Task) -> Result<(), Error> {
        self.tx.send(task).await
            .map_err(|_| Error::WorkerShutdown)
    }
}
```

**사용 시점**:
- 백그라운드 작업 큐
- 비동기 로깅
- 메트릭 수집

## 통합 패턴

### 패턴 1: Dependency Injection

Runtime을 trait bound로 전달하여 구현 독립성을 유지합니다.

```rust
use commonware_runtime::{Runner, Spawner, Clock};

// Runtime을 generic parameter로 받음
pub struct BlockchainNode<R>
where
    R: Runner + Spawner + Clock,
{
    runtime: R,
    config: NodeConfig,
}

impl<R> BlockchainNode<R>
where
    R: Runner + Spawner + Clock,
{
    pub fn new(runtime: R, config: NodeConfig) -> Self {
        Self { runtime, config }
    }

    pub fn start(&self) {
        self.runtime.block_on(async {
            self.run_consensus().await
        });
    }

    async fn run_consensus(&self) {
        loop {
            // Runtime trait 메서드 사용
            let timeout = self.config.consensus_timeout;
            match self.runtime.timeout(timeout, self.consensus_round()).await {
                Ok(block) => self.finalize(block).await,
                Err(_) => self.handle_timeout().await,
            }
        }
    }
}

// 프로덕션
fn main() {
    let runtime = TokioRuntime::new();
    let node = BlockchainNode::new(runtime, config);
    node.start();
}

// 테스트
#[test]
fn test_node() {
    let runtime = DeterministicRuntime::new();
    let node = BlockchainNode::new(runtime, test_config);
    // 테스트 가능
}
```

### 패턴 2: Arc 공유

여러 컴포넌트가 동일한 런타임을 공유해야 할 때:

```rust
use std::sync::Arc;
use commonware_runtime::{Spawner, Clock};

pub struct ConsensusEngine<R> {
    runtime: Arc<R>,
}

pub struct NetworkManager<R> {
    runtime: Arc<R>,
}

impl<R> ConsensusEngine<R>
where
    R: Spawner + Clock,
{
    pub fn new(runtime: Arc<R>) -> Self {
        Self { runtime }
    }

    pub async fn start(&self) {
        // runtime 사용
        self.runtime.spawn(self.run_consensus_loop());
    }
}

// 사용
fn main() {
    let runtime = Arc::new(TokioRuntime::new());

    let consensus = ConsensusEngine::new(runtime.clone());
    let network = NetworkManager::new(runtime.clone());

    runtime.block_on(async {
        consensus.start().await;
        network.start().await;
    });
}
```

### 패턴 3: Trait Object (Dynamic Dispatch)

컴파일 타임에 타입을 알 수 없을 때:

```rust
use std::sync::Arc;
use commonware_runtime::{Runner, Spawner, Clock};

// Runtime trait들을 하나로 묶음
pub trait FullRuntime: Runner + Spawner + Clock + Send + Sync + 'static {}

// 모든 구현에 대해 자동으로 FullRuntime 구현
impl<T> FullRuntime for T
where
    T: Runner + Spawner + Clock + Send + Sync + 'static
{}

pub struct Node {
    runtime: Arc<dyn FullRuntime>,
}

impl Node {
    pub fn new(runtime: Arc<dyn FullRuntime>) -> Self {
        Self { runtime }
    }

    pub fn start(&self) {
        self.runtime.block_on(async {
            self.run().await
        });
    }
}

// 사용
fn main() {
    let runtime: Arc<dyn FullRuntime> = if cfg!(test) {
        Arc::new(DeterministicRuntime::new())
    } else {
        Arc::new(TokioRuntime::new())
    };

    let node = Node::new(runtime);
    node.start();
}
```

### 패턴 4: Builder Pattern

복잡한 초기화:

```rust
pub struct NodeBuilder<R = TokioRuntime> {
    runtime: Option<R>,
    config: NodeConfig,
    plugins: Vec<Box<dyn Plugin>>,
}

impl<R> NodeBuilder<R>
where
    R: Runner + Spawner + Clock,
{
    pub fn new() -> Self {
        Self {
            runtime: None,
            config: NodeConfig::default(),
            plugins: Vec::new(),
        }
    }

    pub fn with_runtime(mut self, runtime: R) -> Self {
        self.runtime = Some(runtime);
        self
    }

    pub fn with_config(mut self, config: NodeConfig) -> Self {
        self.config = config;
        self
    }

    pub fn add_plugin(mut self, plugin: Box<dyn Plugin>) -> Self {
        self.plugins.push(plugin);
        self
    }

    pub fn build(self) -> Node<R> {
        let runtime = self.runtime.expect("Runtime required");
        Node {
            runtime,
            config: self.config,
            plugins: self.plugins,
        }
    }
}

// 사용
fn main() {
    let node = NodeBuilder::new()
        .with_runtime(TokioRuntime::new())
        .with_config(load_config())
        .add_plugin(Box::new(MetricsPlugin::new()))
        .build();

    node.start();
}
```

## 일반적인 함정과 해결책

### 함정 1: Blocking 작업을 Async Context에서 실행

**문제**:
```rust
// 나쁜 예: CPU 집약적 작업이 다른 작업을 블로킹
async fn bad_verification(tx: Transaction) -> bool {
    // 이 작업이 100ms 걸리면, 다른 모든 작업이 100ms 대기!
    expensive_cryptographic_verification(&tx)
}
```

**해결책**:
```rust
// 좋은 예 1: spawn_blocking 사용
async fn good_verification_1(tx: Transaction) -> bool {
    tokio::task::spawn_blocking(move || {
        expensive_cryptographic_verification(&tx)
    })
    .await
    .unwrap()
}

// 좋은 예 2: rayon과 함께 사용
use commonware_parallel::rayon;

async fn good_verification_2(transactions: Vec<Transaction>) -> Vec<bool> {
    tokio::task::spawn_blocking(move || {
        transactions
            .par_iter()
            .map(|tx| expensive_cryptographic_verification(tx))
            .collect()
    })
    .await
    .unwrap()
}
```

**규칙**:
- CPU 작업이 10μs 이상이면 `spawn_blocking` 사용
- 병렬 CPU 작업은 rayon 사용

### 함정 2: Runtime 없이 Async 함수 호출

**문제**:
```rust
// 컴파일은 되지만 실행되지 않음
fn main() {
    let future = fetch_data(); // Future 생성만 됨
    // fetch_data()가 실행되지 않음!
}
```

**해결책**:
```rust
// 올바른 방법: Runtime으로 실행
fn main() {
    let runtime = TokioRuntime::new();
    let result = runtime.block_on(fetch_data()); // 실제 실행
}
```

### 함정 3: .await 없이 Future 생성

**문제**:
```rust
async fn bad_send_messages(peers: Vec<Peer>) {
    for peer in peers {
        // Future만 생성되고 실행되지 않음!
        send_message(peer);
    }
}
```

**해결책**:
```rust
// 순차 실행
async fn sequential_send(peers: Vec<Peer>) {
    for peer in peers {
        send_message(peer).await; // 각 메시지를 기다림
    }
}

// 병렬 실행 (더 효율적)
async fn parallel_send<S: Spawner>(spawner: &S, peers: Vec<Peer>) {
    let handles: Vec<_> = peers
        .into_iter()
        .map(|peer| spawner.spawn_with_handle(send_message(peer)))
        .collect();

    futures::future::join_all(handles).await;
}
```

### 함정 4: 무한 루프에서 Yield 없음

**문제**:
```rust
async fn bad_loop() {
    loop {
        // Yield point가 없어서 다른 작업이 실행되지 못함
        if check_condition() {
            break;
        }
    }
}
```

**해결책**:
```rust
use tokio::task;

async fn good_loop<C: Clock>(clock: &C) {
    loop {
        if check_condition() {
            break;
        }

        // 명시적으로 yield
        task::yield_now().await;

        // 또는 짧은 sleep
        clock.sleep(Duration::from_millis(1)).await;
    }
}
```

### 함정 5: Arc\<Mutex\<T\>\> 대신 Tokio Mutex 사용

**문제**:
```rust
use std::sync::Mutex;

async fn bad_shared_state() {
    let state = Arc::new(Mutex::new(State::new()));

    // Mutex lock이 .await 포인트를 넘어감!
    let lock = state.lock().unwrap();
    expensive_async_operation().await; // 다른 작업 블로킹!
    lock.update();
}
```

**해결책**:
```rust
use tokio::sync::Mutex;

async fn good_shared_state() {
    let state = Arc::new(Mutex::new(State::new()));

    // Tokio Mutex는 async-aware
    let mut lock = state.lock().await;
    expensive_async_operation().await; // OK!
    lock.update();
}

// 또는 lock scope 제한
use std::sync::Mutex;

async fn better_shared_state() {
    let state = Arc::new(Mutex::new(State::new()));

    // Lock을 짧게 유지
    {
        let mut lock = state.lock().unwrap();
        lock.update();
    } // Lock 해제

    // Lock 없이 async 작업
    expensive_async_operation().await;
}
```

**규칙**:
- Lock이 `.await`를 넘어가면: `tokio::sync::Mutex`
- Lock이 `.await` 전에 해제되면: `std::sync::Mutex` (더 빠름)

### 함정 6: 메모리 누수 (작업이 끝나지 않음)

**문제**:
```rust
async fn bad_spawn<S: Spawner>(spawner: &S) {
    // 이 작업은 절대 끝나지 않음!
    spawner.spawn(async {
        loop {
            process_forever().await;
        }
    });

    // 애플리케이션 종료 시에도 작업은 계속 실행 중
}
```

**해결책**:
```rust
use tokio::sync::mpsc;

async fn good_spawn<S: Spawner>(spawner: &S) -> ShutdownHandle {
    let (shutdown_tx, mut shutdown_rx) = mpsc::channel(1);

    spawner.spawn(async move {
        loop {
            tokio::select! {
                _ = shutdown_rx.recv() => {
                    log::info!("Shutting down task");
                    break;
                }
                _ = process_forever() => {}
            }
        }
    });

    ShutdownHandle { tx: shutdown_tx }
}

struct ShutdownHandle {
    tx: mpsc::Sender<()>,
}

impl ShutdownHandle {
    async fn shutdown(self) {
        let _ = self.tx.send(()).await;
    }
}
```

## 성능 최적화

### 최적화 1: 작업 크기 조정

**원칙**: 각 작업은 10-100μs 실행 시간을 목표로

```rust
// 너무 작은 작업 (비효율적)
async fn too_small<S: Spawner>(spawner: &S, numbers: Vec<i32>) {
    for num in numbers {
        spawner.spawn(async move {
            process_single_number(num).await; // 1μs
        });
    }
    // 오버헤드: 작업 스폰 비용 > 실제 작업
}

// 최적화: 배치 처리
async fn optimal_batching<S: Spawner>(spawner: &S, numbers: Vec<i32>) {
    const BATCH_SIZE: usize = 100;

    for batch in numbers.chunks(BATCH_SIZE) {
        let batch = batch.to_vec();
        spawner.spawn(async move {
            for num in batch {
                process_single_number(num).await;
            }
        });
    }
    // 오버헤드 감소: 100배
}
```

### 최적화 2: 불필요한 .clone() 제거

```rust
// 비효율적: 데이터 복사
async fn inefficient(data: Vec<u8>) {
    let data_clone = data.clone(); // 복사!
    process(data_clone).await;
}

// 효율적: 소유권 이동
async fn efficient(data: Vec<u8>) {
    process(data).await; // 이동, 복사 없음
}

// Arc로 공유가 필요한 경우
async fn shared(data: Arc<Vec<u8>>) {
    let data_ref = data.clone(); // Arc 복사 (포인터만)
    process(&*data_ref).await;
}
```

### 최적화 3: 선택적 병렬화

```rust
async fn smart_parallel_verification<S: Spawner>(
    spawner: &S,
    transactions: Vec<Transaction>,
) -> Vec<bool> {
    // 작은 배치는 순차 처리가 더 빠름
    if transactions.len() < 10 {
        let mut results = Vec::new();
        for tx in transactions {
            results.push(verify(&tx).await);
        }
        return results;
    }

    // 큰 배치는 병렬 처리
    let handles: Vec<_> = transactions
        .into_iter()
        .map(|tx| spawner.spawn_with_handle(verify(tx)))
        .collect();

    futures::future::join_all(handles)
        .await
        .into_iter()
        .map(|r| r.unwrap())
        .collect()
}
```

### 최적화 4: 캐시 활용

```rust
use std::sync::Arc;
use lru::LruCache;
use tokio::sync::Mutex;

struct CachedVerifier {
    cache: Arc<Mutex<LruCache<TxHash, bool>>>,
}

impl CachedVerifier {
    async fn verify(&self, tx: &Transaction) -> bool {
        let hash = tx.hash();

        // 캐시 확인
        {
            let cache = self.cache.lock().await;
            if let Some(&result) = cache.peek(&hash) {
                return result; // 캐시 히트, 빠른 반환
            }
        }

        // 캐시 미스, 실제 검증
        let result = expensive_verification(tx).await;

        // 캐시 업데이트
        {
            let mut cache = self.cache.lock().await;
            cache.put(hash, result);
        }

        result
    }
}
```

### 최적화 5: 백프레셔 적용

```rust
use tokio::sync::Semaphore;

struct RateLimitedProcessor {
    semaphore: Arc<Semaphore>,
}

impl RateLimitedProcessor {
    fn new(max_concurrent: usize) -> Self {
        Self {
            semaphore: Arc::new(Semaphore::new(max_concurrent)),
        }
    }

    async fn process(&self, item: Item) -> Result<(), Error> {
        // 동시 실행 제한
        let _permit = self.semaphore.acquire().await?;

        // 실제 처리
        expensive_processing(item).await?;

        // permit drop → 다른 작업 진행 가능
        Ok(())
    }
}
```

## 테스팅 전략

### 전략 1: 단위 테스트 (Deterministic)

```rust
#[cfg(test)]
mod tests {
    use super::*;
    use commonware_runtime::deterministic::DeterministicRuntime;

    #[test]
    fn test_timeout_behavior() {
        let runtime = DeterministicRuntime::new();

        runtime.block_on(async {
            let start = runtime.now();

            let result = runtime.timeout(
                Duration::from_secs(5),
                slow_operation(),
            ).await;

            assert!(result.is_err()); // 타임아웃 확인
            assert_eq!(runtime.now(), start + Duration::from_secs(5));
        });
    }

    #[test]
    fn test_task_execution_order() {
        let runtime = DeterministicRuntime::new();
        let order = Arc::new(Mutex::new(Vec::new()));

        let o1 = order.clone();
        runtime.spawn(async move {
            runtime.sleep(Duration::from_secs(2)).await;
            o1.lock().unwrap().push(2);
        });

        let o2 = order.clone();
        runtime.spawn(async move {
            runtime.sleep(Duration::from_secs(1)).await;
            o2.lock().unwrap().push(1);
        });

        // 모든 작업 완료
        runtime.run_until_idle();

        // 시간 순서대로 실행됨
        assert_eq!(*order.lock().unwrap(), vec![1, 2]);
    }
}
```

### 전략 2: 통합 테스트 (멀티노드)

```rust
#[test]
fn test_consensus_multi_node() {
    let runtime = DeterministicRuntime::new();

    // 4개 노드 시뮬레이션
    let nodes: Vec<_> = (0..4)
        .map(|id| {
            let node = Node::new(id, runtime.clone());
            runtime.spawn(node.run());
            node
        })
        .collect();

    // 시나리오 1: 정상 합의
    runtime.advance_time(Duration::from_millis(200));
    runtime.run_ready_tasks();
    assert!(consensus_reached(&nodes));

    // 시나리오 2: 1개 노드 실패
    nodes[0].stop();
    runtime.advance_time(Duration::from_secs(5)); // View change
    runtime.run_ready_tasks();
    assert!(consensus_reached(&nodes[1..]));

    // 시나리오 3: 네트워크 분할
    partition_network(&nodes, 0..2, 2..4);
    runtime.advance_time(Duration::from_secs(10));
    runtime.run_ready_tasks();
    assert!(!consensus_reached(&nodes)); // 합의 실패
}
```

### 전략 3: 프로퍼티 기반 테스트

```rust
use proptest::prelude::*;

proptest! {
    #[test]
    fn test_consensus_safety(
        transactions in prop::collection::vec(any::<Transaction>(), 1..100),
        delays in prop::collection::vec(0u64..1000, 4),
    ) {
        let runtime = DeterministicRuntime::new();

        // 4개 노드, 각기 다른 지연
        let nodes: Vec<_> = (0..4)
            .zip(delays)
            .map(|(id, delay)| {
                Node::new_with_delay(id, runtime.clone(), Duration::from_millis(delay))
            })
            .collect();

        // 트랜잭션 제출
        for (i, tx) in transactions.iter().enumerate() {
            nodes[i % 4].submit_transaction(tx.clone());
        }

        // 합의 실행
        runtime.run_until_idle();

        // Safety 속성: 모든 노드가 동일한 블록에 합의
        let blocks: Vec<_> = nodes.iter().map(|n| n.get_committed_block()).collect();
        assert!(blocks.windows(2).all(|w| w[0] == w[1]));
    }
}
```

### 전략 4: 벤치마크 (Tokio)

```rust
#[cfg(test)]
mod benches {
    use super::*;
    use criterion::{black_box, criterion_group, criterion_main, Criterion};

    fn benchmark_verification(c: &mut Criterion) {
        let runtime = TokioRuntime::new();

        c.bench_function("verify_1000_transactions", |b| {
            b.iter(|| {
                runtime.block_on(async {
                    let txs = generate_transactions(1000);
                    verify_all(black_box(txs)).await
                })
            })
        });
    }

    criterion_group!(benches, benchmark_verification);
    criterion_main!(benches);
}
```

## 프로덕션 배포

### 설정 1: Runtime 구성

```rust
use commonware_runtime::tokio::TokioRuntime;

fn create_production_runtime() -> TokioRuntime {
    TokioRuntime::with_config(RuntimeConfig {
        // CPU 코어 수에 맞춤
        worker_threads: Some(num_cpus::get()),

        // 스레드 이름 (디버깅용)
        thread_name: Some("cw-worker"),

        // 스택 크기 (기본: 2MB)
        stack_size: Some(2 * 1024 * 1024),

        // I/O 드라이버 설정
        enable_io: true,
        enable_time: true,
    })
}
```

### 설정 2: Graceful Shutdown

```rust
use tokio::sync::broadcast;
use tokio::signal;

async fn run_with_shutdown<R: Runner + Spawner>(runtime: &R) {
    let (shutdown_tx, _) = broadcast::channel(1);

    // SIGTERM 핸들러
    let shutdown_signal = shutdown_tx.clone();
    runtime.spawn(async move {
        signal::ctrl_c().await.unwrap();
        log::info!("Received shutdown signal");
        let _ = shutdown_signal.send(());
    });

    // 메인 루프
    let mut shutdown_rx = shutdown_tx.subscribe();
    loop {
        tokio::select! {
            _ = shutdown_rx.recv() => {
                log::info!("Shutting down...");
                break;
            }
            _ = process_block() => {}
        }
    }

    // Cleanup
    cleanup().await;
}
```

### 설정 3: 메트릭 수집

```rust
use prometheus::{IntCounter, Histogram};

lazy_static! {
    static ref TASK_SPAWN_TOTAL: IntCounter =
        IntCounter::new("task_spawn_total", "Total spawned tasks").unwrap();

    static ref TASK_DURATION: Histogram =
        Histogram::new("task_duration_seconds", "Task execution duration").unwrap();
}

async fn monitored_task() {
    TASK_SPAWN_TOTAL.inc();
    let timer = TASK_DURATION.start_timer();

    // 작업 실행
    perform_work().await;

    timer.observe_duration();
}
```

### 설정 4: 에러 처리

```rust
use tracing::{error, warn, info};

async fn robust_consensus_round<R: Runner + Clock>(
    runtime: &R,
) -> Result<Block, ConsensusError> {
    let mut retries = 0;
    const MAX_RETRIES: u32 = 3;

    loop {
        match runtime.timeout(
            Duration::from_secs(5),
            execute_consensus_round(),
        ).await {
            Ok(Ok(block)) => {
                info!("Consensus round succeeded");
                return Ok(block);
            }
            Ok(Err(e)) => {
                error!("Consensus error: {}", e);
                retries += 1;
                if retries >= MAX_RETRIES {
                    return Err(ConsensusError::MaxRetriesExceeded);
                }
            }
            Err(_) => {
                warn!("Consensus timeout");
                retries += 1;
                if retries >= MAX_RETRIES {
                    return Err(ConsensusError::Timeout);
                }
            }
        }

        // Exponential backoff
        runtime.sleep(Duration::from_secs(2u64.pow(retries))).await;
    }
}
```

### 설정 5: 리소스 제한

```rust
use tokio::sync::Semaphore;

struct ResourceManager {
    // 최대 동시 네트워크 연결
    network_permits: Arc<Semaphore>,

    // 최대 동시 디스크 I/O
    disk_permits: Arc<Semaphore>,

    // 최대 메모리 사용 (approx)
    memory_budget: Arc<AtomicUsize>,
}

impl ResourceManager {
    fn new() -> Self {
        Self {
            network_permits: Arc::new(Semaphore::new(1000)),
            disk_permits: Arc::new(Semaphore::new(100)),
            memory_budget: Arc::new(AtomicUsize::new(1024 * 1024 * 1024)), // 1GB
        }
    }

    async fn acquire_network(&self) -> Result<SemaphorePermit, Error> {
        self.network_permits.acquire().await
            .map_err(|_| Error::ResourceExhausted)
    }

    async fn acquire_disk(&self) -> Result<SemaphorePermit, Error> {
        self.disk_permits.acquire().await
            .map_err(|_| Error::ResourceExhausted)
    }
}
```

## 체크리스트

### 개발 체크리스트

- [ ] Runtime을 generic parameter로 받아 구현 독립성 유지
- [ ] Blocking 작업은 `spawn_blocking` 사용
- [ ] 모든 Future에 `.await` 추가 확인
- [ ] Lock이 `.await`를 넘어가면 Tokio Mutex 사용
- [ ] 무한 루프에 yield point 추가
- [ ] 작업 크기 최적화 (10-100μs)

### 테스트 체크리스트

- [ ] 단위 테스트에 Deterministic Runtime 사용
- [ ] 타임아웃 시나리오 테스트
- [ ] 멀티노드 시나리오 테스트
- [ ] 에러 케이스 테스트
- [ ] 성능 벤치마크 (Tokio Runtime)

### 프로덕션 체크리스트

- [ ] Worker 스레드 수 설정
- [ ] Graceful shutdown 구현
- [ ] 메트릭 수집 설정
- [ ] 에러 처리 및 재시도 로직
- [ ] 리소스 제한 적용
- [ ] 로깅 및 모니터링 설정

## 다음 단계

1. **[Codec Practical Guide](../codec/practical-guide.md)** - 직렬화 실전
2. **[Parallel Practical Guide](../parallel/practical-guide.md)** - 병렬 처리 실전
3. **[Network Integration](../../03-networking/stream/practical-guide.md)** - 네트워크 통합

---

**참고 자료**:
- [Tokio Best Practices](https://tokio.rs/tokio/topics/best-practices)
- [Async Rust Patterns](https://rust-lang.github.io/async-book/07_workarounds/01_chapter.html)
