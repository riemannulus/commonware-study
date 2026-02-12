# Theory: 결정론적 실행과 적합성 검증

이 문서는 Conformance primitive의 이론적 기반과 분산 시스템에서의 중요성을 설명합니다.

## 결정론적 실행 이론

### 정의

**결정론적 함수(Deterministic Function)**:
```
∀ input x: f(x) = y ⟹ f(x) = y (항상)
```

동일한 입력에 대해 항상 동일한 출력을 생성하는 함수.

**비결정론적 함수(Non-deterministic Function)**:
```
∃ input x: f(x) = y₁ ∧ f(x) = y₂ where y₁ ≠ y₂
```

동일한 입력에 대해 다른 출력을 생성할 수 있는 함수.

### 분산 시스템에서의 필요성

#### State Machine Replication (SMR)

합의 프로토콜은 State Machine Replication을 기반으로 합니다:

```
Node₁: S₀ →[tx₁]→ S₁ →[tx₂]→ S₂
Node₂: S₀ →[tx₁]→ S₁ →[tx₂]→ S₂
Node₃: S₀ →[tx₁]→ S₁ →[tx₂]→ S₂
```

**요구사항**: 모든 노드가 동일한 트랜잭션 시퀀스로 동일한 상태 변화를 경험해야 함.

#### 비결정론적 동작의 위험

```rust
// ✗ 비결정론적 - 노드마다 다른 결과
fn process_transaction(tx: &Transaction) -> State {
    let timestamp = SystemTime::now(); // 실행 시각 의존
    let random = rand::random::<u64>(); // 랜덤 값

    // 노드마다 다른 상태 생성 → 합의 실패
    State::new(timestamp, random)
}

// ✓ 결정론적 - 모든 노드가 동일한 결과
fn process_transaction(tx: &Transaction) -> State {
    let hash = hash_transaction(tx); // 입력만 의존

    State::new(hash)
}
```

### 결정론성의 계층

| 계층 | 설명 | 예시 |
|------|------|------|
| **순수 함수** | 부작용 없음, 입력만 의존 | `fn add(a: i32, b: i32) -> i32` |
| **참조 투명성** | 표현식을 값으로 대체 가능 | `let x = f(y)` ≡ `f(y)` everywhere |
| **타이밍 독립** | 실행 순서/타이밍과 무관 | 병렬 처리 가능 |
| **플랫폼 독립** | CPU/OS와 무관한 결과 | 크로스 플랫폼 합의 |

## 왜 Conformance가 합의에 중요한가?

### 비잔틴 장애 허용 (Byzantine Fault Tolerance)

BFT 합의에서 정직한 노드는 반드시 동일하게 동작해야 합니다:

```
Honest nodes: H₁, H₂, H₃, ... (결정론적)
Byzantine nodes: B₁, B₂ (임의 동작)

안전성 조건: |H| > 2|B| ∧ ∀i,j: H_i(input) = H_j(input)
```

비결정론적 정직 노드는 비잔틴 노드와 구별 불가능합니다.

### 합의 프로토콜 예시

#### Tendermint/CometBFT

```
Round 1:
  Proposer → Block B
  Validators → Prevote(hash(B))

결정론성 요구:
  ∀ validator v: hash(B) must be identical

비결정론 시:
  Validator 1: hash(B) = 0xABCD...
  Validator 2: hash(B) = 0x1234... ← 합의 실패!
```

#### Practical Byzantine Fault Tolerance (PBFT)

```
Pre-prepare: Primary → ⟨PRE-PREPARE, v, n, m⟩
Prepare: Replica i → ⟨PREPARE, v, n, D(m), i⟩

여기서 D(m) = digest(m)는 반드시 결정론적이어야 함
```

### 실제 버그 사례

#### 1. HashMap 반복 순서

```rust
// ✗ 비결정론적 - Rust의 HashMap은 랜덤 순서
use std::collections::HashMap;

fn serialize_state(state: &HashMap<String, u64>) -> Vec<u8> {
    let mut bytes = Vec::new();
    for (key, value) in state.iter() { // 순서 보장 안됨!
        bytes.extend_from_slice(key.as_bytes());
        bytes.extend_from_slice(&value.to_le_bytes());
    }
    bytes
}

// ✓ 결정론적 - 정렬된 순서
use std::collections::BTreeMap;

fn serialize_state(state: &BTreeMap<String, u64>) -> Vec<u8> {
    let mut bytes = Vec::new();
    for (key, value) in state.iter() { // 정렬 순서 보장
        bytes.extend_from_slice(key.as_bytes());
        bytes.extend_from_slice(&value.to_le_bytes());
    }
    bytes
}
```

#### 2. 부동소수점 연산

```rust
// ✗ 플랫폼 의존적 - FPU 구현 차이
fn calculate_reward(stake: f64, rate: f64) -> f64 {
    stake * rate // 반올림 오차가 플랫폼마다 다를 수 있음
}

// ✓ 정수 연산 - 완전 결정론적
fn calculate_reward(stake_micros: u64, rate_basis_points: u64) -> u64 {
    stake_micros * rate_basis_points / 10000
}
```

#### 3. 시스템 시각

```rust
// ✗ 실행 시각 의존
use std::time::SystemTime;

fn create_block(txs: Vec<Transaction>) -> Block {
    Block {
        timestamp: SystemTime::now(), // 노드마다 다름!
        transactions: txs,
    }
}

// ✓ 합의된 시각 사용
fn create_block(txs: Vec<Transaction>, consensus_time: u64) -> Block {
    Block {
        timestamp: consensus_time, // 모든 노드가 동의
        transactions: txs,
    }
}
```

## 테스팅 방법론

### 포괄적 입력 공간 탐색

#### 완전 탐색 (Exhaustive Testing)

작은 입력 공간에 대해 모든 경우를 테스트:

```rust
// u8 입력 → 256 케이스
for input in 0u8..=255 {
    test_function(input);
}

// (u8, u8) 입력 → 65,536 케이스
for a in 0u8..=255 {
    for b in 0u8..=255 {
        test_function(a, b);
    }
}
```

**장점**:
- 100% 커버리지
- 엣지 케이스 놓치지 않음
- 수학적 완전성

**단점**:
- 큰 입력 공간에 부적합 (u32 → 4B 케이스)

#### Property-Based Testing

임의 입력으로 속성을 검증:

```rust
use proptest::prelude::*;

proptest! {
    #[test]
    fn encoding_is_deterministic(data in any::<Vec<u8>>()) {
        let result1 = encode(&data);
        let result2 = encode(&data);
        assert_eq!(result1, result2);
    }
}
```

**장점**:
- 큰 입력 공간 처리
- 예상치 못한 케이스 발견

**단점**:
- 비결정론적 테스트 (랜덤 시드 의존)
- Conformance에는 부적합

#### Hybrid 접근: 65,536 케이스

Conformance는 하이브리드 전략을 채택:

```
작은 타입 (≤16 bits):
  → 완전 탐색 (65,536 케이스)

큰 타입:
  → 구조화된 샘플링
  → 경계값 + 대표값 + 랜덤 샘플
```

### 엣지 케이스 커버리지

#### 수치 경계

```rust
fn generate_edge_cases() -> Vec<u16> {
    vec![
        0,              // 최소값
        1,              // 최소 + 1
        255,            // 바이트 경계
        256,            // 바이트 경계 + 1
        32767,          // i16 최대값
        32768,          // i16 최대값 + 1
        65535,          // u16 최대값
    ]
}
```

#### 알고리즘 경계

Reed-Solomon encoding 예시:

```rust
fn generate_rs_edge_cases() -> Vec<(u8, u8)> {
    vec![
        (1, 1),         // 최소 구성
        (1, 255),       // 최대 패리티
        (255, 1),       // 최대 데이터
        (128, 127),     // 균형
        (255, 255),     // 최대 구성 (불가능할 수 있음)
    ]
}
```

### 통계적 신뢰성

#### 샘플 크기 분석

입력 공간이 M일 때, N개 샘플로 결함 탐지 확률:

```
P(결함 탐지) = 1 - (1 - p)^N

여기서 p = 결함 비율
```

**예시**:
- M = 2^32 (u32)
- 결함 비율 p = 0.001% (10,000개 중 1개)
- N = 65,536 샘플

```
P(탐지) = 1 - (1 - 0.00001)^65536
        ≈ 0.481 (48.1%)
```

65,536개 샘플은 희귀 결함도 합리적인 확률로 탐지합니다.

## 해시 기반 검증의 수학적 기초

### 암호학적 해시 함수 속성

Blake3 해시 함수 H는 다음 속성을 만족:

1. **결정론성**: H(x) = H(x) 항상
2. **충돌 저항성**: H(x) = H(y) ⟹ x = y (계산적 불가능)
3. **빠른 계산**: O(n) 시간 복잡도

### 검증 프로토콜

```
Step 1: 베이스라인 생성
  baseline = [H(f(x₁)), H(f(x₂)), ..., H(f(xₙ))]

Step 2: 회귀 테스트
  current = [H(f(x₁)), H(f(x₂)), ..., H(f(xₙ))]

Step 3: 비교
  ∀i: baseline[i] = current[i] ⟹ f는 변경되지 않음
```

### 충돌 확률

Blake3는 256비트 출력:

```
생일 역설 공격:
  충돌 확률 50% 달성에 필요한 시도:
  √(2^256) ≈ 2^128 ≈ 3.4 × 10^38

65,536개 테스트의 충돌 확률:
  ≈ (65,536)² / 2^257 ≈ 10^-68 (무시 가능)
```

실질적으로 해시 충돌은 불가능하므로, 해시 일치는 출력 일치를 보장합니다.

## 상태 공간 모델

### Finite State Machine 검증

```
State Space: S = {s₁, s₂, ..., sₙ}
Transitions: T = S × Input → S

결정론성 검증:
  ∀s ∈ S, ∀i ∈ Input:
    T(s, i) = s' (유일)
```

### 검증 커버리지

```
State Coverage:
  |visited_states| / |total_states|

Transition Coverage:
  |visited_transitions| / |possible_transitions|
```

65,536개 테스트로 달성 가능한 커버리지:
- 작은 상태 공간 (< 2^16): 100%
- 중간 상태 공간 (2^16 ~ 2^32): 높은 확률
- 큰 상태 공간 (> 2^32): 대표 샘플

## 형식 검증과의 관계

### Conformance Testing vs. Formal Verification

| 측면 | Conformance Testing | Formal Verification |
|------|---------------------|---------------------|
| **범위** | 테스트 케이스에 한정 | 모든 가능한 입력 |
| **완전성** | 불완전 (샘플링) | 완전 (수학적 증명) |
| **비용** | 낮음 (자동화) | 높음 (전문 지식 필요) |
| **실용성** | 매우 높음 | 제한적 |
| **버그 탐지** | 실제 실행 결과 | 논리적 오류 |

### 상호 보완

```
Formal Verification:
  ✓ 알고리즘 정확성 증명
  ✓ 안전성 속성 보장
  ✗ 구현 버그 미탐지

Conformance Testing:
  ✓ 실제 구현 검증
  ✓ 플랫폼 차이 탐지
  ✓ 회귀 방지
  ✗ 완전성 미보장

이상적 조합: Formal Verification + Conformance Testing
```

## Consensus 알고리즘 적용

### PBFT 상태 머신

```rust
enum PbftState {
    PrePrepare,
    Prepare,
    Commit,
    Decided,
}

// 결정론적 상태 전이 검증
#[conformance_test]
fn pbft_state_transitions() {
    for state in [PrePrepare, Prepare, Commit] {
        for msg in generate_all_messages() {
            let next = state.transition(msg);
            // 모든 노드가 동일한 전이를 경험해야 함
            assert_deterministic(next);
        }
    }
}
```

### Tendermint Round 처리

```rust
#[conformance_test]
fn tendermint_round_logic() {
    for round in 0..256 {
        for vote_pattern in generate_vote_patterns() {
            let decision = process_round(round, vote_pattern);
            // 모든 검증자가 동일한 결정에 도달해야 함
            assert_deterministic(decision);
        }
    }
}
```

## 실무적 고려사항

### 성능 vs. 완전성 트레이드오프

```
완전 탐색: O(M) 여기서 M = 입력 공간 크기
샘플링: O(N) 여기서 N = 샘플 크기 (N << M)

65,536 = 2^16:
  - u8 쌍: 완전 커버 (256² = 65,536)
  - u16: 완전 커버 (2^16 = 65,536)
  - u32: 샘플 (2^32 ≫ 65,536)
```

### CI/CD 통합 전략

```yaml
Pull Request:
  - 빠른 검증 (1,000 케이스, ~30초)

Nightly Build:
  - 전체 검증 (65,536 케이스, ~5분)

Release:
  - 철저한 검증 (모든 구성, ~30분)
```

### 베이스라인 업데이트 정책

| 상황 | 조치 | 승인 |
|------|------|------|
| 버그 수정 | 검증 후 업데이트 | 자동 |
| 기능 추가 | 새 베이스라인 추가 | 리뷰 필요 |
| 알고리즘 변경 | 전체 재검증 | 신중한 리뷰 |
| 리팩토링 | 베이스라인 유지 | 변경 없어야 함 |

## 결론

Conformance testing은 분산 시스템의 결정론적 동작을 보장하는 실용적이고 효과적인 방법입니다:

1. **수학적 기반**: 해시 함수의 충돌 저항성
2. **통계적 신뢰성**: 65,536 케이스의 높은 커버리지
3. **실무적 가치**: CI/CD 통합, 회귀 방지
4. **합의 필수**: BFT 프로토콜의 안전성 보장

형식 검증보다 실용적이고, 단순 테스트보다 체계적인 접근법입니다.
