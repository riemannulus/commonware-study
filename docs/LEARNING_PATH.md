# Commonware 학습 경로

이 문서는 Commonware를 체계적으로 학습하기 위한 권장 학습 경로를 제시합니다.

## 개요

총 **12-19일** 동안 7개 phase를 거쳐 Commonware의 전체 구조를 이해하고 실전 적용까지 도달할 수 있습니다.

```
Day 1-2    │ Phase 1: Foundations
Day 3-5    │ Phase 2: Cryptography
Day 6-8    │ Phase 3: Networking
Day 9-10   │ Phase 4: Storage
Day 11-14  │ Phase 5: Consensus (CORE)
Day 15-16  │ Phase 6: Data Availability
Day 17-19  │ Phase 7: Integration
```

## Phase 1: 기초 (Foundations) - 1-2일

### 목표
Commonware의 기본 실행 모델, 데이터 인코딩, 병렬 처리 메커니즘 이해

### 학습 내용

#### 1.1 Runtime
**문서**: `01-foundations/runtime/`

**핵심 개념**:
- Task spawning과 async/await 모델
- Thread pool 및 work-stealing scheduler
- Event loop와 상태 관리
- Backpressure handling

**학습 시간**: 4-6시간

**핵심 질문**:
- Commonware의 runtime은 어떻게 Tokio/Go goroutines과 다른가?
- Work-stealing queue가 성능 최적화에 어떻게 기여하는가?

#### 1.2 Codec
**문서**: `01-foundations/codec/`

**핵심 개념**:
- Serialization/Deserialization 메커니즘
- Protobuf vs bincode 비교
- Variable-length encoding
- Type-safe codec 디자인

**학습 시간**: 4-6시간

**핵심 질문**:
- 왜 custom codec이 필요한가?
- Encoding 성능이 블록체인에서 중요한 이유는?

#### 1.3 Parallel
**문서**: `01-foundations/parallel/`

**핵심 개념**:
- Data race prevention
- Lock-free concurrent data structures
- Channel-based message passing
- Batch processing patterns

**학습 시간**: 4-6시간

**핵심 질문**:
- Parallel processing이 TPS에 어떤 영향을 미치는가?
- CPU cache locality와 블록체인 성능의 관계는?

### Phase 1 요약 체크리스트

- [ ] Runtime의 task scheduling 이해
- [ ] Codec의 serialization 메커니즘 파악
- [ ] Parallel data structure의 기본 개념 습득
- [ ] 각 모듈 간의 상호작용 이해

---

## Phase 2: 암호학 (Cryptography) - 2-3일

### 목표
블록체인 보안의 기초가 되는 암호학적 원시 연산 이해 및 성능 최적화

### 학습 내용

#### 2.1 Cryptography
**문서**: `02-cryptography/cryptography/`

**핵심 개념**:
- ECDSA (Elliptic Curve Digital Signature Algorithm)
- BLS (Boneh-Lynn-Shacham) signatures
- Threshold signatures와 secret sharing
- Hash functions (SHA-256, Keccak)
- Merkle trees와 Merkle Mountain Ranges (MMR)

**학습 시간**: 6-9시간

**핵심 질문**:
- BLS signature가 threshold signature에 적합한 이유는?
- MMR이 traditional Merkle tree보다 우수한 점은?
- Signature aggregation이 블록체인 확장성에 어떻게 기여하는가?

#### 2.2 Math
**문서**: `02-cryptography/math/`

**핵심 개념**:
- 유한체(Finite Field) 연산
- 타원곡선(Elliptic Curve) 수학
- BLS12-381 curve의 특징
- Pairing-based cryptography
- 모듈로 연산과 역원 계산

**학습 시간**: 6-9시간

**핵심 질문**:
- BLS12-381이 다른 curve보다 선호되는 이유는?
- Pairing operation이 threshold signature에 필수적인 이유는?
- 성능과 보안의 트레이드오프는?

### Phase 2 요약 체크리스트

- [ ] ECDSA와 BLS의 차이점 이해
- [ ] Threshold signature 메커니즘 파악
- [ ] MMR의 성질과 장점 습득
- [ ] BLS12-381 curve의 구체적 응용 이해

---

## Phase 3: 네트워킹 (Networking) - 2-3일

### 목표
분산 시스템에서의 신뢰성 있는 메시지 전달과 피어 관리 이해

### 학습 내용

#### 3.1 Stream
**문서**: `03-networking/stream/`

**핵심 개념**:
- Reliable message delivery
- Flow control과 backpressure
- Framing과 message boundaries
- Error recovery와 timeout handling
- Connection lifecycle management

**학습 시간**: 4-6시간

**핵심 질문**:
- UDP vs TCP: Commonware는 왜 선택을 제공하는가?
- Backpressure handling이 합의에서 왜 중요한가?

#### 3.2 P2P
**문서**: `03-networking/p2p/`

**핵심 개념**:
- Peer discovery (mDNS, DHT, bootnodes)
- Connection establishment과 TLS handshake
- Bootstrap mechanism
- Peer rating과 reputation system
- Network topology optimization

**학습 시간**: 4-6시간

**핵심 질문**:
- DHT와 seed nodes의 역할은 각각?
- Peer discovery의 속도가 합의에 영향을 미치는가?

#### 3.3 Broadcast
**문서**: `03-networking/broadcast/`

**핵심 개념**:
- Gossip protocol 구현
- Tree-based broadcast
- Byzantine-resilient broadcast
- Message deduplication
- Network efficiency optimization

**학습 시간**: 4-6시간

**핵심 질문**:
- Gossip protocol의 메시지 복잡도는 O(n log n)인가?
- Byzantine-resilient broadcast에서 중복은 어떻게 제거하는가?

### Phase 3 요약 체크리스트

- [ ] Stream의 신뢰성 메커니즘 이해
- [ ] P2P peer discovery의 전체 흐름 파악
- [ ] Broadcast 효율성 지표 습득
- [ ] 네트워크 계층의 성능 병목 인식

---

## Phase 4: 저장소 (Storage) - 1-2일

### 목표
블록체인 상태의 효율적인 저장과 조회 메커니즘 이해

### 학습 내용

#### 4.1 Storage
**문서**: `04-storage/storage/`

**핵심 개념**:
- State tree 및 merkle proofs
- UTXO vs Account model
- Storage optimization (pruning, snapshotting)
- Witness commitment과 stateless verification
- Rollback과 finality

**학습 시간**: 8-12시간

**핵심 질문**:
- State size의 증가가 블록체인 성능에 미치는 영향은?
- Stateless verification이 가능한가?
- Storage layer가 데이터 가용성과 어떻게 연결되는가?

### Phase 4 요약 체크리스트

- [ ] State representation 방식 이해
- [ ] Merkle proof 생성과 검증 프로세스 파악
- [ ] Storage 최적화 기법 습득
- [ ] Finality와 rollback 메커니즘 인식

---

## Phase 5: 합의 (Consensus) - 3-4일 (CORE SECTION)

### 목표
Commonware의 핵심인 Simplex BFT 합의 엔진 완벽 이해

이것이 가장 중요한 phase입니다. Tendermint 경험을 최대한 활용하여 Simplex BFT의 차이점을 명확히 이해하세요.

### 학습 내용

#### 5.1 Collector
**문서**: `05-consensus/collector/`

**핵심 개념**:
- Transaction mempool 관리
- Priority queue와 ordering
- Fee market 및 auction mechanism
- Block proposal selection
- MEV (Maximal Extractable Value) considerations

**학습 시간**: 6-8시간

**핵심 질문**:
- Tendermint mempool과 Commonware collector의 차이는?
- Priority ordering이 fairness와 performance에 미치는 영향은?
- MEV 문제를 어떻게 완화하는가?

#### 5.2 Resolver
**문서**: `05-consensus/resolver/`

**핵심 개념**:
- Block proposal와 block finalization
- Leader election과 rotation
- Safety와 liveness의 증명
- Equivocation detection
- Timeout과 view change 메커니즘

**학습 시간**: 8-10시간

**핵심 질문**:
- Tendermint의 round-based approach vs Commonware의 chain-based approach?
- View change가 필요한 조건은?
- Byzantine fault tolerance (BFT)의 f < n/3 조건이 성립하는가?

#### 5.3 Consensus
**문서**: `05-consensus/consensus/`

**핵심 개념**:
- Simplex BFT 알고리즘 상세
- Pre-commit과 commit phases
- Quorum 계산과 threshold signatures
- Safety proof와 liveness guarantee
- Performance characteristics (~200ms block time)

**학습 시간**: 8-12시간

**핵심 질문**:
- Simplex BFT의 "Simplex"는 무엇을 의미하는가?
- Consensus가 ~200ms block time을 달성하는 방법은?
- Tendermint PBFT와 비교했을 때 근본적인 차이는?
- Optimistic case의 복잡도는 O(n)?

### Phase 5 Tendermint 비교 가이드

Tendermint 경험을 활용하려면 다음을 비교 분석하세요:

| 관점 | Tendermint | Commonware |
|------|-----------|-----------|
| **Round 구조** | Round-based (prepare, precommit) | Height-based chain |
| **Block time** | ~1s (5-7초) | ~200ms |
| **타임아웃** | 명시적 timeout mechanism | 최소화된 timeout |
| **Validator participation** | 모든 validator 참여 | Optimistic path with fallback |
| **메시지 복잡도** | O(n²) | O(n) to O(n log n) |
| **CPU cost** | 중간 | 최소 |
| **메모리 사용** | 높음 | 낮음 |

### Phase 5 요약 체크리스트

- [ ] Collector의 transaction ordering 이해
- [ ] Resolver의 leader election mechanism 파악
- [ ] Simplex BFT 알고리즘의 안전성 증명 습득
- [ ] Tendermint와의 구체적 차이점 명확화
- [ ] ~200ms block time 달성의 구조적 기반 이해

---

## Phase 6: 데이터 가용성 (Data Availability) - 1-2일

### 목표
블록 데이터의 가용성 보장 및 검증 메커니즘 이해

### 학습 내용

#### 6.1 Coding
**문서**: `06-data-availability/coding/`

**핵심 개념**:
- Erasure coding 원리
- Reed-Solomon codes (RS codes)
- Polynomial interpolation
- Fault recovery capacity
- 2D commitment scheme

**학습 시간**: 4-6시간

**핵심 질문**:
- Erasure coding이 데이터 가용성 문제를 해결하는 방법은?
- n개 블록에서 k개만 있어도 원본 복구가 가능한 이유는?
- KZG commitment와의 관계는?

#### 6.2 Conformance
**문서**: `06-data-availability/conformance/`

**핵심 개념**:
- Availability proof 검증
- Fraud proof와 dispute resolution
- Light client verification
- Sampling strategy (random sampling)
- Proof of custody

**학습 시간**: 4-6시간

**핵심 질문**:
- Light client가 전체 블록을 다운로드하지 않고 가용성을 검증하는 방법은?
- Sampling의 security parameter는?
- Proof of custody가 왜 필요한가?

### Phase 6 요약 체크리스트

- [ ] Reed-Solomon codes의 기본 원리 이해
- [ ] 2D commitment scheme의 구조 파악
- [ ] Light client sampling의 security margin 습득
- [ ] Data availability와 consensus의 상호작용 인식

---

## Phase 7: 통합 (Integration) - 2-3일

### 목표
실전 예제를 통해 모든 primitive의 통합 이해 및 자신의 블록체인 구축

### 학습 내용

#### 7.1 Alto Walkthrough
**문서**: `07-integration/alto-walkthrough/`

**학습 시간**: 8-12시간

**내용**:
- Alto consensus engine 전체 아키텍처 분석
- 각 primitive의 실제 적용 방식
- 성능 최적화 포인트
- 구현 세부사항 (edge cases, error handling)
- 실전 운영 고려사항

**학습 방법**:
1. Alto의 전체 코드 흐름 파악
2. Collector → Resolver → Consensus 순서로 추적
3. 네트워킹과 암호학 primitive의 실제 호출 지점 확인
4. 성능 측정 및 최적화 포인트 분석

#### 7.2 Building Your Chain
**문서**: `07-integration/building-your-chain/`

**학습 시간**: 8-12시간

**내용**:
- 자신의 블록체인 엔진 설계 가이드
- Primitive 선택 및 조합 의사결정
- Application layer 통합 방식
- 배포 및 운영
- 모니터링 및 디버깅

**실습 과제**:
1. 간단한 UTXO 기반 블록체인 설계
2. Alto를 기반으로 커스터마이징
3. 성능 측정 및 최적화
4. Testnet 배포 및 운영

### Phase 7 요약 체크리스트

- [ ] Alto의 전체 아키텍처 이해
- [ ] 각 primitive의 실제 통합 방식 파악
- [ ] 자신의 블록체인 설계 완료
- [ ] 기본 성능 벤치마크 달성

---

## 학습 시간 로드맵

```
Phase 1: Foundations
├─ Runtime: 4-6h
├─ Codec: 4-6h
└─ Parallel: 4-6h
  Subtotal: 12-18h (1-2일)

Phase 2: Cryptography
├─ Cryptography: 6-9h
└─ Math: 6-9h
  Subtotal: 12-18h (2-3일)

Phase 3: Networking
├─ Stream: 4-6h
├─ P2P: 4-6h
└─ Broadcast: 4-6h
  Subtotal: 12-18h (2-3일)

Phase 4: Storage
└─ Storage: 8-12h
  Subtotal: 8-12h (1-2일)

Phase 5: Consensus (CORE) ★★★
├─ Collector: 6-8h
├─ Resolver: 8-10h
└─ Consensus: 8-12h
  Subtotal: 22-30h (3-4일)

Phase 6: Data Availability
├─ Coding: 4-6h
└─ Conformance: 4-6h
  Subtotal: 8-12h (1-2일)

Phase 7: Integration
├─ Alto Walkthrough: 8-12h
└─ Building Your Chain: 8-12h
  Subtotal: 16-24h (2-3일)

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
TOTAL: 90-130 hours (12-19일)
```

## 학습 팁

### 1. Tendermint 경험 활용

- Phase 5에서 특히 Tendermint와의 비교 학습
- "왜 이렇게 다른가?"를 항상 자문
- Performance profiling으로 차이점 검증

### 2. 코드와 함께 읽기

- 각 개념을 이해한 후 실제 구현 코드 분석
- 구현이 개념과 일치하는지 확인
- Edge case 처리 방식 학습

### 3. 다이어그램과 시각화

- 각 phase마다 아키텍처 다이어그램 작성
- Primitive 간 의존성 시각화
- Data flow 추적

### 4. 실습 프로젝트

- Phase 4부터 작은 프로젝트 시작
- Phase 7에서 전체 블록체인 구축

### 5. 성능 측정

- 각 primitive의 성능 특성 이해
- 병목 지점 파악
- 최적화 기회 발굴

## 학습 리소스 체크리스트

### 사전 준비 (Phase 1 시작 전)

- [ ] 한국어 기술 용어 익숙해지기
- [ ] Tendermint 아키텍처 리뷰
- [ ] 병렬 처리 기초 복습 (lock-free, channels)

### 각 Phase별

- [ ] Phase 문서 읽기 (상향식)
- [ ] 핵심 개념 정리
- [ ] 관련 코드 분석
- [ ] 핵심 질문 답변하기
- [ ] 체크리스트 완성

### 전체 완료 후

- [ ] Alto 엔진 분석 완료
- [ ] 자신의 블록체인 설계 및 구현
- [ ] 성능 벤치마크 측정
- [ ] 학습 내용 정리 및 요약

---

## 효율적인 학습을 위한 추가 조언

### 시간이 부족한 경우

**Fast Track (5-6일)**:
1. Foundations: 1일
2. Cryptography: 1일 (key concepts만)
3. Networking: 1일
4. 생략: Storage
5. Consensus: 1-2일 (집중)
6. Data Availability: 생략 또는 개요만
7. Integration: 1-2일

### 심화 학습

Phase 5 (Consensus) 이후:
- Formal verification 논문 학습
- Performance optimization techniques
- Production deployment strategies
- Security audit 프로세스

### 팀 학습

- Weekly deep dive sessions (각 phase마다)
- 코드 리뷰 워크숍
- 성능 프로파일링 세션
- Tendermint 비교 토론

---

## 체크포인트: 각 Phase 완료 기준

### Phase 완료는 다음을 의미합니다:

1. **개념 이해**: 핵심 질문에 자신 있게 답변
2. **코드 이해**: 해당 primitive의 주요 구현 코드 분석 완료
3. **연결 이해**: 다음 phase와의 의존성 파악
4. **프로토콜 이해**: Byzantine case 포함한 전체 흐름 파악

---

**다음 단계**: [용어 사전(Glossary)](./glossary.md)을 참조하거나, 곧바로 [Commonware 소개](./00-introduction/what-is-commonware.md)부터 시작하세요.
