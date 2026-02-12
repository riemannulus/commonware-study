# Conformance (적합성 검증)

Conformance는 Commonware의 핵심 구성 요소들이 결정론적(deterministic)으로 동작하는지 검증하는 안정성 테스트 프레임워크입니다.

## 개요

분산 시스템, 특히 합의(consensus) 프로토콜에서는 모든 노드가 동일한 입력에 대해 정확히 동일한 출력을 생성해야 합니다. Conformance primitive는 이러한 결정론적 동작을 보장하기 위해 설계되었습니다.

### 핵심 기능

- **대규모 테스트 커버리지**: 65,536개의 자동 생성된 테스트 케이스
- **해시 기반 검증**: 출력의 결정론적 특성을 해시로 검증
- **회귀 방지**: 코드 변경이 동작을 변경하지 않았는지 확인
- **CI/CD 통합**: 자동화된 적합성 검증

## 왜 Stability Verification이 중요한가?

### 합의 프로토콜의 요구사항

블록체인과 같은 분산 시스템에서는:

1. **상태 복제(State Replication)**: 모든 노드가 동일한 상태를 유지해야 함
2. **결정론적 실행(Deterministic Execution)**: 같은 입력 → 같은 출력
3. **버그 탐지(Bug Detection)**: 비결정적 동작은 치명적인 합의 실패로 이어질 수 있음

### 실제 사례

비결정론적 동작의 예:
- 부동 소수점 연산의 순서 의존성
- 해시맵 반복 순서의 비결정성
- 타임스탬프나 난수 사용
- 메모리 주소에 의존하는 로직

Conformance는 이러한 문제들을 개발 단계에서 조기에 발견합니다.

## 핵심 개념

### Conformance Trait

모든 검증 가능한 컴포넌트는 `Conformance` trait을 구현합니다:

```rust
pub trait Conformance {
    /// 테스트 케이스 생성
    fn generate_test_cases(&self) -> Vec<TestCase>;

    /// 테스트 실행 및 결과 해싱
    fn execute_and_hash(&self, case: &TestCase) -> Hash;
}
```

### ConformanceFile

테스트 결과를 저장하고 비교하는 구조:

```rust
pub struct ConformanceFile {
    version: String,
    test_count: usize,
    hashes: Vec<Hash>,
}
```

### 65,536 테스트 케이스

2^16 = 65,536개의 테스트 케이스가 생성되는 이유:
- **전체 입력 공간 커버리지**: 16비트 입력 조합을 모두 테스트
- **엣지 케이스 발견**: 희귀한 경계 조건 포착
- **통계적 신뢰성**: 충분한 샘플 크기

## 사용 시나리오

### 1. 새로운 기능 개발

```rust
#[conformance_test]
fn test_new_feature() {
    // 구현이 결정론적인지 자동 검증
}
```

### 2. 리팩토링

코드를 변경해도 동작이 동일한지 확인:

```bash
cargo test --package conformance
```

### 3. 버전 업그레이드

의존성 업데이트 후 동작 변경 여부 검증

## 워크플로우

```
1. 코드 작성/변경
   ↓
2. Conformance 테스트 실행
   ↓
3. 해시 비교
   ↓
4. ✓ 일치: 통과
   ✗ 불일치: 동작 변경 감지
   ↓
5. 의도적 변경인 경우: 베이스라인 업데이트
   비의도적 변경: 버그 수정
```

## 다른 문서

- **[Code Analysis](./code-analysis.md)**: 구현 세부사항 분석
- **[Theory](./theory.md)**: 결정론적 실행 이론
- **[Practical Guide](./practical-guide.md)**: 실전 사용 가이드

## 관련 Primitives

- **[Coding](../coding/)**: Reed-Solomon erasure coding - conformance로 검증됨
- **[Consensus](../../05-consensus/consensus/README.md)**: 합의 프로토콜 - 결정론적 실행 필수
- **[Storage](../../04-storage/storage/README.md)**: 저장소 계층 - 일관성 검증

## 참고사항

Conformance는 **개발 도구**입니다. 프로덕션 코드에서는 불필요한 오버헤드를 추가하지 않도록 feature flag로 제어됩니다:

```toml
[features]
conformance = ["commonware-macros/conformance"]
```
