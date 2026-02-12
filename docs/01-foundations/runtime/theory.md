# Runtime Primitive 이론적 배경

이 문서는 Commonware Runtime의 이론적 기초와 설계 철학을 설명합니다.

## 목차

1. [비동기 프로그래밍 기초](#비동기-프로그래밍-기초)
2. [Async/Await 모델](#asyncawait-모델)
3. [Work-stealing Scheduler](#work-stealing-scheduler)
4. [결정론적 테스팅](#결정론적-테스팅)
5. [Tokio와의 비교](#tokio와의-비교)
6. [시간과 스케줄링](#시간과-스케줄링)

## 비동기 프로그래밍 기초

### 동기 vs 비동기

**동기 프로그래밍**:
```rust
// 블로킹: I/O 완료까지 스레드가 대기
let data = read_from_network(); // CPU 유휴 상태
process(data);
```

**문제점**:
- I/O 대기 중 CPU가 아무 일도 하지 않음
- 많은 연결을 처리하려면 많은 스레드 필요
- 스레드는 비용이 큼 (각 1-2 MB 스택 메모리)

**비동기 프로그래밍**:
```rust
// 논블로킹: I/O 대기 중 다른 작업 수행
let future = read_from_network(); // 즉시 반환

// I/O 완료될 때까지 다른 작업 수행
while !future.is_ready() {
    do_other_work();
}

let data = future.await;
process(data);
```

**장점**:
- I/O 대기 중 CPU 활용
- 적은 스레드로 많은 연결 처리 (C10K 문제 해결)
- 메모리 효율적 (작업당 ~2KB)

### 왜 블록체인에서 비동기가 중요한가?

블록체인 노드는 다음을 동시에 처리해야 합니다:

1. **네트워크 I/O**
   - 수백 개의 피어 연결 유지
   - 메시지 송수신
   - 블록 및 트랜잭션 전파

2. **디스크 I/O**
   - 블록 저장/로드
   - 상태 읽기/쓰기
   - 로그 기록

3. **CPU 집약적 작업**
   - 서명 검증
   - 해시 계산
   - 머클 루트 생성

4. **타이머 기반 작업**
   - 합의 라운드 타임아웃
   - 주기적 동기화
   - Heartbeat 전송

**동기 모델**: 각 작업마다 스레드 필요 → 수백 개 스레드 → 메모리 부족 & 컨텍스트 스위치 오버헤드

**비동기 모델**: 몇 개의 스레드로 수천 개 작업 처리 → 효율적

## Async/Await 모델

### Future Trait

Rust의 비동기는 `Future` trait를 기반으로 합니다.

```rust
pub trait Future {
    type Output;

    fn poll(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Self::Output>;
}

pub enum Poll<T> {
    Ready(T),    // 작업 완료
    Pending,     // 아직 대기 중
}
```

**핵심 개념**:
- `poll()`: "작업이 완료됐나요?" 확인
- `Poll::Ready(value)`: "네, 결과는 이것입니다"
- `Poll::Pending`: "아니요, 나중에 다시 확인하세요"

### Poll 기반 실행 모델

```rust
async fn example() -> i32 {
    let x = fetch_data().await;  // Future 1
    let y = compute(x).await;    // Future 2
    y
}
```

**내부 동작**:

```rust
// 컴파일러가 생성하는 상태 머신
enum ExampleFuture {
    State0,                      // 초기 상태
    State1 { future: FetchFuture },  // fetch_data() 대기
    State2 { x: Data, future: ComputeFuture }, // compute() 대기
    Done,                        // 완료
}

impl Future for ExampleFuture {
    type Output = i32;

    fn poll(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<i32> {
        loop {
            match *self {
                State0 => {
                    // fetch_data() 시작
                    let future = fetch_data();
                    *self = State1 { future };
                }
                State1 { ref mut future } => {
                    match Pin::new(future).poll(cx) {
                        Poll::Ready(x) => {
                            // fetch 완료, compute() 시작
                            let compute_future = compute(x);
                            *self = State2 { x, future: compute_future };
                        }
                        Poll::Pending => return Poll::Pending,
                    }
                }
                State2 { ref mut future, .. } => {
                    match Pin::new(future).poll(cx) {
                        Poll::Ready(y) => {
                            *self = Done;
                            return Poll::Ready(y);
                        }
                        Poll::Pending => return Poll::Pending,
                    }
                }
                Done => panic!("Polled after completion"),
            }
        }
    }
}
```

**특징**:
- **Zero-cost abstraction**: async/await는 컴파일 시 최적화됨
- **State machine**: 각 `.await`가 상태 전이점
- **Stack-less**: Future는 힙에 저장 (작은 크기)

### Waker와 Reactor 패턴

Future가 `Poll::Pending`을 반환하면, 언제 다시 `poll()` 해야 할까요?

**Waker 메커니즘**:

```rust
// 1. I/O 작업 등록
let mut socket = TcpStream::connect(addr);

// 2. Waker 등록
cx.waker().wake_by_ref();

// 3. I/O 완료 시 Waker 호출
reactor.on_ready(socket, || {
    waker.wake();  // Runtime에 "다시 poll하세요" 알림
});
```

**Reactor 패턴**:

```
┌─────────────────────────────────────┐
│           Runtime                   │
│                                     │
│  ┌──────────────────────────────┐  │
│  │    Executor (Task Queue)     │  │
│  │  ┌─────┐ ┌─────┐ ┌─────┐    │  │
│  │  │Task1│ │Task2│ │Task3│    │  │
│  │  └──┬──┘ └──┬──┘ └──┬──┘    │  │
│  │     │       │       │         │  │
│  │     └───────┴───────┘         │  │
│  │             │                  │  │
│  │             ▼ poll()           │  │
│  └──────────────────────────────┘  │
│             ▲                       │
│             │ wake()                │
│  ┌──────────┴─────────────────┐   │
│  │   Reactor (I/O Driver)      │   │
│  │  ┌─────────────────────┐   │   │
│  │  │  epoll / kqueue     │   │   │
│  │  │  (OS I/O multiplex) │   │   │
│  │  └─────────────────────┘   │   │
│  └─────────────────────────────┘   │
└─────────────────────────────────────┘
```

**동작 흐름**:
1. Executor가 Task1을 `poll()`
2. Task1이 소켓 읽기 시도 → 데이터 없음
3. Reactor에 소켓과 Waker 등록
4. Task1이 `Poll::Pending` 반환
5. Executor가 Task2를 `poll()` (CPU 활용)
6. OS가 소켓에 데이터 도착 알림 (epoll)
7. Reactor가 Waker 호출
8. Executor가 Task1을 다시 `poll()`
9. Task1이 데이터 읽고 `Poll::Ready(data)` 반환

## Work-stealing Scheduler

Tokio가 사용하는 스케줄링 알고리즘입니다.

### 기본 아이디어

**문제**: N개의 워커 스레드와 M개의 작업이 있을 때, 어떻게 균등하게 분배할까?

**단순 접근** (Global Queue):
```
┌──────────────────────────┐
│   Global Task Queue      │
│  [T1, T2, T3, T4, T5]    │
└────┬─────────────────────┘
     │
     ├──────┬──────┬──────┐
     ▼      ▼      ▼      ▼
   Thread1 Thread2 Thread3 Thread4
```

**문제점**:
- Global queue 접근 시 lock 필요
- Lock contention으로 성능 저하
- Cache miss 증가

**Work-stealing 접근**:
```
Thread1            Thread2            Thread3
┌─────────┐       ┌─────────┐       ┌─────────┐
│ Local Q │       │ Local Q │       │ Local Q │
│ [T1,T2] │       │ [T3,T4] │       │ [T5]    │
└────┬────┘       └────┬────┘       └────┬────┘
     │                 │                 │
     │                 │    (T3,T4 완료) │
     │                 │                 │
     │                 │  ◄──── steal ───┘
     │                 │  T5 가져옴
     ▼                 ▼
   Busy              Busy             Idle
```

**장점**:
- 대부분의 경우 local queue 접근 (lock-free)
- Load balancing 자동화
- Cache locality 향상

### 구현 상세

```rust
struct WorkerThread {
    // Local task queue (lock-free LIFO)
    local_queue: Worker<Task>,

    // 다른 워커들의 queue 참조
    stealers: Vec<Stealer<Task>>,
}

impl WorkerThread {
    fn run(&self) {
        loop {
            // 1. Local queue에서 작업 가져오기 (LIFO)
            if let Some(task) = self.local_queue.pop() {
                task.run();
                continue;
            }

            // 2. Local queue 비었으면 다른 워커에서 훔치기
            for stealer in &self.stealers {
                if let Some(task) = stealer.steal() {
                    task.run();
                    continue;
                }
            }

            // 3. 모든 queue가 비었으면 대기
            self.sleep_until_work_available();
        }
    }
}
```

**LIFO vs FIFO**:
- **Local queue: LIFO** (Last In First Out)
  - 최근 생성된 작업 먼저 실행
  - Cache hot한 데이터 활용
- **Steal: FIFO** (First In First Out)
  - 오래된 작업 훔치기
  - 큰 작업을 다른 워커에게 분배

### 성능 특성

**이론적 복잡도**:
- Task spawn: O(1) amortized
- Task execution: O(1)
- Work stealing: O(n) worst case (n = 워커 수)

**실제 측정**:
```
Operation                    Latency
─────────────────────────────────────
Local task push             ~20 ns
Local task pop              ~20 ns
Remote task steal           ~100 ns
Context switch              ~2-5 μs
```

## 결정론적 테스팅

### 분산 시스템 테스트의 어려움

블록체인 같은 분산 시스템은 다음 문제로 테스트가 어렵습니다:

1. **Non-determinism**: 스레드 스케줄링이 OS에 의존
2. **Timing issues**: 네트워크 지연, 타임아웃
3. **Rare bugs**: 경쟁 조건은 드물게 발생

**예시**:
```rust
// Node A
async fn node_a() {
    send_message(B, "vote").await;
    sleep(Duration::from_millis(100)).await;
    let response = receive_message().await;
}

// Node B
async fn node_b() {
    let msg = receive_message().await;
    sleep(Duration::from_millis(50)).await;
    send_message(A, "ack").await;
}
```

**실제 실행**:
- 실행 1: A → B (80ms), B → A (60ms) → 성공
- 실행 2: A → B (120ms), B → A (50ms) → 타임아웃
- 실행 3: A → B (90ms), B → A (70ms) → 성공

**문제**: 버그가 간헐적으로만 발생 → 재현 불가능

### Deterministic Runtime의 해결책

**핵심 아이디어**: 시간과 스케줄링을 완전히 제어

```rust
// Deterministic Runtime 사용
let runtime = DeterministicRuntime::new();

runtime.spawn(node_a());
runtime.spawn(node_b());

// 시간을 명시적으로 진행
runtime.advance_time(Duration::from_millis(50));  // 정확히 50ms
runtime.run_ready_tasks();

runtime.advance_time(Duration::from_millis(50));  // 정확히 50ms 더
runtime.run_ready_tasks();

// 결과: 항상 동일한 순서로 실행됨
```

### 결정론적 시간

**실제 시간**:
```
t=0ms    t=45ms   t=103ms  t=157ms
  │        │        │        │
  ├────────┼────────┼────────┤
  Event1   Event2   Event3   Event4

(OS 스케줄링에 의존, 매번 다름)
```

**결정론적 시간**:
```
t=0ms    t=50ms   t=100ms  t=150ms
  │        │        │        │
  ├────────┼────────┼────────┤
  Event1   Event2   Event3   Event4

(명시적 제어, 항상 동일)
```

**구현**:
```rust
struct DeterministicClock {
    current_time: Instant,
    scheduled: BinaryHeap<(Instant, Task)>,
}

impl DeterministicClock {
    fn advance_time(&mut self, duration: Duration) {
        self.current_time += duration;

        // 실행 가능해진 모든 작업을 깨움
        while let Some((deadline, task)) = self.scheduled.peek() {
            if *deadline <= self.current_time {
                let (_, task) = self.scheduled.pop().unwrap();
                task.wake();
            } else {
                break;
            }
        }
    }

    fn sleep(&mut self, duration: Duration) -> impl Future<Output = ()> {
        let deadline = self.current_time + duration;
        // 작업을 스케줄링하고 Future 반환
        schedule_task(deadline)
    }
}
```

### 테스트 시나리오 예시

**시나리오**: 합의 타임아웃 테스트

```rust
#[test]
fn test_consensus_timeout() {
    let runtime = DeterministicRuntime::new();

    // 4개 노드 시뮬레이션
    let nodes = (0..4).map(|i| {
        runtime.spawn(async move {
            run_consensus_node(i).await
        })
    }).collect::<Vec<_>>();

    // 정상 케이스: 1초 안에 합의 도달
    runtime.advance_time(Duration::from_millis(200));
    runtime.run_ready_tasks();
    assert!(consensus_reached());

    // 비정상 케이스: Leader 실패
    kill_node(0);

    // View change 타임아웃 (5초)
    runtime.advance_time(Duration::from_secs(5));
    runtime.run_ready_tasks();

    // 새 leader 선출됨
    assert_eq!(get_current_leader(), 1);

    // 합의 재개
    runtime.advance_time(Duration::from_millis(200));
    runtime.run_ready_tasks();
    assert!(consensus_reached());
}
```

**장점**:
- 항상 동일한 순서로 실행
- 빠른 테스트 (실제 시간 대기 불필요)
- 엣지 케이스 쉽게 재현

## Tokio와의 비교

### 직접 Tokio 사용 시

```rust
use tokio::runtime::Runtime;

fn main() {
    let runtime = Runtime::new().unwrap();

    runtime.block_on(async {
        // 애플리케이션 코드
        run_blockchain_node().await;
    });
}
```

**문제점**:
1. Tokio에 강하게 결합
2. 테스트가 실제 시간에 의존
3. 다른 런타임으로 교체 불가능

### Runtime Trait 추상화 사용 시

```rust
use commonware_runtime::{Runner, Clock};

fn run_node<R: Runner + Clock>(runtime: R) {
    runtime.block_on(async {
        // 애플리케이션 코드
        run_blockchain_node(&runtime).await;
    });
}

// 프로덕션
fn main() {
    let runtime = TokioRuntime::new();
    run_node(runtime);
}

// 테스트
#[test]
fn test_node() {
    let runtime = DeterministicRuntime::new();
    run_node(runtime);
}
```

**장점**:
1. 구현 독립적
2. 테스트 가능
3. 유연성

### 추상화 비용

**Tokio 직접 사용**:
- Function call: direct
- Inlining: full
- 성능: 100%

**Runtime Trait 사용**:
- Function call: dynamic dispatch (vtable)
- Inlining: limited
- 성능: ~98% (벤치마크 기준)

**결론**: 추상화 비용(~2%)보다 테스트 가능성의 이점이 훨씬 큼

## 시간과 스케줄링

### 물리적 시간 vs 논리적 시간

**물리적 시간** (Wall-clock time):
- 실제 경과 시간
- OS에서 제공
- Non-monotonic (시계 조정 시 역행 가능)

**논리적 시간** (Monotonic time):
- 단조 증가 보장
- 상대적 시간 측정
- 타임아웃, 벤치마크에 적합

**Rust 표현**:
```rust
// 물리적 시간
let wall_time = std::time::SystemTime::now();

// 논리적 시간
let monotonic_time = std::time::Instant::now();
```

### Timer Wheel

효율적인 타이머 관리를 위한 자료구조입니다.

**단순 접근** (List):
```
Timers: [(100ms, T1), (200ms, T2), (150ms, T3)]

Check every 10ms:
- Is T1 ready? No (90ms left)
- Is T2 ready? No (190ms left)
- Is T3 ready? No (140ms left)

→ O(n) per check, inefficient
```

**Timer Wheel**:
```
    Wheel (64 slots, 10ms per slot)
    ┌───┬───┬───┬───┬───┬───┬───┐
    │ 0 │ 1 │ 2 │ 3 │ 4 │ 5 │...│
    └─┬─┴───┴─┬─┴───┴─┬─┴───┴───┘
      │       │       │
      T1      T3      T2
    (10ms)  (30ms)  (50ms)

Current time: 0ms
Advance to slot 3 (30ms):
- Check slot 3: T3 ready! → wake
- O(1) per ready timer
```

**계층적 Timer Wheel**:
```
Level 1: 0-639ms (10ms slots)
Level 2: 640ms-40s (640ms slots)
Level 3: 40s-42min (40s slots)

Timer at 5 minutes:
→ Insert to Level 3
→ When reaching Level 2 range, move down
→ When reaching Level 1 range, move down
```

### 스케줄링 공정성

**FIFO (First In First Out)**:
- 공정하지만 latency 증가
- 긴 작업이 짧은 작업 블로킹

**Priority-based**:
- 중요 작업 우선 처리
- Starvation 위험

**Work-stealing**:
- 자동 load balancing
- 공정성과 성능의 균형

**Commonware의 선택**: Work-stealing (Tokio)
- 일반적으로 가장 효율적
- 추가 우선순위는 애플리케이션 레벨에서 구현

## 백프레셔 (Backpressure)

### 문제 정의

**시나리오**: 네트워크에서 초당 10,000개 메시지 수신, 처리는 초당 1,000개만 가능

**Without backpressure**:
```
Messages: 10,000/s → [Queue] → Processing: 1,000/s
                         ↓
                   Queue grows
                  → Memory exhausted
                  → System crash
```

**With backpressure**:
```
Messages: 10,000/s → [Queue (size: 1000)] → Processing: 1,000/s
                         ↓ (full)
                    Block sender
                    or Drop messages
```

### 구현 방법

**1. Bounded channels**:
```rust
let (tx, rx) = mpsc::channel(1000); // 최대 1000개

// Sender는 queue가 가득 차면 대기
tx.send(msg).await?; // Blocks when full
```

**2. Semaphore**:
```rust
let semaphore = Arc::new(Semaphore::new(100)); // 최대 100 동시 작업

async fn process_with_limit(sem: Arc<Semaphore>, data: Data) {
    let _permit = sem.acquire().await; // 자리 없으면 대기
    process(data).await;
    // permit dropped → 자리 해제
}
```

**3. Rate limiting**:
```rust
let rate_limiter = RateLimiter::new(1000); // 초당 1000개

for msg in messages {
    rate_limiter.wait().await; // 속도 제한
    process(msg).await;
}
```

### Consensus에서의 백프레셔

```rust
async fn handle_consensus_messages<R: Runtime>(
    runtime: &R,
    receiver: Receiver<ConsensusMsg>,
) {
    // Bounded channel로 백프레셔 적용
    let (processed_tx, processed_rx) = mpsc::channel(100);

    // 메시지 수신
    runtime.spawn(async move {
        while let Some(msg) = receiver.recv().await {
            // Channel이 가득 차면 자동으로 대기
            processed_tx.send(msg).await;
        }
    });

    // 메시지 처리
    while let Some(msg) = processed_rx.recv().await {
        match msg {
            ConsensusMsg::Proposal(p) => handle_proposal(p).await,
            ConsensusMsg::Vote(v) => handle_vote(v).await,
        }
    }
}
```

## 성능 모델

### Latency vs Throughput

**Latency** (지연 시간):
- 단일 작업 완료 시간
- 예: "블록 검증에 10ms"

**Throughput** (처리량):
- 단위 시간당 처리량
- 예: "초당 10,000 트랜잭션"

**Trade-off**:
```
Low latency:
- 작업 즉시 처리
- 컨텍스트 스위치 빈번
- Throughput 감소

High throughput:
- Batching 사용
- 컨텍스트 스위치 감소
- Latency 증가
```

### Little's Law

```
L = λ × W

L: 시스템 내 평균 작업 수
λ: 초당 도착률
W: 평균 처리 시간
```

**예시**:
- 초당 1,000 트랜잭션 도착
- 각 트랜잭션 처리 10ms
- 평균 시스템 내 작업: 1,000 × 0.01 = 10개

**최적화**:
- W 감소 (처리 속도 향상) → L 감소 → 메모리 사용 감소
- Queue 크기 제한 → L 제한 → 백프레셔 발동

## 메모리 모델

### Async Task 메모리 레이아웃

```rust
async fn example() {
    let a = fetch().await;    // 32 bytes
    let b = compute(a).await; // 64 bytes
    process(b).await;         // 128 bytes
}
```

**State machine size**:
```
State 0: 0 bytes (초기)
State 1: 32 bytes (a 저장)
State 2: 64 bytes (b 저장)
State 3: 128 bytes (c 저장)

Max: 128 bytes
```

**vs Thread stack**:
```
Thread stack: 1-2 MB (고정)
Future: ~100-200 bytes (변동)

1000 connections:
- Threads: 1-2 GB
- Futures: ~200 KB

비율: 5,000-10,000x 효율적
```

### Zero-copy I/O

```rust
// Copy 방식 (비효율적)
let buffer = vec![0u8; 4096];
socket.read(&mut buffer).await?;
let data = buffer.clone(); // 복사!
process(data);

// Zero-copy 방식
let buffer = socket.read_exact_bytes(4096).await?;
process(buffer); // 소유권 이전, 복사 없음
```

## 다음 단계

1. **[실전 가이드](./practical-guide.md)** - 실제 사용 방법
2. **[Codec 이론](../codec/theory.md)** - 직렬화 이론
3. **[Parallel 이론](../parallel/theory.md)** - 병렬 처리 이론

## 참고 자료

### 논문
- "Work-Stealing Scheduling" - Robert D. Blumofe, Charles E. Leiserson
- "Tokio: A Fast I/O System for Rust" - Carl Lerche
- "Async/Await in Rust" - Rust RFC 2394

### 온라인 리소스
- [Rust Async Book](https://rust-lang.github.io/async-book/)
- [Tokio Tutorial](https://tokio.rs/tokio/tutorial)
- [Jon Gjengset's Async Streams](https://www.youtube.com/watch?v=9_3krAQtD2k)

---

**학습 시간**: 3-4시간
**난이도**: ⭐⭐⭐☆☆ (중급-고급)
