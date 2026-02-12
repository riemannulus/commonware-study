# Parallel Primitive 이론

이 문서는 병렬화의 이론적 기초와 parallel primitive의 설계 원칙을 다룹니다.

## 병렬화 기본 개념

### 병렬성 (Parallelism) vs 동시성 (Concurrency)

| 특성 | 병렬성 (Parallelism) | 동시성 (Concurrency) |
|------|---------------------|---------------------|
| **정의** | 여러 작업을 동시에 실행 | 여러 작업을 관리하고 조정 |
| **하드웨어** | 멀티코어 필수 | 싱글코어에서도 가능 |
| **목표** | 처리량 증가 | 응답성 향상 |
| **예시** | 데이터 병렬 처리 | 비동기 I/O |

Parallel primitive는 **병렬성**에 초점을 맞춥니다:
- CPU-bound 작업 가속화
- 멀티코어 활용
- 데이터 병렬 처리

### 데이터 병렬성 (Data Parallelism)

Parallel primitive는 **데이터 병렬성** 모델을 구현합니다:

```
순차 실행:
Thread 1: [A] → [B] → [C] → [D]
총 시간: 4T

병렬 실행 (4 cores):
Thread 1: [A]
Thread 2: [B]
Thread 3: [C]
Thread 4: [D]
총 시간: T (이상적 조건)
```

**특징**:
- 동일한 연산을 다른 데이터에 적용
- 작업 간 독립성 보장
- 확장성 (scalability) 우수

## Amdahl's Law

### 정의

**Amdahl's Law**는 병렬화로 얻을 수 있는 이론적 속도 향상 한계를 정의합니다:

```
S(p) = 1 / ((1 - P) + P/p)

S(p): 속도 향상 (speedup)
P: 병렬화 가능한 비율 (0 ≤ P ≤ 1)
p: 프로세서 수
```

### 실제 예시

프로그램에서 90%가 병렬화 가능한 경우 (P = 0.9):

| 프로세서 수 (p) | 이론적 속도 향상 | 실제 속도 향상 (추정) |
|---------------|---------------|-------------------|
| 2 | 1.82× | 1.6× |
| 4 | 3.08× | 2.5× |
| 8 | 4.71× | 3.5× |
| 16 | 6.40× | 4.5× |
| 32 | 7.80× | 5.0× |
| 무한대 | 10× | ~6× |

**핵심 통찰**:
- 순차 부분(10%)이 최대 속도 향상을 10배로 제한
- 실제 성능은 오버헤드로 인해 이론치보다 낮음
- 프로세서를 무한정 추가해도 선형 증가 불가

### Commonware에서의 적용

```rust
// 예시: 블록 검증
fn validate_block(block: Block) -> Result<()> {
    // 순차 부분 (10%): 블록 헤더 검증
    validate_header(&block.header)?;  // ~10ms

    // 병렬 가능 부분 (90%): 트랜잭션 검증
    let strategy = Rayon::new();
    let results = strategy.parallelize(
        block.transactions,
        validate_transaction,
    );  // ~90ms → ~15ms (8 cores)

    // 순차 부분: 결과 집계
    aggregate_results(results)?;  // ~5ms

    Ok(())
}
```

**성능 분석**:
- 순차: 10 + 90 + 5 = 105ms
- 병렬 (8 cores): 10 + 15 + 5 = 30ms
- 속도 향상: 3.5× (이론: 4.7×)

## Gustafson's Law

Amdahl's Law의 대안으로, **Gustafson's Law**는 다른 관점을 제시합니다:

```
S(p) = p - α(p - 1)

α: 순차 부분 비율
p: 프로세서 수
```

**핵심 아이디어**:
- 문제 크기를 고정하지 않음
- 더 많은 프로세서 = 더 큰 문제 처리 가능
- 블록체인에서 더 적합한 모델

### 예시: 더 큰 블록 처리

```rust
// Sequential: 1000개 트랜잭션 처리 가능
let strategy = Sequential::new();
process_transactions(&strategy, 1000);  // 100ms

// Rayon (8 cores): 8000개 트랜잭션 처리 가능 (동일 시간)
let strategy = Rayon::new();
process_transactions(&strategy, 8000);  // ~100ms
```

**블록체인에서의 의미**:
- 더 큰 블록 크기 지원
- 더 높은 트랜잭션 처리량
- 네트워크 확장성 향상

## 병렬화 오버헤드

### 오버헤드 구성 요소

병렬 실행의 총 시간은 다음과 같이 분해됩니다:

```
T_parallel = T_compute + T_overhead

T_overhead = T_spawn + T_schedule + T_sync + T_communication
```

각 구성 요소:

1. **T_spawn**: 스레드 생성 비용
   - Rayon: ~수 마이크로초 (스레드 풀 재사용)
   - 작업당 분담: 거의 무시 가능

2. **T_schedule**: 작업 스케줄링 비용
   - Work-stealing: 작업당 ~200-500ns
   - 1000개 작업: ~0.5ms

3. **T_sync**: 동기화 비용
   - 베리어(barrier) 동기화: ~10-50μs
   - 결과 수집: ~수 마이크로초

4. **T_communication**: 데이터 이동 비용
   - 캐시 일관성: 작업당 ~수백 ns
   - 메모리 대역폭: 전체 ~수 밀리초

### 손익분기점 (Break-even Point)

병렬화가 유리한 지점:

```
T_sequential > T_parallel
n × t_work > (n × t_work) / p + T_overhead

최소 작업 수 n_min:
n_min > (p × T_overhead) / (t_work × (p - 1))
```

**실제 예시**:
- t_work = 10μs (작업당 시간)
- p = 8 (코어 수)
- T_overhead = 100μs

```
n_min > (8 × 100μs) / (10μs × 7)
n_min > 11.4

→ 최소 12개 작업 필요
```

### Commonware의 임계값 설정

```rust
const CRYPTO_PARALLEL_THRESHOLD: usize = 100;
const STORAGE_PARALLEL_THRESHOLD: usize = 1000;
const NETWORK_PARALLEL_THRESHOLD: usize = 50;

fn choose_strategy(count: usize, domain: Domain) -> Box<dyn Strategy> {
    let threshold = match domain {
        Domain::Crypto => CRYPTO_PARALLEL_THRESHOLD,
        Domain::Storage => STORAGE_PARALLEL_THRESHOLD,
        Domain::Network => NETWORK_PARALLEL_THRESHOLD,
    };

    if count > threshold {
        Box::new(Rayon::new())
    } else {
        Box::new(Sequential::new())
    }
}
```

## 캐시 효율성 (Cache Efficiency)

### 캐시 계층 구조

```
L1 Cache: 32KB per core, ~4 cycles, ~1ns
L2 Cache: 256KB per core, ~12 cycles, ~3ns
L3 Cache: 8MB shared, ~40 cycles, ~10ns
RAM: 16GB+, ~200 cycles, ~50ns
```

### False Sharing

**문제**:

```rust
struct Counter {
    count1: AtomicUsize,  // ← 같은 캐시 라인
    count2: AtomicUsize,  // ← 같은 캐시 라인 (64 bytes)
}

// Thread 1이 count1 수정 → Thread 2의 count2 캐시 무효화
// 성능 저하 발생
```

**해결**:

```rust
#[repr(align(64))]  // 캐시 라인 크기에 맞춤
struct Counter {
    count1: AtomicUsize,
    _pad: [u8; 56],  // 패딩
    count2: AtomicUsize,
}
```

**Parallel primitive의 대응**:
- 각 작업이 독립적인 데이터 처리
- 공유 상태 최소화
- 결과만 최종 집계 시 공유

### 캐시 지역성 최적화

```rust
// ❌ 나쁜 패턴: 무작위 접근
let results = strategy.parallelize(random_indices, |idx| {
    Ok(process(data[idx]))
});

// ✅ 좋은 패턴: 순차 접근
let chunks: Vec<_> = data.chunks(chunk_size).collect();
let results = strategy.parallelize(chunks, |chunk| {
    Ok(chunk.iter().map(process).collect())
});
```

## 부하 분산 (Load Balancing)

### 정적 분산 vs 동적 분산

**정적 분산**:
```
Thread 1: [A] [B] [C]
Thread 2: [D] [E] [F]
Thread 3: [G] [H] [I]

문제: 작업 시간이 불균등하면 비효율
```

**동적 분산 (Rayon의 work-stealing)**:
```
초기 상태:
Thread 1: [A] [B] [C] [D]
Thread 2: [E] [F]
Thread 3: [G]

Thread 3 완료 → Thread 1에서 [D] steal
Thread 2 완료 → Thread 1에서 [C] steal

최종: 모든 스레드가 효율적으로 작업
```

### 작업 불균형 처리

```rust
// 작업 시간이 불균등한 경우
let tasks = vec![
    Task { time: 1ms },
    Task { time: 10ms },  // 오래 걸리는 작업
    Task { time: 1ms },
    Task { time: 1ms },
];

// Rayon의 work-stealing이 자동으로 처리
let strategy = Rayon::new();
let results = strategy.parallelize(tasks, |task| {
    Ok(process(task))
});
```

## 확장성 분석 (Scalability Analysis)

### 강한 확장성 (Strong Scaling)

**정의**: 문제 크기 고정, 프로세서 수 증가

```rust
const FIXED_SIZE: usize = 10000;

fn benchmark_strong_scaling() {
    for threads in [1, 2, 4, 8, 16] {
        let strategy = Rayon::with_threads(threads);
        let time = measure(|| {
            strategy.parallelize(
                (0..FIXED_SIZE).collect(),
                expensive_fn,
            )
        });
        println!("Threads: {}, Time: {}ms", threads, time);
    }
}
```

**기대 결과**:
- 이상적: 시간 ∝ 1/p
- 실제: 시간 ∝ 1/(p × efficiency)

### 약한 확장성 (Weak Scaling)

**정의**: 프로세서당 문제 크기 고정

```rust
const SIZE_PER_THREAD: usize = 1000;

fn benchmark_weak_scaling() {
    for threads in [1, 2, 4, 8, 16] {
        let strategy = Rayon::with_threads(threads);
        let size = SIZE_PER_THREAD * threads;
        let time = measure(|| {
            strategy.parallelize(
                (0..size).collect(),
                expensive_fn,
            )
        });
        println!("Threads: {}, Size: {}, Time: {}ms",
                 threads, size, time);
    }
}
```

**기대 결과**:
- 이상적: 시간 = 일정
- 실제: 시간 ≈ 일정 + ε (작은 증가)

## 병렬 알고리즘 분류

### Embarrassingly Parallel

**특징**:
- 작업 간 의존성 없음
- 통신 필요 없음
- 이상적인 확장성

**예시**:
```rust
// 서명 검증 (완벽한 병렬화)
strategy.parallelize(signatures, |sig| {
    verify_signature(sig, msg, pk)
});
```

**성능**: O(n/p) + O(1)

### Pipeline Parallel

**특징**:
- 순차적 단계 (stages)
- 각 단계가 병렬 처리
- 중간 결과 전달 필요

**예시**:
```rust
// Stage 1: 디코딩
let decoded = strategy.parallelize(raw_msgs, decode);

// Stage 2: 검증
let verified = strategy.parallelize(decoded, verify);

// Stage 3: 실행
let executed = strategy.parallelize(verified, execute);
```

**성능**: O(s × n/p) + O(s) (s = 단계 수)

### Reduction Parallel

**특징**:
- 병렬 계산 후 집계
- 최종 reduce 단계 순차

**예시**:
```rust
// 병렬 계산
let partial_sums = strategy.parallelize(chunks, |chunk| {
    Ok(chunk.iter().sum())
});

// 순차 집계
let total: u64 = partial_sums.into_iter().flatten().sum();
```

**성능**: O(n/p) + O(p)

## 병렬화 적합성 평가

### 결정 트리

```
작업이 독립적인가?
├─ Yes: 병렬화 가능
│   ├─ 작업 수가 충분한가? (n > 100)
│   │   ├─ Yes: Rayon 사용
│   │   └─ No: Sequential 사용
│   └─ 작업이 CPU-bound인가?
│       ├─ Yes: Rayon으로 큰 이득
│       └─ No: 이득 제한적
└─ No: 병렬화 불가능
    └─ 의존성 분석 필요
```

### 체크리스트

병렬화를 고려할 때 확인할 사항:

- [ ] **독립성**: 작업이 서로 독립적인가?
- [ ] **크기**: 작업 수가 충분히 많은가? (n > 100)
- [ ] **비용**: 작업당 실행 시간이 충분한가? (t > 10μs)
- [ ] **순수성**: 함수가 부작용이 없는가?
- [ ] **안전성**: Send + Sync 제약을 만족하는가?
- [ ] **균등성**: 작업 시간이 비슷한가? (또는 work-stealing 사용)

### 성능 모델링

```rust
/// 병렬화 효율성 추정
fn estimate_efficiency(
    num_items: usize,
    work_per_item_us: f64,
    num_cores: usize,
) -> f64 {
    let sequential_time = num_items as f64 * work_per_item_us;

    // 오버헤드 추정
    let spawn_overhead = 10.0;  // μs
    let schedule_overhead = num_items as f64 * 0.5;  // μs
    let sync_overhead = 20.0;  // μs
    let total_overhead = spawn_overhead + schedule_overhead + sync_overhead;

    let parallel_compute = sequential_time / num_cores as f64;
    let parallel_time = parallel_compute + total_overhead;

    // 효율성 = 이론적 최대 대비 실제 성능
    let theoretical_speedup = num_cores as f64;
    let actual_speedup = sequential_time / parallel_time;

    actual_speedup / theoretical_speedup
}

// 사용 예시
let efficiency = estimate_efficiency(
    1000,    // 1000개 작업
    50.0,    // 작업당 50μs
    8,       // 8 코어
);

if efficiency > 0.7 {
    println!("병렬화 권장 (효율성: {:.1}%)", efficiency * 100.0);
} else {
    println!("순차 실행 권장 (효율성: {:.1}%)", efficiency * 100.0);
}
```

## Trade-offs 및 제약사항

### 병렬화의 비용

1. **복잡성 증가**
   - 코드 이해 난이도 상승
   - 디버깅 어려움
   - 재현 불가능한 버그 가능성

2. **메모리 사용 증가**
   - 스레드당 스택 (~2MB)
   - 작업 큐 오버헤드
   - 캐시 경합

3. **예측 불가능성**
   - 실행 순서 비결정론적
   - 타이밍 변동성
   - 작업 완료 시간 분산

### 언제 병렬화하지 말아야 하는가

**피해야 할 경우**:

1. **작은 작업**
```rust
// ❌ 비효율적
strategy.parallelize((0..10).collect(), |x| Ok(x * 2));
```

2. **순차 의존성**
```rust
// ❌ 불가능
let mut sum = 0;
strategy.parallelize(items, |x| {
    sum += x;  // 데이터 레이스!
    Ok(x)
});
```

3. **I/O-bound 작업**
```rust
// ❌ 이득 없음
strategy.parallelize(urls, |url| {
    fetch_from_network(url)  // 네트워크 대기 시간이 지배적
});
```

4. **메모리 압박**
```rust
// ❌ OOM 위험
strategy.parallelize(huge_dataset, |item| {
    let buffer = vec![0; 1_000_000_000];  // 1GB × 스레드 수
    Ok(process(item, buffer))
});
```

## 다음 단계

- [practical-guide.md](./practical-guide.md) - 이론을 실전에 적용하는 방법
- [code-analysis.md](./code-analysis.md) - 구현 세부사항
- [README.md](./README.md) - 개요로 돌아가기
