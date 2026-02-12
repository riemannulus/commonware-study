# Commonware 아키텍처 개요

Commonware의 아키텍처는 7개 계층으로 구성되며, 각 계층은 독립적인 15개 primitive로 이루어져 있습니다. 이 문서에서는 전체 구조와 primitive 간의 의존성을 시각화합니다.

## 계층 구조

```
┌───────────────────────────────────────────────────────────────────┐
│                   Application Layer                               │
│              (Your Blockchain / Your Application)                 │
├───────────────────────────────────────────────────────────────────┤
│                    Consensus Layer (CORE)                         │
│                                                                   │
│    Collector    ──────→  Resolver  ──────→  Consensus (Simplex)  │
│   (Ordering)            (Finality)            (BFT Engine)        │
│                                                                   │
│  - Mempool Mgmt        - Leader         - Pre-commit             │
│  - TX Priority         - View Change    - Commit                 │
│  - Block Proposal      - Safety         - Finality Guarantee     │
├───────────────────────────────────────────────────────────────────┤
│           Data Availability Layer (Optional)                      │
│                                                                   │
│    Coding              ────────→  Conformance                    │
│   (Erasure Coding)                 (Verification)                │
│                                                                   │
│  - Reed-Solomon        - Light Client Sampling                   │
│  - Polynomial Commit   - Fraud Proof                             │
│  - Data Recovery       - Custody Proof                           │
├───────────────────────────────────────────────────────────────────┤
│                      Storage Layer                                │
│                                                                   │
│            Storage (State Management)                             │
│                                                                   │
│  - State Tree / Merkle Root                                       │
│  - State Transition (TX execution)                                │
│  - Rollback / Finality Enforcement                                │
│  - Merkle Proof Generation                                        │
├───────────────────────────────────────────────────────────────────┤
│                    Network Layer                                  │
│                                                                   │
│    Stream    ──────  P2P  ──────  Broadcast                      │
│  (Reliable     (Peer Discovery)    (Message Propagation)         │
│   Messages)                                                       │
│                                                                   │
│  - Framing        - DHT             - Gossip Protocol            │
│  - Flow Control   - Bootstrap       - Byzantine Broadcast        │
│  - Backpressure   - Peer Rating     - Deduplication             │
├───────────────────────────────────────────────────────────────────┤
│                  Cryptography Layer                               │
│                                                                   │
│    Cryptography    ────────────────  Math                        │
│   (Digital Signing &                 (Elliptic Curve &           │
│    Commitments)                      Finite Field Arithmetic)    │
│                                                                   │
│  - ECDSA           - BLS12-381 Curve                             │
│  - BLS Signatures  - Pairing Operations                          │
│  - MMR (Merkle     - Modular Arithmetic                          │
│    Mountain Range) - Polynomial Interpolation                    │
├───────────────────────────────────────────────────────────────────┤
│                 Foundations Layer (Essential)                     │
│                                                                   │
│    Runtime    ────  Codec  ────  Parallel                        │
│  (Async Task       (Serialization) (Concurrency)                 │
│   Execution)                                                      │
│                                                                   │
│  - Work-stealing   - Binary Encoding   - Lock-free Structures    │
│  - Scheduler       - Type-safe Codecs  - Channel-based Messages  │
│  - Task Spawning   - Variable-length   - Batch Processing        │
│  - Backpressure    - Custom Formats    - Race Prevention         │
└───────────────────────────────────────────────────────────────────┘
```

## Primitive 의존성 그래프

### Consensus에서 보는 의존성

```
                        Application
                             │
                             │
                       ┌─────▼─────┐
                       │ Consensus │  ← CORE
                       │  (BFT)    │
                       └──┬────┬───┘
                          │    │
              ┌───────────┘    └────────────┐
              │                             │
         ┌────▼────┐              ┌────────▼──┐
         │ Collector        │              │ Resolver │
         └────┬────┘              └────┬─────┘
              │                        │
         ┌────▼────┐       ┌──────────▼─┐
         │ Mempool │       │   Leader   │
         └────┬────┘       │  Election  │
              │             └──────┬────┘
              │                     │
         ┌────▼─────────────────────▼──────┐
         │         Storage                 │
         │    (State Management)           │
         └────┬──────────────────────┬─────┘
              │                      │
         ┌────▼──┐            ┌─────▼─┐
         │ State │            │ Merkle│
         │ Tree  │            │ Root  │
         └───────┘            └───────┘
              │
              └─→ Cryptography (Signatures, Hashing)
                       │
                       ├─→ Math (Curve Operations)
                       │
                       └─→ Foundations (Runtime, Codec, Parallel)

Network Dependencies (All layers):
         ├─→ Network/Stream (Message Delivery)
         ├─→ Network/P2P (Peer Management)
         └─→ Network/Broadcast (Gossip)
                       │
                       └─→ Foundations (Parallel, Codec)

Data Availability (Optional):
         ├─→ Coding (Erasure Coding)
         └─→ Conformance (Verification)
                       │
                       └─→ Cryptography (Commitments)
```

## Primitive별 역할과 상호작용

### 계층 1: Foundations (필수)

#### Runtime
```
역할: 비동기 작업 실행
│
├─ Work-stealing scheduler
│  └─ 다른 모든 계층의 task 실행
│
├─ Async/await support
│  └─ I/O 대기 중 다른 작업 처리
│
└─ Backpressure handling
   └─ 과부하 방지
```

**사용처**: 모든 다른 계층

#### Codec
```
역할: 데이터 직렬화/역직렬화
│
├─ Network layer
│  └─ 메시지 인코딩/디코딩
│
├─ Storage layer
│  └─ 상태 저장/로드
│
└─ Consensus layer
   └─ 블록 및 메시지 인코딩
```

**사용처**: Network, Storage, Consensus

#### Parallel
```
역할: 동시성 및 병렬 처리
│
├─ Lock-free data structures
│  └─ Mempool, state cache
│
├─ Channel-based messaging
│  └─ 컴포넌트 간 통신
│
└─ Batch processing
   └─ 트랜잭션 병렬 실행
```

**사용처**: Collector, Consensus, Storage

### 계층 2: Cryptography

#### Cryptography
```
역할: 디지털 서명 및 해시
│
├─ BLS Signatures
│  ├─ Validator 서명 (Consensus에서 사용)
│  └─ Threshold signatures (f+1 of n)
│
├─ ECDSA Signatures (선택)
│  └─ 트랜잭션 서명
│
├─ Hash Functions
│  └─ 모든 계층에서 사용
│
└─ Merkle Mountain Range (MMR)
   └─ Data commitment
```

**사용처**: Consensus, Storage, Network, DA-Coding

#### Math
```
역할: 곡선 및 유한체 연산
│
├─ BLS12-381 curve operations
│  └─ Pairing operations (threshold sig 검증)
│
├─ Finite field arithmetic
│  └─ 모듈로 연산, 역원 계산
│
└─ Polynomial operations
   └─ Erasure coding (Data Availability)
```

**사용처**: Cryptography, DA-Coding

### 계층 3: Network

#### Stream
```
역할: 신뢰성 있는 메시지 스트림
│
├─ Framing
│  └─ 메시지 경계 설정
│
├─ Flow control
│  └─ 송신 속도 조절
│
└─ Connection management
   └─ 연결 생명주기 관리
```

**사용처**: 모든 계층의 메시지 전달

#### P2P
```
역할: 피어 발견 및 연결
│
├─ Peer discovery
│  ├─ DHT
│  ├─ Bootstrap nodes
│  └─ mDNS
│
└─ Peer rating
   └─ 신뢰성 있는 피어 선택
```

**사용처**: 초기 네트워크 구성, 피어 교체

#### Broadcast
```
역할: 효율적 메시지 전파
│
├─ Gossip protocol
│  └─ 모든 노드에 메시지 전파
│
├─ Tree-based broadcast (선택)
│  └─ 더 빠른 전파 (복잡성 증가)
│
└─ Message deduplication
   └─ 중복 메시지 제거
```

**사용처**: 블록, 트랜잭션, 합의 메시지 전파

### 계층 4: Storage

#### Storage
```
역할: 블록체인 상태 관리
│
├─ State execution
│  ├─ 트랜잭션 실행
│  └─ 상태 변경
│
├─ Merkle tree
│  ├─ 상태 commitment
│  └─ Merkle proof 생성
│
├─ Finality enforcement
│  └─ 최종화된 블록만 반영
│
└─ Rollback capability
   └─ 필요시 상태 복구
```

**사용처**: Application, Consensus (블록 최종화)

### 계층 5: Consensus (CORE)

#### Collector
```
역할: 트랜잭션 수집 및 정렬
│
├─ Mempool (Parallel data structure)
│  └─ 미처리 트랜잭션 저장
│
├─ Priority queue
│  └─ 수수료 기반 정렬
│
└─ Block proposal preparation
   └─ Resolver에 블록 후보 제공
```

**의존성**:
- Parallel (mempool)
- Cryptography (TX 서명 검증)
- Network/Broadcast (TX 수신)

#### Resolver
```
역할: 블록 최종화 및 순서 결정
│
├─ Leader election
│  └─ 다음 블록 proposer 선택
│
├─ Safety enforcement
│  └─ 모순된 블록 방지
│
├─ View change
│  └─ Leader 실패 시 전환
│
└─ Block finalization
   └─ Consensus 최종성 달성
```

**의존성**:
- Consensus (최종 합의)
- Cryptography (BLS threshold sig)
- Network (피어 메시지)

#### Consensus (Simplex BFT)
```
역할: Byzantine Fault Tolerant 합의
│
├─ Pre-commit phase
│  └─ Safety 확보
│
├─ Commit phase
│  └─ Finality 달성
│
└─ Optimistic path
   └─ 정상 경우 빠른 합의
```

**의존성**:
- Collector (트랜잭션)
- Resolver (블록 후보)
- Cryptography (BLS sig 검증)
- Storage (상태 검증)
- Network (메시지 전파)

### 계층 6: Data Availability (선택)

#### Coding
```
역할: Erasure coding
│
├─ Reed-Solomon codes
│  └─ n개 블록 → k개 코드워드 (n ≥ k)
│
├─ Polynomial commitment
│  └─ 데이터 commitment
│
└─ Recovery capability
   └─ 일부 손상된 블록 복구
```

**의존성**:
- Math (유한체 연산)
- Cryptography (commitment)

#### Conformance
```
역할: 데이터 가용성 검증
│
├─ Sampling strategy
│  └─ 랜덤 샘플링으로 가용성 확인
│
├─ Fraud proof
│  └─ 데이터 미가용 증명
│
└─ Light client verification
   └─ 전체 블록 없이도 검증
```

**의존성**:
- Coding (코드워드 검증)
- Cryptography (proof 검증)
- Network (샘플 수신)

## 데이터 흐름

### 블록 생성과 합의의 흐름

```
1. 트랜잭션 수신
   ↓
   Network/Broadcast
   Network/Stream
   Codec (역직렬화)
   ↓

2. 트랜잭션 검증 및 Mempool 저장
   ↓
   Cryptography (서명 검증)
   Parallel (lock-free mempool)
   Collector (priority ordering)
   ↓

3. 블록 제안 준비
   ↓
   Collector (block candidate 생성)
   Storage (상태 스냅샷)
   ↓

4. 블록 제안 및 합의
   ↓
   Resolver (leader election)
   Consensus (pre-commit/commit)
   Cryptography (BLS sig 검증)
   ↓

5. 블록 최종화
   ↓
   Storage (상태 반영)
   Cryptography (MMR 업데이트)
   ↓

6. 블록 전파
   ↓
   Network/Broadcast (gossip)
   Codec (직렬화)
   ↓

7. 데이터 가용성 (선택)
   ↓
   Coding (erasure code 생성)
   Conformance (검증 준비)
```

## 성능 최적화 포인트

### Consensus의 메시지 흐름

```
Tendermint (O(n²) messages):

Propose:   Proposer → All  [n messages]
Prevote:   All → All       [n² messages]
Precommit: All → All       [n² messages]
───────────────────────────
Total: O(n²) per round

Commonware Simplex BFT (O(n) messages):

Propose:   Proposer → All  [n messages]
Prepare:   All → Proposer  [n messages]  (batched/aggregated)
Commit:    Proposer → All  [n messages]
───────────────────────────
Total: O(n) per height
```

### 성능 이점

| 항목 | Tendermint | Commonware |
|------|-----------|-----------|
| **Block time** | 1-7s | ~200ms |
| **Messages/height** | O(n²) | O(n) |
| **CPU cost** | 높음 | 낮음 |
| **Network BW** | 높음 | 낮음 |
| **Signature agg** | 불가능 | BLS로 가능 |

## Primitive 선택 가이드

### 최소 구성 (Simple UTXO Chain)

```
필수:
├─ Runtime (비동기 실행)
├─ Codec (메시지 직렬화)
├─ Cryptography (서명 검증)
├─ Storage (상태 관리)
├─ Collector (TX 정렬)
├─ Resolver (블록 생성)
├─ Consensus (합의)
└─ Network (메시지 전파)

선택:
├─ Parallel (고성능 필요시)
├─ Math (커스텀 암호 필요시)
└─ Data Availability (검증 필요시)
```

### 최대 구성 (High-Performance Chain with DA)

```
모든 15 primitives 포함:
1. Runtime + Codec + Parallel + Cryptography + Math
2. Stream + P2P + Broadcast
3. Storage
4. Collector + Resolver + Consensus
5. Coding + Conformance
```

## 아키텍처 설계 원칙

### 1. 계층화 (Layering)

```
상위 계층은 하위 계층에만 의존
← 의존성 순환 방지
← 독립적 최적화 가능
← 테스트 용이성
```

### 2. 느슨한 결합 (Loose Coupling)

```
컴포넌트 간 인터페이스를 통한 통신
← 구현 변경 격리
← 다른 primitive 영향 최소화
← 버전 업그레이드 용이
```

### 3. 고응집력 (High Cohesion)

```
각 primitive는 명확한 책임
← 이해하기 쉬움
← 테스트하기 쉬움
← 최적화하기 쉬움
```

### 4. 확장성 (Extensibility)

```
새 primitive 추가 가능
← 기존 코드 수정 최소화
← 호환성 유지
← 생태계 성장
```

## Mermaid 다이어그램: 전체 의존성

```mermaid
graph TB
    subgraph Foundations["Foundations Layer"]
        Runtime[Runtime<br/>Work-stealing Scheduler]
        Codec[Codec<br/>Serialization]
        Parallel[Parallel<br/>Concurrency]
    end

    subgraph Crypto["Cryptography Layer"]
        Cryptography[Cryptography<br/>Signing & Hashing]
        Math[Math<br/>Curve Operations]
    end

    subgraph Network["Network Layer"]
        Stream[Stream<br/>Reliable Messages]
        P2P[P2P<br/>Peer Discovery]
        Broadcast[Broadcast<br/>Gossip]
    end

    subgraph Storage["Storage Layer"]
        Store[Storage<br/>State Management]
    end

    subgraph Consensus["Consensus Layer"]
        Collector[Collector<br/>TX Ordering]
        Resolver[Resolver<br/>Block Finality]
        BFT[Consensus<br/>Simplex BFT]
    end

    subgraph DA["Data Availability Layer"]
        Coding[Coding<br/>Erasure Codes]
        Conformance[Conformance<br/>Verification]
    end

    subgraph App["Application Layer"]
        Application[Your Blockchain<br/>or Application]
    end

    Runtime --> Codec
    Runtime --> Parallel
    Codec --> Network
    Codec --> Store
    Codec --> Consensus
    Parallel --> Store
    Parallel --> Collector
    Parallel --> Broadcast

    Cryptography --> Store
    Cryptography --> Consensus
    Cryptography --> Coding
    Cryptography --> Conformance
    Math --> Coding
    Math --> Cryptography

    Stream --> Network
    P2P --> Network
    Broadcast --> Network
    Network --> Collector
    Network --> Resolver
    Network --> BFT

    Store --> BFT
    Collector --> Resolver
    Resolver --> BFT

    Coding --> Conformance
    Conformance --> Application
    BFT --> Application
    Store --> Application
```

## 다음 학습 단계

1. **개념 이해**: 각 primitive의 역할 파악 ✓ (이 문서)
2. **상세 학습**: [학습 경로](../LEARNING_PATH.md)에 따라 단계별 학습
3. **심화**: 각 Phase별 문서에서 구현 상세 학습
4. **실습**: Alto 예제 분석 및 자신의 블록체인 구축

---

**다음 읽을 문서**: [학습 경로](../LEARNING_PATH.md) 또는 해당 Phase의 상세 문서
