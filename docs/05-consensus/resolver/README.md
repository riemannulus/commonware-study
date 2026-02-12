# Resolver Primitive

Resolver는 Commonware consensus layer의 두 번째 구성 요소로, **블록 최종화(block finalization)**와 **순서 결정(ordering)**을 담당하는 핵심 primitive입니다.

## 개요

Resolver는 Collector로부터 전달받은 블록 후보(block candidate)를 검증하고, leader election을 통해 다음 블록 proposer를 선택하며, 네트워크 합의를 통해 블록을 최종화하는 역할을 수행합니다.

```
┌──────────────┐      ┌──────────────┐      ┌──────────────┐
│  Collector   │─────→│  Resolver    │─────→│  Consensus   │
│ (TX 정렬)    │      │ (블록 최종화)│      │  (BFT 합의)  │
└──────────────┘      └──────────────┘      └──────────────┘
```

## 핵심 역할

### 1. Leader Election (리더 선출)

다음 블록을 제안할 proposer를 결정합니다.

- **Deterministic selection**: 현재 height와 view 기반으로 결정적 선출
- **Rotation mechanism**: 매 블록마다 리더 순환
- **View change support**: 리더 실패 시 빠른 전환

### 2. Block Finalization (블록 최종화)

제안된 블록이 네트워크에서 합의되었는지 확인합니다.

- **Safety enforcement**: 모순된 블록 방지
- **Quorum verification**: f+1 개 이상의 서명 확인 (BFT threshold)
- **Finality guarantee**: 최종화된 블록은 되돌릴 수 없음

### 3. View Change (뷰 변경)

리더가 실패하거나 타임아웃 발생 시 다음 리더로 전환합니다.

- **Timeout detection**: 블록 제안 지연 감지
- **Fast recovery**: 최소한의 지연으로 복구
- **Byzantine resilience**: 악의적 리더 대응

### 4. Equivocation Detection (이중 서명 감지)

동일한 height에서 서로 다른 블록에 서명하는 Byzantine 행위를 감지합니다.

- **Signature verification**: 각 블록의 서명 검증
- **Conflict detection**: 동일 validator의 이중 서명 탐지
- **Slashing trigger**: 악의적 행위자 처벌 (application layer에서 처리)

## Consensus Layer에서의 위치

```
Consensus Layer Flow:
┌─────────────────────────────────────────────────────────┐
│                                                         │
│  1. Transaction Submission                             │
│     ↓                                                  │
│  Collector (mempool, priority queue)                   │
│     ↓                                                  │
│  2. Block Proposal Preparation                         │
│     ↓                                                  │
│  Resolver (leader election, validation) ←─────────────┐│
│     ↓                                         │       ││
│  3. Block Proposal Broadcasting               │       ││
│     ↓                                         │       ││
│  Consensus (pre-commit, commit)               │       ││
│     ↓                                         │       ││
│  4. Finality Check ──────────────────────────┘       ││
│     ↓                                                 ││
│  5. View Change (if timeout) ─────────────────────────┘│
│     ↓                                                  │
│  Storage (state update)                               │
│                                                         │
└─────────────────────────────────────────────────────────┘
```

## 주요 특징

### Performance (성능)

- **O(n) message complexity**: Tendermint의 O(n²) 대비 획기적 개선
- **Fast finality**: ~200ms 블록 타임 달성
- **Low latency**: 최소한의 네트워크 round-trip

### Safety & Liveness (안전성 및 활성도)

- **Byzantine Fault Tolerance**: f < n/3 조건 하에서 안전성 보장
- **Guaranteed liveness**: 네트워크가 동기화된 상태에서 항상 진행
- **No forks**: Finality 이후 블록 변경 불가능

### Flexibility (유연성)

- **Pluggable leader election**: 다양한 리더 선출 알고리즘 지원
- **Customizable timeout**: 네트워크 상황에 맞는 타임아웃 설정
- **Optional view change**: 빠른 경로(happy path)에서는 view change 불필요

## Tendermint와의 비교

| 항목 | Tendermint | Commonware Resolver |
|------|-----------|---------------------|
| **Approach** | Round-based | Height-based chain |
| **Message complexity** | O(n²) | O(n) |
| **Leader election** | Round-robin per round | Deterministic per height |
| **View change** | 명시적 timeout mechanism | 최적화된 fast recovery |
| **Finality** | 2-phase commit | Optimistic single phase |
| **Block time** | 1-7초 | ~200ms |

## 의존성

Resolver는 다음 primitive에 의존합니다:

```
Resolver
  ├── Network/P2P (피어 통신)
  ├── Network/Stream (메시지 전달)
  ├── Network/Broadcast (블록 전파)
  ├── Cryptography (서명 검증)
  ├── Collector (블록 후보 제공)
  └── Storage (상태 검증)
```

## 다음 단계

- **[Code Analysis](./code-analysis.md)**: Resolver trait과 구현 상세 분석
- **[Theory](./theory.md)**: 데이터 해결 이론 및 합의 모델
- **[Practical Guide](./practical-guide.md)**: 실전 구현 가이드

---

**학습 시간**: 8-10시간
**난이도**: ★★★★☆
**Prerequisites**: Collector, Network primitives, BFT 기초
