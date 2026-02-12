# Collector 코드 분석

이 문서는 Commonware의 `collector` primitive의 실제 구현을 상세히 분석합니다. 소스 코드는 [GitHub commonwarexyz/monorepo](https://github.com/commonwarexyz/monorepo/tree/main/collector)에서 확인할 수 있습니다.

## 모듈 구조

```
collector/
├── src/
│   ├── lib.rs          # 핵심 trait 정의
│   └── p2p/            # P2P 구현
│       ├── mod.rs      # P2P collector
│       ├── engine.rs   # 요청/응답 엔진
│       ├── ingress.rs  # 수신 메시지 처리
│       └── mocks/      # 테스트 mock
├── fuzz/               # Fuzzing 테스트
└── Cargo.toml
```

## 1. 핵심 Trait 정의 (lib.rs)

### 1.1 Originator Trait

**목적**: 요청을 발신하고 추적을 관리하는 주체

```rust
pub trait Originator {
    /// 요청 수신자를 식별하는 공개키 타입
    type PublicKey;

    /// 전송할 요청 타입
    /// - Committable: 고유 식별을 위한 commitment 생성
    /// - Digestible: 경량 비교를 위한 digest 생성
    /// - Codec: 직렬화/역직렬화
    type Request: Committable + Digestible + Codec;

    /// 요청을 recipients에게 전송
    ///
    /// # 매개변수
    /// - `request`: 전송할 요청 메시지
    /// - `recipients`: 수신자 공개키 iterator
    ///
    /// # 반환값
    /// - `Ok(Vec<PublicKey>)`: 전송 시도한 handler 목록
    /// - `Err(Error)`: 전송 실패
    async fn send(
        &mut self,
        request: Self::Request,
        recipients: impl Iterator<Item = Self::PublicKey>,
    ) -> Result<Vec<Self::PublicKey>, Error>;

    /// 요청의 추적을 취소
    ///
    /// # 매개변수
    /// - `commitment`: 취소할 요청의 commitment
    ///
    /// # 동작
    /// - 내부 추적 상태에서 제거
    /// - 이후 도착하는 응답 무시
    fn cancel(&mut self, commitment: Digest);
}
```

**핵심 설계 포인트**:

1. **비동기 전송**: `async fn send`로 네트워크 I/O 비차단
2. **Iterator 사용**: 수신자 목록을 효율적으로 처리
3. **결과 추적**: 전송 시도한 peer 목록 반환
4. **취소 메커니즘**: 불필요한 요청 추적 중단

### 1.2 Handler Trait

**목적**: 들어오는 요청을 처리하고 응답 생성

```rust
pub trait Handler {
    /// 요청 발신자를 식별하는 공개키 타입
    type PublicKey;

    /// 수신할 요청 타입
    type Request: Committable + Digestible + Codec;

    /// 생성할 응답 타입
    /// - Request와 동일한 Commitment/Digest 타입 사용
    type Response: Committable + Digestible + Codec;

    /// 들어오는 요청 처리
    ///
    /// # 매개변수
    /// - `originator`: 요청 발신자의 공개키
    /// - `request`: 수신한 요청 메시지
    /// - `sender`: 응답을 보낼 oneshot channel
    ///
    /// # 동작
    /// - 요청 검증 (서명, 내용 등)
    /// - 응답 생성 (옵션)
    /// - sender.send()로 응답 전송
    /// - 응답하지 않으려면 sender를 drop
    async fn process(
        &mut self,
        originator: Self::PublicKey,
        request: Self::Request,
        sender: oneshot::Sender<Self::Response>,
    );
}
```

**핵심 설계 포인트**:

1. **Oneshot Channel**: 요청당 정확히 하나의 응답
2. **옵션 응답**: sender를 drop하면 응답 안 함
3. **비동기 처리**: 복잡한 검증도 비차단으로 처리
4. **타입 안전성**: Request/Response의 Commitment 타입 일치

### 1.3 Monitor Trait

**목적**: 응답을 집계하고 quorum 달성 추적

```rust
pub trait Monitor {
    /// 응답 발신자를 식별하는 공개키 타입
    type PublicKey;

    /// 수신할 응답 타입
    type Response: Committable + Digestible + Codec;

    /// Handler로부터 응답 수집
    ///
    /// # 매개변수
    /// - `handler`: 응답을 보낸 handler의 공개키
    /// - `response`: 수신한 응답 메시지
    /// - `responses`: 이 요청에 대해 지금까지 수집된 응답 수
    ///
    /// # 용도
    /// - Quorum 달성 여부 확인
    /// - 응답 집계 및 처리
    /// - Certificate 생성
    async fn collected(
        &mut self,
        handler: Self::PublicKey,
        response: Self::Response,
        responses: usize,
    );
}
```

**핵심 설계 포인트**:

1. **카운터 제공**: `responses` 파라미터로 진행 상황 추적
2. **점진적 집계**: 응답 하나씩 처리
3. **비동기 처리**: Certificate 생성 등 무거운 작업 가능
4. **중복 방지**: 같은 handler로부터는 한 번만 호출

### 1.4 Error 타입

```rust
/// Collector 작업 중 발생할 수 있는 오류
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Error {
    /// 메시지 전송 실패
    SendFailed,

    /// 요청이 취소됨
    Canceled,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::SendFailed => write!(f, "failed to send message"),
            Error::Canceled => write!(f, "request was canceled"),
        }
    }
}

impl std::error::Error for Error {}
```

**에러 처리 전략**:

```rust
// SendFailed 처리
match originator.send(request, peers).await {
    Err(Error::SendFailed) => {
        // 네트워크 오류: 재시도 또는 다른 peer 선택
        retry_with_fallback_peers().await
    }
    Ok(sent_to) => {
        // 전송 성공: 응답 대기
        wait_for_responses(sent_to).await
    }
}

// Canceled 처리
originator.cancel(commitment);
// 이후 도착하는 응답은 자동으로 무시됨
```

## 2. P2P Collector 구현

### 2.1 아키텍처 개요

P2P Collector는 다음 컴포넌트로 구성됩니다:

```
┌─────────────────────────────────────────┐
│         Application Layer               │
└─────────────────┬───────────────────────┘
                  │
      ┌───────────┴───────────┐
      │                       │
┌─────▼─────┐         ┌──────▼──────┐
│ Originator│         │   Monitor   │
│  (send)   │         │ (collected) │
└─────┬─────┘         └──────▲──────┘
      │                      │
      │   ┌──────────────────┘
      │   │
┌─────▼───▼──────────────────────────┐
│        P2P Engine                   │
│  - Request tracking                 │
│  - Response aggregation             │
│  - Timeout management               │
└─────┬───────────────────▲───────────┘
      │                   │
      │ Send          Receive
      │                   │
┌─────▼───────────────────┴───────────┐
│         P2P Network                 │
│  - Encrypted connections            │
│  - Peer authentication              │
└─────────────────────────────────────┘
```

### 2.2 요청 추적 (Request Tracking)

P2P Collector는 내부적으로 요청을 추적합니다:

```rust
struct RequestTracker {
    // commitment → 요청 메타데이터
    pending: HashMap<Digest, RequestMetadata>,
}

struct RequestMetadata {
    // 전송한 peer 목록
    sent_to: HashSet<PublicKey>,

    // 응답받은 peer 목록
    responded: HashSet<PublicKey>,

    // 응답 카운트
    response_count: usize,

    // 타임아웃
    deadline: Instant,
}
```

**추적 로직**:

1. **전송 시**: `pending`에 추가, `sent_to` 기록
2. **응답 수신 시**: `responded`에 추가, `response_count` 증가
3. **중복 체크**: `responded.contains()`로 중복 방지
4. **타임아웃**: `deadline` 지나면 자동 정리

### 2.3 응답 집계 (Response Aggregation)

```rust
impl Monitor for P2PCollector {
    async fn collected(
        &mut self,
        handler: PublicKey,
        response: Response,
        responses: usize,
    ) {
        // 1. 중복 체크 (이미 내부에서 처리됨)

        // 2. Quorum 확인
        let quorum_size = self.calculate_quorum();
        if responses >= quorum_size {
            // 3. Certificate 생성
            let certificate = self.assemble_certificate(response).await;

            // 4. 상위 레이어에 통지
            self.notify_consensus(certificate).await;

            // 5. 추적 정리
            self.cleanup_request(response.commitment()).await;
        }

        // Quorum 미달성 시 계속 대기
    }
}
```

### 2.4 메시지 흐름

#### 전송 흐름 (Originator)

```rust
// 1. Application이 요청 전송
let request = VoteRequest { block: 100, round: 5 };
let peers = vec![peer1, peer2, peer3, peer4];

// 2. Originator.send() 호출
let sent = originator.send(request.clone(), peers.into_iter()).await?;

// 3. 내부 동작
// - Request 직렬화
// - 각 peer에게 전송
// - RequestTracker에 등록
// - Timeout 스케줄링

// 4. 전송 완료
println!("Sent to {} peers", sent.len());
```

#### 수신 흐름 (Handler → Monitor)

```rust
// 1. P2P 네트워크에서 메시지 수신
// (ingress.rs에서 처리)

// 2. Handler.process() 호출
impl Handler for MyHandler {
    async fn process(
        &mut self,
        originator: PublicKey,
        request: VoteRequest,
        sender: oneshot::Sender<VoteResponse>,
    ) {
        // 3. 요청 검증
        if !self.verify_request(&originator, &request) {
            // 응답하지 않음 (sender drop)
            return;
        }

        // 4. 응답 생성
        let response = VoteResponse {
            block: request.block,
            vote: true,
            signature: self.sign(&request),
        };

        // 5. 응답 전송
        let _ = sender.send(response);
    }
}

// 6. Engine이 oneshot 수신

// 7. Monitor.collected() 호출
impl Monitor for MyMonitor {
    async fn collected(
        &mut self,
        handler: PublicKey,
        response: VoteResponse,
        responses: usize,
    ) {
        // 8. 응답 저장 및 카운트
        self.votes.insert(handler, response);

        // 9. Quorum 확인
        if responses >= 3 {  // 2f+1 = 3 (f=1)
            println!("Quorum achieved!");
            self.finalize_block(response.block).await;
        }
    }
}
```

## 3. 상태 관리

### 3.1 Originator 상태

```rust
struct OriginatorState {
    // 진행 중인 요청들
    active_requests: HashMap<Digest, ActiveRequest>,

    // 다음 요청 ID
    next_request_id: u64,

    // P2P 연결
    network: Arc<P2PNetwork>,
}

struct ActiveRequest {
    id: u64,
    commitment: Digest,
    sent_to: Vec<PublicKey>,
    sent_at: Instant,
}
```

**상태 전이**:

```
[Idle]
  │
  │ send()
  ↓
[Pending] ← 요청 추적 중
  │
  ├─ responses >= quorum → [Completed]
  ├─ timeout              → [TimedOut]
  └─ cancel()             → [Canceled]
```

### 3.2 Monitor 상태

```rust
struct MonitorState {
    // commitment → 집계 중인 응답
    aggregating: HashMap<Digest, ResponseAggregator>,
}

struct ResponseAggregator {
    // 응답 목록
    responses: Vec<(PublicKey, Response)>,

    // 카운트
    count: usize,

    // Quorum 달성 여부
    quorum_achieved: bool,
}
```

## 4. 타임아웃 관리

### 4.1 타임아웃 전략

```rust
// 계층적 타임아웃
const FAST_TIMEOUT: Duration = Duration::from_millis(100);
const NORMAL_TIMEOUT: Duration = Duration::from_millis(500);
const SLOW_TIMEOUT: Duration = Duration::from_secs(2);

impl P2PCollector {
    async fn send_with_timeout(&mut self, request: Request, peers: Vec<PublicKey>) {
        // 1. 빠른 응답 기대
        match timeout(FAST_TIMEOUT, self.collect_quorum()).await {
            Ok(quorum) => return Ok(quorum),
            Err(_) => {
                // 2. 추가 peer에게 요청
                self.send_to_backup_peers().await;
            }
        }

        // 3. 일반 타임아웃
        match timeout(NORMAL_TIMEOUT, self.collect_quorum()).await {
            Ok(quorum) => return Ok(quorum),
            Err(_) => {
                // 4. 느린 peer 포함
                self.wait_for_slow_peers(SLOW_TIMEOUT).await
            }
        }
    }
}
```

### 4.2 타임아웃 처리

```rust
async fn handle_timeout(&mut self, commitment: Digest) {
    // 1. 현재 응답 수 확인
    let current_responses = self.get_response_count(commitment);

    // 2. Quorum 미달성
    if current_responses < self.quorum_size() {
        // 옵션 A: 재시도
        self.retry_request(commitment).await;

        // 옵션 B: 다른 peer 세트로 재전송
        self.send_to_different_peers(commitment).await;

        // 옵션 C: 실패 처리
        self.handle_quorum_failure(commitment).await;
    }

    // 3. 추적 정리
    self.cleanup_request(commitment);
}
```

## 5. 실전 구현 예제

### 5.1 완전한 Collector 구현

```rust
use commonware_collector::{Originator, Handler, Monitor};
use commonware_cryptography::{PublicKey, Signature};

// 1. 요청/응답 타입 정의
#[derive(Clone, Debug)]
struct BlockVote {
    block_hash: [u8; 32],
    height: u64,
    round: u64,
}

#[derive(Clone, Debug)]
struct VoteResponse {
    block_hash: [u8; 32],
    approve: bool,
    signature: Signature,
}

// 2. Committable/Digestible 구현
impl Committable for BlockVote {
    type Commitment = [u8; 32];

    fn commit(&self) -> Self::Commitment {
        let mut hasher = Sha256::new();
        hasher.update(&self.block_hash);
        hasher.update(&self.height.to_le_bytes());
        hasher.update(&self.round.to_le_bytes());
        hasher.finalize().into()
    }
}

// 3. Originator 구현
struct VoteOriginator {
    network: Arc<P2PNetwork>,
    pending: HashMap<[u8; 32], Vec<PublicKey>>,
}

impl Originator for VoteOriginator {
    type PublicKey = PublicKey;
    type Request = BlockVote;

    async fn send(
        &mut self,
        request: Self::Request,
        recipients: impl Iterator<Item = PublicKey>,
    ) -> Result<Vec<PublicKey>, Error> {
        let commitment = request.commit();
        let recipients: Vec<_> = recipients.collect();

        // 네트워크 전송
        for peer in &recipients {
            self.network.send(*peer, &request).await
                .map_err(|_| Error::SendFailed)?;
        }

        // 추적 시작
        self.pending.insert(commitment, recipients.clone());

        Ok(recipients)
    }

    fn cancel(&mut self, commitment: [u8; 32]) {
        self.pending.remove(&commitment);
    }
}

// 4. Handler 구현
struct VoteHandler {
    validator: BlockValidator,
    signer: Signer,
}

impl Handler for VoteHandler {
    type PublicKey = PublicKey;
    type Request = BlockVote;
    type Response = VoteResponse;

    async fn process(
        &mut self,
        originator: PublicKey,
        request: BlockVote,
        sender: oneshot::Sender<VoteResponse>,
    ) {
        // 블록 검증
        let valid = self.validator.validate(
            &request.block_hash,
            request.height,
        ).await;

        if !valid {
            // 응답하지 않음
            return;
        }

        // 투표 생성
        let response = VoteResponse {
            block_hash: request.block_hash,
            approve: true,
            signature: self.signer.sign(&request.commit()),
        };

        // 응답 전송
        let _ = sender.send(response);
    }
}

// 5. Monitor 구현
struct VoteMonitor {
    quorum_size: usize,
    aggregated: HashMap<[u8; 32], Vec<(PublicKey, VoteResponse)>>,
}

impl Monitor for VoteMonitor {
    type PublicKey = PublicKey;
    type Response = VoteResponse;

    async fn collected(
        &mut self,
        handler: PublicKey,
        response: VoteResponse,
        responses: usize,
    ) {
        let commitment = response.commit();

        // 응답 저장
        self.aggregated
            .entry(commitment)
            .or_insert_with(Vec::new)
            .push((handler, response.clone()));

        // Quorum 확인
        if responses >= self.quorum_size {
            println!("✓ Quorum achieved: {}/{}", responses, self.quorum_size);

            // Certificate 생성
            let certificate = self.create_certificate(commitment).await;

            // Consensus로 전달
            self.finalize_block(certificate).await;
        } else {
            println!("Collecting votes: {}/{}", responses, self.quorum_size);
        }
    }
}

impl VoteMonitor {
    async fn create_certificate(&self, commitment: [u8; 32]) -> Certificate {
        let votes = &self.aggregated[&commitment];

        // BLS 서명 집계 (선택적)
        let aggregated_sig = votes.iter()
            .map(|(_, v)| &v.signature)
            .fold(Signature::default(), |acc, sig| acc.aggregate(sig));

        Certificate {
            block_hash: votes[0].1.block_hash,
            signatures: aggregated_sig,
            signers: votes.iter().map(|(pk, _)| *pk).collect(),
        }
    }
}
```

### 5.2 통합 사용 예제

```rust
#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    // 1. 컴포넌트 초기화
    let network = Arc::new(P2PNetwork::new(config).await?);
    let mut originator = VoteOriginator::new(network.clone());
    let handler = VoteHandler::new(validator, signer);
    let mut monitor = VoteMonitor::new(3); // quorum = 3

    // 2. Handler 백그라운드 실행
    tokio::spawn(async move {
        loop {
            let (originator, request, sender) = network.recv_request().await;
            handler.process(originator, request, sender).await;
        }
    });

    // 3. 블록 제안 및 투표 수집
    let block_vote = BlockVote {
        block_hash: compute_block_hash(&block),
        height: 100,
        round: 5,
    };

    let validators = vec![
        validator1_pk,
        validator2_pk,
        validator3_pk,
        validator4_pk,
    ];

    // 4. 투표 요청 전송
    let sent = originator.send(block_vote.clone(), validators.into_iter()).await?;
    println!("Vote requests sent to {} validators", sent.len());

    // 5. 응답 대기 (Monitor가 자동 처리)
    // Monitor.collected()가 백그라운드에서 호출됨

    Ok(())
}
```

## 6. 성능 최적화

### 6.1 배치 전송

```rust
impl Originator for BatchedOriginator {
    async fn send_batch(
        &mut self,
        requests: Vec<Request>,
        recipients: Vec<PublicKey>,
    ) -> Result<(), Error> {
        // 단일 메시지로 묶어 전송
        let batch = RequestBatch { requests };

        for peer in recipients {
            self.network.send(peer, &batch).await?;
        }

        Ok(())
    }
}
```

### 6.2 조기 중단

```rust
impl Monitor for OptimizedMonitor {
    async fn collected(&mut self, handler: PublicKey, response: Response, responses: usize) {
        // Quorum 달성 즉시 중단
        if responses == self.quorum_size {
            self.notify_quorum_achieved(response).await;

            // 추가 응답 무시 설정
            self.mark_completed(response.commitment());
        }
    }
}
```

### 6.3 메모리 효율성

```rust
struct CompactMonitor {
    // 전체 응답 저장 대신 카운트만 유지
    response_counts: HashMap<Digest, usize>,

    // Quorum 달성한 요청 목록
    completed: HashSet<Digest>,
}
```

## 7. 디버깅 및 모니터링

### 7.1 로깅

```rust
impl Originator for LoggedOriginator {
    async fn send(&mut self, request: Request, recipients: impl Iterator<Item = PublicKey>) -> Result<Vec<PublicKey>, Error> {
        let commitment = request.commit();
        let recipients: Vec<_> = recipients.collect();

        tracing::info!(
            commitment = ?commitment,
            peer_count = recipients.len(),
            "Sending request"
        );

        let result = self.inner.send(request, recipients.into_iter()).await;

        match &result {
            Ok(sent) => tracing::info!(sent = sent.len(), "Request sent successfully"),
            Err(e) => tracing::error!(error = ?e, "Failed to send request"),
        }

        result
    }
}
```

### 7.2 메트릭

```rust
struct CollectorMetrics {
    requests_sent: Counter,
    responses_received: Counter,
    quorums_achieved: Counter,
    timeouts: Counter,
    avg_response_time: Histogram,
}

impl Monitor for MetricsMonitor {
    async fn collected(&mut self, handler: PublicKey, response: Response, responses: usize) {
        self.metrics.responses_received.inc();

        if responses >= self.quorum_size {
            self.metrics.quorums_achieved.inc();
        }

        self.inner.collected(handler, response, responses).await;
    }
}
```

## 다음 단계

- **[이론 배경](./theory.md)**: Quorum collection의 수학적 기반
- **[실전 가이드](./practical-guide.md)**: 실제 프로젝트에 적용하기
- **[Resolver 분석](../resolver/code-analysis.md)**: Collector와 함께 사용되는 다음 primitive

## 참고 자료

- [Commonware Collector 소스 코드](https://github.com/commonwarexyz/monorepo/tree/main/collector)
- [Commonware Consensus Simplex](https://docs.rs/commonware-consensus/latest/commonware_consensus/simplex/index.html)
- [Tokio Oneshot Channel](https://docs.rs/tokio/latest/tokio/sync/oneshot/index.html)
