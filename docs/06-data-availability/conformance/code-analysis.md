# Code Analysis: Conformance 구현 분석

이 문서는 Conformance primitive의 내부 구현을 상세히 분석합니다.

## 아키텍처 개요

```
conformance/
├── src/
│   └── lib.rs          # 핵심 trait 및 구조체
├── macros/             # Procedural macros
└── Cargo.toml
```

## Conformance Trait

### Trait 정의

```rust
/// 결정론적 동작을 검증할 수 있는 컴포넌트를 위한 trait
pub trait Conformance: Sized {
    /// 테스트할 입력 타입
    type Input;

    /// 출력 타입
    type Output: Hash;

    /// 테스트 케이스 생성
    fn generate_cases() -> Vec<Self::Input>;

    /// 주어진 입력에 대한 실행
    fn execute(&self, input: Self::Input) -> Self::Output;

    /// 전체 적합성 테스트 실행
    fn run_conformance(&self) -> ConformanceResult {
        let cases = Self::generate_cases();
        let mut hashes = Vec::with_capacity(cases.len());

        for case in cases {
            let output = self.execute(case);
            let hash = hash_output(&output);
            hashes.push(hash);
        }

        ConformanceResult { hashes }
    }
}
```

### 디자인 결정

**Associated Types 사용**:
- `type Input`: 테스트 입력의 유연성
- `type Output: Hash`: 출력이 해싱 가능해야 함

**제네릭보다 Associated Type을 선택한 이유**:
```rust
// ✗ 제네릭 - 하나의 타입이 여러 Conformance를 가질 수 있음 (혼란)
trait Conformance<Input, Output> { }

// ✓ Associated Type - 타입당 하나의 Conformance 구현
trait Conformance {
    type Input;
    type Output;
}
```

## ConformanceFile 구조

### 파일 포맷

```rust
/// 적합성 테스트 결과를 저장하는 구조
#[derive(Serialize, Deserialize, Debug)]
pub struct ConformanceFile {
    /// 파일 포맷 버전
    version: String,

    /// 테스트 케이스 수
    test_count: usize,

    /// 각 테스트의 해시 결과
    hashes: Vec<[u8; 32]>,

    /// 생성 시각 (메타데이터)
    #[serde(skip_serializing_if = "Option::is_none")]
    generated_at: Option<String>,
}
```

### 파일 I/O

```rust
impl ConformanceFile {
    /// 베이스라인 파일 로드
    pub fn load(path: impl AsRef<Path>) -> Result<Self, ConformanceError> {
        let content = fs::read_to_string(path)?;
        let file: Self = serde_json::from_str(&content)?;

        // 버전 호환성 체크
        if !Self::is_compatible_version(&file.version) {
            return Err(ConformanceError::IncompatibleVersion);
        }

        Ok(file)
    }

    /// 새로운 베이스라인 저장
    pub fn save(&self, path: impl AsRef<Path>) -> Result<(), ConformanceError> {
        let json = serde_json::to_string_pretty(self)?;
        fs::write(path, json)?;
        Ok(())
    }

    /// 해시 비교
    pub fn compare(&self, other: &Self) -> ConformanceComparison {
        if self.test_count != other.test_count {
            return ConformanceComparison::CountMismatch;
        }

        let mismatches: Vec<usize> = self.hashes
            .iter()
            .zip(&other.hashes)
            .enumerate()
            .filter_map(|(i, (a, b))| if a != b { Some(i) } else { None })
            .collect();

        if mismatches.is_empty() {
            ConformanceComparison::Match
        } else {
            ConformanceComparison::Mismatch { indices: mismatches }
        }
    }
}
```

## 테스트 케이스 생성

### 65,536 케이스 생성 전략

```rust
/// 16비트 입력 공간 전체를 커버
pub fn generate_all_u16_cases() -> Vec<u16> {
    (0u16..=65535).collect()
}

/// 바이트 쌍 조합
pub fn generate_byte_pair_cases() -> Vec<(u8, u8)> {
    let mut cases = Vec::with_capacity(65536);
    for a in 0u8..=255 {
        for b in 0u8..=255 {
            cases.push((a, b));
        }
    }
    cases
}

/// 구조화된 입력 (예: Reed-Solomon 파라미터)
pub fn generate_rs_cases() -> Vec<ReedSolomonParams> {
    let mut cases = Vec::new();

    // data_shards: 1..256
    // parity_shards: 1..256
    for data in 1u8..=255 {
        for parity in 1u8..=255 {
            cases.push(ReedSolomonParams { data, parity });
        }
    }

    cases
}
```

### 전략별 장단점

| 전략 | 장점 | 단점 | 사용 사례 |
|------|------|------|----------|
| 전체 범위 | 완전한 커버리지 | 큰 입력 공간에 부적합 | 작은 타입 (u16 이하) |
| 조합 생성 | 다차원 입력 테스트 | 조합 폭발 | 2-3개 파라미터 |
| 샘플링 | 큰 공간 처리 가능 | 불완전한 커버리지 | 복잡한 구조체 |

## 해시 검증

### 해싱 전략

```rust
use blake3::Hasher;

/// 출력을 해싱하여 결정론적 검증
pub fn hash_output<T: Serialize>(output: &T) -> [u8; 32] {
    let mut hasher = Hasher::new();

    // 바이너리 직렬화 (JSON보다 안정적)
    let bytes = bincode::serialize(output)
        .expect("serialization should not fail");

    hasher.update(&bytes);
    let hash = hasher.finalize();

    *hash.as_bytes()
}
```

### 왜 BLAKE3인가?

- **빠름**: 해싱 오버헤드 최소화
- **암호학적 안전성**: 충돌 저항성
- **표준화**: 다양한 언어 구현 존재

### 직렬화 고려사항

```rust
// ✗ JSON - 순서, 공백, 부동소수점 표현 불안정
let json = serde_json::to_string(&output)?;

// ✓ Bincode - 안정적인 바이너리 형식
let bytes = bincode::serialize(&output)?;
```

**주의사항**:
- 구조체 필드 순서 변경 시 해시 변경
- `#[serde(skip)]` 필드는 해시에 영향 없음
- `f32`, `f64`는 비결정적일 수 있음 (IEEE 754 구현 차이)

## Macro 구현

### `#[conformance_test]` 매크로

```rust
/// 적합성 테스트를 자동으로 생성하는 procedural macro
#[proc_macro_attribute]
pub fn conformance_test(
    args: TokenStream,
    input: TokenStream
) -> TokenStream {
    let func = parse_macro_input!(input as ItemFn);
    let func_name = &func.sig.ident;

    // 베이스라인 파일 경로 생성
    let baseline_path = format!(
        "tests/conformance_baselines/{}.json",
        func_name
    );

    quote! {
        #[test]
        fn #func_name() {
            // 원본 함수 실행
            let result = (|| #func.block)();

            // 베이스라인 로드
            let baseline = ConformanceFile::load(#baseline_path)
                .expect("baseline file should exist");

            // 비교
            let comparison = baseline.compare(&result);

            match comparison {
                ConformanceComparison::Match => {
                    // 테스트 통과
                }
                ConformanceComparison::Mismatch { indices } => {
                    panic!(
                        "Conformance test failed: {} mismatches at {:?}",
                        indices.len(),
                        &indices[..5.min(indices.len())]
                    );
                }
            }
        }
    }.into()
}
```

### 매크로 사용 예시

```rust
use commonware_conformance::conformance_test;

#[conformance_test]
fn reed_solomon_encoding() -> ConformanceResult {
    let mut results = Vec::new();

    for params in generate_rs_cases() {
        let encoder = ReedSolomon::new(params.data, params.parity)?;
        let output = encoder.encode(b"test data");
        results.push(hash_output(&output));
    }

    ConformanceResult { hashes: results }
}
```

## 에러 처리

```rust
#[derive(Debug, thiserror::Error)]
pub enum ConformanceError {
    #[error("baseline file not found")]
    BaselineNotFound,

    #[error("incompatible conformance file version")]
    IncompatibleVersion,

    #[error("test count mismatch: expected {expected}, got {actual}")]
    CountMismatch { expected: usize, actual: usize },

    #[error("hash mismatch at indices: {0:?}")]
    HashMismatch(Vec<usize>),

    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),

    #[error("serialization error: {0}")]
    Serialization(#[from] serde_json::Error),
}
```

## 성능 최적화

### 병렬 실행

```rust
use rayon::prelude::*;

impl Conformance for MyType {
    fn run_conformance(&self) -> ConformanceResult {
        let cases = Self::generate_cases();

        // 병렬 처리로 대규모 테스트 가속화
        let hashes: Vec<_> = cases
            .par_iter()
            .map(|case| {
                let output = self.execute(*case);
                hash_output(&output)
            })
            .collect();

        ConformanceResult { hashes }
    }
}
```

### 메모리 효율성

```rust
/// 스트리밍 방식으로 메모리 사용 최소화
pub fn run_conformance_streaming<C: Conformance>(
    component: &C,
    output_path: impl AsRef<Path>,
) -> Result<(), ConformanceError> {
    let mut file = File::create(output_path)?;
    let cases = C::generate_cases();

    writeln!(file, "{{")?;
    writeln!(file, r#"  "version": "1.0","#)?;
    writeln!(file, r#"  "test_count": {},"#, cases.len())?;
    writeln!(file, r#"  "hashes": ["#)?;

    for (i, case) in cases.iter().enumerate() {
        let output = component.execute(*case);
        let hash = hash_output(&output);

        if i > 0 {
            write!(file, ",")?;
        }
        writeln!(file, r#"    "{}""#, hex::encode(hash))?;
    }

    writeln!(file, "  ]")?;
    writeln!(file, "}}")?;

    Ok(())
}
```

## 통합 예시

### Reed-Solomon Conformance

```rust
impl Conformance for ReedSolomon {
    type Input = (Vec<u8>, usize, usize);
    type Output = Vec<Vec<u8>>;

    fn generate_cases() -> Vec<Self::Input> {
        let mut cases = Vec::new();
        let data_sizes = [16, 32, 64, 128, 256];

        for &data_shards in &[2u8, 4, 8, 16, 32] {
            for &parity_shards in &[1u8, 2, 4, 8] {
                for &size in &data_sizes {
                    let data = vec![0u8; size];
                    cases.push((data, data_shards as usize, parity_shards as usize));
                }
            }
        }

        cases
    }

    fn execute(&self, input: Self::Input) -> Self::Output {
        let (data, data_shards, parity_shards) = input;
        let encoder = Self::new(data_shards, parity_shards).unwrap();
        encoder.encode(&data).unwrap()
    }
}
```

## 테스트 출력 예시

```
running 1 test
test conformance::reed_solomon_encoding ... ok

test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 2.34s
```

실패 시:
```
test conformance::reed_solomon_encoding ... FAILED

failures:

---- conformance::reed_solomon_encoding stdout ----
thread 'conformance::reed_solomon_encoding' panicked at 'Conformance test failed: 127 mismatches at [42, 103, 256, 1024, 4096]'
```

## 디버깅 도구

```rust
/// 불일치 케이스를 상세히 출력
pub fn debug_mismatch(
    baseline: &ConformanceFile,
    current: &ConformanceFile,
    index: usize,
) {
    println!("Mismatch at test case {}", index);
    println!("  Expected: {}", hex::encode(baseline.hashes[index]));
    println!("  Got:      {}", hex::encode(current.hashes[index]));

    // 원본 입력 재구성 (가능한 경우)
    if let Some(input) = reconstruct_input(index) {
        println!("  Input: {:?}", input);
    }
}
```

## 참고사항

### 버전 관리

베이스라인 파일은 Git에 포함되어야 합니다:

```gitignore
# ✓ 베이스라인 추적
tests/conformance_baselines/*.json

# ✗ 임시 결과 제외
target/conformance_temp/*.json
```

### CI/CD 통합

```yaml
# .github/workflows/conformance.yml
- name: Run conformance tests
  run: cargo test --features conformance

- name: Check for uncommitted baseline changes
  run: |
    git diff --exit-code tests/conformance_baselines/
```
