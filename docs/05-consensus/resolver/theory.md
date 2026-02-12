# Resolver Theory (해결 이론)

이 문서는 Resolver primitive의 이론적 기반을 다룹니다. 데이터 해결(data resolution), 합의 모델, 안전성 증명을 포괄적으로 설명합니다.

## 데이터 해결의 이론적 기반

### Data Resolution이란?

**Data Resolution**은 분산 시스템에서 여러 노드가 제안한 데이터 중 하나를 선택하고, 그 선택이 네트워크 전체에서 일관되게 유지되도록 하는 과정입니다.

블록체인에서는:
- **Data = Block**: 블록이 해결(resolve)되어야 할 데이터
- **Resolution = Finalization**: 블록이 최종화되면 되돌릴 수 없음
- **Resolver = Arbiter**: 어떤 블록이 최종화될지 결정

### Why Resolution Matters in Consensus

#### 1. Total Order (전체 순서)

블록체인은 **totally ordered log**입니다. 모든 노드가 블록의 동일한 순서에 합의해야 합니다.

```
Without Resolver:
Node A: [B1] [B2a] [B3]
Node B: [B1] [B2b] [B3]
           ↑ Fork! (inconsistency)

With Resolver:
Node A: [B1] [B2] [B3]
Node B: [B1] [B2] [B3]
         ↑ Same block chosen
```

#### 2. Safety (안전성)

**Safety**: 두 정직한 노드가 서로 다른 블록을 최종화하지 않음

Resolver는 다음을 보장합니다:
- **No double finalization**: 동일한 height에서 두 개의 서로 다른 블록이 최종화될 수 없음
- **Irreversibility**: 최종화된 블록은 되돌릴 수 없음
- **Agreement**: 모든 정직한 노드가 동일한 블록에 합의

#### 3. Liveness (활성도)

**Liveness**: 시스템이 항상 진행됨 (블록이 계속 생성됨)

Resolver는 다음을 보장합니다:
- **Progress**: 타임아웃 발생 시 view change로 진행
- **Leader rotation**: 실패한 리더 우회
- **Guaranteed finalization**: f < n/3 조건 하에서 블록 최종화

## Byzantine Fault Tolerance in Resolver

### BFT 가정

Resolver는 **Asynchronous BFT** 모델을 기반으로 합니다:

- **n validators** 중 **f < n/3** 개가 Byzantine (악의적)
- **Quorum size**: 2f+1 (전체의 2/3 이상)
- **Safety threshold**: f+1 개의 정직한 서명으로 충분

### Safety Proof (안전성 증명)

**정리**: 두 개의 서로 다른 블록 B와 B'가 동일한 height h에서 최종화될 수 없다.

**증명**:
1. 블록 B가 height h에서 최종화되려면 **2f+1 개의 서명**이 필요
2. 블록 B'가 height h에서 최종화되려면 **2f+1 개의 서명**이 필요
3. 총 validator 수 n = 3f+1
4. 두 quorum의 교집합: (2f+1) + (2f+1) - (3f+1) = **f+1**
5. f개 이하가 Byzantine이므로, 교집합에는 **최소 1개의 정직한 validator** 존재
6. 정직한 validator는 동일한 height에서 두 개의 서로 다른 블록에 서명하지 않음 (equivocation 금지)
7. **모순** → B와 B'는 동시에 최종화될 수 없음 ∎

### Liveness Guarantee (활성도 보장)

**정리**: 네트워크가 부분적으로 동기화된(partially synchronized) 상태에서, f < n/3 조건 하에 시스템은 항상 진행된다.

**보장 조건**:
1. **GST (Global Stabilization Time) 이후**: 메시지가 유한 시간 내에 전달됨
2. **Honest majority**: n - f ≥ 2f+1 개의 정직한 validator
3. **Timeout mechanism**: 리더 실패 시 view change

## Pull vs Push Models

Resolver는 **Hybrid Pull-Push** 모델을 사용합니다.

### Push Model (기본 경로)

Proposer가 블록을 네트워크에 push:

```
Proposer: "여기 새 블록입니다!" → Broadcast → All Validators
```

**장점**:
- 빠른 전파 (single round-trip)
- 낮은 latency

**단점**:
- 네트워크 대역폭 소모 (모든 노드에 전송)
- Byzantine proposer가 선택적으로 전송 가능 (일부 노드에만)

### Pull Model (복구 경로)

Validator가 누락된 데이터를 요청:

```
Validator: "블록 해시 H를 가진 블록을 주세요" → Request → Peers
```

**장점**:
- 데이터 무결성 보장 (해시 기반 요청)
- Byzantine resilience (여러 피어에서 검증)

**단점**:
- 추가 round-trip 필요
- Latency 증가

### Commonware의 Hybrid 접근

```
Happy path (optimistic):
  Proposer ──Push──> Validators
         (single round, ~200ms)

Recovery path (pessimistic):
  Validator ──Pull──> Multiple Peers
         (multi-round, fallback)
```

## Consensus Models

### Round-based vs Height-based

#### Tendermint (Round-based)

```
Height 100:
  Round 0: Propose → Prevote → Precommit → Commit (성공)

Height 101:
  Round 0: Propose → Prevote → (timeout)
  Round 1: Propose → Prevote → Precommit → Commit (성공)
```

- 각 round에서 독립적인 합의 시도
- Round별로 O(n²) 메시지

#### Commonware Resolver (Height-based)

```
Height 100: Propose → (2f+1 votes) → Commit (성공)
Height 101: Propose → (2f+1 votes) → Commit (성공)
Height 102: Propose → (timeout) → View Change → Propose → Commit
```

- Height 단위로 chain 형성
- Optimistic path에서 O(n) 메시지

### Optimistic Consensus

Resolver는 **optimistic path**를 최대한 활용합니다:

**Optimistic case (99% of time)**:
1. Leader proposes block
2. Validators send votes to leader
3. Leader aggregates signatures (BLS)
4. Leader broadcasts commit proof
5. **Done in O(n) messages**

**Pessimistic case (timeout, Byzantine leader)**:
1. View change timeout
2. Next leader elected
3. Recover state from 2f+1 votes
4. Resume consensus
5. **O(n) ~ O(n log n) messages**

## Consistency Guarantees

### Eventual Consistency vs Strong Consistency

Resolver는 **Strong Consistency**를 제공합니다:

- **Linearizability**: 모든 블록이 전체 순서를 가짐
- **Immediate finality**: 블록이 commit되면 즉시 final
- **No probabilistic finality**: Bitcoin과 달리 확률적 최종성 없음

### Fork Resolution

Resolver는 fork를 **사전에 방지**합니다 (fork resolution 불필요):

```
Traditional blockchain (Bitcoin):
  Fork 발생 → Longest chain rule → Eventually resolve
  (Probabilistic finality)

Commonware Resolver:
  Fork 불가능 → BFT quorum 필요 → No forks
  (Immediate finality)
```

## Timeout and View Change Theory

### Why Timeouts?

**FLP Impossibility Result**: 완전히 비동기 환경에서 deterministic consensus는 불가능

해결책: **Partial synchrony** 가정
- GST 이후 메시지가 유한 시간(∆) 내에 전달됨
- Timeout ≥ ∆ 설정 필요

### Timeout Calculation

```
Timeout(view) = BaseTimeout + view × TimeoutIncrement

예시:
View 0: 500ms
View 1: 700ms
View 2: 900ms
...
```

**Exponential backoff** 또는 **Linear increment** 선택 가능

### View Change Protocol

```
1. Timeout Detection:
   Timer expires → Current leader failed

2. View Change Message:
   Validator broadcasts ViewChange(view+1)

3. Quorum Formation:
   Collect 2f+1 ViewChange messages

4. New Leader Election:
   Leader = DeterministicFunction(height, view+1)

5. State Recovery:
   New leader requests last committed state

6. Resume:
   New leader proposes next block
```

## Equivocation and Slashing

### Equivocation (이중 서명)

**정의**: 동일한 height와 view에서 서로 다른 블록에 서명

```
Validator V:
  Signs Block A at (height=100, view=0)
  Signs Block B at (height=100, view=0)
  where A ≠ B
  → Equivocation!
```

### Detection

Resolver는 equivocation을 감지합니다:

```rust
if signature_valid(block_a, validator_v)
   && signature_valid(block_b, validator_v)
   && block_a.height == block_b.height
   && block_a.view == block_b.view
   && block_a.hash != block_b.hash {
    // Equivocation detected!
    report_slash(validator_v);
}
```

### Slashing

Equivocation 증거는 application layer로 전달되어 처벌:
- Validator의 stake 삭감
- Validator 강제 제거
- 네트워크 평판 하락

## Theoretical Performance Bounds

### Message Complexity

| Phase | Messages |
|-------|----------|
| Block proposal | O(n) (broadcast) |
| Vote collection | O(n) (validators → leader) |
| Commit broadcast | O(n) (leader → validators) |
| **Total (optimistic)** | **O(n)** |
| View change (pessimistic) | O(n²) (worst case) |

Tendermint: **O(n²) 모든 round**

### Time Complexity

```
Best case (optimistic):
  T = NetworkLatency + SignatureVerification × n
    ≈ 50ms + 1ms × 100 = 150ms

Average case:
  T ≈ 200ms (measured)

Worst case (view change):
  T = Timeout + ViewChangeLatency
    ≈ 500ms + 200ms = 700ms
```

## Summary

Resolver는 다음을 제공합니다:

- **Strong consistency**: BFT 기반 안전성 보장
- **Fast finality**: Optimistic path에서 ~200ms
- **Byzantine resilience**: f < n/3 조건 하에서 안전성과 활성도 보장
- **Efficient message complexity**: O(n) (Tendermint 대비 O(n²) 감소)
- **Hybrid pull-push model**: 성능과 복원력의 균형

---

**다음**: [Practical Guide](./practical-guide.md)에서 실전 구현 방법을 확인하세요.
