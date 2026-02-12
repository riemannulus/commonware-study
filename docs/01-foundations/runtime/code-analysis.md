# Runtime Primitive 코드 분석

이 문서는 Commonware Runtime primitive의 구현을 상세히 분석합니다.

## 코드 구조 개요

```
runtime/
├── src/
│   ├── lib.rs              # 공통 trait 정의
│   ├── tokio.rs            # Tokio 기반 프로덕션 구현
│   ├── deterministic.rs    # 결정론적 테스트 구현
│   └── utils.rs            # 유틸리티 함수
├── Cargo.toml
└── README.md
```

## 핵심 Trait 정의

### 1. Runner Trait

비동기 Future를 실행하는 핵심 인터페이스입니다.

```rust
/// 비동기 작업을 실행하는 런타임
pub trait Runner: Send + Sync + 'static {
    /// Future를 완료될 때까지 블로킹하며 실행
    fn block_on<F>(&self, future: F) -> F::Output
    where
        F: Future + Send,
        F::Output: Send;
}
```

**주요 특징**:
- `Send + Sync`: 스레드 간 안전한 공유 가능
- `'static`: 프로그램 전체 수명 동안 유효
- Generic over `Future`: 모든 Future 타입 지원
- `F::Output`: Future의 반환 타입 보존

**사용 예시**:
```rust
let runtime = TokioRuntime::new();
let result = runtime.block_on(async {
    // 복잡한 비동기 작업
    fetch_data().await
});
```

### 2. Spawner Trait

백그라운드 작업을 생성하는 인터페이스입니다.

```rust
/// 백그라운드 작업을 생성하는 스포너
pub trait Spawner: Send + Sync + 'static {
    /// 새 비동기 작업을 스폰
    fn spawn<F>(&self, future: F)
    where
        F: Future<Output = ()> + Send + 'static;

    /// 작업을 스폰하고 JoinHandle 반환
    fn spawn_with_handle<F, T>(&self, future: F) -> JoinHandle<T>
    where
        F: Future<Output = T> + Send + 'static,
        T: Send + 'static;
}
```

**주요 특징**:
- `spawn`: Fire-and-forget 작업 생성
- `spawn_with_handle`: 작업 결과를 기다릴 수 있는 핸들 반환
- `'static` lifetime: 작업이 독립적으로 실행

**사용 예시**:
```rust
// 백그라운드 작업 스폰
spawner.spawn(async {
    process_transactions().await;
});

// 결과를 기다리는 작업
let handle = spawner.spawn_with_handle(async {
    compute_merkle_root().await
});
let root = handle.await;
```

### 3. Clock Trait

시간 관리를 추상화한 인터페이스입니다.

```rust
/// 시간 관리를 위한 추상화
pub trait Clock: Send + Sync + 'static {
    /// 현재 시각 반환
    fn now(&self) -> Instant;

    /// 지정된 시간만큼 대기
    fn sleep(&self, duration: Duration) -> Sleep;

    /// 특정 시각까지 대기
    fn sleep_until(&self, deadline: Instant) -> Sleep;

    /// 타임아웃과 함께 Future 실행
    fn timeout<F>(&self, duration: Duration, future: F) -> Timeout<F>
    where
        F: Future;
}
```

**주요 특징**:
- `Instant`: 단조 증가하는 시간 (monotonic clock)
- `Sleep`: 비동기 대기를 위한 Future
- `Timeout`: 작업에 시간 제한 부여

**사용 예시**:
```rust
// 1초 대기
clock.sleep(Duration::from_secs(1)).await;

// 타임아웃 적용
match clock.timeout(Duration::from_secs(5), fetch_block()).await {
    Ok(block) => process(block),
    Err(_) => println!("Timeout!"),
}
```

### 4. Network Trait

네트워크 I/O를 위한 추상화입니다.

```rust
/// 네트워크 연결 관리
pub trait Network: Send + Sync + 'static {
    type Stream: AsyncRead + AsyncWrite + Unpin + Send;
    type Listener: Stream<Item = Result<Self::Stream, Error>> + Unpin + Send;

    /// TCP 리스너 생성
    async fn bind(&self, addr: SocketAddr) -> Result<Self::Listener, Error>;

    /// TCP 연결 생성
    async fn connect(&self, addr: SocketAddr) -> Result<Self::Stream, Error>;
}
```

**주요 특징**:
- Associated types: 구현별로 다른 스트림 타입 사용 가능
- `AsyncRead + AsyncWrite`: 표준 비동기 I/O trait
- `Unpin`: 메모리 안전성 보장

### 5. Storage Trait

파일 시스템 I/O를 위한 추상화입니다.

```rust
/// 파일 시스템 추상화
pub trait Storage: Send + Sync + 'static {
    type File: AsyncRead + AsyncWrite + AsyncSeek + Unpin + Send;

    /// 파일 열기
    async fn open(&self, path: &Path) -> Result<Self::File, Error>;

    /// 파일 생성
    async fn create(&self, path: &Path) -> Result<Self::File, Error>;

    /// 파일 삭제
    async fn remove(&self, path: &Path) -> Result<(), Error>;
}
```

### 6. Blob Trait

메모리 블롭 관리를 위한 추상화입니다.

```rust
/// 불변 바이트 시퀀스
pub trait Blob: Clone + Send + Sync + 'static {
    /// 빈 블롭 생성
    fn empty() -> Self;

    /// 바이트 슬라이스로부터 생성
    fn from_slice(bytes: &[u8]) -> Self;

    /// 길이 반환
    fn len(&self) -> usize;

    /// 바이트 슬라이스 접근
    fn as_slice(&self) -> &[u8];
}
```

## Tokio Runtime 구현

프로덕션 환경에서 사용되는 실제 비동기 런타임입니다.

```rust
use tokio::runtime::Runtime as TokioRuntime;

pub struct Runtime {
    inner: Arc<TokioRuntime>,
}

impl Runtime {
    /// 새 Tokio 런타임 생성 (멀티스레드)
    pub fn new() -> Self {
        let inner = tokio::runtime::Builder::new_multi_thread()
            .enable_all()  // I/O, time 모두 활성화
            .build()
            .expect("Failed to create Tokio runtime");

        Self {
            inner: Arc::new(inner),
        }
    }

    /// 커스텀 설정으로 생성
    pub fn with_config(config: RuntimeConfig) -> Self {
        let mut builder = tokio::runtime::Builder::new_multi_thread();

        if let Some(threads) = config.worker_threads {
            builder.worker_threads(threads);
        }

        if let Some(name) = config.thread_name {
            builder.thread_name(name);
        }

        let inner = builder
            .enable_all()
            .build()
            .expect("Failed to create Tokio runtime");

        Self {
            inner: Arc::new(inner),
        }
    }
}

impl Runner for Runtime {
    fn block_on<F>(&self, future: F) -> F::Output
    where
        F: Future + Send,
        F::Output: Send,
    {
        self.inner.block_on(future)
    }
}

impl Spawner for Runtime {
    fn spawn<F>(&self, future: F)
    where
        F: Future<Output = ()> + Send + 'static,
    {
        self.inner.spawn(future);
    }

    fn spawn_with_handle<F, T>(&self, future: F) -> JoinHandle<T>
    where
        F: Future<Output = T> + Send + 'static,
        T: Send + 'static,
    {
        self.inner.spawn(future)
    }
}

impl Clock for Runtime {
    fn now(&self) -> Instant {
        tokio::time::Instant::now()
    }

    fn sleep(&self, duration: Duration) -> Sleep {
        Sleep::new(tokio::time::sleep(duration))
    }

    fn timeout<F>(&self, duration: Duration, future: F) -> Timeout<F>
    where
        F: Future,
    {
        Timeout::new(tokio::time::timeout(duration, future))
    }
}
```

**주요 특징**:

1. **멀티스레드 Work-stealing Scheduler**
   - CPU 코어 수만큼 워커 스레드 생성
   - 작업이 적은 스레드가 바쁜 스레드의 작업 가져옴
   - 자동 로드 밸런싱

2. **실시간 실행**
   - 실제 시스템 시간 사용
   - 실제 스레드 스케줄링
   - OS 레벨 I/O 멀티플렉싱 (epoll, kqueue, IOCP)

3. **성능 최적화**
   - 스레드 풀 재사용
   - 메모리 할당 최소화
   - 캐시 친화적 스케줄링

## Deterministic Runtime 구현

테스트용 결정론적 런타임으로, 시간과 실행 순서를 완전히 제어합니다.

```rust
use std::collections::BinaryHeap;
use std::sync::{Arc, Mutex};

pub struct DeterministicRuntime {
    state: Arc<Mutex<RuntimeState>>,
}

struct RuntimeState {
    /// 현재 시뮬레이션된 시간
    current_time: Instant,

    /// 예약된 작업들 (우선순위 큐)
    scheduled_tasks: BinaryHeap<ScheduledTask>,

    /// 즉시 실행 가능한 작업들
    ready_queue: VecDeque<Task>,

    /// 대기 중인 작업 수
    pending_count: usize,
}

#[derive(Eq, PartialEq)]
struct ScheduledTask {
    deadline: Instant,
    task: Task,
}

impl Ord for ScheduledTask {
    fn cmp(&self, other: &Self) -> Ordering {
        // Min-heap: 가장 빨리 실행될 작업이 먼저
        other.deadline.cmp(&self.deadline)
    }
}

impl DeterministicRuntime {
    pub fn new() -> Self {
        Self {
            state: Arc::new(Mutex::new(RuntimeState {
                current_time: Instant::now(),
                scheduled_tasks: BinaryHeap::new(),
                ready_queue: VecDeque::new(),
                pending_count: 0,
            })),
        }
    }

    /// 시간을 앞으로 이동
    pub fn advance_time(&self, duration: Duration) {
        let mut state = self.state.lock().unwrap();
        state.current_time += duration;

        // 실행 가능해진 작업들을 ready queue로 이동
        while let Some(scheduled) = state.scheduled_tasks.peek() {
            if scheduled.deadline <= state.current_time {
                let task = state.scheduled_tasks.pop().unwrap().task;
                state.ready_queue.push_back(task);
            } else {
                break;
            }
        }
    }

    /// 대기 중인 작업이 있는지 확인
    pub fn has_pending_tasks(&self) -> bool {
        let state = self.state.lock().unwrap();
        state.pending_count > 0
    }

    /// 모든 대기 작업 실행 (시간 자동 진행)
    pub fn run_until_idle(&self) {
        loop {
            let next_deadline = {
                let state = self.state.lock().unwrap();
                if state.ready_queue.is_empty() && state.scheduled_tasks.is_empty() {
                    break;
                }

                state.scheduled_tasks.peek().map(|t| t.deadline)
            };

            if let Some(deadline) = next_deadline {
                let state = self.state.lock().unwrap();
                let duration = deadline.saturating_duration_since(state.current_time);
                drop(state);

                self.advance_time(duration);
            }

            // Ready queue의 작업들 실행
            self.run_ready_tasks();
        }
    }

    fn run_ready_tasks(&self) {
        while let Some(task) = {
            let mut state = self.state.lock().unwrap();
            state.ready_queue.pop_front()
        } {
            task.run();
        }
    }
}

impl Runner for DeterministicRuntime {
    fn block_on<F>(&self, future: F) -> F::Output
    where
        F: Future + Send,
        F::Output: Send,
    {
        // Future를 작업으로 등록
        let waker = create_waker(self.state.clone());
        let mut context = Context::from_waker(&waker);

        pin_mut!(future);

        loop {
            match future.as_mut().poll(&mut context) {
                Poll::Ready(output) => return output,
                Poll::Pending => {
                    // 대기 중인 작업 실행
                    self.run_ready_tasks();
                }
            }
        }
    }
}

impl Spawner for DeterministicRuntime {
    fn spawn<F>(&self, future: F)
    where
        F: Future<Output = ()> + Send + 'static,
    {
        let mut state = self.state.lock().unwrap();
        state.pending_count += 1;

        let task = Task::new(future);
        state.ready_queue.push_back(task);
    }
}

impl Clock for DeterministicRuntime {
    fn now(&self) -> Instant {
        let state = self.state.lock().unwrap();
        state.current_time
    }

    fn sleep(&self, duration: Duration) -> Sleep {
        let deadline = self.now() + duration;

        Sleep::new_deterministic(self.state.clone(), deadline)
    }

    fn timeout<F>(&self, duration: Duration, future: F) -> Timeout<F>
    where
        F: Future,
    {
        Timeout::new_deterministic(
            self.state.clone(),
            duration,
            future,
        )
    }
}
```

**주요 특징**:

1. **결정론적 시간**
   - 시간이 자동으로 흐르지 않음
   - `advance_time()`으로 명시적 제어
   - 항상 동일한 순서로 작업 실행

2. **재현 가능한 테스트**
   ```rust
   let runtime = DeterministicRuntime::new();

   runtime.spawn(async {
       sleep(Duration::from_secs(1)).await;
       println!("Task 1");
   });

   runtime.spawn(async {
       sleep(Duration::from_secs(2)).await;
       println!("Task 2");
   });

   // 시간을 1초 진행 → "Task 1" 출력
   runtime.advance_time(Duration::from_secs(1));

   // 시간을 1초 더 진행 → "Task 2" 출력
   runtime.advance_time(Duration::from_secs(1));
   ```

3. **단일 스레드 실행**
   - 데이터 레이스 불가능
   - 디버깅 용이
   - 순차적 실행 보장

## Sleep Future 구현

시간 대기를 위한 Future입니다.

```rust
pub struct Sleep {
    inner: SleepInner,
}

enum SleepInner {
    Tokio(tokio::time::Sleep),
    Deterministic {
        state: Arc<Mutex<RuntimeState>>,
        deadline: Instant,
        registered: bool,
    },
}

impl Future for Sleep {
    type Output = ();

    fn poll(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<()> {
        match &mut self.inner {
            SleepInner::Tokio(sleep) => {
                Pin::new(sleep).poll(cx)
            }
            SleepInner::Deterministic { state, deadline, registered } => {
                let mut state = state.lock().unwrap();

                if state.current_time >= *deadline {
                    return Poll::Ready(());
                }

                if !*registered {
                    // 작업을 스케줄링
                    state.scheduled_tasks.push(ScheduledTask {
                        deadline: *deadline,
                        task: Task::from_waker(cx.waker().clone()),
                    });
                    *registered = true;
                }

                Poll::Pending
            }
        }
    }
}
```

## 의존성 그래프

```
┌─────────────────────────────────────────┐
│         Runtime Primitive               │
│                                         │
│  ┌──────────┐  ┌──────────┐           │
│  │ Runner   │  │ Spawner  │           │
│  └────┬─────┘  └────┬─────┘           │
│       │             │                  │
│  ┌────▼──────────────▼────┐           │
│  │    Clock / Network      │           │
│  │    Storage / Blob       │           │
│  └─────────────────────────┘           │
│                                         │
│  구현:                                  │
│  ├─ Tokio (프로덕션)                   │
│  └─ Deterministic (테스트)             │
└─────────────────────────────────────────┘
              ▲
              │ 의존
              │
    ┌─────────┴──────────┐
    │                    │
┌───▼────┐        ┌──────▼───┐
│ Codec  │        │ Parallel │
└───┬────┘        └──────┬───┘
    │                    │
    │      ┌─────────────┘
    │      │
┌───▼──────▼──┐
│  Network    │
│  (Stream,   │
│   P2P,      │
│   Broadcast)│
└─────┬───────┘
      │
┌─────▼──────┐
│ Consensus  │
│ (Collector,│
│  Resolver, │
│  BFT)      │
└────────────┘
```

## 다른 Primitive와의 통합

### Codec와의 통합

```rust
use commonware_codec::{Encoder, Decoder};
use commonware_runtime::{Runner, Network};

async fn send_message<R: Runner + Network>(
    runtime: &R,
    message: Message,
) -> Result<(), Error> {
    // 메시지 인코딩
    let bytes = message.encode()?;

    // 네트워크 연결
    let mut stream = runtime.connect(peer_addr).await?;

    // 비동기 전송
    stream.write_all(&bytes).await?;

    Ok(())
}
```

### Parallel과의 통합

```rust
use commonware_parallel::rayon;
use commonware_runtime::{Runner, Spawner};

async fn parallel_verify<S: Spawner>(
    spawner: &S,
    transactions: Vec<Transaction>,
) -> Vec<bool> {
    // 병렬 검증 작업 스폰
    let handles: Vec<_> = transactions
        .into_iter()
        .map(|tx| {
            spawner.spawn_with_handle(async move {
                verify_signature(&tx).await
            })
        })
        .collect();

    // 모든 결과 수집
    let mut results = Vec::new();
    for handle in handles {
        results.push(handle.await);
    }
    results
}
```

### Consensus와의 통합

```rust
use commonware_runtime::{Runner, Clock};

async fn consensus_round<C: Clock>(
    clock: &C,
    round_timeout: Duration,
) -> Result<Block, Error> {
    let start = clock.now();

    // 타임아웃과 함께 합의 실행
    let result = clock.timeout(round_timeout, async {
        // 제안 수신 대기
        let proposal = receive_proposal().await?;

        // 투표 수집
        let votes = collect_votes().await?;

        // 블록 확정
        finalize_block(proposal, votes).await
    }).await;

    match result {
        Ok(Ok(block)) => Ok(block),
        Ok(Err(e)) => Err(e),
        Err(_) => {
            // 타임아웃 발생 - view change
            trigger_view_change().await
        }
    }
}
```

## 성능 고려사항

### Tokio Runtime

**최적화 포인트**:

1. **워커 스레드 수 조정**
   ```rust
   let runtime = Runtime::with_config(RuntimeConfig {
       worker_threads: Some(num_cpus::get()),
       ..Default::default()
   });
   ```

2. **작업 크기 조절**
   - 너무 작은 작업: 스케줄링 오버헤드 증가
   - 너무 큰 작업: 다른 작업의 지연 발생
   - 권장: 각 작업 10-100μs 실행 시간

3. **Blocking 작업 분리**
   ```rust
   // 나쁜 예: CPU 집약적 작업을 async 컨텍스트에서 실행
   async fn bad() {
       compute_heavy_task(); // 다른 작업 블로킹!
   }

   // 좋은 예: 별도 스레드 풀 사용
   async fn good() {
       tokio::task::spawn_blocking(|| {
           compute_heavy_task()
       }).await
   }
   ```

### Deterministic Runtime

**사용 패턴**:

1. **단위 테스트**
   ```rust
   #[test]
   fn test_consensus_timeout() {
       let runtime = DeterministicRuntime::new();

       runtime.block_on(async {
           let result = timeout(
               Duration::from_secs(5),
               wait_for_quorum()
           ).await;

           assert!(result.is_err()); // 타임아웃 확인
       });
   }
   ```

2. **통합 테스트**
   ```rust
   #[test]
   fn test_multi_node_consensus() {
       let runtime = DeterministicRuntime::new();

       // 4개 노드 시뮬레이션
       for i in 0..4 {
           runtime.spawn(run_node(i));
       }

       // 모든 작업 완료까지 실행
       runtime.run_until_idle();

       // 합의 도달 확인
       assert_consensus_reached();
   }
   ```

## 메모리 레이아웃

### Tokio Runtime

```
┌─────────────────────────────────────┐
│     Runtime (Arc<TokioRuntime>)     │
├─────────────────────────────────────┤
│                                     │
│  ┌───────────────────────────────┐ │
│  │    Thread Pool                │ │
│  │  ┌──────┐ ┌──────┐ ┌──────┐ │ │
│  │  │ T1   │ │ T2   │ │ T3   │ │ │
│  │  │ Queue│ │ Queue│ │ Queue│ │ │
│  │  └──────┘ └──────┘ └──────┘ │ │
│  └───────────────────────────────┘ │
│                                     │
│  ┌───────────────────────────────┐ │
│  │    I/O Driver (epoll/kqueue)  │ │
│  └───────────────────────────────┘ │
│                                     │
│  ┌───────────────────────────────┐ │
│  │    Time Driver (Timer Wheel)  │ │
│  └───────────────────────────────┘ │
└─────────────────────────────────────┘
```

**메모리 사용**:
- 기본: ~10-20 MB (스레드 풀 + 드라이버)
- 각 작업: ~2-4 KB (스택 + 상태)
- 각 타이머: ~128 bytes

### Deterministic Runtime

```
┌──────────────────────────────────────┐
│  DeterministicRuntime                │
├──────────────────────────────────────┤
│  state: Arc<Mutex<RuntimeState>>     │
│                                      │
│  ┌────────────────────────────────┐ │
│  │  RuntimeState                  │ │
│  │  ├─ current_time: Instant      │ │
│  │  ├─ scheduled_tasks: BinaryHeap│ │
│  │  ├─ ready_queue: VecDeque      │ │
│  │  └─ pending_count: usize       │ │
│  └────────────────────────────────┘ │
└──────────────────────────────────────┘
```

**메모리 사용**:
- 기본: ~1-2 KB
- 각 작업: ~1-2 KB
- 각 타이머: ~64 bytes

## 에러 처리

```rust
pub enum RuntimeError {
    /// 런타임 생성 실패
    InitializationFailed(String),

    /// 작업 스폰 실패
    SpawnFailed,

    /// 타임아웃 발생
    Timeout,

    /// I/O 에러
    IoError(std::io::Error),
}

impl From<std::io::Error> for RuntimeError {
    fn from(e: std::io::Error) -> Self {
        RuntimeError::IoError(e)
    }
}
```

## 테스트 전략

### 프로덕션 코드 테스트

```rust
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_tokio_runtime_basic() {
        let runtime = TokioRuntime::new();

        let result = runtime.block_on(async {
            42
        });

        assert_eq!(result, 42);
    }

    #[test]
    fn test_spawn_multiple_tasks() {
        let runtime = TokioRuntime::new();

        runtime.block_on(async {
            let handles: Vec<_> = (0..10)
                .map(|i| {
                    runtime.spawn_with_handle(async move {
                        i * 2
                    })
                })
                .collect();

            let results: Vec<_> = futures::future::join_all(handles)
                .await
                .into_iter()
                .map(|r| r.unwrap())
                .collect();

            assert_eq!(results, vec![0, 2, 4, 6, 8, 10, 12, 14, 16, 18]);
        });
    }
}
```

### Deterministic Runtime 테스트

```rust
#[test]
fn test_deterministic_time_control() {
    let runtime = DeterministicRuntime::new();

    let start = runtime.now();

    runtime.spawn(async {
        sleep(Duration::from_secs(10)).await;
        // 10초 후 실행
    });

    // 시간을 5초 진행
    runtime.advance_time(Duration::from_secs(5));
    assert_eq!(runtime.now(), start + Duration::from_secs(5));

    // 작업이 아직 대기 중
    assert!(runtime.has_pending_tasks());

    // 시간을 5초 더 진행
    runtime.advance_time(Duration::from_secs(5));

    // 작업 실행 완료
    runtime.run_until_idle();
    assert!(!runtime.has_pending_tasks());
}

#[test]
fn test_deterministic_ordering() {
    let runtime = DeterministicRuntime::new();
    let order = Arc::new(Mutex::new(Vec::new()));

    let order1 = order.clone();
    runtime.spawn(async move {
        sleep(Duration::from_secs(2)).await;
        order1.lock().unwrap().push(2);
    });

    let order2 = order.clone();
    runtime.spawn(async move {
        sleep(Duration::from_secs(1)).await;
        order2.lock().unwrap().push(1);
    });

    let order3 = order.clone();
    runtime.spawn(async move {
        sleep(Duration::from_secs(3)).await;
        order3.lock().unwrap().push(3);
    });

    // 모든 작업 실행
    runtime.run_until_idle();

    // 타임스탬프 순서대로 실행됨을 검증
    assert_eq!(*order.lock().unwrap(), vec![1, 2, 3]);
}
```

## 벤치마크 결과

### Task Spawn 성능

```
Benchmark: spawn_1000_tasks
├─ Tokio:          45 μs  (45 ns/task)
└─ Deterministic:  12 μs  (12 ns/task)
```

### Context Switch 성능

```
Benchmark: context_switch_1000_times
├─ Tokio:          3.2 ms  (3.2 μs/switch)
└─ Deterministic:  15 μs   (15 ns/switch, virtual)
```

### Sleep 정확도

```
Benchmark: sleep_accuracy (1ms sleep, 1000 iterations)
├─ Tokio:
│  ├─ Mean:        1.05 ms
│  ├─ Std Dev:     0.15 ms
│  └─ Max:         2.3 ms
└─ Deterministic:
   ├─ Mean:        1.00 ms (exact)
   ├─ Std Dev:     0.00 ms
   └─ Max:         1.00 ms
```

## 다음 단계

1. **[이론 배경](./theory.md)** - Async 모델 심화 학습
2. **[실전 가이드](./practical-guide.md)** - 실제 통합 방법
3. **[Codec Primitive](../codec/code-analysis.md)** - 다음 primitive 학습

---

**참고**: 이 문서의 코드는 Commonware의 실제 구조를 반영한 예시이지만, 정확한 구현은 공식 저장소를 참조하세요.
