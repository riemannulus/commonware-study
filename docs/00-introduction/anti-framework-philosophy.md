# Anti-Framework 철학

Commonware가 **"Anti-Framework"**라고 자신을 정의하는 이유를 이해하는 것이 중요합니다. 이것은 단순한 마케팅 용어가 아니라, 근본적인 설계 철학입니다.

## Framework의 문제점

### 전통적 Framework의 구조

Tendermint, Cosmos SDK, Substrate 등의 framework는 다음과 같은 구조를 강요합니다:

```
Fixed Architecture
│
├─ "이 방식으로만 합의한다"
├─ "이 방식으로만 메시지를 보낸다"
├─ "이 방식으로만 상태를 저장한다"
└─ "이 모든 것을 함께 사용해야 한다"
```

### Framework가 만드는 문제들

#### 1. 불필요한 복잡성

**상황**: 간단한 UTXO 체인만 필요한 경우

**Framework의 접근**:
```
Framework가 제공하는 것:
├─ Account model (필요 없음)
├─ Smart contracts (필요 없음)
├─ Complex governance (필요 없음)
├─ Heavy cryptography (필요 없음)
└─ → 모두 포함해야 함
```

**결과**: 불필요한 코드, 무거운 바이너리, 높은 CPU 비용

#### 2. 성능 저하

**Tendermint의 예**:
```
Round-based consensus 구조
│
├─ Prepare phase: 모든 validator이 메시지 교환 O(n²)
├─ Pre-commit phase: 다시 O(n²)
├─ Commit phase: 또 다시 O(n²)
│
└─ 결과: Round당 O(3n²) 메시지
```

**문제점**:
- 모든 validator이 모든 메시지를 받음
- 불필요한 네트워크 대역폭
- CPU 오버헤드 증가
- Block time 1-7초대

**Framework의 고정된 설계이므로 개선 어려움**

#### 3. 유연성 제약

**예제 1: 다른 Consensus 알고리즘 원함**
```
Tendermint:
├─ PBFT 기반 합의 강제됨
├─ HotStuff? 안 됨
├─ Hotstuff? 안 됨
├─ 자신의 알고리즘? 절대 안 됨
└─ → 모든 다른 부분도 다시 구현해야 함
```

**예제 2: 특정 Cryptography만 원함**
```
Cosmos SDK:
├─ 제공하는 모든 암호 알고리즘 포함되어야 함
├─ "ECDSA만 사용하고 싶어"? 불가능
└─ → 불필요한 의존성 포함
```

#### 4. 업그레이드 어려움

**상황**: 합의 알고리즘만 개선하고 싶은 경우

**Framework의 현실**:
```
한 부분을 바꾸면
├─ 네트워킹도 호환성 확인 필요
├─ Storage도 확인 필요
├─ Cryptography도 확인 필요
└─ → 전체를 다시 테스트해야 함
```

**결과**: 개선이 어렵고, 버그 도입 위험 증가

## Anti-Framework 철학

### 핵심 원칙

#### 1. Composition Over Prescription

```
Framework:
"이렇게 해야 한다" ← 처방

Anti-Framework (Commonware):
"이런 도구들이 있다, 필요한 것만 조합하라" ← 자유도움
```

#### 2. 각 Primitive는 독립적

```
Commonware 구조

Collector ──┐
           ├─→ Resolver ──→ Consensus
Gossip ────┤
           ├─→ Network ──────┘
            └─ Storage

각 화살표는 "느슨한 결합(loose coupling)"
다른 부분에 영향 최소화
```

#### 3. 필요한 것만 가져가기

```
Simple UTXO Chain:
├─ Runtime ✓ (필수)
├─ Codec ✓ (필수)
├─ Parallel (선택)
├─ Cryptography (간단버전만)
├─ Consensus ✓ (필수)
├─ Storage ✓ (필수)
├─ Networking ✓ (필수)
└─ Data Availability (불필요)

High-Performance Chain:
├─ 모든 Parallel 최적화 ✓
├─ Advanced Cryptography ✓
├─ Data Availability ✓
└─ → 필요한 만큼만 포함
```

### Commonware와 Framework의 직접 비교

#### 설계 철학

| 측면 | Framework | Commonware |
|------|-----------|-----------|
| **설계 방식** | Top-down (전체 설계 후 구현) | Modular (각 부분 독립 설계) |
| **확장성** | 기존 구조 내에서만 가능 | 새 primitive 추가 가능 |
| **교체 가능성** | 어려움 (의존성 많음) | 쉬움 (느슨한 결합) |
| **최적화** | 전체 context 필요 | 개별 최적화 가능 |

#### 구현 복잡도

| 작업 | Framework | Commonware |
|------|-----------|-----------|
| **새 Consensus 추가** | 매우 어려움 (모든 부분 영향) | 상대적으로 쉬움 |
| **암호 알고리즘 변경** | 어려움 | 쉬움 (Crypto primitive 교체) |
| **성능 최적화** | 전체 영향 분석 필요 | 해당 primitive만 최적화 |
| **버그 수정** | 회귀 테스트 광범위 | 제한된 범위 |

#### 성능 특성

| 지표 | Framework | Commonware |
|------|-----------|-----------|
| **Block Time** | 고정 (1-7s) | 조정 가능 (~200ms) |
| **Message Complexity** | O(n²) (고정) | O(n) (최적화 가능) |
| **CPU Cost** | 높음 (모든 기능 포함) | 필요한 만큼 |
| **메모리** | 높음 | 낮음 |

## 구체적 예제: Tendermint vs Commonware

### 사례 1: 합의 알고리즘 개선

**상황**: Block time을 3배 빠르게 하고 싶다

#### Tendermint 접근

```
기존 코드 분석 → Consensus 수정 → 호환성 확인
  ↓
Networking 호환성 확인
  ↓
Storage 호환성 확인
  ↓
모든 부분 재테스트
  ↓
결과: 매우 복잡, 1-2개월 소요
```

**결과**: Tendermint는 round-based 구조로 개선 한계 있음

#### Commonware 접근

```
Resolver primitive 최적화
  ↓
테스트 (Resolver 범위만)
  ↓
다른 부분은 영향 없음
  ↓
결과: 상대적으로 간단, 2-3주 소요
```

**결과**: Simplex BFT로 ~200ms 달성 (Tendermint의 3-7배 빠름)

### 사례 2: 암호화 요구사항 변경

**상황**: Ethereum-style ECDSA를 원함 (Tendermint의 Ed25519 대신)

#### Tendermint 접근

```
Tendermint의 문제: Ed25519가 깊게 통합됨
  ├─ Consensus 메시지 서명에 사용
  ├─ Peer 인증에 사용
  ├─ Light client verification에 사용
  └─ → 모두 바꿔야 함

비용: 매우 큼, 회귀 위험 높음
```

#### Commonware 접근

```
Cryptography primitive만 교체
  ├─ 서명 인터페이스는 동일
  ├─ 다른 부분은 변경 없음
  └─ → 테스트 범위 제한적

비용: 상대적으로 적음, 회귀 위험 낮음
```

### 사례 3: UTXO vs Account Model

**상황**: UTXO 체인이 필요하다

#### Tendermint 접근

```
Tendermint + Account model 기본
  ├─ Account model 코드 필요 없지만 포함됨
  ├─ Smart contracts 불필요하지만 포함됨
  ├─ Governance 불필요하지만 포함됨
  └─ → 불필요한 복잡성과 비용
```

#### Commonware 접근

```
필요한 부분만 선택:
├─ Storage primitive (상태 저장)
├─ UTXO 전용 스토리지 엔진 작성
├─ Consensus primitive (합의)
├─ Networking primitive (네트워킹)
└─ → 불필요한 기능 없음
```

**결과**:
- 바이너리 크기 작음
- 메모리 사용 적음
- 성능 우수함

## Anti-Framework의 트레이드오프

### Anti-Framework의 비용

Anti-framework가 모든 경우에 우수한 것은 아닙니다.

#### 1. 초기 개발 시간 증가

```
Framework:
└─ 이미 만들어진 것 조합 → 빠름

Anti-Framework (Commonware):
├─ 어떤 primitive를 조합할지 결정 필요
├─ 통합 포인트 설계 필요
└─ → 초기 설계 시간 증가 (하지만 이는 좋은 설계 보장)
```

#### 2. 개발자 자유도 필요

```
Framework:
└─ "이대로 따라라" → 간단함

Anti-Framework (Commonware):
├─ "어떻게 조합할까?" 결정 필요
├─ Architecture 이해 필요
└─ → 높은 기술 수준 요구
```

#### 3. 문서화 필요

```
Framework:
└─ "이 framework 사용법" 문서

Anti-Framework (Commonware):
├─ 각 primitive 문서
├─ 조합 패턴 문서
├─ 성능 특성 문서
└─ → 문서량 증가
```

### Anti-Framework가 적합한 경우

#### ✓ 다음 경우 Anti-Framework 추천

1. **경험 많은 개발자**
   - 7년 이상 블록체인 경험
   - Architecture 설계 경험 있음
   - 자율성 원함

2. **성능 중요**
   - ~200ms block time 필요
   - Message complexity O(n) 필요
   - Custom 최적화 필요

3. **독특한 요구사항**
   - 표준화된 구조 맞지 않음
   - 특정 primitive만 필요
   - 다른 것은 불필요

4. **장기 유지보수**
   - 5년 이상 운영
   - 성능 최적화 필요할 것 같음
   - 점진적 개선 계획

### Anti-Framework가 부적합한 경우

#### ✗ 다음 경우 Framework 추천

1. **빠른 프로토타입 필요**
   - "3개월 안에 블록체인 필요해"
   - 최적화는 나중에

2. **개발자 경험 부족**
   - 2-3년 경력
   - Architecture 설계 경험 없음
   - "그냥 주어진 것 사용하고 싶어"

3. **모든 기능 필요**
   - Smart contracts 필요
   - Governance 필요
   - Dapp ecosystem 필요
   - → Cosmos SDK, Substrate 추천

## Commonware Anti-Framework가 제시하는 방향

### 블록체인 개발의 미래

```
과거:
Monolithic Framework
└─ 모든 것이 함께 (All-or-nothing)

현재 (Commonware 포함):
Modular Primitives
├─ 필요한 것만 조합
├─ 불필요한 것 제외
└─ 최적화 자유도움

미래:
Ecosystem of Primitives
├─ 여러 구현체 선택 가능
├─ Cross-chain primitive 호환성
└─ 완전한 조합 자유도움
```

### Anti-Framework의 가치

```
개발자 자율성
│
├─ 기술적 자유도움
│  └─ 자신의 선택으로 설계
│
├─ 성능 최적화 자유도움
│  └─ 필요한 부분만 최적화
│
├─ 유지보수 용이성
│  └─ 한 부분 개선이 다른 부분 영향 최소화
│
└─ 미래 확장성
   └─ 새 primitive 추가 가능
```

## 결론

### Anti-Framework의 본질

```
"We don't tell you how to build your blockchain.
We give you the building blocks and let you decide."
```

### Commonware 선택의 의미

1. **기술 이해**: Framework 내부가 아니라 블록체인 원리 자체 이해 필요
2. **책임감**: 좋은 설계는 개발자의 책임
3. **성능**: 최적화 기회는 무한함
4. **유연성**: 미래 변화에 강함

### Tendermint 경험자를 위한 메시지

```
Tendermint의 고정된 구조로 할 수 없었던 것들:
├─ Block time 200ms 이하
├─ Message complexity O(n)
├─ 완전한 architecture customization
└─ 이 모든 것이 Commonware로 가능합니다.
```

---

**다음 읽을 문서**: [아키텍처 개요](./architecture-overview.md)
