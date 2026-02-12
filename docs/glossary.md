# Commonware 용어 사전 (Glossary)

블록체인과 Commonware 기술에 사용되는 핵심 용어를 정리한 사전입니다. 한국어 설명과 함께 영어 기술 용어를 제공합니다.

---

## A

### Account Model
**한국어**: 계정 모델

블록체인 상태를 각 사용자의 계정 단위로 관리하는 방식. Ethereum이 사용. 각 주소가 nonce(순서 번호)와 balance를 가짐.

**반대**: UTXO Model 참조

---

### Async/Await
**한국어**: 비동기/대기

비동기 작업의 결과를 기다리는 프로그래밍 패턴. Commonware runtime이 지원.

---

## B

### BFT (Byzantine Fault Tolerance)
**한국어**: 비잔티움 장애 허용성

n명의 참여자 중 f명이 임의로 나쁜 행동(Byzantine)을 해도 시스템이 정상 작동하는 성질. 일반적으로 f < n/3이 필요.

**관련**: Simplex BFT, Tendermint

---

### BLS12-381
**한국어**: BLS12-381 곡선

pairing-friendly elliptic curve. threshold signature에 적합. Commonware의 암호학 기초.

**특징**:
- 128-bit security level
- Efficient pairing operations
- Aggregatable signatures

---

### BLS (Boneh-Lynn-Shacham) Signature
**한국어**: BLS 서명

threshold signature에 최적화된 서명 스킴. 여러 서명을 하나의 서명으로 집계 가능.

**장점**:
- Signature aggregation: n개 서명 → 1개 서명
- Threshold scheme: k of n signatures로 검증 가능
- Deterministic: 같은 메시지는 항상 같은 서명

---

### Block Proposal
**한국어**: 블록 제안

합의 알고리즘에서 새로운 블록을 제안하는 과정. Commonware에서는 resolver가 담당.

---

### Broadcast Protocol
**한국어**: 브로드캐스트 프로토콜

메시지를 네트워크의 모든 참여자에게 전달하는 프로토콜. Gossip protocol 등이 있음.

---

## C

### Byzantine
**한국어**: 비잔티움, 임의의 나쁜 행동

분산 시스템에서 노드가 임의로 오작동하는 상황. Byzantine fault tolerance는 이를 허용하는 시스템.

---

### Codec (Coder-Decoder)
**한국어**: 코덱, 인코더-디코더

데이터를 한 형식에서 다른 형식으로 변환. Commonware의 serialization/deserialization 시스템.

**예**: JSON ↔ Binary, Protobuf

---

### Collector
**한국어**: 컬렉터, 수집기

Commonware consensus의 첫 번째 단계. 트랜잭션을 수집하고 정렬하는 컴포넌트.

**역할**:
- Mempool 관리
- Transaction ordering (priority queue)
- Block proposal candidate 준비

---

### Conformance
**한국어**: 적합성, 준수

Data availability에서 블록이 erasure coding 요구사항을 만족하는지 검증.

---

### Consensus
**한국어**: 합의, 의견 일치

분산 시스템의 여러 노드가 동일한 상태에 대해 동의하는 과정. Commonware의 핵심.

**Simplex BFT**: Commonware가 사용하는 합의 알고리즘

---

### Conformance Checker
**한국어**: 적합성 검사기

데이터 가용성 layer에서 블록의 erasure coding 적합성을 검증하는 컴포넌트.

---

## D

### DAG (Directed Acyclic Graph)
**한국어**: 방향 비순환 그래프

블록 또는 트랜잭션 간의 의존성을 나타내는 구조. Commonware의 resolver가 DAG 구조로 블록을 구성할 수 있음.

---

### Data Availability
**한국어**: 데이터 가용성

블록의 모든 데이터가 네트워크에서 접근 가능하고 검증 가능한 성질. Light client와 full node의 핵심 차이.

**기술**: Erasure Coding, Sampling

---

### DHT (Distributed Hash Table)
**한국어**: 분산 해시 테이블

P2P 네트워크에서 피어를 찾기 위한 분산 자료구조. Kademlia 알고리즘 사용.

---

## E

### ECDSA (Elliptic Curve Digital Signature Algorithm)
**한국어**: 타원곡선 전자서명 알고리즘

Bitcoin, Ethereum에서 사용하는 서명 알고리즘. BLS와 달리 aggregation 불가능.

---

### Elliptic Curve
**한국어**: 타원곡선

y² = x³ + ax + b 형태의 수학적 곡선. 암호학의 기초.

**Commonware에서**: BLS12-381 사용

---

### Equivocation
**한국어**: 모순, 양립 불가능한 주장

Byzantine validator가 동일한 height에서 서로 다른 두 블록을 제안하는 경우. Consensus에서 감지 및 처벌.

---

### Erasure Coding
**한국어**: 삭제 부호화, 오류정정부호

n개의 데이터 블록을 k > n개의 인코딩된 심볼로 변환하여 임의의 k개 심볼에서 원본 복구 가능하게 만드는 기술.

**Commonware**: Reed-Solomon codes 사용

**장점**:
- 데이터 중복도 감소
- 데이터 가용성 보장
- 네트워크 대역폭 절감

---

## F

### Finality
**한국어**: 최종성, 돌이킬 수 없음

블록이 되돌릴 수 없는 상태가 되는 시점. Commonware의 consensus가 제공.

**Immediate finality**: Consensus 과정에서 바로 최종성 달성

---

### Fraud Proof
**한국어**: 사기 증명, 부정 증명

어떤 주장이 거짓임을 증명하는 자료. Light client가 data availability를 검증할 때 사용.

---

## G

### Gossip Protocol
**한국어**: 소문 프로토콜

메시지를 임의의 피어에게 전파하는 방식. 확률론적으로 모든 노드에게 도달.

**성질**: O(log n) rounds에 모든 노드에 도달

---

## H

### Hash Function
**한국어**: 해시 함수

임의의 크기 입력을 고정 크기 출력으로 변환. 결정론적, 단방향, 충돌 저항성 있음.

**Commonware에서**: SHA-256, Keccak-256 사용

---

## L

### Liveness
**한국어**: 생활성, 진행 가능성

시스템이 언젠가는 진행된다는 성질. 모든 정상 노드가 참여할 수 있다면 새 블록이 제시된다.

**대비**: Safety (정확성)

---

### Light Client
**한국어**: 라이트 클라이언트, 경량 클라이언트

전체 블록을 저장하지 않고도 블록체인의 상태를 검증할 수 있는 클라이언트.

**기술**: Merkle proofs, Data availability sampling

---

## M

### Mempool (Memory Pool)
**한국어**: 메모리 풀

미처리 트랜잭션을 저장하는 노드의 메모리 영역. Collector가 관리.

---

### Merkle Mountain Range (MMR)
**한국어**: 머클 산맥

Merkle tree의 변형. append-only 구조로 효율적인 증명 생성 가능.

**장점**:
- Merkle tree 대비 증명 효율성
- Append-only이므로 재계산 최소화
- 상태 프루닝에 유리

---

### Merkle Proof
**한국어**: 머클 증명

특정 데이터가 Merkle tree에 포함됨을 증명하는 최소 정보 집합. O(log n) 크기.

---

### Merkle Tree
**한국어**: 머클 트리

이진 트리로 데이터의 완전성과 순서를 검증. 블록 헤더에 Merkle root 포함.

---

### MEV (Maximal Extractable Value)
**한국어**: 최대 추출 가능 가치

트랜잭션 순서 변경으로 추출 가능한 경제적 가치. 합의 설계에서 고려 필요.

---

## N

### Nonce
**한국어**: 넉스, 사용 당 한 번 번호

계정 모델에서 각 계정이 보낸 트랜잭션 순서를 추적하는 카운터.

---

## O

### Optimistic Rollup
**한국어**: 낙관적 롤업

거의 모든 트랜잭션을 정상으로 가정하고 처리하고, 필요시만 dispute 메커니즘 활성화.

**Commonware**: Optimistic path가 일반 경로

---

## P

### Pairing-Friendly Curve
**한국어**: Pairing 친화적 곡선

Pairing operation (e: G1 × G2 → GT)을 효율적으로 지원하는 타원곡선.

**Commonware**: BLS12-381 사용

---

### Peer Discovery
**한국어**: 피어 발견

네트워크에서 연결할 다른 노드를 찾는 과정. mDNS, DHT, bootnodes 등의 방법.

---

### P2P (Peer-to-Peer)
**한국어**: 피투피, 동등한 수준의 통신

중앙 서버 없이 참여자들 간의 직접 통신. 블록체인의 기본.

---

### Pre-commit
**한국어**: 사전 커밋

합의 과정의 중간 단계. Byzantine validator의 행동을 제약.

---

### Proof of Work
**한국어**: 작업 증명

계산 난제를 풀어 블록을 제안할 권리를 얻는 방식. Bitcoin 사용.

**Commonware**: 사용 안 함 (합의 기반)

---

### Proof of Stake
**한국어**: 지분 증명

보유 토큰량에 따라 블록 제안 권리를 가지는 방식. Tendermint, Commonware의 기초.

---

### Protocol
**한국어**: 프로토콜

통신 또는 계산 규칙 집합. 모든 참여자가 따르는 합의된 규칙.

---

## Q

### Quorum
**한국어**: 정족수

의사결정에 필요한 최소 참여자 수. BFT에서는 2n/3 + 1.

---

## R

### Reed-Solomon Code
**한국어**: 리드-솔로몬 부호

erasure coding의 구체적 구현. k개 원본에서 n개 코드워드 생성 (n ≥ k). 임의의 k개로부터 원본 복구 가능.

**수학 기초**: Polynomial interpolation over finite fields

---

### Resolver
**한국어**: 결정기, 해결기

Commonware consensus의 두 번째 단계. 블록을 최종화하고 순서를 결정.

**역할**:
- Leader election
- Block finalization
- Safety와 liveness 보장

---

### Round-based Consensus
**한국어**: 라운드 기반 합의

각 라운드마다 정확히 하나의 블록 proposal을 처리. Tendermint의 방식.

**대비**: Chain-based consensus (Commonware)

---

## S

### Safety
**한국어**: 안전성, 정확성

Byzantine validator가 있어도 모순된 두 블록이 최종화되지 않는 성질.

**대비**: Liveness (진행 가능성)

---

### Sampling (Data Availability Sampling)
**한국어**: 표본 추출

전체 데이터를 검증하지 않고 임의의 샘플만 검증하여 가용성을 확인. Light client의 핵심.

**원리**: 무작위 샘플링으로 높은 확률로 데이터 가용성 검증

---

### Secret Sharing
**한국어**: 비밀 공유

비밀을 여러 조각으로 나누어 각각 다른 사람에게 배분. 일정 수 이상 모이면 복구 가능.

**Commonware**: Threshold signature와 함께 사용

---

### Serialization
**한국어**: 직렬화

메모리의 객체를 바이트 시퀀스로 변환. Deserialization은 역과정.

**Commonware codec이 담당**

---

### Simplex BFT
**한국어**: 심플렉스 BFT

Commonware의 합의 알고리즘. Single phase (Simplex)로 블록 최종화.

**특징**:
- O(n) message complexity
- ~200ms block time
- Immediate finality
- Optimistic case 집중 최적화

---

### Signature Aggregation
**한국어**: 서명 집계

여러 개의 서명을 하나의 서명으로 합치는 기술. BLS signature만 가능.

**이점**: 블록 헤더 크기 감소, 검증 시간 단축

---

### State Transition
**한국어**: 상태 전이

현재 상태에서 트랜잭션 적용으로 새로운 상태로 변경. Application logic의 핵심.

---

### Storage Layer
**한국어**: 저장소 계층

블록체인 상태를 저장하고 조회하는 계층. Merkle tree 등 사용.

---

### Stream Protocol
**한국어**: 스트림 프로토콜

신뢰성 있는 메시지 스트림 전송. TCP 같은 역할을 블록체인 프로토콜 수준에서 제공.

---

## T

### Tendermint
**한국어**: 텐더민트

Cosmos ecosystem의 합의 엔진. Commonware와 비교 학습의 대상.

**차이점**: [Learning Path의 Phase 5 비교표 참조](./LEARNING_PATH.md#phase-5-tendermint-비교-가이드)

---

### Threshold Signature
**한국어**: 임계 서명, k-of-n 서명

n개의 서명 중 k개 이상이 있으면 유효한 서명. BLS signature로 구현.

**예**: 3-of-5 multisig (5개 중 3개 이상 필요)

---

### Timeout
**한국어**: 타임아웃, 시간 초과

일정 시간 응답이 없으면 실패로 처리하는 메커니즘. Consensus에서 liveness 보장.

**Commonware**: 최소화되어 있음 (optimistic path 강조)

---

### Transaction
**한국어**: 트랜잭션, 거래

상태를 변경하는 작은 작업 단위. 블록체인의 기본 단위.

---

### Transaction Ordering
**한국어**: 트랜잭션 순서 결정

여러 트랜잭션의 실행 순서 결정. Collector와 Resolver가 함께 관리.

---

## U

### UTXO (Unspent Transaction Output)
**한국어**: 미사용 트랜잭션 출력

Bitcoin 모델의 상태 표현. 각 출력은 한 번만 사용 가능.

**장점**: 병렬 검증 가능, 간단한 모델

**대비**: Account model

---

## V

### Validator
**한국어**: 검증자, 검증 노드

블록을 검증하고 합의에 참여하는 노드. Proof-of-Stake에서는 스테이크를 건 노드.

---

### View Change
**한국어**: 뷰 변경

합의 과정에서 leader가 실패하면 새 leader로 전환. Consensus의 liveness 보장.

---

## W

### Witness Commitment
**한국어**: 증인 커밋, 증거 커밋

상태에 대한 증명 데이터(witness)를 포함하는 commitment. Stateless verification에 사용.

---

## Z

### Zero-Knowledge Proof
**한국어**: 영지식 증명

명제가 참임을 증명하되 증명 외에는 아무 정보도 공개하지 않는 기술.

**Commonware에서**: 상태 검증이나 dispute resolution에 활용 가능

---

## 인덱스: 카테고리별 용어

### 암호학 용어
- ECDSA, Elliptic Curve, BLS12-381, BLS Signature
- Hash Function, Merkle Tree, Merkle Mountain Range
- Threshold Signature, Signature Aggregation
- Pairing-Friendly Curve, Zero-Knowledge Proof

### 합의 관련 용어
- BFT, Simplex BFT, Tendermint, Consensus
- Collector, Resolver
- Safety, Liveness, Finality
- Round-based Consensus, Chain-based Consensus
- View Change, Timeout, Pre-commit, Equivocation
- Quorum, Byzantine, Validator

### 네트워킹 용어
- P2P, Peer Discovery, DHT
- Broadcast Protocol, Gossip Protocol
- Stream Protocol

### 저장소 및 데이터 용어
- Storage Layer, State Transition
- Account Model, UTXO
- Merkle Proof, Witness Commitment
- Data Availability, Data Availability Sampling

### 인코딩/압축 용어
- Codec, Serialization
- Erasure Coding, Reed-Solomon Code
- Conformance

### 성능/경제학 용어
- Nonce, MEV, Transaction Ordering
- Proof of Work, Proof of Stake

### 아키텍처 용어
- DAG, Light Client, Optimistic Rollup
- Fraud Proof

---

## 자주 묻는 질문 (FAQ)

### Q: 왜 Commonware는 BLS signature를 사용하나?

A: BLS signature는 threshold signature와 signature aggregation을 지원합니다. 이를 통해:
- 여러 validator의 서명을 하나로 집계 → 블록 헤더 크기 감소
- k-of-n threshold → 유연한 fault tolerance 설정 가능
- Pairing 연산 → 효율적 다중 서명 검증

### Q: Consensus와 Collector의 차이는?

A:
- **Collector**: 트랜잭션 수집 및 정렬 (transaction ordering)
- **Resolver**: 블록 생성 및 최종화 (block finalization)
- **Consensus**: 전체 합의 엔진 (safety, liveness 보장)

### Q: Light client가 data availability를 어떻게 검증하나?

A: Random sampling을 사용합니다. 전체 데이터의 작은 부분만 임의로 선택하여 검증하면, 높은 확률로 전체 데이터가 가용하다는 것을 알 수 있습니다.

### Q: Tendermint와 Commonware의 가장 큰 차이는?

A: Message complexity입니다.
- **Tendermint**: O(n²) messages per round (모든 validator이 모든 메시지 교환)
- **Commonware**: O(n) messages (효율적 구조)

이로 인해 block time과 네트워크 대역폭이 크게 개선됩니다.

---

## 용어 업데이트 로그

| 버전 | 업데이트 | 날짜 |
|------|---------|------|
| 1.0 | 초기 버전 (핵심 80개 용어) | 2024 |

---

**참고**: 용어의 세부 설명은 각 Phase 문서에서 더 자세히 다룹니다. [학습 경로로 돌아가기](./LEARNING_PATH.md)
