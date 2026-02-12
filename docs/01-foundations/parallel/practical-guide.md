# Parallel Primitive 실전 가이드

이 문서는 parallel primitive를 실제 프로젝트에 적용하는 구체적인 방법을 제공합니다.

## 병렬 알고리즘 구현하기

### 기본 패턴

#### 1. 단순 맵 연산 (Map Operation)

**문제**: 각 항목을 독립적으로 변환

```rust
use commonware_parallel::{Strategy, Sequential, Rayon};

fn transform_data<S: Strategy>(
    strategy: &S,
    data: Vec<Input>,
) -> Vec<Result<Output>> {
    strategy.parallelize(data, |input| {
        // 각 항목 독립적으로 처리
        Ok(transform(input))
    })
}

// 사용
let sequential = Sequential::new();
let results = transform_data(&sequential, data.clone());

let parallel = Rayon::new();
let results = transform_data(&parallel, data);
```

#### 2. 필터 + 맵 (Filter + Map)

**문제**: 조건을 만족하는 항목만 변환

```rust
fn filter_and_transform<S: Strategy>(
    strategy: &S,
    data: Vec<Input>,
    predicate: impl Fn(&Input) -> bool + Send + Sync,
) -> Vec<Output> {
    strategy
        .parallelize(data, |input| {
            if predicate(&input) {
                Ok(Some(transform(input)))
            } else {
                Ok(None)
            }
        })
        .into_iter()
        .filter_map(|r| r.ok().flatten())
        .collect()
}

// 사용 예시
let results = filter_and_transform(
    &Rayon::new(),
    transactions,
    |tx| tx.value > MIN_VALUE,
);
```

#### 3. 그룹별 처리 (Group Processing)

**문제**: 항목을 그룹으로 묶어 처리

```rust
use std::collections::HashMap;

fn process_by_group<S: Strategy>(
    strategy: &S,
    data: Vec<Item>,
) -> HashMap<GroupKey, Vec<Result<Item>>> {
    // 1단계: 그룹화 (순차)
    let mut groups: HashMap<GroupKey, Vec<Item>> = HashMap::new();
    for item in data {
        groups.entry(item.group_key()).or_default().push(item);
    }

    // 2단계: 각 그룹 병렬 처리
    let group_results: Vec<_> = groups
        .into_iter()
        .map(|(key, items)| {
            let results = strategy.parallelize(items, process_item);
            (key, results)
        })
        .collect();

    group_results.into_iter().collect()
}
```

#### 4. Reduce 패턴

**문제**: 병렬 계산 후 집계

```rust
fn parallel_sum<S: Strategy>(
    strategy: &S,
    data: Vec<u64>,
    chunk_size: usize,
) -> u64 {
    // 청크로 분할
    let chunks: Vec<Vec<u64>> = data
        .chunks(chunk_size)
        .map(|c| c.to_vec())
        .collect();

    // 병렬 부분합 계산
    let partial_sums = strategy.parallelize(chunks, |chunk| {
        Ok(chunk.iter().sum::<u64>())
    });

    // 최종 집계 (순차)
    partial_sums
        .into_iter()
        .filter_map(|r| r.ok())
        .sum()
}
```

### 고급 패턴

#### 1. 파이프라인 처리 (Pipeline)

**여러 단계를 병렬로 연결**:

```rust
fn pipeline_process<S: Strategy>(
    strategy: &S,
    raw_data: Vec<RawData>,
) -> Vec<Result<ProcessedData>> {
    // Stage 1: 디코딩
    let decoded = strategy.parallelize(raw_data, |raw| {
        decode(raw)
    });

    // Stage 2: 검증
    let valid_data: Vec<_> = decoded
        .into_iter()
        .filter_map(|r| r.ok())
        .collect();

    let verified = strategy.parallelize(valid_data, |data| {
        verify(data)
    });

    // Stage 3: 변환
    let verified_data: Vec<_> = verified
        .into_iter()
        .filter_map(|r| r.ok())
        .collect();

    strategy.parallelize(verified_data, |data| {
        transform(data)
    })
}
```

#### 2. 적응형 병렬화 (Adaptive Parallelization)

**데이터 크기에 따라 전략 선택**:

```rust
struct AdaptiveStrategy {
    threshold: usize,
    sequential: Sequential,
    parallel: Rayon,
}

impl AdaptiveStrategy {
    fn new(threshold: usize) -> Self {
        Self {
            threshold,
            sequential: Sequential::new(),
            parallel: Rayon::new(),
        }
    }

    fn execute<T, F>(
        &self,
        items: Vec<T>,
        f: F,
    ) -> Vec<Result<T>>
    where
        F: Fn(T) -> Result<T> + Send + Sync,
        T: Send,
    {
        if items.len() > self.threshold {
            self.parallel.parallelize(items, f)
        } else {
            self.sequential.parallelize(items, f)
        }
    }
}

// 사용
let strategy = AdaptiveStrategy::new(1000);
let results = strategy.execute(data, process);
```

#### 3. 단계별 병렬화 (Hierarchical Parallelization)

**큰 작업을 단계별로 분할**:

```rust
fn hierarchical_process<S: Strategy>(
    strategy: &S,
    data: Vec<LargeItem>,
) -> Vec<Result<ProcessedItem>> {
    // Level 1: 큰 항목들을 병렬 처리
    strategy.parallelize(data, |large_item| {
        // Level 2: 각 큰 항목 내부의 작은 항목들도 병렬 처리
        let sub_results = strategy.parallelize(
            large_item.sub_items,
            |sub_item| process_sub_item(sub_item),
        );

        // 서브 결과 집계
        let processed_subs: Vec<_> = sub_results
            .into_iter()
            .filter_map(|r| r.ok())
            .collect();

        Ok(ProcessedItem {
            id: large_item.id,
            sub_items: processed_subs,
        })
    })
}
```

## Sequential vs Rayon 선택하기

### 의사결정 플로우차트

```
시작
  │
  ├─ 작업이 독립적인가?
  │   ├─ No → Sequential (병렬화 불가능)
  │   └─ Yes ↓
  │
  ├─ 작업 수가 100개 이상인가?
  │   ├─ No → Sequential (오버헤드 > 이득)
  │   └─ Yes ↓
  │
  ├─ 작업당 실행 시간이 10μs 이상인가?
  │   ├─ No → Sequential (너무 작음)
  │   └─ Yes ↓
  │
  ├─ CPU-bound 작업인가?
  │   ├─ No → Sequential (I/O 대기가 지배적)
  │   └─ Yes ↓
  │
  └─ Rayon 사용 (병렬화 이득 기대)
```

### 실제 사용 사례

#### 사례 1: 암호화 서명 검증

```rust
// 블록체인 트랜잭션 검증
fn verify_transactions(
    transactions: Vec<Transaction>,
) -> Vec<Result<bool>> {
    // ✅ Rayon 적합:
    // - 독립적 작업 (각 서명 독립적)
    // - 많은 수량 (블록당 수백~수천 개)
    // - CPU 집약적 (타원곡선 연산)
    // - 작업당 ~100μs

    let strategy = Rayon::new();
    strategy.parallelize(transactions, |tx| {
        verify_signature(&tx.signature, &tx.data, &tx.public_key)
    })
}
```

**측정 결과**:
- 1000개 트랜잭션
- Sequential: ~100ms
- Rayon (8 cores): ~15ms
- 속도 향상: 6.7×

#### 사례 2: 설정 파일 파싱

```rust
// 작은 설정 파일들 파싱
fn parse_configs(
    config_files: Vec<PathBuf>,
) -> Vec<Result<Config>> {
    // ✅ Sequential 적합:
    // - 파일 수가 적음 (10~20개)
    // - I/O bound (파일 읽기)
    // - 작업당 시간 짧음 (~1ms)

    let strategy = Sequential::new();
    strategy.parallelize(config_files, |path| {
        let content = std::fs::read_to_string(path)?;
        parse_config(&content)
    })
}
```

**측정 결과**:
- 10개 파일
- Sequential: ~10ms
- Rayon (8 cores): ~12ms (오히려 느림!)

#### 사례 3: 데이터베이스 쿼리 결과 변환

```rust
// 10,000개 레코드 변환
fn transform_records(
    records: Vec<DbRecord>,
) -> Vec<Result<ApiResponse>> {
    // ✅ Rayon 적합:
    // - 많은 수량
    // - 복잡한 변환 로직 (JSON 직렬화 등)
    // - CPU-bound

    // 하지만 적응형으로 구현 추천
    let strategy = if records.len() > 500 {
        Box::new(Rayon::new()) as Box<dyn Strategy>
    } else {
        Box::new(Sequential::new())
    };

    strategy.parallelize(records, |record| {
        transform_to_api_response(record)
    })
}
```

## 통합 패턴

### 패턴 1: Trait-Based 디자인

**다른 컴포넌트에 병렬 전략 주입**:

```rust
pub trait Validator {
    fn validate(&self, items: Vec<Item>) -> Vec<Result<Item>>;
}

pub struct ParallelValidator<S> {
    strategy: S,
}

impl<S: Strategy> ParallelValidator<S> {
    pub fn new(strategy: S) -> Self {
        Self { strategy }
    }
}

impl<S: Strategy> Validator for ParallelValidator<S> {
    fn validate(&self, items: Vec<Item>) -> Vec<Result<Item>> {
        self.strategy.parallelize(items, |item| {
            validate_item(item)
        })
    }
}

// 사용
let seq_validator = ParallelValidator::new(Sequential::new());
let par_validator = ParallelValidator::new(Rayon::new());
```

### 패턴 2: Builder 패턴

**유연한 설정 가능**:

```rust
pub struct ProcessorBuilder<S> {
    strategy: S,
    chunk_size: usize,
    retry_count: usize,
}

impl<S: Strategy> ProcessorBuilder<S> {
    pub fn new(strategy: S) -> Self {
        Self {
            strategy,
            chunk_size: 100,
            retry_count: 3,
        }
    }

    pub fn chunk_size(mut self, size: usize) -> Self {
        self.chunk_size = size;
        self
    }

    pub fn retry_count(mut self, count: usize) -> Self {
        self.retry_count = count;
        self
    }

    pub fn build(self) -> Processor<S> {
        Processor {
            strategy: self.strategy,
            chunk_size: self.chunk_size,
            retry_count: self.retry_count,
        }
    }
}

// 사용
let processor = ProcessorBuilder::new(Rayon::new())
    .chunk_size(500)
    .retry_count(5)
    .build();
```

### 패턴 3: 설정 기반 선택

**런타임 설정으로 전략 선택**:

```rust
#[derive(Debug, Clone)]
pub struct ParallelConfig {
    pub enabled: bool,
    pub num_threads: Option<usize>,
    pub threshold: usize,
}

impl Default for ParallelConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            num_threads: None,  // 자동 감지
            threshold: 100,
        }
    }
}

pub fn create_strategy(config: &ParallelConfig) -> Box<dyn Strategy> {
    if config.enabled {
        if let Some(threads) = config.num_threads {
            Box::new(Rayon::with_threads(threads))
        } else {
            Box::new(Rayon::new())
        }
    } else {
        Box::new(Sequential::new())
    }
}

// 사용
let config = ParallelConfig {
    enabled: true,
    num_threads: Some(4),
    threshold: 500,
};

let strategy = create_strategy(&config);
```

## 벤치마킹 가이드

### 기본 벤치마크 설정

```rust
use criterion::{black_box, criterion_group, criterion_main, Criterion, BenchmarkId};

fn bench_strategies(c: &mut Criterion) {
    let mut group = c.benchmark_group("parallel_strategies");

    for size in [100, 500, 1000, 5000, 10000].iter() {
        let data: Vec<_> = (0..*size).collect();

        group.bench_with_input(
            BenchmarkId::new("Sequential", size),
            size,
            |b, _| {
                let strategy = Sequential::new();
                b.iter(|| {
                    strategy.parallelize(
                        data.clone(),
                        |x| Ok(black_box(expensive_fn(x))),
                    )
                });
            },
        );

        group.bench_with_input(
            BenchmarkId::new("Rayon", size),
            size,
            |b, _| {
                let strategy = Rayon::new();
                b.iter(|| {
                    strategy.parallelize(
                        data.clone(),
                        |x| Ok(black_box(expensive_fn(x))),
                    )
                });
            },
        );
    }

    group.finish();
}

criterion_group!(benches, bench_strategies);
criterion_main!(benches);
```

### 임계값 찾기

**이분 탐색으로 최적 임계값 발견**:

```rust
fn find_optimal_threshold(
    min: usize,
    max: usize,
    workload: impl Fn(usize) -> Vec<Item>,
) -> usize {
    let mut best_threshold = min;
    let mut best_ratio = 0.0;

    for threshold in (min..=max).step_by((max - min) / 10) {
        let data = workload(threshold);

        let seq_time = measure_time(|| {
            Sequential::new().parallelize(data.clone(), process)
        });

        let par_time = measure_time(|| {
            Rayon::new().parallelize(data.clone(), process)
        });

        let ratio = seq_time as f64 / par_time as f64;

        // 병렬화가 1.5배 이상 빠른 최소 크기
        if ratio > 1.5 && threshold < best_threshold {
            best_threshold = threshold;
            best_ratio = ratio;
        }
    }

    println!("최적 임계값: {} (속도 향상: {:.2}×)",
             best_threshold, best_ratio);
    best_threshold
}
```

### 프로파일링

**성능 병목 지점 찾기**:

```rust
use std::time::{Duration, Instant};

fn profile_parallel_execution<S: Strategy>(
    strategy: &S,
    data: Vec<Item>,
) -> ProfileResult {
    let total_start = Instant::now();

    // 개별 작업 시간 측정
    let mut task_times = Vec::new();

    let results = strategy.parallelize(data, |item| {
        let start = Instant::now();
        let result = process(item);
        let elapsed = start.elapsed();
        task_times.push(elapsed);
        result
    });

    let total_time = total_start.elapsed();

    ProfileResult {
        total_time,
        task_times,
        avg_task_time: task_times.iter().sum::<Duration>() / task_times.len() as u32,
        min_task_time: *task_times.iter().min().unwrap(),
        max_task_time: *task_times.iter().max().unwrap(),
    }
}
```

## 에러 처리 패턴

### 패턴 1: Fail-Fast

**첫 에러에서 즉시 중단**:

```rust
fn process_with_fail_fast<S: Strategy>(
    strategy: &S,
    items: Vec<Item>,
) -> Result<Vec<Output>> {
    let results = strategy.parallelize(items, |item| {
        process_item(item)
    });

    // 첫 에러 발견 시 즉시 반환
    results
        .into_iter()
        .collect::<Result<Vec<_>>>()
}
```

### 패턴 2: Collect Errors

**모든 에러 수집**:

```rust
fn process_with_error_collection<S: Strategy>(
    strategy: &S,
    items: Vec<Item>,
) -> (Vec<Output>, Vec<Error>) {
    let results = strategy.parallelize(items, |item| {
        process_item(item)
    });

    let mut successes = Vec::new();
    let mut errors = Vec::new();

    for result in results {
        match result {
            Ok(output) => successes.push(output),
            Err(e) => errors.push(e),
        }
    }

    (successes, errors)
}
```

### 패턴 3: Retry Logic

**실패한 작업 재시도**:

```rust
fn process_with_retry<S: Strategy>(
    strategy: &S,
    items: Vec<Item>,
    max_retries: usize,
) -> Vec<Result<Output>> {
    let mut pending = items;
    let mut all_results = Vec::new();

    for attempt in 0..=max_retries {
        let results = strategy.parallelize(
            pending.clone(),
            |item| process_item(item),
        );

        let mut failed = Vec::new();

        for (item, result) in pending.into_iter().zip(results) {
            match result {
                Ok(output) => all_results.push(Ok(output)),
                Err(e) if attempt < max_retries => {
                    failed.push(item);
                }
                Err(e) => all_results.push(Err(e)),
            }
        }

        if failed.is_empty() {
            break;
        }

        pending = failed;
        log::warn!("재시도 {} - {} 항목 실패", attempt + 1, pending.len());
    }

    all_results
}
```

## 테스팅 전략

### 단위 테스트

```rust
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_sequential_correctness() {
        let strategy = Sequential::new();
        let input = vec![1, 2, 3, 4, 5];
        let results = strategy.parallelize(input, |x| Ok(x * 2));

        assert_eq!(
            results,
            vec![Ok(2), Ok(4), Ok(6), Ok(8), Ok(10)]
        );
    }

    #[test]
    fn test_rayon_correctness() {
        let strategy = Rayon::new();
        let input = vec![1, 2, 3, 4, 5];
        let mut results = strategy.parallelize(input, |x| Ok(x * 2));

        // 순서는 보장되지 않을 수 있으므로 정렬
        results.sort();

        assert_eq!(
            results,
            vec![Ok(2), Ok(4), Ok(6), Ok(8), Ok(10)]
        );
    }

    #[test]
    fn test_error_handling() {
        let strategy = Sequential::new();
        let input = vec![1, 2, 0, 4, 5];  // 0으로 나누기 발생

        let results = strategy.parallelize(input, |x| {
            if x == 0 {
                Err("division by zero")
            } else {
                Ok(10 / x)
            }
        });

        assert!(results[2].is_err());
    }
}
```

### 속성 기반 테스트 (Property-Based Testing)

```rust
#[cfg(test)]
mod property_tests {
    use proptest::prelude::*;

    proptest! {
        #[test]
        fn test_strategies_equivalent(input in prop::collection::vec(any::<i32>(), 0..1000)) {
            let seq_results = Sequential::new().parallelize(
                input.clone(),
                |x| Ok(x * 2),
            );

            let mut par_results = Rayon::new().parallelize(
                input,
                |x| Ok(x * 2),
            );

            // 정렬 후 비교
            let mut seq_sorted = seq_results;
            seq_sorted.sort();
            par_results.sort();

            prop_assert_eq!(seq_sorted, par_results);
        }
    }
}
```

### 부하 테스트

```rust
#[test]
#[ignore]  // 느린 테스트
fn test_high_load() {
    let strategy = Rayon::new();
    let input: Vec<_> = (0..1_000_000).collect();

    let start = Instant::now();
    let results = strategy.parallelize(input, |x| {
        // 복잡한 계산 시뮬레이션
        Ok((0..100).fold(x, |acc, i| acc.wrapping_mul(i)))
    });
    let elapsed = start.elapsed();

    println!("처리 시간: {:?}", elapsed);
    assert_eq!(results.len(), 1_000_000);
}
```

## 디버깅 팁

### 1. 순차 실행으로 먼저 테스트

```rust
// 개발 중에는 Sequential로 테스트
#[cfg(debug_assertions)]
let strategy = Sequential::new();

#[cfg(not(debug_assertions))]
let strategy = Rayon::new();
```

### 2. 단일 스레드 병렬 실행

```rust
// Rayon 코드 경로를 테스트하되 단일 스레드로
let strategy = Rayon::with_threads(1);
```

### 3. 로깅 추가

```rust
strategy.parallelize(items, |item| {
    log::trace!(
        "Processing {:?} on thread {:?}",
        item,
        std::thread::current().id()
    );

    let result = process(item);

    log::trace!("Result: {:?}", result);

    result
});
```

### 4. 실행 시간 측정

```rust
fn process_with_timing<S: Strategy>(
    strategy: &S,
    items: Vec<Item>,
) -> (Vec<Result<Output>>, Duration) {
    let start = Instant::now();
    let results = strategy.parallelize(items, process);
    let elapsed = start.elapsed();

    println!("처리 시간: {:?}", elapsed);
    (results, elapsed)
}
```

## 모범 사례 체크리스트

### 설계 단계
- [ ] 작업이 정말 독립적인지 확인
- [ ] 공유 상태 최소화
- [ ] 함수가 순수한지 확인 (부작용 없음)
- [ ] Send + Sync 제약 만족 확인

### 구현 단계
- [ ] Sequential과 Rayon 모두 테스트
- [ ] 에러 처리 명확히 정의
- [ ] 적절한 청크 크기 설정
- [ ] 메모리 사용량 모니터링

### 최적화 단계
- [ ] 벤치마크로 임계값 결정
- [ ] 프로파일링으로 병목 지점 확인
- [ ] 캐시 지역성 고려
- [ ] 메모리 할당 최소화

### 운영 단계
- [ ] 프로덕션 환경에서 성능 모니터링
- [ ] 스레드 수 조정 가능하게 설정
- [ ] 장애 상황 대응 계획
- [ ] 로깅 및 메트릭 수집

## 다음 단계

이제 parallel primitive를 실전에 적용할 준비가 되었습니다:

- [README.md](./README.md) - 개요 재확인
- [code-analysis.md](./code-analysis.md) - 구현 세부사항 복습
- [theory.md](./theory.md) - 이론적 기반 이해

## 추가 리소스

### Commonware 관련
- [Runtime Primitive](../runtime/) - 비동기 런타임과의 통합
- [Cryptography](../../02-cryptography/cryptography/README.md) - 병렬 암호화 연산 예시
- [Consensus](../../05-consensus/consensus/README.md) - 병렬 블록 검증 예시

### 외부 리소스
- [Rayon 공식 문서](https://docs.rs/rayon/)
- [Rust 병렬성 가이드](https://doc.rust-lang.org/book/ch16-00-concurrency.html)
- [The Art of Multiprocessor Programming](https://www.elsevier.com/books/the-art-of-multiprocessor-programming/herlihy/978-0-12-415950-1)
