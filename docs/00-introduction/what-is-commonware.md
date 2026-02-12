# Commonware란 무엇인가?

Commonware는 블록체인 엔진의 **anti-framework**입니다. 전통적인 blockchain framework와 달리, Commonware는 **15개의 독립적인 primitives(기초 단위)**를 제공하며, 개발자가 이들을 자유롭게 조합하여 자신의 블록체인을 구축하도록 설계되었습니다.

## 핵심 철학: Anti-Framework

### Framework vs Anti-Framework

**전통적 Framework**:
```
Framework
├─ Pre-defined Architecture
├─ Fixed Component Relationships
├─ Limited Customization Points
├─ "한 방식"만 지원
└─ High Performance Cost
```

예: Tendermint, Cosmos SDK, Substrate

**Commonware Anti-Framework**:
```
15 Independent Primitives
├─ Foundations (Runtime, Codec, Parallel)
├─ Cryptography (Signing, Hashing, Commitments)
├─ Networking (Streams, P2P, Broadcast)
├─ Storage (State Management)
├─ Consensus (Collector, Resolver, BFT Engine)
├─ Data Availability (Coding, Conformance)
└─ Flexible Composition
```

**핵심 차이**:
- Framework: "이렇게 만들어야 한다"
- Anti-Framework: "필요한 것들을 자유롭게 조합하라"

## 15개의 핵심 Primitives

### 1단계: 기초 (Foundations)

#### Runtime
**역할**: 비동기 작업 실행 모델

- Work-stealing scheduler
- Task spawning과 join
- Backpressure handling
- CPU cache locality 최적화

#### Codec
**역할**: 데이터 직렬화/역직렬화

- Type-safe encoding/decoding
- Variable-length encoding
- Efficient binary format
- Custom format 지원

#### Parallel
**역할**: 병렬 및 동시 처리

- Lock-free data structures
- Channel-based message passing
- Concurrent batch processing
- Race condition elimination

### 2단계: 암호학 (Cryptography)

#### Cryptography
**역할**: 디지털 서명, 해싱, 커밋먼트

- BLS signature (threshold signature)
- ECDSA signature
- Merkle Mountain Range (MMR)
- Pedersen commitment

#### Math
**역할**: 타원곡선 및 유한체 연산

- BLS12-381 curve 연산
- Pairing operations
- Finite field arithmetic
- Polynomial interpolation

### 3단계: 네트워킹 (Networking)

#### Stream
**역할**: 신뢰성 있는 메시지 스트림

- Message framing
- Flow control
- Error recovery
- Connection management

#### P2P
**역할**: 피어 발견 및 연결

- Peer discovery (DHT, mDNS)
- Bootstrap mechanism
- Peer rating
- Network topology

#### Broadcast
**역할**: 효율적 메시지 확산

- Gossip protocol
- Tree-based broadcast
- Byzantine-resilient broadcast
- Message deduplication

### 4단계: 저장소 (Storage)

#### Storage
**역할**: 상태 저장 및 조회

- State tree 관리
- Merkle proof generation
- Transaction execution
- Rollback capability

### 5단계: 합의 (Consensus) - CORE

#### Collector
**역할**: 트랜잭션 수집 및 정렬

- Transaction mempool
- Priority-based ordering
- MEV considerations
- Block candidate preparation

#### Resolver
**역할**: 블록 최종화 및 순서 결정

- Leader election
- Block finalization
- Fork resolution
- Safety enforcement

#### Consensus (Simplex BFT)
**역할**: Byzantine Fault Tolerant 합의

- Consensus state machine
- Pre-commit/commit phases
- Finality assurance
- Liveness guarantee

### 6단계: 데이터 가용성 (Data Availability)

#### Coding
**역할**: Erasure coding

- Reed-Solomon codes
- Polynomial commitment
- Data recovery capability
- Bandwidth optimization

#### Conformance
**역할**: 데이터 가용성 검증

- Sampling strategy
- Light client verification
- Fraud proof generation
- Custody proof

## 성능 특성

### 블록 시간: ~200ms

Commonware는 **~200ms 블록 시간**을 달성합니다.

**Tendermint와 비교**:

| 지표 | Tendermint | Commonware |
|------|-----------|-----------|
| **Block Time** | 1-7s | ~200ms |
| **Message Complexity** | O(n²) | O(n) - O(n log n) |
| **CPU Cost** | 높음 | 낮음 |
| **Network BW** | 높음 | 낮음 |
| **Memory** | 높음 | 중간 |

### 처리량 (TPS)

**상대적 성능**:
- Tendermint: 기준선 (1x)
- Commonware: 3배 이상 (3x+)

블록 시간이 3배 이상 빠르고, 블록당 트랜잭션 수도 증가 가능.

### 메시지 효율

**Round당 메시지 수**:
- **Tendermint**: O(n²) per round (모든 validator이 모든 메시지 교환)
- **Commonware**: O(n) per height (효율적 구조)

이는 네트워크 대역폭과 CPU 비용을 크게 감소시킵니다.

## Commonware의 장점

### 1. 성능

```
┌─────────────────────────┐
│  ~200ms Block Time      │
│  3x+ TPS vs Tendermint  │
│  O(n) Message Complexity│
│  Minimal CPU Overhead   │
└─────────────────────────┘
```

**구조적 이유**:
- Optimistic case 집중 최적화
- Message complexity O(n)으로 축소
- Work-stealing scheduler로 CPU 활용 최적화
- Signature aggregation으로 검증 비용 감소

### 2. 유연성

**자신의 필요에 따라 선택**:
- 단순한 UTXO 체인? → Storage, Consensus만 사용
- 높은 처리량? → Parallel 강화
- 프라이빗 체인? → 특정 Cryptography 선택

**Tendermint와의 차이**:
- Tendermint는 고정된 구조 강요
- Commonware는 "필요한 것만 가져가기"

### 3. 안전성

**Byzantine Fault Tolerance**:
- Simplex BFT로 f < n/3 fault tolerance
- Threshold signature로 다중 검증
- Immediate finality (되돌릴 수 없음)

### 4. 모듈성

**독립적 개선**:
- 각 primitive를 독립적으로 최적화 가능
- 다른 부분에 영향 없음
- 버전 업그레이드 용이

## Commonware를 선택해야 하는 이유

### 다음 경우 Commonware를 추천합니다:

#### 1. 성능이 중요한 경우
```
요구사항: < 500ms block time, 1000+ TPS
선택: Commonware (O)
이유: ~200ms block time, 3x+ TPS 달성 가능
```

#### 2. 커스텀 체인 구축
```
요구사항: 특정 기능만 필요, 나머지는 불필요
선택: Commonware (O)
이유: 필요한 primitive만 조합 가능
```

#### 3. Tendermint 경험이 있는 경우
```
요구사항: Tendermint 기반 이해도
선택: Commonware (O)
이유: 명확한 구조 비교 학습 가능
```

#### 4. 소수 validator 체인 (1-20명)
```
요구사항: 알려진 validator, 빠른 합의
선택: Commonware (O)
이유: Byzantine tolerance 충분, 메시지 효율 극대화
```

### Commonware가 적합하지 않은 경우:

#### 1. 완전 자동화 필요
```
요구사항: Framework가 모든 것을 해주기 원함
대안: Cosmos SDK, Substrate
```

#### 2. Proof-of-Work 필요
```
요구사항: PoW 합의 필수
대안: Bitcoin 개수정, Monero
```

#### 3. 대규모 validator (1000+명)
```
요구사항: 매우 많은 validator 지원
주의: O(n) 메시지 복잡도도 scaling 한계 존재
```

## 아키텍처 계층

```
┌────────────────────────────────────────┐
│   Application Layer (Your Code)        │
├────────────────────────────────────────┤
│   Consensus Layer                      │
│   ┌──────────────┬─────────┬────────┐  │
│   │  Collector   │Resolver │Consensus│  │
│   └──────────────┴─────────┴────────┘  │
├────────────────────────────────────────┤
│   Data Availability Layer              │
│   ┌──────────────┬──────────────────┐  │
│   │   Coding     │  Conformance     │  │
│   └──────────────┴──────────────────┘  │
├────────────────────────────────────────┤
│   Storage Layer                        │
│   ┌──────────────────────────────────┐ │
│   │         Storage Engine           │ │
│   └──────────────────────────────────┘ │
├────────────────────────────────────────┤
│   Network Layer                        │
│   ┌──────────┬──────────┬──────────┐   │
│   │  Stream  │   P2P    │Broadcast │   │
│   └──────────┴──────────┴──────────┘   │
├────────────────────────────────────────┤
│   Cryptography Layer                   │
│   ┌──────────┬──────────┐              │
│   │  Crypto  │   Math   │              │
│   └──────────┴──────────┘              │
├────────────────────────────────────────┤
│   Foundations Layer                    │
│   ┌──────────┬──────────┬──────────┐   │
│   │ Runtime  │  Codec   │ Parallel │   │
│   └──────────┴──────────┴──────────┘   │
└────────────────────────────────────────┘
```

## 학습 준비

이 문서를 읽은 후 다음을 진행하세요:

1. **개념 심화 읽기**: [Anti-Framework 철학](./anti-framework-philosophy.md)
2. **구조 파악**: [아키텍처 개요](./architecture-overview.md)
3. **체계적 학습**: [학습 경로](../LEARNING_PATH.md) (12-19일)

## 핵심 요약

| 항목 | 내용 |
|------|------|
| **정의** | Anti-framework: 15개 독립적 primitive의 자유로운 조합 |
| **성능** | ~200ms 블록 시간, 3x+ TPS (vs Tendermint) |
| **안전성** | Simplex BFT, Byzantine fault tolerance |
| **유연성** | 필요한 것만 선택, 나머지는 불필요 |
| **대상** | 7년+ 경력 블록체인 엔지니어 |

---

**다음 읽을 문서**: [Anti-Framework 철학](./anti-framework-philosophy.md)
