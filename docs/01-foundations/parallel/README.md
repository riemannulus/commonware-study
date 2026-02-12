# Parallel Primitive

Commonware의 **parallel primitive**는 알고리즘을 한 번만 작성하여 순차적(sequential) 또는 병렬(parallel)로 실행할 수 있게 해주는 추상화 계층입니다. Strategy 패턴을 기반으로 하며, 런타임에 실행 전략을 선택할 수 있는 유연성을 제공합니다.

## 핵심 개념

### Strategy Pattern

Parallel primitive는 **Strategy 디자인 패턴**을 사용하여 알고리즘의 로직과 실행 방식을 분리합니다. 이를 통해 동일한 코드가 다양한 실행 전략으로 동작할 수 있습니다.

```rust
pub trait Strategy {
    // 병렬 반복 처리
    fn parallelize<T, F>(&self, items: Vec<T>, f: F) -> Vec<Result<T>>
    where
        F: Fn(T) -> Result<T> + Send + Sync,
        T: Send;
}
```

### 제공되는 구현체

Commonware는 두 가지 기본 전략을 제공합니다:

1. **Sequential**: 순차 실행
2. **Rayon**: 병렬 실행 (Rayon 라이브러리 기반)

## Sequential vs Rayon

### Sequential 사용 시기

Sequential 전략은 다음과 같은 경우에 적합합니다:

- **작은 데이터셋**: 병렬화 오버헤드가 이득보다 클 때
- **순서 보장**: 작업 순서가 중요한 경우
- **테스트 및 디버깅**: 결정론적 실행이 필요할 때
- **단일 코어 환경**: 병렬화가 불가능하거나 비효율적인 환경
- **I/O 바운드 작업**: CPU 병렬화의 이득이 제한적인 경우

```rust
let strategy = Sequential::new();
let results = strategy.parallelize(items, |item| {
    // 순차적으로 처리됨
    process(item)
});
```

### Rayon 사용 시기

Rayon 전략은 다음과 같은 경우에 적합합니다:

- **큰 데이터셋**: 병렬화 이득이 오버헤드를 초과하는 경우
- **CPU 집약적 작업**: 계산 비용이 높은 작업
- **독립적인 작업**: 작업 간 의존성이 없는 경우
- **멀티코어 환경**: 병렬 실행 가능한 하드웨어
- **처리량 최적화**: 전체 처리 시간 단축이 중요한 경우

```rust
let strategy = Rayon::new();
let results = strategy.parallelize(items, |item| {
    // 병렬로 처리됨 (work-stealing 스케줄러)
    process(item)
});
```

## 사용 예시

### 기본 사용법

```rust
use commonware_parallel::{Strategy, Sequential, Rayon};

fn process_batch<S: Strategy>(
    strategy: &S,
    items: Vec<Data>
) -> Vec<Result<Data>> {
    strategy.parallelize(items, |item| {
        // 복잡한 계산 수행
        expensive_computation(item)
    })
}

// 순차 실행
let seq_results = process_batch(&Sequential::new(), data.clone());

// 병렬 실행
let par_results = process_batch(&Rayon::new(), data);
```

### 런타임 전략 선택

```rust
fn get_strategy(parallel: bool) -> Box<dyn Strategy> {
    if parallel {
        Box::new(Rayon::new())
    } else {
        Box::new(Sequential::new())
    }
}

let strategy = get_strategy(should_parallelize);
let results = strategy.parallelize(workload, process_fn);
```

## 아키텍처 통합

Parallel primitive는 Commonware의 다른 primitives에서 광범위하게 사용됩니다:

- **Cryptography**: 일괄 서명 검증
- **Consensus**: 병렬 블록 검증
- **Storage**: 병렬 데이터 인덱싱
- **Networking**: 병렬 메시지 처리

이러한 통합을 통해 각 primitive는 배포 환경과 워크로드 특성에 따라 최적의 실행 전략을 선택할 수 있습니다.

## 성능 고려사항

### 병렬화 임계값

병렬화가 유리한 임계값은 작업의 특성에 따라 다릅니다:

```rust
const PARALLEL_THRESHOLD: usize = 100;

let strategy = if items.len() > PARALLEL_THRESHOLD {
    Box::new(Rayon::new())
} else {
    Box::new(Sequential::new())
};
```

### 오버헤드 분석

- **Sequential**: 함수 호출 오버헤드만 존재 (거의 무시 가능)
- **Rayon**: 스레드 풀 관리, work-stealing, 작업 분할 비용

작업당 실행 시간이 ~1ms 미만이면 Sequential이 더 빠를 수 있습니다.

## 의존성

Parallel primitive는 다음에 의존합니다:

- **commonware-macros**: 메타프로그래밍 유틸리티
- **rayon** (optional): 병렬 실행 엔진

## 다음 단계

- [code-analysis.md](./code-analysis.md) - Strategy trait 및 구현체 상세 분석
- [theory.md](./theory.md) - 병렬화 이론 및 Amdahl's law
- [practical-guide.md](./practical-guide.md) - 실전 구현 가이드

## 관련 문서

- [Runtime Primitive](../runtime/) - 비동기 실행 런타임
- [Codec Primitive](../codec/) - 직렬화/역직렬화
- [Cryptography](../../02-cryptography/cryptography/README.md) - 병렬 암호화 연산
