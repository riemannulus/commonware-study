# Alto Architecture 상세 분석

이 문서는 Alto blockchain의 내부 architecture와 Commonware primitive들이 어떻게 통합되는지 설명합니다.

## 전체 Architecture 개요

Alto는 **actor-based architecture**를 채택하여 4개의 독립적인 concurrent actor가 message passing과 shared state를 통해 조율됩니다.

```
┌─────────────────────────────────────────────────────────────┐
│                        Alto Blockchain                       │
├─────────────────────────────────────────────────────────────┤
│                                                               │
│  ┌──────────────┐      ┌──────────────┐                     │
│  │   Buffer     │─────▶│   Marshal    │                     │
│  │   Engine     │      │    Actor     │                     │
│  │(Ingress)     │      │(Coordinator) │                     │
│  └──────────────┘      └──────┬───────┘                     │
│         │                     │                              │
│         │              ┌──────▼───────┐                     │
│         │              │  Marshaled   │                     │
│         │              │ Application  │                     │
│         │              │   (Wrapper)  │                     │
│         │              └──────┬───────┘                     │
│         │                     │                              │
│         └─────────────────────┼─────────────────┐           │
│                               │                 │           │
│                        ┌──────▼───────┐  ┌─────▼──────┐    │
│                        │  Consensus   │  │Application │    │
│                        │   Engine     │  │   Logic    │    │
│                        │  (Simplex)   │  │(State VM)  │    │
│                        └──────────────┘  └────────────┘    │
│                                                               │
├─────────────────────────────────────────────────────────────┤
│                   Commonware Primitives                      │
├─────────────────────────────────────────────────────────────┤
│  Runtime │ P2P │ Storage │ Consensus │ Crypto │ Broadcast   │
└─────────────────────────────────────────────────────────────┘
```

## 핵심 Component 분석

### 1. Buffer Engine (Ingress Point)

**역할**: Transaction 및 network message의 진입점

```rust
// 주요 기능
- Priority queuing으로 incoming transactions 관리
- Configurable mailbox sizing (기본 16,384)
- Message forwarding to Marshal Actor
```

**Commonware Primitives 사용**:
- `commonware-runtime`: 비동기 task 실행
- `commonware-stream`: Message streaming

**특징**:
- Non-blocking ingress
- Backpressure handling via queue limits
- Priority message support

### 2. Marshal Actor (Coordinator)

**역할**: Application state와 consensus 간의 bridge

```rust
// 핵심 책임
- 두 개의 immutable archives 유지:
  1. Finalizations by height
  2. Finalized blocks (압축 및 journaling 포함)
- Consensus engine과 조율
- Block 저장 및 조회
```

**Commonware Primitives 사용**:
- `commonware-storage`: Freezer tables 및 journaling
- `commonware-codec`: Block serialization/deserialization
- `commonware-resolver`: Block fetching with retry logic

**Storage 구조**:
```
Immutable Archives
├── Finalization Archive
│   └── (height -> finalization proof)
└── Block Archive
    └── (height -> compressed block data)

Freezer Tables (~3MB chunks)
├── Active Blocks (recent)
└── Finalized State (historical)

Journals (1GB target size)
└── Compressed block data
```

### 3. Marshaled Application (Wrapper)

**역할**: Core application logic을 consensus-compatible interface로 wrapping

```rust
// Dual interface
- Automaton: State machine interface for consensus
- Relay: Consensus message forwarding
```

**Commonware Primitives 사용**:
- `commonware-consensus`: Automaton trait 구현
- `commonware-broadcast`: Message relaying

**제공하는 기능**:
- State transition interface
- Block execution wrapper
- Consensus message routing

### 4. Consensus Engine (Simplex BFT)

**역할**: Byzantine fault-tolerant consensus protocol 구현

```rust
// Simplex Consensus 특징
- BLS12-381 threshold cryptography
- Random leader election
- View-based protocol with timeouts
- Notarization 및 Finalization votes
```

**Commonware Primitives 사용**:
- `commonware-consensus`: Simplex protocol 구현
- `commonware-cryptography`: BLS12-381 signatures, DKG
- `commonware-p2p`: Peer communication
- `commonware-broadcast`: Vote broadcasting

**Consensus Flow**:
```
1. Leader Election (random)
   ↓
2. Block Proposal
   ↓
3. Notarization Voting (threshold signatures)
   ↓
4. Notarized Block
   ↓
5. Finalization Voting
   ↓
6. Finalized Block → Storage
```

### 5. Application Logic (State Machine)

**역할**: Blockchain의 실제 state machine logic

```rust
// Alto의 minimal implementation
struct Application {
    genesis: Block,  // SHA256("commonware is neat") at height 0
}

impl Application {
    fn propose(&self, parent: Block) -> Block {
        Block {
            parent: parent.digest(),
            height: parent.height + 1,
            timestamp: now(),  // 단조 증가 보장
        }
    }
}
```

**Validation Rules**:
```rust
// VerifyingApplication enforces:
1. Temporal Ordering: timestamp > parent.timestamp
2. Synchrony Bound: timestamp <= current + 500ms
3. Height Consistency: height = parent.height + 1
4. Digest Validity: parent digest matches
```

**확장 포인트**:
- Transaction execution 추가
- State transitions 구현
- Custom validation logic

## Primitive 통합 상세

### Runtime Integration

```rust
// 비동기 실행 환경
use commonware_runtime::Runner;

// 4개 actor의 concurrent execution
let actors = vec![
    spawn_buffer_engine(),
    spawn_marshal_actor(),
    spawn_consensus_engine(),
    spawn_application(),
];

// Fail-stop semantics
runner.try_join_all(actors).await?;
// 어떤 actor라도 실패하면 전체 시스템 중단
```

**특징**:
- Deterministic executor (테스트용)
- Seeded randomness
- Checkpoint recovery for unclean shutdowns
- Metrics polling via auditor state

### Consensus (Simplex) Integration

```rust
// Consensus configuration
engine::Config {
    // Timeout 설정
    leader_timeout: Duration::from_millis(200),
    notarization_timeout: Duration::from_millis(100),

    // Fetch 정책
    concurrent_fetch_requests: 10,
    fetch_size_limit: 1_000_000,  // 1MB
    fetch_rate_limit: 100,        // per second

    // Cryptography
    threshold_scheme: BLS12381Threshold,
    polynomial_shares: validator_shares,
}
```

**Consensus Phases**:

1. **Seed Phase**: Random leader selection
2. **Proposal Phase**: Leader proposes block
3. **Notarization Phase**: Validators vote (threshold signatures)
4. **Finalization Phase**: Second round of voting
5. **Commit Phase**: Block stored in freezer

### P2P Integration

```rust
// Peer-to-peer networking
use commonware_p2p::{Network, Peer};

// Validator 등록
let oracle = register_validators(&config);

// 5개 communication channels per validator:
1. Pending messages
2. Recovered blocks
3. Resolution requests
4. Broadcast messages
5. Backfill operations

// Bidirectional links with configurable characteristics:
- Latency (mean, jitter)
- Success rate
- Bandwidth limits
```

**Network Topology**:
```
Validator Set (Byzantine fault tolerance)
├── Minimum: 3f + 1 validators (f Byzantine faults 허용)
├── Typical: 5-100 validators
└── Communication: Full mesh or partial connectivity

Message Types:
├── Priority messages (consensus votes)
├── Block propagation
├── Backfill requests
└── Resolution queries
```

### Storage Integration

```rust
// Persistent storage with freezer tables
use commonware_storage::{Freezer, Journal};

// Freezer configuration
Freezer {
    table_size: 1_048_576,      // 1MB (14-bit index)
    chunk_size: 3_145_728,      // ~3MB
    compression: true,
    journal_target: 1_073_741_824,  // 1GB
}

// Replay buffer
replay_buffer: 8_388_608,  // 8MB for state recovery
```

**Storage Layers**:
```
Hot Storage (in-memory)
├── Recent blocks (replay buffer)
├── Pending notarizations
└── Active state

Warm Storage (SSD)
├── Recent finalized blocks
└── Journals (compressed)

Cold Storage (Freezer)
└── Historical blocks (heavily compressed)
```

### Cryptography Integration

```rust
// BLS12-381 threshold signatures
use commonware_cryptography::bls12381_threshold;

// Setup for each validator
let (private_key, public_key) = generate_keypair();
let polynomial_share = dkg_protocol.share_for(validator_id);

// Signature aggregation
let notarization: Notarization = aggregate_signatures(
    &votes,
    threshold: 2f + 1,  // f = max Byzantine faults
);

// Verification
assert!(notarization.verify(&public_keys));
```

**Cryptographic Operations**:
- Key generation (BLS12-381)
- Distributed Key Generation (DKG)
- Threshold signature creation
- Signature aggregation
- Signature verification

### Broadcast Integration

```rust
// Message broadcasting
use commonware_broadcast::Broadcaster;

// Vote broadcasting
broadcaster.broadcast(Vote {
    kind: Kind::Notarization,
    block: proposed_block.digest(),
    signature: sign(block),
});

// Reliable broadcast properties:
- Agreement: All honest validators receive same messages
- Validity: If sender honest, all receive
- Integrity: Messages not forged
```

## Component 상호작용 Flow

### Block Production Flow

```
1. Buffer Engine receives transactions
   ↓
2. Marshal Actor batches transactions
   ↓
3. Consensus Engine selects leader
   ↓
4. Application proposes new block
   ↓
5. Marshaled Application validates proposal
   ↓
6. Consensus Engine broadcasts proposal
   ↓
7. Validators vote (Notarization)
   ↓
8. Threshold reached → Notarized Block
   ↓
9. Validators vote (Finalization)
   ↓
10. Threshold reached → Finalized Block
    ↓
11. Marshal Actor stores in Freezer
    ↓
12. Block committed to storage
```

### Message Flow

```
External Transaction
    ↓
[Buffer Engine]
    ↓ (queue)
[Marshal Actor]
    ↓ (coordinate)
[Marshaled Application]
    ↓ (validate)
[Consensus Engine]
    ↓ (broadcast)
P2P Network
    ↓ (propagate)
Other Validators
```

### State Transition Flow

```
Finalized Block (height N)
    ↓
[Marshaled Application]
    ↓ apply_block()
[Application Logic]
    ↓ execute_transactions() (in Alto: no-op)
New State (height N+1)
    ↓
[Marshal Actor]
    ↓ archive_finalization()
[Storage]
    ↓ freezer.store()
Persisted State
```

## 설계 원칙

### 1. Fail-Stop Semantics

모든 actor는 `try_join_all`로 결합되어 어떤 component라도 실패하면 전체 시스템이 중단됩니다.

```rust
// Any actor failure → system failure
tokio::try_join!(
    buffer_engine.run(),
    marshal_actor.run(),
    consensus_engine.run(),
    application.run(),
)?;
```

### 2. Immutable Archives

Finalized data는 변경 불가능한 archive에 저장됩니다:
- No in-place updates
- Append-only semantics
- Cryptographic integrity (digests)

### 3. Modular Replaceability

각 primitive는 독립적으로 교체 가능:
- Consensus algorithm 교체 (Simplex → PBFT)
- Storage backend 교체 (Freezer → RocksDB)
- Network layer 교체 (P2P → different topology)

### 4. Configuration-Driven

모든 동작은 설정으로 제어:
- Timeout values
- Queue sizes
- Cryptographic parameters
- Network topology

## 성능 최적화

### 1. Priority Queuing

```rust
// Critical consensus messages get priority
buffer.enqueue_priority(consensus_vote);
buffer.enqueue_normal(user_transaction);
```

### 2. Parallel Signature Verification

```rust
// Dedicated signature threads
signature_threads: 2,  // CPU-bound operations
```

### 3. Compression

```rust
// Freezer table compression
compression: true,
chunk_size: 3MB,  // Optimal for compression ratio
```

### 4. Batching

```rust
// Batch transactions in blocks
message_backlog: 16384,  // Large batch capacity
```

## 확장 고려사항

### Horizontal Scaling

- Validator 수 증가 (Byzantine threshold 조정)
- Shard 기반 architecture (향후)
- State channels for off-chain scaling

### Vertical Scaling

- Worker threads 증가
- Larger queue sizes
- More signature threads

### State Growth

- Freezer table pruning
- State snapshots
- Light client support

## 다음 단계

[Code Walkthrough](./code-walkthrough.md)에서 실제 구현 세부사항을 확인하세요.
