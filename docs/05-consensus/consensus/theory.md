# Simplex BFT 이론

> Byzantine Fault Tolerant 합의의 이론적 배경과 Simplex의 핵심 혁신

## 목차

1. [BFT 합의 기초](#bft-합의-기초)
2. [Simplex의 핵심 혁신](#simplex의-핵심-혁신)
3. [2-hop 블록 생성 설명](#2-hop-블록-생성-설명)
4. [3-hop 완결성 설명](#3-hop-완결성-설명)
5. [안전성 증명](#안전성-증명)
6. [활성 증명](#활성-증명)
7. [Tendermint/HotStuff와 비교](#tenderminthotstuff와-비교)
8. [합의 흐름 다이어그램](#합의-흐름-다이어그램)

## BFT 합의 기초

### Byzantine Fault Tolerance란?

Byzantine Fault Tolerance (BFT)는 일부 노드가 **악의적**으로 행동하거나 **임의의 방식**으로 고장나도 시스템이 합의에 도달할 수 있는 속성입니다.

**Byzantine 행동 예시**:
- 다른 노드에게 서로 다른 메시지 전송
- 잘못된 데이터 제안
- 메시지 무시 또는 지연
- 프로토콜 규칙 위반

### Byzantine Generals Problem

원래 문제 (Lamport et al., 1982):

```
상황: 여러 장군이 공격 계획을 합의해야 함
문제: 일부 장군이 배신자(Byzantine)일 수 있음
목표: 충성스러운 장군들이 같은 계획에 합의

조건:
- n명의 장군 중 최대 f명이 배신자
- 충성스러운 장군들은 같은 결정에 도달
- 배신자들은 합의를 방해할 수 없음
```

**수학적 한계**:
- **동기 시스템**: n ≥ 3f+1 (f개 Byzantine 허용하려면 3f+1 노드 필요)
- **비동기 시스템**: 불가능 (FLP Impossibility Theorem)
- **부분 동기 시스템**: n ≥ 3f+1 (실용적)

### 부분 동기 모델 (Partial Synchrony)

Simplex를 포함한 대부분의 실용 BFT는 부분 동기 모델을 가정합니다.

**정의**:
- 네트워크 메시지 전달 시간에 알려지지 않은 상한 Δ가 존재
- 알려지지 않은 시점 GST (Global Stabilization Time) 이후로는 모든 메시지가 Δ 내에 도달
- GST 이전에는 임의의 지연 가능

**실제 의미**:
```
┌─────────── GST ──────────┐
│                           │
▼                           ▼
[임의 지연]         [최대 Δ 지연]
네트워크 불안정      네트워크 안정
(파티션, DDoS 등)    (정상 동작)
```

프로토콜은 GST 이전에도 안전해야 하고, GST 이후에는 진행(liveness)을 보장해야 합니다.

### Quorum과 Intersection

**Quorum**: 2f+1 노드의 집합

**Quorum Intersection 원리**:
```
네트워크: n = 3f+1 노드
Quorum Q1: 2f+1 노드
Quorum Q2: 2f+1 노드

교집합: |Q1 ∩ Q2| ≥ (2f+1) + (2f+1) - (3f+1) = f+1

결론: 두 quorum은 최소 f+1 노드를 공유
      → 최소 1개의 honest 노드 공유 (최대 f개 Byzantine)
```

이 원리가 BFT 안전성의 기초입니다.

## Simplex의 핵심 혁신

Simplex는 Tendermint의 두 가지 핵심 변경으로 성능을 크게 향상시켰습니다.

### 혁신 1: View 전환 조건 변경

**Tendermint**:
```rust
// Honest party는 다음 view로 이동 전에:
// 1. 현재 view의 certificate 수신
// 2. 2Δ 시간 대기 (다른 honest party들이 certificate 받을 때까지)
// 3. 그 후에야 view 전환

if received_certificate(view) {
    wait(2Δ);  // 명시적 대기!
    advance_to_view(view + 1);
}
```

**Simplex**:
```rust
// Honest party는 certificate 수신 즉시 다음 view로 이동
if received_certificate(view) {
    advance_to_view(view + 1);  // 즉시 전환!
}
```

**왜 이게 안전한가?**

Tendermint의 2Δ 대기는 다음 문제를 방지하기 위함:
- View k에서 일부 노드만 certificate 받음
- 이들만 view k+1로 진행
- 나머지는 view k에서 nullify 투표
- → 충돌 위험

Simplex는 이를 다르게 해결:
- View-change 메시지 자체가 no-decision 증명
- n-f개의 view-change가 있으면 해당 view에서 결정이 없었음을 보장
- 따라서 대기 불필요!

### 혁신 2: View-change 메시지의 의미

**Tendermint**:
- View-change는 단순히 "다음 view로 가자"는 의미
- 이전 view에서 결정 여부를 직접 증명하지 않음

**Simplex**:
- View-change (nullify) 메시지가 no-decision proof
- n-f개의 nullify가 있으면, 그 view에서 certificate가 생성되지 않았음을 수학적으로 보장

**증명**:
```
가정: View k에서 certificate 생성됨
→ 최소 2f+1 노드가 notarize 투표
→ 이들은 view k+1로 진행 (즉시 전환!)
→ 최대 f+1 노드만 nullify 투표 가능
→ Nullify quorum (n-f = 2f+1) 불가능
→ 모순!

결론: Nullify quorum 존재 ⇒ 그 view에서 결정 없음
```

### 결과: 더 짧은 타임아웃

**Tendermint**: View-change 타임아웃 = 6Δ
- 리더의 2Δ 대기 포함
- 메시지 전파 시간
- 안전 마진

**Simplex**: View-change 타임아웃 = 3Δ
- 리더 대기 불필요 (0Δ)
- 메시지 전파 시간만 고려
- 2배 더 빠른 recovery!

## 2-hop 블록 생성 설명

Simplex에서 새 블록이 제안되고 certificate가 생성되는 과정은 2번의 네트워크 hop만 필요합니다.

### Hop-by-Hop 분석

```
시간 t=0: 리더가 블록 제안
┌─────────┐
│ Leader  │ notarize(B, v=k)
│ (Node A)│ ──────────────────┐
└─────────┘                   │
                              │ Hop 1: 제안 브로드캐스트
                              │ (시간: 0 → Δ)
                              ▼
                    ┌──────────────────┐
                    │   Validators     │
                    │  (2f+1 nodes)    │
                    └──────────────────┘
                              │
                              │ Validators가:
                              │ 1. 블록 검증
                              │ 2. 서명 생성
                              │ 3. 리더에게 회신
                              │
                              │ Hop 2: 투표 회신
                              │ (시간: Δ → 2Δ)
                              ▼
┌─────────┐         ┌──────────────────┐
│ Leader  │ ◀───────│  Vote messages   │
│ (Node A)│         │  (2f+1 votes)    │
└─────────┘         └──────────────────┘
     │
     │ 리더가:
     │ - 2f+1 투표 수집
     │ - Certificate 생성
     │ - 즉시 다음 view로 전환
     ▼
Certificate created!
시간 t=2Δ
```

**총 레이턴시**: 2Δ (일반적으로 ~200ms)

### 왜 2-hop인가?

**비교: 3-hop 프로토콜 (PBFT 스타일)**:
```
Hop 1: 리더 → Validators (제안)
Hop 2: Validators → Validators (투표 공유)
Hop 3: Validators → 리더 (확인)
```

**Simplex의 최적화**:
```
Hop 1: 리더 → Validators (제안)
Hop 2: Validators → 리더 (투표)
        └─────────────┘
         한 번의 통신으로
         certificate 생성 완료!
```

**핵심**: 리더가 2f+1 투표만 수집하면 certificate 생성 가능. Validator 간 직접 통신 불필요.

### 최적화 기법

**1. 조기 투표 (Early Voting)**:
```rust
// Validator가 블록을 받자마자 검증 시작
async fn on_receive_proposal(block: Block) {
    // 병렬 검증
    let is_valid = tokio::spawn(async move {
        verify_signature(&block).await?;
        verify_transactions(&block).await?;
        verify_state_transition(&block).await?;
        Ok(true)
    }).await?;

    if is_valid {
        // 즉시 투표 (다른 validator 기다리지 않음)
        send_vote(block).await;
    }
}
```

**2. 피그백 (Piggybacking)**:
```rust
// Certificate를 다음 블록 제안에 포함
struct Notarize {
    view: View,
    block: Block,

    // 이전 view의 certificate 포함
    previous_cert: Option<Certificate>,
}
```

이렇게 하면 추가 메시지 전송 없이 certificate 전파.

**3. Speculative Execution**:
```rust
// Certificate 도착 전에 다음 블록 준비 시작
async fn on_collect_votes(block: Block, votes: Vec<Vote>) {
    if votes.len() >= threshold() - 1 {
        // 거의 quorum 도달 → 다음 블록 준비 시작
        tokio::spawn(async move {
            prepare_next_block().await;
        });
    }
}
```

## 3-hop 완결성 설명

Simplex는 블록이 **절대 되돌릴 수 없는 상태**(finalized)로 되기까지 3번의 네트워크 hop이 필요합니다.

### Finalization 규칙

블록 B는 다음 조건에서 finalized:

```
B가 view k에서 notarization 받음
→ View k+1에서 B의 자식 블록이 notarization 받음
→ B가 finalized!
```

**즉, 2-chain rule**: 블록 위에 1개 블록이 더 쌓이면 finalized.

### 3-hop 분석

```
View k                    View k+1                  View k+2
(Block B proposed)        (Block B' proposed)       (B finalized)

t=0
Leader proposes B
  │
  │ Hop 1: B 브로드캐스트 (0 → Δ)
  ▼
Validators receive B
  │
  │ Hop 2: 투표 회신 (Δ → 2Δ)
  ▼
Certificate for B
  │ (Validators가 cert 받으면 즉시 view k+1로 전환)
  ▼
t=2Δ ────────────────────────────────────────

View k+1 시작
Leader proposes B'
(B'.parent = B)
  │
  │ Hop 3: B' 브로드캐스트 (2Δ → 3Δ)
  ▼
Validators receive B'
  │
  │ B' 수신 시점에:
  │ - B가 notarized
  │ - B'가 B의 자식
  │ → B is finalized!
  ▼
t=3Δ: B finalized!
```

**총 레이턴시**: 3Δ (일반적으로 ~600ms)

### 왜 2-chain인가?

**안전성 증명 스케치**:

```
가정: 블록 B와 충돌하는 블록 B*가 모두 finalized

B finalized:
→ View k에서 cert(B)
→ View k+1에서 cert(B')이고 B'.parent = B

B* finalized:
→ View k'에서 cert(B*)
→ View k'+1에서 cert(B*')이고 B*'.parent = B*

Case 1: k = k' (같은 view)
→ cert(B)와 cert(B*) 모두 존재
→ 각각 2f+1 투표 필요
→ 교집합에 최소 f+1 노드 (최소 1 honest)
→ Honest 노드는 한 view에서 한 번만 투표
→ 모순!

Case 2: k < k' (다른 view)
→ cert(B')는 view k+1에 존재
→ 2f+1 노드가 cert(B')에 투표
→ 이들 중 최소 f+1은 honest
→ Honest는 B를 알고 있음 (cert(B) 받음)
→ B*가 B와 충돌하면 B*'에 투표 안 함
→ cert(B*') 불가능
→ 모순!

결론: 충돌하는 두 블록이 모두 finalized 불가능
```

### 비교: 다른 프로토콜의 Finality

| 프로토콜 | Finality 규칙 | Latency |
|---------|--------------|---------|
| PBFT | 3-phase commit | 5Δ |
| Tendermint | 2-chain | 4-6Δ |
| HotStuff | 3-chain | 6Δ |
| **Simplex** | **2-chain** | **3Δ** ⚡ |

## 안전성 증명

### Theorem: Safety

> **정리**: 최대 f개의 Byzantine 노드가 있는 3f+1 네트워크에서, 두 개의 honest 노드가 서로 충돌하는 블록을 finalize하지 않는다.

**증명**:

**정의**:
- n = 3f+1 (total nodes)
- f = Byzantine nodes
- n - f = 2f+1 (honest nodes)
- Quorum Q = 2f+1

**Lemma 1: Quorum Intersection**
```
두 quorum Q1, Q2:
|Q1 ∩ Q2| = |Q1| + |Q2| - n
         = (2f+1) + (2f+1) - (3f+1)
         = f + 1

결론: 최소 1개의 honest 노드 공유
```

**Lemma 2: Single Vote per View**
```
Honest 노드는 각 view에서:
- 최대 1개의 notarize 메시지 전송
- 최대 1개의 nullify 메시지 전송
- 한 번 certificate 받으면 다음 view로 전환
```

**Main Proof**:

Contradiction으로 증명. 가정:
- Honest node H1이 블록 B를 finalize
- Honest node H2가 충돌 블록 B*를 finalize

**Case 1**: B와 B*가 같은 view k에서 notarize됨
```
cert(B, v=k) 존재 → 2f+1 노드가 B에 투표
cert(B*, v=k) 존재 → 2f+1 노드가 B*에 투표

Quorum intersection → 최소 f+1 노드가 둘 다 투표
→ 최소 1 honest 노드가 둘 다 투표
→ Lemma 2 위반 (honest는 view당 1번만 투표)
→ 모순!
```

**Case 2**: B는 view k, B*는 view k'에서 notarize (k < k')
```
H1이 B finalize:
→ cert(B, v=k) 존재
→ cert(B', v=k+1) 존재 (B'.parent = B)
→ 2f+1 노드가 view k+1 도달

H2가 B* finalize:
→ cert(B*, v=k') 존재 (k < k' ≤ k+1)
→ cert(B*', v=k'+1) 존재

만약 k' = k:
→ Case 1과 동일 → 모순

만약 k' = k+1:
→ cert(B', v=k+1)와 cert(B*, v=k+1) 모두 존재
→ Case 1과 동일 → 모순

만약 k < k' < k+1:
→ View k+1 도달한 2f+1 노드는 cert(B, v=k) 수신
→ 이들 중 최소 f+1은 honest
→ Honest는 B의 자식만 인정
→ B*는 B와 충돌 → cert(B*) 불가능
→ 모순!

모든 경우에서 모순
∴ 충돌하는 두 블록 동시 finalize 불가능
```

### Safety Invariants

구현 시 유지해야 하는 불변 조건:

```rust
// Invariant 1: View 단조 증가
fn advance_view(old: View, new: View) {
    assert!(new > old);
}

// Invariant 2: View당 최대 1 투표
fn vote(view: View, block: Block) {
    assert!(!self.voted_in_view(view));
    self.mark_voted(view);
}

// Invariant 3: Certificate는 정확히 2f+1 서명
fn verify_certificate(cert: Certificate) {
    assert!(cert.signatures.len() >= self.quorum_size());
}

// Invariant 4: Finalization은 2-chain 필요
fn finalize(block: Block) {
    assert!(self.has_certificate(block));
    assert!(self.has_certificate_for_child(block));
}
```

## 활성 증명

### Theorem: Liveness

> **정리**: GST (Global Stabilization Time) 이후, 네트워크가 안정화되면 (모든 메시지가 Δ 내에 도달), 합의가 계속 진행된다.

**증명 스케치**:

**가정**:
- GST 이후 시간 t
- 현재 view k
- Honest 리더 L (최소 (2f+1)/3 ≈ 0.67 확률)

**Step 1: Proposal Delivery**
```
t=0: L이 블록 B 제안
t=Δ: 모든 honest 노드가 B 수신 (GST 이후)
```

**Step 2: Vote Collection**
```
t=Δ: Honest 노드들이 B 검증 후 투표
t=2Δ: L이 2f+1 투표 수신
→ cert(B, v=k) 생성
```

**Step 3: Certificate Propagation**
```
t=2Δ: L이 cert(B) 브로드캐스트
t=3Δ: 모든 honest 노드가 cert(B) 수신
→ View k+1로 전환
```

**Step 4: Finalization**
```
View k+1에서 동일한 과정 반복
→ cert(B', v=k+1) 생성 (B'.parent = B)
→ B finalized!

총 시간: 6Δ
```

**Byzantine 리더인 경우**:
```
t=0 ~ t=3Δ: Byzantine 리더가 블록 제안 안 함
t=3Δ: Timeout 발생
→ Honest 노드들이 nullify(v=k) 전송
t=4Δ: 2f+1 nullify 수집
→ View k+1로 전환

추가 시간: 3Δ
```

**Expected Latency**:
```
Byzantine 리더 확률: f/(3f+1) ≈ 0.33

Expected time per finalization:
= 0.67 * 6Δ + 0.33 * (6Δ + 3Δ)
= 4Δ + 3Δ
= 7Δ

하지만 실제로는 리더 순서가 예측 가능하면:
→ Byzantine 리더를 skip
→ 평균 6Δ 유지
```

### Liveness Conditions

활성을 보장하는 조건:

1. **Network Synchrony**: GST 이후 최대 Δ 지연
2. **Honest Majority**: 최소 2f+1 honest 노드
3. **Eventual Honest Leader**: 무한히 많은 view에서 honest 리더 선출

## Tendermint/HotStuff와 비교

### 구조적 비교

| 특징 | Tendermint | HotStuff | Simplex |
|------|-----------|----------|---------|
| **View 전환** | Certificate + 2Δ 대기 | 3-phase commit | Certificate 즉시 |
| **Finality 규칙** | 2-chain | 3-chain | 2-chain |
| **Timeout** | 6Δ | 4Δ | 3Δ |
| **메시지 복잡도** | O(n²) | O(n) | O(n) |
| **리더 회전** | 매 view | 매 view | 매 view |

### 레이턴시 비교

**정상 케이스 (Honest Leader)**:

```
Tendermint:
  View k:   Propose (Δ) → Prevote (Δ) → Wait (2Δ) → Precommit (Δ) = 5Δ
  View k+1: Same = 5Δ
  Finality: 10Δ (~2-3초)

HotStuff:
  View k:   Prepare (Δ) → Pre-commit (Δ) → Commit (Δ) = 3Δ
  View k+1: Decide (Δ) = Δ
  Finality: 4Δ (~800ms-1.2초)

Simplex:
  View k:   Notarize (Δ) → Vote (Δ) = 2Δ
  View k+1: Notarize (Δ) = Δ
  Finality: 3Δ (~600ms)
```

**Byzantine 리더 케이스**:

```
Tendermint:
  Timeout: 6Δ
  Recovery: 6Δ + 정상 레이턴시 = 16Δ

HotStuff:
  Timeout: 4Δ
  Recovery: 4Δ + 정상 레이턴시 = 8Δ

Simplex:
  Timeout: 3Δ
  Recovery: 3Δ + 정상 레이턴시 = 6Δ
```

### 메시지 복잡도

**Tendermint** (O(n²)):
```
Each validator broadcasts to all:
- Prevote: n * n = n²
- Precommit: n * n = n²
Total: 2n² messages per view
```

**HotStuff** (O(n)):
```
All-to-leader communication:
- Validators → Leader: n
- Leader → Validators: n
Total: 2n messages per view
```

**Simplex** (O(n)):
```
Leader-based voting:
- Leader → Validators: n
- Validators → Leader: n
Total: 2n messages per view
```

### 암호화 요구사항

| 프로토콜 | 필수 암호화 | 선택 암호화 |
|---------|------------|------------|
| Tendermint | 개별 서명 (Ed25519) | - |
| HotStuff | Threshold 서명 (BLS) | Multisig |
| Simplex | 개별 서명 | Multisig, Threshold |

Simplex의 장점: **더 유연한 암호화 선택** (Ed25519로도 효율적 동작)

### Trade-offs 요약

**Simplex의 장점**:
- ✅ 가장 빠른 finality (3Δ)
- ✅ 가장 짧은 timeout (3Δ)
- ✅ 간단한 프로토콜 (2-chain)
- ✅ 유연한 암호화 (threshold 불필요)

**Simplex의 단점**:
- ❌ 상대적으로 새로운 프로토콜 (2023)
- ❌ 프로덕션 배포 사례 적음 (Tendermint는 Cosmos 등에서 검증됨)

**HotStuff의 장점**:
- ✅ Linear 메시지 복잡도
- ✅ 단순한 리더 교체
- ✅ Libra/Diem에서 사용 (검증됨)

**Tendermint의 장점**:
- ✅ 가장 많은 프로덕션 사용
- ✅ 성숙한 구현
- ✅ 활발한 커뮤니티

## 합의 흐름 다이어그램

### 정상 케이스 (Happy Path)

```mermaid
sequenceDiagram
    participant L as Leader (View k)
    participant V1 as Validator 1
    participant V2 as Validator 2
    participant V3 as Validator 3 (2f+1 total)

    Note over L: 블록 B 생성

    L->>V1: notarize(B, v=k)
    L->>V2: notarize(B, v=k)
    L->>V3: notarize(B, v=k)
    Note right of L: Hop 1: 제안 브로드캐스트<br/>(0 → Δ)

    Note over V1,V3: 블록 검증

    V1->>L: vote(B, v=k, sig1)
    V2->>L: vote(B, v=k, sig2)
    V3->>L: vote(B, v=k, sig3)
    Note right of V3: Hop 2: 투표 회신<br/>(Δ → 2Δ)

    Note over L: 2f+1 투표 수집<br/>Certificate 생성

    L->>V1: certificate(B, v=k)
    L->>V2: certificate(B, v=k)
    L->>V3: certificate(B, v=k)

    Note over V1,V3: cert 수신 → view k+1로 전환

    Note over L: 새 리더 (View k+1)
    L->>V1: notarize(B', v=k+1)
    L->>V2: notarize(B', v=k+1)
    L->>V3: notarize(B', v=k+1)
    Note right of L: Hop 3: 다음 블록 제안<br/>(2Δ → 3Δ)

    Note over V1,V3: B' 수신 시점에<br/>B finalized!
```

### Byzantine 리더 케이스

```mermaid
sequenceDiagram
    participant BL as Byzantine Leader (View k)
    participant V1 as Validator 1
    participant V2 as Validator 2
    participant V3 as Validator 3
    participant HL as Honest Leader (View k+1)

    Note over BL: 블록 제안 안 함<br/>(또는 잘못된 블록)

    Note over V1,V3: Timeout 대기 (3Δ)

    Note over V1,V3: Timeout 발생!

    V1->>V2: nullify(v=k, sig1)
    V1->>V3: nullify(v=k, sig1)
    V2->>V1: nullify(v=k, sig2)
    V2->>V3: nullify(v=k, sig2)
    V3->>V1: nullify(v=k, sig3)
    V3->>V2: nullify(v=k, sig3)

    Note over V1,V3: 2f+1 nullify 수집<br/>View k+1로 전환

    Note over HL: 새 리더 선출

    HL->>V1: notarize(B, v=k+1)
    HL->>V2: notarize(B, v=k+1)
    HL->>V3: notarize(B, v=k+1)

    Note over V1,V3: 정상 합의 재개
```

### 네트워크 파티션 복구

```mermaid
sequenceDiagram
    participant P1 as Partition 1 (f+1 nodes)
    participant P2 as Partition 2 (2f nodes)
    participant N as Network

    Note over P1,P2: 파티션 발생<br/>(GST 이전)

    Note over P1: Quorum 불가능<br/>f+1 < 2f+1
    Note over P2: Quorum 불가능<br/>2f < 2f+1

    Note over P1,P2: 둘 다 Timeout 반복<br/>View 증가

    Note over N: 네트워크 복구<br/>(GST 도달)

    P1->>P2: View sync
    P2->>P1: View sync

    Note over P1,P2: 더 높은 view로 통일

    Note over P1,P2: 정상 합의 재개
```

## 고급 주제

### Pipelined Consensus

Simplex는 여러 view를 동시에 진행 가능:

```
View k:   [Notarize B0] → [Collect votes]
                            ↓
View k+1:               [Notarize B1] → [Collect votes]
                                          ↓
View k+2:                             [Notarize B2] → ...
```

이를 통해 throughput 증가:
- Sequential: 1 block per 2Δ
- Pipelined: 1 block per Δ (이론적 최대)

### Optimistic Responsiveness

이상적 조건에서 네트워크 지연 Δ보다 빠르게 합의 가능:

```rust
// Actual latency = max(validator processing time)
// 만약 모든 validator가 1ms에 검증하고
// 네트워크가 10ms라면:
// → 실제 latency ≈ 10ms (not 2 * 10ms)
```

이를 "optimistic responsiveness"라고 함.

### Threshold Cryptography

BLS threshold signature 사용 시:

```
일반 Simplex:
- Certificate = 2f+1 개별 서명 (큰 크기)
- 검증 = 2f+1 번 서명 검증 (느림)

Threshold Simplex:
- Certificate = 1 개 threshold 서명 (작은 크기)
- 검증 = 1 번 서명 검증 (빠름)
```

Trade-off:
- Setup 복잡도 증가 (DKG 필요)
- 런타임 성능 향상

## 참고 자료

### 논문

- [Simplex Consensus (2023)](https://eprint.iacr.org/2023/463.pdf) - 원본 논문
- [The latest gossip on BFT consensus (2018)](https://arxiv.org/abs/1807.04938) - HotStuff
- [The Byzantine Generals Problem (1982)](https://lamport.azurewebsites.net/pubs/byz.pdf) - 원조 BFT

### 블로그 포스트

- [From Tendermint to Simplex](https://decentralizedthoughts.github.io/2025-06-18-simplex/)
- [2-round BFT in Simplex style](https://decentralizedthoughts.github.io/2025-07-18-two-round-Simplex/)
- [Simplex Blog](https://simplex.blog/)

### 구현

- [Commonware Consensus](https://docs.rs/commonware-consensus/latest/commonware_consensus/simplex/index.html)
- [Solana Alpenglow](https://github.com/anza-xyz/agave) - Simplex 기반

## 다음 단계

이론을 이해했다면, 실제 구현 방법을 알아보세요:

- **[실전 가이드](./practical-guide.md)**: Simplex를 애플리케이션에 통합하는 방법
- **[코드 분석](./code-analysis.md)**: 구현 세부사항 다시 보기
