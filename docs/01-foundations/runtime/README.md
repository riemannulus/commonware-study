# Runtime Primitive 개요

**Runtime**은 Commonware의 가장 기초적인 primitive로, 비동기 작업 실행과 리소스 관리를 담당합니다. 모든 상위 계층(Cryptography, Network, Consensus 등)은 Runtime 위에서 동작합니다.

## 왜 Runtime Primitive가 필요한가?

블록체인 시스템은 본질적으로 **동시에 수많은 작업을 처리**해야 합니다:

- 네트워크에서 메시지 수신
- 블록 검증
- 트랜잭션 실행
- 합의 프로토콜 참여
- 피어와의 통신 유지

이러한 작업들을 효율적으로 관리하려면 **추상화된 실행 환경**이 필요합니다. Runtime은 다음을 제공합니다:

1. **작업 스케줄링**: 어떤 작업을 언제 실행할지 결정
2. **리소스 관리**: CPU, 메모리, I/O를 효율적으로 활용
3. **결정론적 테스트**: 재현 가능한 방식으로 시스템 테스트
4. **감독 트리(Supervision Tree)**: 작업 계층 및 자동 정리

## 핵심 개념

### 1. Runner Trait

런타임을 시작하고 루트 작업에 Context를 제공하는 진입점입니다.

```rust
pub trait Runner {
    fn start<F, Fut>(self, f: F) -> Fut::Output
    where
        F: FnOnce(Context) -> Fut,
        Fut: Future;
}
```

**역할**:
- 런타임 시작 및 Context 생성
- 루트 작업 실행
- 모든 하위 작업 완료 시 종료

### 2. Spawner Trait

새로운 비동기 작업을 생성하고 감독 트리를 관리하는 인터페이스입니다.

```rust
pub trait Spawner: Clone {
    fn spawn<F, Fut, T>(self, f: F) -> Handle<T>
    where
        F: FnOnce(Context) -> Fut,
        Fut: Future<Output = T>;

    fn dedicated(self) -> Self;    // 전용 스레드에서 실행
    fn shared(self, blocking: bool) -> Self;  // 공유 풀에서 실행
    fn stop(&self, value: Option<T>, timeout: Duration);  // 종료 신호
    fn stopped(&self) -> Signal;   // 종료 감지
}
```

**역할**:
- 백그라운드 작업 생성
- 감독 트리 관리 (부모 abort → 자식 abort)
- 작업 실행 모드 선택 (dedicated/shared)
- 우아한 종료(graceful shutdown) 조율

### 3. Clock Trait

시간 관리를 추상화한 인터페이스입니다.

```rust
pub trait Clock {
    fn current(&self) -> SystemTime;
    fn sleep(&self, duration: Duration) -> impl Future<Output = ()>;
    fn sleep_until(&self, deadline: SystemTime) -> impl Future<Output = ()>;
    fn timeout<F: Future>(&self, duration: Duration, f: F) -> impl Future<Output = Result<F::Output, Elapsed>>;
}
```

**역할**:
- 현재 시간 제공
- 타이머 및 지연 실행
- 타임아웃 래퍼
- **결정론적 시간** (테스트용)

### 4. 두 가지 구현

Commonware Runtime은 두 가지 구현을 제공합니다:

| 구현 | 모듈 | 용도 | 안정성 |
|------|------|------|--------|
| **tokio::Runner** | `commonware_runtime::tokio` | 프로덕션 | BETA |
| **deterministic::Runner** | `commonware_runtime::deterministic` | 테스트 | ALPHA |

### 5. 추가 Traits

Runtime은 다음 traits도 제공합니다:

| Trait | 역할 |
|-------|------|
| `Metrics` | Prometheus 메트릭 등록 및 인코딩 |
| `Network` | TCP bind/dial |
| `Storage` | Blob 기반 스토리지 |
| `Resolver` | DNS 해석 |
| `BufferPooler` | 네트워크/스토리지 버퍼 풀 |
| `ThreadPooler` | Rayon 스레드 풀 생성 |

## 주요 문서

이 디렉토리에는 다음 문서들이 포함되어 있습니다:

1. **[code-analysis.md](./code-analysis.md)** - 코드 구조 및 구현 상세 분석
   - Trait 정의 및 메서드 시그니처
   - tokio vs deterministic 구현 비교
   - 의존성 그래프
   - 실제 코드 예제

2. **[theory.md](./theory.md)** - 이론적 배경
   - Async/await 모델의 기초
   - Work-stealing scheduler 원리
   - 결정론적 테스팅의 중요성
   - Tokio와의 비교

3. **[practical-guide.md](./practical-guide.md)** - 실전 사용 가이드
   - Runtime 선택 기준
   - 통합 패턴 및 예제
   - 일반적인 함정과 해결책
   - 성능 최적화 팁

## 빠른 시작

### tokio::Runner 사용 (프로덕션)

```rust
use commonware_runtime::{tokio, Runner, Spawner, Clock};
use std::time::Duration;

fn main() {
    // 1. Config 생성
    let cfg = tokio::Config::default()
        .with_worker_threads(4)
        .with_storage_directory("/tmp/mychain".into());

    // 2. Runner 생성
    let runner = tokio::Runner::new(cfg);

    // 3. 런타임 시작 - context가 클로저에 전달됨
    runner.start(|context| async move {
        println!("Runtime started!");

        // 자식 작업 생성
        let handle = context.clone().spawn(|ctx| async move {
            ctx.sleep(Duration::from_secs(1)).await;
            "Hello from spawned task"
        });

        // 결과 대기
        let result = handle.await.unwrap();
        println!("{}", result);
    });
}
```

### deterministic::Runner 사용 (테스트)

```rust
use commonware_runtime::{deterministic, Runner, Spawner, Clock};
use std::time::Duration;

#[test]
fn test_with_deterministic_runtime() {
    // 1. 시드 기반 결정론적 Config
    let cfg = deterministic::Config::default()
        .with_seed(12345);  // 재현 가능한 랜덤

    // 2. Runner 생성
    let runner = deterministic::Runner::new(cfg);

    // 3. 결정론적 실행
    runner.start(|context| async move {
        // sleep은 시뮬레이션됨 (실제 시간 경과 없음)
        context.sleep(Duration::from_secs(3600)).await;

        // 1시간이 즉시 "경과"
        println!("Simulated 1 hour passed instantly!");
    });
}
```

## Context 사용 패턴

### 감독 트리 (Supervision Tree)

```rust
runner.start(|root_ctx| async move {
    // root_ctx.clone()은 자식 context 생성
    let child_ctx = root_ctx.clone();

    let handle = child_ctx.spawn(|grandchild_ctx| async move {
        // grandchild_ctx는 child_ctx의 자식
        // root_ctx가 abort되면 모든 자손도 abort됨
        grandchild_ctx.sleep(Duration::from_secs(10)).await;
    });

    // 조기 종료 - 모든 자손 작업도 abort됨
    handle.abort();
});
```

### 우아한 종료 (Graceful Shutdown)

```rust
runner.start(|context| async move {
    let worker_ctx = context.clone();

    worker_ctx.spawn(|ctx| async move {
        loop {
            // 종료 신호 확인
            if ctx.stopped().is_closed() {
                println!("Shutdown requested, cleaning up...");
                break;
            }

            // 작업 수행
            do_work().await;
        }
    });

    // 5초 후 종료 요청
    context.sleep(Duration::from_secs(5)).await;
    context.stop(None, Duration::from_secs(10));
});
```

## 다른 Primitive와의 관계

```
Runtime (기초)
    ↓
    ├─→ Codec (직렬화)
    ├─→ Parallel (동시성)
    ├─→ Cryptography (암호학)
    ├─→ Network (네트워킹)
    ├─→ Storage (저장소)
    └─→ Consensus (합의)
```

**모든 상위 계층이 Runtime에 의존합니다:**

- **Network**: 비동기 I/O로 메시지 송수신
- **Consensus**: 타이머를 사용한 합의 라운드 관리
- **Storage**: 비동기 디스크 I/O
- **Cryptography**: 병렬 서명 검증

## 왜 Tokio를 직접 사용하지 않는가?

Commonware가 Tokio를 직접 사용하지 않고 Runtime primitive를 만든 이유:

### 1. 테스트 가능성

분산 시스템의 복잡한 시나리오를 재현 가능하게 테스트하려면 **결정론적 실행**이 필수입니다.

```rust
// Tokio: 실제 시간 경과 (재현 불가능)
tokio::time::sleep(Duration::from_secs(1)).await;

// deterministic::Runner: 시뮬레이션된 시간 (재현 가능)
context.sleep(Duration::from_secs(1)).await; // 즉시 반환, 시간만 진행
```

### 2. 추상화 계층

동일한 코드가 다른 런타임에서 동작합니다:

```rust
// 프로덕션과 테스트에서 동일한 코드
async fn my_service<E: Spawner + Clock>(ctx: E) {
    ctx.sleep(Duration::from_secs(1)).await;
    // ...
}
```

### 3. 감독 트리

Runtime은 작업 계층 관리를 자동화합니다:

- 부모 작업 abort → 모든 자손 자동 abort
- 리소스 누수 방지
- 우아한 종료 조율

## 성능 특성

### tokio::Runner

| 특성 | 값 |
|------|------|
| 스레드 풀 | CPU 코어 수 기반 |
| 스케줄러 | Work-stealing |
| Context switch | ~2-5 μs |
| Task spawn | ~50-100 ns |

### deterministic::Runner

| 특성 | 값 |
|------|------|
| 스레드 풀 | 단일 스레드 |
| 스케줄러 | 순차 실행 |
| Context switch | ~10 ns (가상) |
| Task spawn | ~10 ns (큐에 추가) |

## 다음 단계

1. **[코드 분석](./code-analysis.md)**을 읽고 구현 상세 이해
2. **[이론 배경](./theory.md)**으로 async 모델 심화 학습
3. **[실전 가이드](./practical-guide.md)**로 실제 통합 방법 습득
4. **다음 Primitive**: [Codec](../codec/README.md) 학습

## 관련 링크

- [Tokio 공식 문서](https://tokio.rs)
- [Rust Async Book](https://rust-lang.github.io/async-book/)
- [Commonware Runtime API](https://docs.rs/commonware-runtime)
- Commonware 아키텍처 개요 (문서 작성 예정)

---

**학습 시간**: 4-6시간
**난이도**: ⭐⭐☆☆☆ (중급)
**중요도**: ⭐⭐⭐⭐⭐ (필수)
