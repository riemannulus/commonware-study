# Practical Guide: Conformance 실전 가이드

이 문서는 Conformance primitive를 실제 프로젝트에 적용하는 방법을 단계별로 설명합니다.

## 시작하기

### 의존성 추가

```toml
# Cargo.toml
[dependencies]
commonware-conformance = "0.1"

[dev-dependencies]
commonware-conformance = { version = "0.1", features = ["test-utils"] }

[features]
conformance = ["commonware-conformance/full"]
```

### 프로젝트 구조

```
my-project/
├── src/
│   ├── lib.rs
│   └── my_component.rs
├── tests/
│   ├── conformance/
│   │   └── my_component_tests.rs
│   └── conformance_baselines/
│       └── my_component_encoding.json
└── Cargo.toml
```

## 기본 사용법

### Step 1: Conformance Trait 구현

```rust
// src/my_component.rs
use commonware_conformance::Conformance;
use serde::{Serialize, Deserialize};

pub struct MyEncoder {
    config: Config,
}

#[derive(Serialize, Deserialize)]
pub struct EncodingResult {
    data: Vec<u8>,
    checksum: u32,
}

impl Conformance for MyEncoder {
    type Input = Vec<u8>;
    type Output = EncodingResult;

    fn generate_cases() -> Vec<Self::Input> {
        let mut cases = Vec::new();

        // 다양한 크기의 입력 생성
        for size in [0, 1, 2, 4, 8, 16, 32, 64, 128, 256] {
            for pattern in [0u8, 0xFF, 0xAA, 0x55] {
                let data = vec![pattern; size];
                cases.push(data);
            }
        }

        // 65,536개가 될 때까지 추가 케이스 생성
        while cases.len() < 65536 {
            let size = (cases.len() % 512) + 1;
            let pattern = (cases.len() & 0xFF) as u8;
            cases.push(vec![pattern; size]);
        }

        cases
    }

    fn execute(&self, input: Self::Input) -> Self::Output {
        // 실제 인코딩 로직
        let data = self.encode(&input);
        let checksum = calculate_checksum(&data);

        EncodingResult { data, checksum }
    }
}
```

### Step 2: 테스트 작성

```rust
// tests/conformance/my_component_tests.rs
use commonware_conformance::{conformance_test, ConformanceFile};
use my_project::MyEncoder;

#[conformance_test]
fn my_component_encoding() {
    let encoder = MyEncoder::default();
    encoder.run_conformance()
}

#[conformance_test(baseline = "custom_baseline.json")]
fn my_component_with_config() {
    let encoder = MyEncoder::with_config(Config::custom());
    encoder.run_conformance()
}
```

### Step 3: 베이스라인 생성

첫 실행 시 베이스라인을 생성합니다:

```bash
# 베이스라인 생성 모드로 테스트 실행
CONFORMANCE_GENERATE=1 cargo test --features conformance

# 생성된 파일 확인
ls tests/conformance_baselines/
# → my_component_encoding.json
```

### Step 4: 검증 실행

```bash
# 정상 테스트 실행
cargo test --features conformance

# 출력:
# running 1 test
# test conformance::my_component_encoding ... ok
```

## 고급 사용법

### 복잡한 입력 타입

#### 구조화된 입력

```rust
#[derive(Clone, Debug)]
pub struct ComplexInput {
    data: Vec<u8>,
    params: (u8, u8),
    flags: u16,
}

impl Conformance for MyProcessor {
    type Input = ComplexInput;
    type Output = ProcessedData;

    fn generate_cases() -> Vec<Self::Input> {
        let mut cases = Vec::new();

        for data_len in [0, 1, 16, 64, 256] {
            for &(param1, param2) in &[(1, 1), (2, 4), (8, 16)] {
                for flags in 0u16..256 {
                    cases.push(ComplexInput {
                        data: vec![0; data_len],
                        params: (param1, param2),
                        flags,
                    });
                }
            }
        }

        cases
    }

    fn execute(&self, input: Self::Input) -> Self::Output {
        self.process(&input.data, input.params, input.flags)
    }
}
```

#### 조합 폭발 제어

```rust
fn generate_cases() -> Vec<Self::Input> {
    let mut cases = Vec::new();
    let target = 65536;

    // 전략 1: 경계값 + 랜덤 샘플
    let boundaries = generate_boundary_cases(); // ~1,000개
    let random = generate_random_cases(target - boundaries.len());

    cases.extend(boundaries);
    cases.extend(random);

    cases
}

fn generate_boundary_cases() -> Vec<Input> {
    // 알려진 엣지 케이스
    vec![
        Input::min_value(),
        Input::max_value(),
        Input::zero(),
        Input::overflow_case(),
        // ...
    ]
}

fn generate_random_cases(count: usize) -> Vec<Input> {
    use rand::SeedableRng;
    use rand::rngs::StdRng;

    // 결정론적 랜덤 생성 (시드 고정)
    let mut rng = StdRng::seed_from_u64(0x1234567890ABCDEF);

    (0..count)
        .map(|_| Input::random(&mut rng))
        .collect()
}
```

### 병렬 실행

```rust
use rayon::prelude::*;

impl Conformance for ExpensiveProcessor {
    fn run_conformance(&self) -> ConformanceResult {
        let cases = Self::generate_cases();

        // 병렬 처리로 속도 향상
        let hashes: Vec<_> = cases
            .par_iter()
            .map(|case| {
                let output = self.execute(case.clone());
                hash_output(&output)
            })
            .collect();

        ConformanceResult { hashes }
    }
}
```

### 커스텀 해싱

```rust
use commonware_conformance::hash_output;

impl Conformance for CustomOutput {
    type Output = MyComplexType;

    fn execute(&self, input: Self::Input) -> Self::Output {
        // 복잡한 출력 생성
        MyComplexType::new(input)
    }

    fn run_conformance(&self) -> ConformanceResult {
        let cases = Self::generate_cases();
        let mut hashes = Vec::new();

        for case in cases {
            let output = self.execute(case);

            // 커스텀 직렬화 (특정 필드만 해싱)
            let canonical = output.to_canonical_form();
            let hash = hash_output(&canonical);

            hashes.push(hash);
        }

        ConformanceResult { hashes }
    }
}
```

## 베이스라인 관리

### 베이스라인 업데이트

```bash
# 방법 1: 환경 변수 사용
CONFORMANCE_GENERATE=1 cargo test --features conformance test_name

# 방법 2: 헬퍼 스크립트 사용
./scripts/update_conformance_baseline.sh test_name

# 방법 3: 전체 재생성
./scripts/regenerate_all_baselines.sh
```

### 업데이트 스크립트 예시

```bash
#!/bin/bash
# scripts/update_conformance_baseline.sh

TEST_NAME=$1

if [ -z "$TEST_NAME" ]; then
    echo "Usage: $0 <test_name>"
    exit 1
fi

echo "Regenerating baseline for: $TEST_NAME"

# 기존 베이스라인 백업
BASELINE_FILE="tests/conformance_baselines/${TEST_NAME}.json"
if [ -f "$BASELINE_FILE" ]; then
    cp "$BASELINE_FILE" "${BASELINE_FILE}.backup"
    echo "Backed up existing baseline"
fi

# 새 베이스라인 생성
CONFORMANCE_GENERATE=1 cargo test --features conformance "$TEST_NAME"

# 차이점 표시
if [ -f "${BASELINE_FILE}.backup" ]; then
    echo -e "\nChanges:"
    diff "${BASELINE_FILE}.backup" "$BASELINE_FILE" || true
fi

echo -e "\nBaseline updated. Review changes and commit if correct."
```

### 베이스라인 비교

```bash
# 현재 결과와 베이스라인 비교
cargo test --features conformance -- --nocapture

# 불일치 발견 시 상세 정보
CONFORMANCE_VERBOSE=1 cargo test --features conformance
```

## CI/CD 통합

### GitHub Actions

```yaml
# .github/workflows/conformance.yml
name: Conformance Tests

on:
  pull_request:
  push:
    branches: [main]

jobs:
  conformance:
    runs-on: ubuntu-latest

    steps:
      - uses: actions/checkout@v3

      - name: Install Rust
        uses: actions-rs/toolchain@v1
        with:
          toolchain: stable
          profile: minimal

      - name: Cache cargo registry
        uses: actions/cache@v3
        with:
          path: ~/.cargo/registry
          key: ${{ runner.os }}-cargo-registry-${{ hashFiles('**/Cargo.lock') }}

      - name: Run conformance tests
        run: cargo test --features conformance

      - name: Check for uncommitted baseline changes
        run: |
          git diff --exit-code tests/conformance_baselines/ || {
            echo "❌ Baseline files have changed!"
            echo "If this is intentional, regenerate and commit baselines:"
            echo "  CONFORMANCE_GENERATE=1 cargo test --features conformance"
            exit 1
          }

      - name: Upload baseline artifacts on failure
        if: failure()
        uses: actions/upload-artifact@v3
        with:
          name: conformance-baselines
          path: tests/conformance_baselines/
```

### Nightly 전체 검증

```yaml
# .github/workflows/nightly-conformance.yml
name: Nightly Conformance

on:
  schedule:
    - cron: '0 2 * * *'  # 매일 02:00 UTC

jobs:
  extensive-conformance:
    runs-on: ubuntu-latest

    steps:
      - uses: actions/checkout@v3

      - name: Run extended conformance tests
        run: |
          cargo test --features conformance --release
          cargo test --features conformance,test-utils --release

      - name: Performance benchmark
        run: |
          cargo bench --features conformance

      - name: Generate conformance report
        run: |
          ./scripts/generate_conformance_report.sh > report.md

      - name: Upload report
        uses: actions/upload-artifact@v3
        with:
          name: conformance-report
          path: report.md
```

### Pre-commit Hook

```bash
#!/bin/bash
# .git/hooks/pre-commit

# conformance 테스트 실행
echo "Running conformance tests..."
cargo test --features conformance --quiet

if [ $? -ne 0 ]; then
    echo "❌ Conformance tests failed!"
    echo "Fix the issues or update baselines if changes are intentional."
    exit 1
fi

# 베이스라인 파일이 변경되었는지 확인
if git diff --cached --name-only | grep -q "conformance_baselines"; then
    echo "⚠️  Baseline files are being committed."
    echo "Make sure this is intentional!"
    read -p "Continue? (y/n) " -n 1 -r
    echo
    if [[ ! $REPLY =~ ^[Yy]$ ]]; then
        exit 1
    fi
fi

echo "✓ Conformance tests passed"
```

## 문제 해결

### 불일치 디버깅

```rust
// tests/debug_conformance.rs
use commonware_conformance::ConformanceFile;

#[test]
#[ignore] // 수동 실행용
fn debug_mismatch() {
    let baseline = ConformanceFile::load(
        "tests/conformance_baselines/my_test.json"
    ).unwrap();

    let encoder = MyEncoder::default();
    let current = encoder.run_conformance();

    let comparison = baseline.compare(&current);

    match comparison {
        ConformanceComparison::Mismatch { indices } => {
            println!("Found {} mismatches", indices.len());

            // 첫 5개 불일치 케이스 분석
            for &idx in indices.iter().take(5) {
                println!("\n=== Mismatch at index {} ===", idx);

                // 입력 재구성
                let cases = MyEncoder::generate_cases();
                let input = &cases[idx];

                println!("Input: {:?}", input);

                // 현재 출력
                let output = encoder.execute(input.clone());
                println!("Current output: {:?}", output);

                // 해시 비교
                println!("Expected hash: {}", hex::encode(baseline.hashes[idx]));
                println!("Actual hash:   {}", hex::encode(current.hashes[idx]));
            }
        }
        _ => println!("No mismatches found"),
    }
}
```

### 실행 방법

```bash
# 디버그 테스트 실행
cargo test --features conformance debug_mismatch -- --ignored --nocapture
```

### 일반적인 문제들

#### 1. 부동소수점 비결정성

```rust
// ✗ 문제
fn calculate(value: f64) -> f64 {
    value * 1.5 + 0.1  // 플랫폼 차이 가능
}

// ✓ 해결
fn calculate(value: u64) -> u64 {
    value * 3 / 2  // 정수 연산
}
```

#### 2. HashMap 순서

```rust
// ✗ 문제
use std::collections::HashMap;

let mut map = HashMap::new();
for (k, v) in map.iter() {  // 순서 비결정적
    // ...
}

// ✓ 해결 1: BTreeMap
use std::collections::BTreeMap;

let map = BTreeMap::new();  // 정렬된 순서

// ✓ 해결 2: 명시적 정렬
let mut keys: Vec<_> = map.keys().collect();
keys.sort();
for k in keys {
    // ...
}
```

#### 3. 시스템 의존성

```rust
// ✗ 문제
use std::time::{SystemTime, UNIX_EPOCH};

fn get_timestamp() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_secs()
}

// ✓ 해결
fn get_timestamp(consensus_time: u64) -> u64 {
    consensus_time  // 입력으로 전달
}
```

#### 4. 랜덤성

```rust
// ✗ 문제
use rand::random;

fn generate_id() -> u64 {
    random()  // 비결정적
}

// ✓ 해결
use rand::{SeedableRng, rngs::StdRng};

fn generate_id(seed: u64) -> u64 {
    let mut rng = StdRng::seed_from_u64(seed);
    rng.gen()
}
```

## 성능 최적화

### 테스트 시간 단축

```rust
#[cfg(test)]
mod conformance_tests {
    use super::*;

    // 빠른 개발용 테스트 (1,000 케이스)
    #[test]
    #[cfg(not(feature = "full-conformance"))]
    fn quick_conformance() {
        let cases = MyEncoder::generate_cases()
            .into_iter()
            .step_by(65)  // 65,536 / 1,000 ≈ 65
            .collect();

        // 축소된 테스트 실행
    }

    // 완전한 테스트 (65,536 케이스)
    #[conformance_test]
    #[cfg(feature = "full-conformance")]
    fn full_conformance() {
        let encoder = MyEncoder::default();
        encoder.run_conformance()
    }
}
```

### 증분 검증

```rust
// 변경된 케이스만 재검증
pub fn incremental_conformance(
    baseline: &ConformanceFile,
    changed_indices: &[usize],
) -> Result<(), ConformanceError> {
    let encoder = MyEncoder::default();
    let cases = MyEncoder::generate_cases();

    for &idx in changed_indices {
        let input = &cases[idx];
        let output = encoder.execute(input.clone());
        let hash = hash_output(&output);

        if hash != baseline.hashes[idx] {
            return Err(ConformanceError::HashMismatch(vec![idx]));
        }
    }

    Ok(())
}
```

## 모범 사례

### 1. 테스트 케이스 설계

```rust
fn generate_cases() -> Vec<Self::Input> {
    let mut cases = Vec::new();

    // 1. 경계값 (명시적)
    cases.extend(generate_boundary_cases());

    // 2. 알려진 엣지 케이스
    cases.extend(generate_known_edge_cases());

    // 3. 대표 샘플
    cases.extend(generate_representative_samples());

    // 4. 랜덤 (결정론적 시드)
    cases.extend(generate_deterministic_random());

    cases
}
```

### 2. 문서화

```rust
/// Reed-Solomon 인코더의 적합성 테스트
///
/// # 테스트 범위
/// - 데이터 샤드: 1..256
/// - 패리티 샤드: 1..256
/// - 총 케이스: 65,536
///
/// # 검증 내용
/// - 인코딩 결과의 결정론성
/// - 복구 기능의 일관성
///
/// # 베이스라인
/// - 파일: `tests/conformance_baselines/rs_encoding.json`
/// - 생성일: 2024-01-15
/// - 버전: 1.0
#[conformance_test]
fn reed_solomon_encoding() {
    // ...
}
```

### 3. 버전 관리

```json
// tests/conformance_baselines/my_test.json
{
  "version": "1.0",
  "test_count": 65536,
  "metadata": {
    "algorithm": "reed-solomon",
    "parameters": {
      "data_shards": "1..256",
      "parity_shards": "1..256"
    },
    "generated_at": "2024-01-15T10:30:00Z",
    "git_commit": "abc123def456"
  },
  "hashes": [...]
}
```

### 4. 회귀 추적

```bash
# 베이스라인 변경 이력 추적
git log --oneline tests/conformance_baselines/

# 특정 변경 이유 확인
git show <commit-hash>
```

## 실전 예시: Reed-Solomon

완전한 구현 예시:

```rust
// src/reed_solomon.rs
use commonware_conformance::Conformance;

pub struct ReedSolomon {
    data_shards: usize,
    parity_shards: usize,
}

impl Conformance for ReedSolomon {
    type Input = (usize, usize, Vec<u8>);
    type Output = Vec<Vec<u8>>;

    fn generate_cases() -> Vec<Self::Input> {
        let mut cases = Vec::new();

        // 256 x 256 = 65,536 조합
        for data in 1usize..=256 {
            for parity in 1usize..=256 {
                // 고정된 테스트 데이터
                let test_data = vec![0u8; 32];
                cases.push((data, parity, test_data));
            }
        }

        cases
    }

    fn execute(&self, input: Self::Input) -> Self::Output {
        let (data, parity, test_data) = input;

        let encoder = Self::new(data, parity).unwrap();
        encoder.encode(&test_data).unwrap()
    }
}

// tests/conformance/reed_solomon.rs
#[conformance_test]
fn reed_solomon_encoding() {
    let rs = ReedSolomon::default();
    rs.run_conformance()
}
```

## 다음 단계

- **[README](./README.md)**: Conformance 개요
- **[Code Analysis](./code-analysis.md)**: 구현 세부사항
- **[Theory](./theory.md)**: 이론적 배경
- **[Coding Primitive](../coding/)**: Reed-Solomon 구현 예시
