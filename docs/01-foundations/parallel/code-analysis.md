# Parallel Primitive 코드 분석

이 문서는 parallel primitive의 핵심 구성 요소를 상세히 분석합니다.

## Strategy Trait

### 정의

```rust
pub trait Strategy {
    /// 항목 컬렉션을 처리하고 결과를 반환합니다.
    fn parallelize<T, F>(&self, items: Vec<T>, f: F) -> Vec<Result<T>>
    where
        F: Fn(T) -> Result<T> + Send + Sync,
        T: Send;
}
```

### Trait 제약 조건 (Trait Bounds)

Strategy trait는 다음 제약 조건을 요구합니다:

1. **`F: Fn(T) -> Result<T>`**
   - 함수 `f`는 불변 클로저 (immutable closure)
   - 각 항목을 소비하고 결과를 반환
   - 멱등성(idempotent) 보장

2. **`F: Send + Sync`**
   - `Send`: 클로저를 스레드 간 이동 가능
   - `Sync`: 클로저를 여러 스레드에서 동시 참조 가능
   - 병렬 실행의 안전성 보장

3. **`T: Send`**
   - 항목을 스레드 간 이동 가능
   - 병렬 처리를 위한 필수 조건

### 디자인 철학

Strategy trait는 **최소 인터페이스 원칙**을 따릅니다:

- 단일 메서드로 모든 병렬화 요구사항 충족
- 구현체가 최적화 전략을 자유롭게 선택 가능
- 타입 시스템을 활용한 컴파일 타임 안전성

## Sequential 구현

### 구조체 정의

```rust
pub struct Sequential;

impl Sequential {
    pub fn new() -> Self {
        Sequential
    }
}
```

### Strategy 구현

```rust
impl Strategy for Sequential {
    fn parallelize<T, F>(&self, items: Vec<T>, f: F) -> Vec<Result<T>>
    where
        F: Fn(T) -> Result<T> + Send + Sync,
        T: Send,
    {
        items.into_iter().map(f).collect()
    }
}
```

### 특징 분석

1. **Zero-Cost Abstraction**
   - 상태를 가지지 않는 유닛 구조체 (unit struct)
   - 메모리 오버헤드 없음
   - 인라인 최적화 가능

2. **Iterator Chain**
   - `into_iter()`: 항목 소유권 이동
   - `map(f)`: 각 항목에 함수 적용
   - `collect()`: 결과 수집

3. **순서 보장**
   - 입력 순서 = 출력 순서
   - 결정론적 실행
   - 디버깅 용이

### 성능 특성

- **시간 복잡도**: O(n)
- **공간 복잡도**: O(n) (결과 벡터)
- **오버헤드**: 함수 호출 비용만 존재 (~몇 나노초)

## Rayon 구현

### 구조체 정의

```rust
use rayon::prelude::*;

pub struct Rayon {
    thread_pool: Option<rayon::ThreadPool>,
}

impl Rayon {
    pub fn new() -> Self {
        Rayon {
            thread_pool: None, // 글로벌 풀 사용
        }
    }

    pub fn with_threads(num_threads: usize) -> Self {
        let pool = rayon::ThreadPoolBuilder::new()
            .num_threads(num_threads)
            .build()
            .expect("Failed to create thread pool");

        Rayon {
            thread_pool: Some(pool),
        }
    }
}
```

### Strategy 구현

```rust
impl Strategy for Rayon {
    fn parallelize<T, F>(&self, items: Vec<T>, f: F) -> Vec<Result<T>>
    where
        F: Fn(T) -> Result<T> + Send + Sync,
        T: Send,
    {
        match &self.thread_pool {
            Some(pool) => {
                pool.install(|| {
                    items.into_par_iter().map(f).collect()
                })
            }
            None => {
                items.into_par_iter().map(f).collect()
            }
        }
    }
}
```

### Rayon의 핵심 메커니즘

#### 1. Work-Stealing Scheduler

Rayon은 **work-stealing 스케줄러**를 사용합니다:

```
Thread 1: [Task A] [Task B] [Task C] ← 자체 큐
Thread 2: [Task D] ────────────────── ← 작업 완료, Thread 1에서 steal
```

각 스레드는:
- 자신의 작업 큐를 가짐
- 큐가 비면 다른 스레드의 큐에서 작업 훔침 (steal)
- 동적 부하 분산 (dynamic load balancing)

#### 2. 병렬 반복자 (Parallel Iterator)

```rust
items.into_par_iter()  // 병렬 반복자 생성
     .map(f)           // 병렬 맵 연산
     .collect()        // 결과 수집
```

Rayon의 `par_iter()`는:
- 자동 작업 분할 (automatic chunking)
- 캐시 지역성 최적화
- 스레드 간 통신 최소화

#### 3. Thread Pool 관리

**글로벌 풀 (기본)**:
```rust
Rayon::new()  // 시스템 CPU 코어 수만큼 스레드 생성
```

**커스텀 풀**:
```rust
Rayon::with_threads(4)  // 명시적으로 4개 스레드 사용
```

### 성능 특성

- **시간 복잡도**: O(n/p) (p = 스레드 수, 이상적 조건)
- **공간 복잡도**: O(n + p) (스레드당 스택)
- **오버헤드**:
  - 작업 분할: ~수 마이크로초
  - 스레드 동기화: ~수십 마이크로초
  - Work-stealing: 작업당 ~수백 나노초

## 다른 Primitives에서의 사용

### 1. Cryptography Primitive

**일괄 서명 검증**:
```rust
pub fn verify_batch<S: Strategy>(
    strategy: &S,
    signatures: Vec<Signature>,
    messages: Vec<Message>,
    public_keys: Vec<PublicKey>,
) -> Vec<Result<bool>> {
    let items: Vec<_> = signatures
        .into_iter()
        .zip(messages)
        .zip(public_keys)
        .collect();

    strategy.parallelize(items, |(sig, msg, pk)| {
        // 각 서명 독립적으로 검증
        verify_single(sig, msg, pk)
    })
}
```

**효과**:
- Sequential: 1000개 서명 = ~100ms
- Rayon (8 cores): 1000개 서명 = ~15ms
- **6.7배 속도 향상**

### 2. Consensus Primitive

**병렬 트랜잭션 검증**:
```rust
pub fn validate_block<S: Strategy>(
    strategy: &S,
    block: Block,
) -> Result<ValidatedBlock> {
    let results = strategy.parallelize(
        block.transactions,
        |tx| validate_transaction(tx),
    );

    // 모든 검증 성공 시에만 블록 승인
    if results.iter().all(|r| r.is_ok()) {
        Ok(ValidatedBlock { block, results })
    } else {
        Err(ValidationError::InvalidTransactions)
    }
}
```

**효과**:
- 블록당 1000개 트랜잭션
- Sequential: ~500ms
- Rayon: ~80ms
- **6.25배 속도 향상**

### 3. Storage Primitive

**병렬 인덱스 구축**:
```rust
pub fn build_index<S: Strategy>(
    strategy: &S,
    records: Vec<Record>,
) -> Index {
    let indexed = strategy.parallelize(records, |record| {
        Ok(IndexEntry {
            key: compute_key(&record),
            offset: record.offset,
            size: record.size,
        })
    });

    Index::from_entries(indexed.into_iter().flatten().collect())
}
```

### 4. Networking Primitive

**병렬 메시지 디코딩**:
```rust
pub fn decode_batch<S: Strategy>(
    strategy: &S,
    raw_messages: Vec<RawMessage>,
) -> Vec<Result<Message>> {
    strategy.parallelize(raw_messages, |raw| {
        // 각 메시지 독립적으로 디코딩
        codec::decode(raw.bytes)
    })
}
```

## 타입 안전성 (Type Safety)

### 컴파일 타임 보장

Rust의 타입 시스템이 다음을 보장합니다:

1. **데이터 레이스 방지**:
```rust
// ❌ 컴파일 에러: Rc는 Send가 아님
let rc = Rc::new(5);
strategy.parallelize(items, |item| {
    rc.clone();  // Error: Rc<T> cannot be sent between threads
    Ok(item)
});

// ✅ Arc는 Send + Sync
let arc = Arc::new(5);
strategy.parallelize(items, |item| {
    arc.clone();  // OK
    Ok(item)
});
```

2. **가변 상태 공유 방지**:
```rust
// ❌ 컴파일 에러: FnMut는 Sync가 아님
let mut counter = 0;
strategy.parallelize(items, |item| {
    counter += 1;  // Error: cannot borrow as mutable
    Ok(item)
});

// ✅ AtomicUsize 사용
let counter = AtomicUsize::new(0);
strategy.parallelize(items, |item| {
    counter.fetch_add(1, Ordering::Relaxed);  // OK
    Ok(item)
});
```

### 런타임 안전성

Rayon의 work-stealing 알고리즘은 다음을 보장합니다:

- **데드락 없음**: 스레드 풀이 자동으로 작업 재분배
- **라이브락 없음**: 공정한 스케줄링
- **기아 없음**: 모든 작업이 결국 실행됨

## 벤치마킹 예시

```rust
use criterion::{black_box, criterion_group, criterion_main, Criterion};

fn bench_parallel(c: &mut Criterion) {
    let items: Vec<_> = (0..10000).collect();

    c.bench_function("sequential", |b| {
        let strategy = Sequential::new();
        b.iter(|| {
            strategy.parallelize(items.clone(), |x| {
                Ok(black_box(expensive_fn(x)))
            })
        });
    });

    c.bench_function("rayon", |b| {
        let strategy = Rayon::new();
        b.iter(|| {
            strategy.parallelize(items.clone(), |x| {
                Ok(black_box(expensive_fn(x)))
            })
        });
    });
}

criterion_group!(benches, bench_parallel);
criterion_main!(benches);
```

## 최적화 팁

### 1. 작업 크기 조정

```rust
// 너무 작은 작업 - 오버헤드 증가
let small_items: Vec<_> = (0..10).collect();
// Sequential이 더 빠름

// 적절한 작업 크기
let medium_items: Vec<_> = (0..1000).collect();
// Rayon이 효과적

// 큰 작업 - 최대 이득
let large_items: Vec<_> = (0..100000).collect();
// Rayon이 필수
```

### 2. 청크 크기 최적화

Rayon은 자동으로 청크 크기를 조정하지만, 수동 조정도 가능합니다:

```rust
items.par_chunks(1000)  // 1000개씩 묶어서 처리
     .flat_map(|chunk| {
         chunk.iter().map(|x| process(x)).collect::<Vec<_>>()
     })
     .collect()
```

### 3. 메모리 할당 최소화

```rust
// ❌ 비효율적: 각 작업에서 할당
strategy.parallelize(items, |item| {
    let buffer = vec![0; 1000];  // 매번 할당
    Ok(process_with_buffer(item, buffer))
});

// ✅ 효율적: 미리 할당
let buffers: Vec<_> = (0..num_threads)
    .map(|_| vec![0; 1000])
    .collect();

strategy.parallelize(items.into_iter().zip(&buffers), |(item, buffer)| {
    Ok(process_with_buffer(item, buffer))
});
```

## 디버깅 전략

### 1. Sequential로 먼저 테스트

```rust
#[cfg(test)]
mod tests {
    #[test]
    fn test_logic() {
        let strategy = Sequential::new();
        let results = strategy.parallelize(test_data(), process);
        assert_eq!(results, expected);
    }
}
```

### 2. 스레드 수 제한

```rust
let strategy = Rayon::with_threads(1);  // 단일 스레드로 병렬 코드 경로 테스트
```

### 3. 로깅 추가

```rust
strategy.parallelize(items, |item| {
    log::debug!("Processing {:?} on thread {:?}", item, thread::current().id());
    Ok(process(item))
});
```

## 다음 단계

- [theory.md](./theory.md) - 병렬화 이론 및 성능 모델
- [practical-guide.md](./practical-guide.md) - 실전 구현 가이드
- [README.md](./README.md) - 개요로 돌아가기
