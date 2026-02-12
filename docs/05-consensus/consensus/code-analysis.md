# 코드 분석: Simplex BFT 구현

> Commonware Consensus 프리미티브의 내부 구조와 구현 세부사항

## 목차

1. [핵심 Trait 구조](#핵심-trait-구조)
2. [Simplex 구현](#simplex-구현)
3. [Actor 시스템](#actor-시스템)
4. [메시지 흐름과 State Machine](#메시지-흐름과-state-machine)
5. [Quorum Certificate 생성](#quorum-certificate-생성)
6. [Ordered Broadcast 모듈](#ordered-broadcast-모듈)
7. [Aggregation 모듈](#aggregation-모듈)

## 핵심 Trait 구조

Simplex BFT는 여러 trait을 통해 모듈화되어 있으며, 사용자가 자신의 애플리케이션 로직을 주입할 수 있습니다.

### Automaton Trait

`Automaton`은 합의 프로토콜의 핵심 state machine을 정의합니다.

```rust
pub trait Automaton {
    type Block: Block;
    type Application: Application<Block = Self::Block>;

    // View 진행 관련
    fn view(&self) -> View;
    fn advance_view(&mut self, view: View);

    // 메시지 처리
    fn handle_notarize(&mut self, msg: Notarize<Self::Block>) -> Result<Certificate>;
    fn handle_nullify(&mut self, msg: Nullify) -> Result<Certificate>;
    fn handle_finalize(&mut self, msg: Finalize<Self::Block>) -> Result<()>;

    // 리더 선출
    fn leader(&self, view: View) -> PublicKey;
}
```

**주요 메서드**:

- `view()`: 현재 합의 view (라운드) 반환
- `advance_view()`: 다음 view로 전환 (certificate 수신 시)
- `handle_notarize()`: 블록 제안 메시지 처리, 2f+1 투표로 certificate 생성
- `handle_nullify()`: 타임아웃 메시지 처리, view skip
- `handle_finalize()`: 완결성 메시지 처리, 블록 commit
- `leader()`: 특정 view의 리더 노드 결정 (deterministic)

### Application Trait

`Application`은 사용자 정의 블록 로직을 구현하는 trait입니다.

```rust
pub trait Application {
    type Block: Block;

    // 블록 제안
    async fn propose(&mut self, view: View) -> Result<Self::Block>;

    // 블록 검증
    async fn verify(&self, block: &Self::Block) -> Result<bool>;

    // 블록 실행 (finalization 시)
    async fn execute(&mut self, block: Self::Block) -> Result<()>;

    // 선택적: Certification 지연 (erasure coding 등)
    async fn certify(&self, block: &Self::Block) -> Result<()> {
        Ok(())
    }
}
```

**역할**:

- `propose()`: 리더일 때 새 블록 생성
- `verify()`: 받은 블록의 유효성 검증
- `execute()`: 완결된 블록을 상태에 적용
- `certify()`: (선택) 완결 전 추가 검증 (예: erasure code shard 재구성)

### Block Trait

`Block`은 합의 대상이 되는 데이터 구조를 정의합니다.

```rust
pub trait Block: Clone + Send + Sync + 'static {
    // 블록 식별자
    fn hash(&self) -> Hash;

    // 부모 블록 해시 (체인 구조)
    fn parent(&self) -> Option<Hash>;

    // 블록 높이
    fn height(&self) -> u64;

    // 직렬화
    fn encode(&self) -> Vec<u8>;
    fn decode(data: &[u8]) -> Result<Self>;
}
```

**설계 포인트**:

- **Opaque**: Consensus는 블록 내용을 해석하지 않음 (Application이 담당)
- **Chain 구조**: `parent()` 링크로 블록체인 형성
- **Deterministic Hash**: 같은 블록은 항상 같은 hash 생성

### Monitor Trait

`Monitor`는 합의 진행 상황을 모니터링하는 trait입니다.

```rust
pub trait Monitor {
    // View 변경 감지
    fn on_view_change(&self, old_view: View, new_view: View);

    // Certificate 생성 감지
    fn on_certificate(&self, cert: Certificate);

    // Finalization 감지
    fn on_finalize(&self, block: Hash, view: View);

    // 타임아웃 감지
    fn on_timeout(&self, view: View);
}
```

**사용 사례**:

- 메트릭 수집 (Prometheus 등)
- 로깅 및 디버깅
- 알람 및 알림
- 성능 분석

### Relay Trait

`Relay`는 네트워크 통신을 추상화하는 trait입니다.

```rust
pub trait Relay {
    // 메시지 브로드캐스트
    async fn broadcast(&self, msg: Message) -> Result<()>;

    // 특정 노드에 전송
    async fn send(&self, peer: PublicKey, msg: Message) -> Result<()>;

    // 메시지 수신 (stream)
    fn messages(&self) -> impl Stream<Item = (PublicKey, Message)>;
}
```

**네트워크 독립성**: `Relay`를 구현하면 다양한 네트워크 스택 사용 가능 (libp2p, QUIC, TCP 등)

## Simplex 구현

Simplex는 `Automaton` trait의 구체적인 구현체입니다.

### Simplex Struct

```rust
pub struct Simplex<A: Application, C: Crypto> {
    // 현재 view
    current_view: View,

    // 투표 수집기 (notarize, nullify, finalize)
    notarize_votes: VoteAggregator<C>,
    nullify_votes: VoteAggregator<C>,
    finalize_votes: VoteAggregator<C>,

    // Validator set
    validators: Vec<PublicKey>,

    // 암호화 체계
    crypto: C,

    // 사용자 애플리케이션
    application: A,

    // Write-ahead log
    wal: WriteAheadLog,
}
```

**상태 관리**:

- **In-memory Cache**: 빠른 접근을 위해 현재 view 데이터를 메모리에 유지
- **Write-ahead Log**: 크래시 복구를 위해 모든 투표와 certificate를 disk에 기록
- **Vote Aggregation**: 2f+1 투표가 모이면 certificate 생성

### View 진행 로직

```rust
impl<A, C> Simplex<A, C> {
    pub async fn handle_notarize(&mut self, msg: Notarize) -> Result<Option<Certificate>> {
        // 1. 서명 검증
        if !self.crypto.verify(&msg)? {
            return Err(Error::InvalidSignature);
        }

        // 2. View 일치 확인
        if msg.view != self.current_view {
            return Ok(None); // 이전 view 메시지 무시
        }

        // 3. 블록 검증 (Application에게 위임)
        if !self.application.verify(&msg.block).await? {
            return Err(Error::InvalidBlock);
        }

        // 4. 투표 추가
        self.notarize_votes.add(msg.sender, msg.signature);

        // 5. Quorum 도달 시 certificate 생성
        if self.notarize_votes.has_quorum() {
            let cert = self.notarize_votes.aggregate()?;

            // 6. 다음 view로 전환 (핵심 혁신!)
            self.advance_view(self.current_view + 1);

            return Ok(Some(cert));
        }

        Ok(None)
    }
}
```

**핵심 포인트**:

1. **즉시 View 전환**: Certificate 수신 즉시 다음 view로 이동 (Tendermint와 다름)
2. **Lazy Verification**: Quorum에 도달할 때까지 전체 검증 지연 가능 (성능 최적화)
3. **Non-blocking**: 모든 연산이 async로 동시성 보장

## Actor 시스템

Simplex는 3개의 독립적인 actor로 구성됩니다.

### Batcher Actor

**역할**: Peer로부터 메시지를 수집하고 Voter에게 전달

```rust
pub struct Batcher {
    relay: Box<dyn Relay>,
    voter_tx: mpsc::Sender<BatchedMessages>,
}

impl Batcher {
    pub async fn run(&mut self) {
        let mut messages = Vec::new();
        let mut interval = tokio::time::interval(BATCH_INTERVAL);

        loop {
            select! {
                // 네트워크에서 메시지 수신
                Some((sender, msg)) = self.relay.messages().next() => {
                    messages.push((sender, msg));
                }

                // 주기적으로 batch 전송
                _ = interval.tick() => {
                    if !messages.is_empty() {
                        self.voter_tx.send(messages.drain(..).collect()).await;
                    }
                }
            }
        }
    }
}
```

**최적화**:

- **Batching**: 개별 메시지 대신 batch로 전송하여 오버헤드 감소
- **Lazy Verification**: Voter가 quorum 시점에만 검증하도록 지연
- **Non-blocking**: 네트워크 I/O와 내부 로직 분리

### Voter Actor

**역할**: 합의 state machine의 핵심, 투표 처리 및 certificate 생성

```rust
pub struct Voter<A: Application, C: Crypto> {
    simplex: Simplex<A, C>,
    batcher_rx: mpsc::Receiver<BatchedMessages>,
    resolver_tx: mpsc::Sender<ResolveRequest>,
    relay: Box<dyn Relay>,
}

impl<A, C> Voter<A, C> {
    pub async fn run(&mut self) {
        loop {
            select! {
                // Batcher로부터 메시지 수신
                Some(batch) = self.batcher_rx.recv() => {
                    for (sender, msg) in batch {
                        match msg {
                            Message::Notarize(n) => {
                                if let Some(cert) = self.simplex.handle_notarize(n).await? {
                                    self.relay.broadcast(cert).await?;
                                }
                            }
                            Message::Nullify(n) => {
                                self.simplex.handle_nullify(n).await?;
                            }
                            Message::Finalize(f) => {
                                self.simplex.handle_finalize(f).await?;
                            }
                        }
                    }
                }

                // 타임아웃 처리
                _ = self.timeout.elapsed() => {
                    self.send_nullify().await?;
                }
            }
        }
    }

    async fn send_nullify(&mut self) -> Result<()> {
        let nullify = Nullify {
            view: self.simplex.current_view,
            sender: self.simplex.public_key(),
            signature: self.simplex.sign_nullify()?,
        };

        self.relay.broadcast(Message::Nullify(nullify)).await?;
        Ok(())
    }
}
```

**State Machine 특징**:

- **View Timeout**: 리더가 응답하지 않으면 nullify 메시지 전송
- **Certificate Broadcasting**: Quorum 도달 시 즉시 네트워크에 전파
- **Concurrent Processing**: Async로 여러 메시지 동시 처리

### Resolver Actor

**역할**: Historical artifacts (과거 certificate) 조회 및 제공

```rust
pub struct Resolver {
    storage: Box<dyn Storage>,
    request_rx: mpsc::Receiver<ResolveRequest>,
}

pub struct ResolveRequest {
    pub view: View,
    pub hash: Hash,
    pub response_tx: oneshot::Sender<Option<Certificate>>,
}

impl Resolver {
    pub async fn run(&mut self) {
        while let Some(req) = self.request_rx.recv().await {
            // 스토리지에서 certificate 조회
            let cert = self.storage.get_certificate(req.view, req.hash).await;

            // 요청자에게 응답
            let _ = req.response_tx.send(cert);
        }
    }
}
```

**사용 사례**:

- 새로 참여하는 노드가 블록 검증을 위해 과거 notarization 조회
- 네트워크 파티션 후 재동기화 시 missing certificate 요청
- 라이트 클라이언트가 finalization proof 검증

## 메시지 흐름과 State Machine

### 정상 케이스 (Happy Path)

```
View 0                View 1                View 2
Leader: Node A        Leader: Node B        Leader: Node C

1. A proposes block B0
   notarize(B0, v=0)
   ↓ broadcast

2. Nodes collect votes
   2f+1 signatures
   ↓

3. Certificate created
   cert(B0, v=0)
   ↓ advance to view 1

4. B proposes block B1
   notarize(B1, v=1)
   (B1.parent = B0)
   ↓

5. Certificate created
   cert(B1, v=1)
   ↓ advance to view 2

6. Nodes send finalize
   finalize(B0, v=0)
   ↓

7. Finalization complete
   B0 is committed!
```

**타이밍**:

- View 0 → View 1: ~200ms (2 network hops)
- Finalization: ~600ms (3 network hops, 2 views later)

### 리더 실패 케이스

```
View 0                View 1
Leader: Node A        Leader: Node B
(Byzantine/offline)

1. Nodes wait for proposal
   ⏰ timeout = 3Δ

2. No certificate created
   ↓

3. Nodes send nullify
   nullify(v=0)
   ↓ broadcast

4. Collect 2f+1 nullify votes
   ↓

5. Nullify certificate created
   null_cert(v=0)
   ↓ advance to view 1

6. B becomes leader
   (normal operation resumes)
```

**안전성 보장**: n-f개의 nullify 메시지는 해당 view에서 결정이 없었음을 증명

### State Machine Diagram

```mermaid
stateDiagram-v2
    [*] --> Init
    Init --> WaitingForProposal: new view

    WaitingForProposal --> CollectingVotes: receive notarize(c,v)
    WaitingForProposal --> Timeout: timer expires

    CollectingVotes --> CertificateCreated: 2f+1 votes
    CollectingVotes --> Timeout: timer expires

    Timeout --> CollectingNullify: send nullify(v)

    CollectingNullify --> NullifyComplete: 2f+1 nullify votes

    CertificateCreated --> WaitingForProposal: advance view
    NullifyComplete --> WaitingForProposal: advance view

    CertificateCreated --> Finalized: receive finalize(c,v)
    Finalized --> [*]
```

## Quorum Certificate 생성

### VoteAggregator 구조

```rust
pub struct VoteAggregator<C: Crypto> {
    votes: HashMap<PublicKey, Signature>,
    threshold: usize,  // 2f+1
    crypto: C,
}

impl<C: Crypto> VoteAggregator<C> {
    pub fn add(&mut self, voter: PublicKey, signature: Signature) {
        self.votes.insert(voter, signature);
    }

    pub fn has_quorum(&self) -> bool {
        self.votes.len() >= self.threshold
    }

    pub fn aggregate(&self) -> Result<Certificate> {
        if !self.has_quorum() {
            return Err(Error::InsufficientVotes);
        }

        // 암호화 방식에 따라 다른 aggregation
        match self.crypto.scheme() {
            CryptoScheme::Ed25519 => {
                // Individual signatures (no aggregation)
                Certificate::Individual(self.votes.clone())
            }
            CryptoScheme::BLS12381Multisig => {
                // Aggregate signatures
                let agg_sig = self.crypto.aggregate_signatures(
                    self.votes.values()
                )?;
                Certificate::Aggregated(agg_sig)
            }
            CryptoScheme::BLS12381Threshold => {
                // Threshold signature
                let threshold_sig = self.crypto.combine_threshold_shares(
                    self.votes.values()
                )?;
                Certificate::Threshold(threshold_sig)
            }
        }
    }
}
```

### Certificate 타입

```rust
pub enum Certificate {
    // Ed25519: 모든 서명 포함 (2f+1 * 64 bytes)
    Individual(HashMap<PublicKey, Signature>),

    // BLS Multisig: 하나의 aggregated signature (96 bytes)
    Aggregated(AggregatedSignature),

    // BLS Threshold: 하나의 threshold signature (96 bytes)
    Threshold(ThresholdSignature),
}

impl Certificate {
    pub fn verify(&self, validators: &[PublicKey], message: &[u8]) -> Result<bool> {
        match self {
            Certificate::Individual(sigs) => {
                // 각 서명 개별 검증
                for (pk, sig) in sigs {
                    if !verify_signature(pk, message, sig)? {
                        return Ok(false);
                    }
                }
                Ok(sigs.len() >= threshold(validators.len()))
            }
            Certificate::Aggregated(agg_sig) => {
                // Aggregated signature 검증
                verify_aggregated(validators, message, agg_sig)
            }
            Certificate::Threshold(threshold_sig) => {
                // Threshold signature 검증 (가장 빠름)
                verify_threshold(validators, message, threshold_sig)
            }
        }
    }
}
```

**크기 비교**:

| 방식 | Certificate 크기 | 검증 시간 |
|------|-----------------|-----------|
| Ed25519 Individual | 64 * (2f+1) bytes | O(n) |
| BLS12-381 Multisig | 96 bytes | O(n) |
| BLS12-381 Threshold | 96 bytes | O(1) ⚡ |

## Ordered Broadcast 모듈

Simplex는 내부적으로 `ordered_broadcast` 모듈을 사용하여 메시지 순서를 보장합니다.

### 구조

```rust
pub mod ordered_broadcast {
    pub struct OrderedBroadcast<R: Relay> {
        relay: R,
        sequence: AtomicU64,
        received: HashMap<PublicKey, u64>,
    }

    impl<R: Relay> OrderedBroadcast<R> {
        pub async fn broadcast(&self, msg: Message) -> Result<()> {
            let seq = self.sequence.fetch_add(1, Ordering::SeqCst);

            let wrapped = OrderedMessage {
                sequence: seq,
                payload: msg,
            };

            self.relay.broadcast(wrapped).await
        }

        pub async fn recv(&mut self) -> Option<(PublicKey, Message)> {
            loop {
                let (sender, msg) = self.relay.messages().next().await?;

                // 순서 확인
                let expected_seq = self.received.get(&sender).unwrap_or(&0) + 1;

                if msg.sequence == expected_seq {
                    self.received.insert(sender, msg.sequence);
                    return Some((sender, msg.payload));
                }

                // Out-of-order 메시지는 버퍼링 (구현 생략)
            }
        }
    }
}
```

**보장 사항**:

- 같은 sender로부터의 메시지는 전송 순서대로 처리
- Network reordering에도 일관성 유지

## Aggregation 모듈

`aggregation` 모듈은 다양한 암호화 방식의 서명 집계를 추상화합니다.

### Crypto Trait

```rust
pub trait Crypto: Send + Sync + 'static {
    type Signature: Clone + Send + Sync;
    type PublicKey: Clone + Send + Sync;

    fn sign(&self, message: &[u8]) -> Result<Self::Signature>;
    fn verify(&self, pk: &Self::PublicKey, msg: &[u8], sig: &Self::Signature) -> Result<bool>;

    // Aggregation (optional)
    fn aggregate(&self, signatures: &[Self::Signature]) -> Result<Self::Signature> {
        Err(Error::NotSupported)
    }

    fn verify_aggregated(
        &self,
        pks: &[Self::PublicKey],
        msg: &[u8],
        agg_sig: &Self::Signature
    ) -> Result<bool> {
        Err(Error::NotSupported)
    }
}
```

### 구현체

```rust
// Ed25519 구현
pub struct Ed25519Crypto {
    keypair: ed25519_dalek::Keypair,
}

impl Crypto for Ed25519Crypto {
    type Signature = ed25519_dalek::Signature;
    type PublicKey = ed25519_dalek::PublicKey;

    fn sign(&self, message: &[u8]) -> Result<Self::Signature> {
        Ok(self.keypair.sign(message))
    }

    fn verify(&self, pk: &Self::PublicKey, msg: &[u8], sig: &Self::Signature) -> Result<bool> {
        Ok(pk.verify(msg, sig).is_ok())
    }

    // Ed25519는 aggregation 미지원
}

// BLS12-381 Multisig 구현
pub struct BLS12381Crypto {
    secret_key: bls12_381::SecretKey,
}

impl Crypto for BLS12381Crypto {
    type Signature = bls12_381::Signature;
    type PublicKey = bls12_381::PublicKey;

    fn aggregate(&self, signatures: &[Self::Signature]) -> Result<Self::Signature> {
        Ok(bls12_381::aggregate(signatures))
    }

    fn verify_aggregated(
        &self,
        pks: &[Self::PublicKey],
        msg: &[u8],
        agg_sig: &Self::Signature
    ) -> Result<bool> {
        let agg_pk = bls12_381::aggregate_public_keys(pks);
        Ok(agg_sig.verify(&agg_pk, msg))
    }
}
```

**Trade-offs**:

- **Ed25519**: 가장 빠른 서명/검증, 큰 certificate
- **BLS Multisig**: 작은 certificate, 느린 검증
- **BLS Threshold**: 작은 certificate, 빠른 검증, 복잡한 setup

## Marshal 모듈

메시지 직렬화/역직렬화를 담당합니다.

```rust
pub mod marshal {
    pub trait Codec {
        fn encode(&self) -> Vec<u8>;
        fn decode(data: &[u8]) -> Result<Self> where Self: Sized;
    }

    impl Codec for Message {
        fn encode(&self) -> Vec<u8> {
            // Efficient binary encoding
            let mut buf = Vec::new();

            match self {
                Message::Notarize(n) => {
                    buf.push(0x01);
                    buf.extend_from_slice(&n.view.to_le_bytes());
                    buf.extend_from_slice(&n.block.encode());
                    buf.extend_from_slice(&n.signature.encode());
                }
                Message::Nullify(n) => {
                    buf.push(0x02);
                    buf.extend_from_slice(&n.view.to_le_bytes());
                    buf.extend_from_slice(&n.signature.encode());
                }
                Message::Finalize(f) => {
                    buf.push(0x03);
                    buf.extend_from_slice(&f.view.to_le_bytes());
                    buf.extend_from_slice(&f.block_hash.as_bytes());
                    buf.extend_from_slice(&f.signature.encode());
                }
            }

            buf
        }

        fn decode(data: &[u8]) -> Result<Self> {
            let msg_type = data[0];
            let payload = &data[1..];

            match msg_type {
                0x01 => Ok(Message::Notarize(Notarize::decode(payload)?)),
                0x02 => Ok(Message::Nullify(Nullify::decode(payload)?)),
                0x03 => Ok(Message::Finalize(Finalize::decode(payload)?)),
                _ => Err(Error::InvalidMessageType),
            }
        }
    }
}
```

**최적화**:

- Zero-copy deserialization (가능한 경우)
- 최소 메모리 할당
- 효율적인 binary format (Protobuf나 Cap'n Proto 대신)

## 성능 고려사항

### 메모리 사용량

```rust
// Voter의 메모리 프로필
struct Voter {
    // Current view state: ~1 KB
    current_view: View,

    // Vote aggregators: ~64 bytes * 2f+1 * 3 types
    notarize_votes: VoteAggregator,  // ~20 KB (100 validators)
    nullify_votes: VoteAggregator,   // ~20 KB
    finalize_votes: VoteAggregator,  // ~20 KB

    // Total: ~60 KB per view
}
```

- **Low Memory Footprint**: 100개 validator 기준 ~60KB
- **Old View Cleanup**: 이전 view 데이터는 WAL에 저장 후 메모리에서 제거

### CPU 사용량

**병목 지점**:

1. **서명 검증**: Ed25519 ~70μs, BLS ~2ms per signature
2. **Aggregation**: BLS multisig ~0.5ms for 100 signatures
3. **Disk I/O**: WAL write ~100μs (fsync 시 ~1ms)

**최적화**:

- Batch verification (여러 서명 한번에 검증)
- Lazy verification (quorum 시점까지 지연)
- Background WAL write (non-blocking)

### 네트워크 대역폭

| 단계 | 메시지 수 | 크기 (Ed25519) | 크기 (BLS) |
|-----|----------|---------------|-----------|
| Notarize broadcast | n | 64 bytes * n | 64 bytes * n |
| Certificate broadcast | 1 | 64 * (2f+1) bytes | 96 bytes |
| Finalize broadcast | n | 64 bytes * n | 64 bytes * n |

**BLS의 이점**: Certificate 크기가 validator 수에 무관하게 일정

## 다음 단계

이 코드 분석을 바탕으로:

- **[이론 설명](./theory.md)**: 왜 이렇게 설계되었는지 BFT 이론
- **[실전 가이드](./practical-guide.md)**: 실제로 Automaton trait 구현하기

## 참고 자료

- [Commonware Consensus API 문서](https://docs.rs/commonware-consensus/latest/commonware_consensus/simplex/index.html)
- [Simplex Consensus Paper](https://eprint.iacr.org/2023/463.pdf)
- [From Tendermint to Simplex](https://decentralizedthoughts.github.io/2025-06-18-simplex/)
