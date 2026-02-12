# Consensus 합의 프리미티브

> **Simplex BFT**: 빠르고 간단한 Byzantine Fault Tolerant 합의 알고리즘

## 개요

`consensus` 프리미티브는 Commonware에서 가장 중요한 컴포넌트로, [Simplex Consensus](https://eprint.iacr.org/2023/463.pdf)에서 영감을 받은 Byzantine Fault Tolerant (BFT) 합의를 제공합니다. 전통적인 BFT 프로토콜보다 훨씬 빠른 합의 속도를 달성하면서도 안전성과 활성(liveness)을 보장합니다.

### 핵심 특징

- **초고속 블록 생성**: 2-hop 네트워크 레이턴시로 블록 제안 (~200ms)
- **최적 완결성**: 3-hop으로 finalization 달성
- **미니멀한 설계**: 다른 "기성품" 합의 구현보다 이해하기 쉬움
- **높은 코드 커버리지**: 90% 이상의 테스트 커버리지
- **부분 동기(Partially Synchronous) 환경**: 네트워크 지연이 변동하는 실제 환경에서 동작

## 왜 Simplex BFT가 빠른가?

전통적인 BFT 프로토콜(Tendermint, HotStuff 등)은 블록 완결성을 위해 1-7초가 걸리지만, Simplex는 **~200ms**에 블록을 생성하고 **~600ms**에 완결성을 달성합니다.

### 성능 비교

| 프로토콜 | 블록 시간 | 완결 시간 | View Change 타임아웃 |
|---------|----------|-----------|---------------------|
| Tendermint | ~1-7s | ~3-10s | 6Δ |
| HotStuff | ~1-3s | ~3-9s | 4Δ |
| **Simplex** | **~200ms** | **~600ms** | **3Δ** |

### 핵심 혁신

1. **View 전환 조건 변경**: honest party는 현재 view에서 certificate를 받으면 즉시 다음 view로 이동
2. **View-change 메시지가 no-decision 증명**: n-f개의 view-change 메시지는 해당 view에서 결정이 없었음을 증명
3. **리더 대기 시간 제거**: Tendermint에서 필요했던 2Δ 대기 시간 불필요

## 아키텍처 개요

Simplex는 4개의 독립적인 컴포넌트로 구성됩니다:

```
┌─────────────┐
│ Application │  ← 사용자 정의 블록 제안/검증 로직
└─────────────┘
       │
       ▼
┌─────────────┐     ┌─────────────┐     ┌─────────────┐
│   Batcher   │────▶│    Voter    │◀───▶│  Resolver   │
└─────────────┘     └─────────────┘     └─────────────┘
  Peer 메시지         합의 참여           Historical
  수집 및 검증         지휘               Artifacts 조회
```

### 컴포넌트 역할

- **Batcher**: Peer 메시지를 수집하고 quorum 시점에 lazy verification 수행
- **Voter**: 현재 합의 view에 참여를 지휘하는 핵심 state machine
- **Resolver**: 블록 검증에 필요한 historical artifacts(notarization, nullification) 조회
- **Application**: 사용자가 구현하는 블록 제안 및 검증 로직

모든 상호작용은 non-blocking으로 설계되어 동시적 연산이 가능합니다.

## 핵심 개념

### View와 Certificate

- **View**: 합의 라운드를 나타내는 단조 증가하는 번호
- **Certificate**: 2f+1개의 투표를 수집하여 생성되는 증명서
  - `notarize(c,v)`: View v에서 container c 제안
  - `nullify(v)`: View v를 타임아웃으로 skip
  - `finalize(c,v)`: Container c를 commit

### Byzantine Fault Tolerance

- **네트워크 크기**: 3f+1 노드
- **허용 실패**: 최대 f개의 Byzantine 노드 (악의적 또는 고장)
- **Quorum**: 2f+1개의 서명으로 certificate 생성

### 메시지 흐름

```
1. 리더가 notarize(c,v) 제안
2. 참여자들이 2f+1 투표 수집
3. Certificate 생성 후 다음 view로 전환
4. Finalize 투표로 완결성 달성
```

## 지원하는 암호화 방식

| 방식 | 특징 | 사용 사례 |
|------|------|-----------|
| **Ed25519** | 빠른 검증, 선형 certificate 크기 | 일반적인 use case |
| **BLS12-381 Multisig** | Aggregatable 서명, 낮은 대역폭 | 대규모 validator set |
| **Secp256r1** | HSM 호환 | 엔터프라이즈 환경 |
| **BLS12-381 Threshold** | 간결한 certificate, VRF 내장 | 편향 없는 리더 선출 |

## 상태 관리

**Voter**는 in-memory cache에 합의 데이터를 유지하며, 수신하거나 생성하는 유효한 메시지를 write-ahead log에 기록합니다. 이를 통해:

- 정상 동작 중 disk I/O 없이 운영
- 크래시 발생 시 빠른 복구 가능

## 언제 사용하나?

Simplex BFT는 다음 상황에 적합합니다:

✅ **적합한 경우**
- 빠른 블록 완결성이 필요한 경우 (~200ms)
- Byzantine 환경에서 안전성 보장이 필요한 경우
- 부분 동기 네트워크 환경
- 높은 처리량이 요구되는 경우

❌ **부적합한 경우**
- 완전 비동기 환경 (네트워크 지연 상한 없음)
- 단순한 crash fault tolerance만 필요한 경우 (Raft 등이 더 간단)
- 중앙화된 환경 (합의 불필요)

## 다음 단계

- **[코드 분석](./code-analysis.md)**: Trait 구조와 구현 세부사항
- **[이론 설명](./theory.md)**: BFT 이론과 Simplex의 작동 원리
- **[실전 가이드](./practical-guide.md)**: Automaton trait 구현 및 통합 방법

## 참고 자료

- [Simplex Consensus Paper](https://eprint.iacr.org/2023/463.pdf)
- [Commonware Consensus API 문서](https://docs.rs/commonware-consensus/latest/commonware_consensus/simplex/index.html)
- [From Tendermint to Simplex](https://decentralizedthoughts.github.io/2025-06-18-simplex/)
- [Simplex Blog](https://simplex.blog/)

## 상태

⚠️ **ALPHA**: 현재 프로덕션 사용을 권장하지 않습니다. Breaking change와 불안정성이 예상됩니다.
