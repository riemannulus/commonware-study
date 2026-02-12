# Collector 실전 가이드

이 문서는 Commonware Collector를 실제 애플리케이션에 통합하는 방법을 다룹니다. 프로덕션 환경에서의 구현 패턴, 성능 최적화, 에러 처리를 중심으로 설명합니다.

## 1. 시작하기

### 1.1 의존성 추가

```toml
# Cargo.toml
[dependencies]
commonware-collector = "0.0.57"
commonware-runtime = "0.0.57"
commonware-p2p = "0.0.57"
commonware-cryptography = "0.0.57"
commonware-codec = "0.0.57"

tokio = { version = "1.35", features = ["full"] }
```

### 1.2 기본 설정

```rust
use commonware_collector::{Originator, Handler, Monitor};
use commonware_runtime::Runner;

// 1. Byzantine 파라미터 설정
struct CollectorConfig {
    // 전체 validator 수
    validator_count: usize,

    // Byzantine tolerance (자동 계산: f = (n-1)/3)
    byzantine_tolerance: usize,

    // Quorum 크기 (2f+1)
    quorum_size: usize,

    // Timeout 설정
    request_timeout: Duration,
    fast_timeout: Duration,
}

impl CollectorConfig {
    fn new(validator_count: usize) -> Self {
        let byzantine_tolerance = (validator_count - 1) / 3;
        let quorum_size = 2 * byzantine_tolerance + 1;

        Self {
            validator_count,
            byzantine_tolerance,
            quorum_size,
            request_timeout: Duration::from_secs(2),
            fast_timeout: Duration::from_millis(100),
        }
    }

    fn with_timeouts(mut self, fast: Duration, request: Duration) -> Self {
        self.fast_timeout = fast;
        self.request_timeout = request;
        self
    }
}

// 사용 예제
let config = CollectorConfig::new(7)  // 7 validators, f=2, quorum=5
    .with_timeouts(
        Duration::from_millis(100),
        Duration::from_secs(2),
    );
```

## 2. Custom Handler 구현

### 2.1 기본 Handler 패턴

```rust
use commonware_collector::Handler;
use commonware_cryptography::{PublicKey, Signature, Signer};

// 1. 요청/응답 타입 정의
#[derive(Clone, Debug, Serialize, Deserialize)]
struct VoteRequest {
    block_hash: [u8; 32],
    height: u64,
    round: u64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
struct VoteResponse {
    block_hash: [u8; 32],
    approve: bool,
    signature: Signature,
    validator: PublicKey,
}

// 2. Committable 구현
impl Committable for VoteRequest {
    type Commitment = [u8; 32];

    fn commit(&self) -> Self::Commitment {
        use sha2::{Sha256, Digest};
        let mut hasher = Sha256::new();
        hasher.update(&self.block_hash);
        hasher.update(&self.height.to_le_bytes());
        hasher.update(&self.round.to_le_bytes());
        hasher.finalize().into()
    }
}

// 3. Handler 구현
struct VoteHandler {
    // 블록 검증기
    validator: Arc<BlockValidator>,

    // 서명 생성기
    signer: Arc<Signer>,

    // 내 validator 정보
    my_public_key: PublicKey,

    // 성능 메트릭
    metrics: Arc<Metrics>,
}

impl Handler for VoteHandler {
    type PublicKey = PublicKey;
    type Request = VoteRequest;
    type Response = VoteResponse;

    async fn process(
        &mut self,
        originator: PublicKey,
        request: VoteRequest,
        sender: oneshot::Sender<VoteResponse>,
    ) {
        let start = Instant::now();

        // 1. 빠른 검증 (cheap checks first)
        if !self.is_valid_originator(&originator) {
            self.metrics.rejected_requests.inc();
            return; // 응답하지 않음
        }

        if !self.is_valid_round(request.height, request.round) {
            self.metrics.stale_requests.inc();
            return;
        }

        // 2. 블록 검증 (expensive check)
        let valid = self.validator
            .validate_block(&request.block_hash, request.height)
            .await;

        if !valid {
            self.metrics.invalid_blocks.inc();
            return;
        }

        // 3. 응답 생성
        let commitment = request.commit();
        let signature = self.signer.sign(&commitment);

        let response = VoteResponse {
            block_hash: request.block_hash,
            approve: true,
            signature,
            validator: self.my_public_key,
        };

        // 4. 응답 전송
        if sender.send(response).is_err() {
            self.metrics.dropped_responses.inc();
        } else {
            self.metrics.sent_responses.inc();
        }

        // 5. 메트릭 기록
        self.metrics
            .request_processing_time
            .observe(start.elapsed().as_secs_f64());
    }
}

impl VoteHandler {
    fn is_valid_originator(&self, originator: &PublicKey) -> bool {
        // Validator set에 포함되는지 확인
        self.validator.is_validator(originator)
    }

    fn is_valid_round(&self, height: u64, round: u64) -> bool {
        // 현재 높이/라운드와 비교
        let current = self.validator.current_state();
        height == current.height && round == current.round
    }
}
```

### 2.2 에러 처리 패턴

```rust
impl Handler for RobustHandler {
    async fn process(
        &mut self,
        originator: PublicKey,
        request: Request,
        sender: oneshot::Sender<Response>,
    ) {
        // 패턴 1: Early return으로 invalid 요청 필터링
        if let Err(e) = self.validate_request(&originator, &request) {
            tracing::warn!(
                originator = ?originator,
                error = ?e,
                "Invalid request"
            );
            return; // sender drop → 응답 안 함
        }

        // 패턴 2: Timeout으로 긴 작업 보호
        let result = timeout(
            Duration::from_millis(500),
            self.expensive_validation(&request)
        ).await;

        match result {
            Ok(Ok(response)) => {
                // 정상 응답
                let _ = sender.send(response);
            }
            Ok(Err(e)) => {
                // 검증 실패
                tracing::error!(error = ?e, "Validation failed");
            }
            Err(_) => {
                // Timeout
                tracing::warn!("Request processing timed out");
                self.metrics.timeouts.inc();
            }
        }
    }
}

// 검증 함수
impl RobustHandler {
    fn validate_request(
        &self,
        originator: &PublicKey,
        request: &Request,
    ) -> Result<(), ValidationError> {
        // 1. Originator 검증
        if !self.trusted_peers.contains(originator) {
            return Err(ValidationError::UntrustedOriginator);
        }

        // 2. Request 구조 검증
        if request.height == 0 {
            return Err(ValidationError::InvalidHeight);
        }

        // 3. 중복 요청 체크
        if self.seen_requests.contains(&request.commit()) {
            return Err(ValidationError::DuplicateRequest);
        }

        Ok(())
    }
}
```

## 3. Custom Monitor 구현

### 3.1 기본 Monitor 패턴

```rust
use commonware_collector::Monitor;

struct VoteMonitor {
    // 설정
    config: CollectorConfig,

    // 응답 집계
    aggregated: HashMap<[u8; 32], ResponseAggregation>,

    // Consensus 통신 채널
    consensus_tx: mpsc::Sender<Certificate>,

    // 메트릭
    metrics: Arc<Metrics>,
}

struct ResponseAggregation {
    // 요청 정보
    block_hash: [u8; 32],
    height: u64,
    round: u64,

    // 응답 목록
    responses: Vec<(PublicKey, VoteResponse)>,

    // 투표 카운트
    approve_count: usize,
    reject_count: usize,

    // 타임스탬프
    started_at: Instant,

    // Quorum 달성 여부
    quorum_achieved: bool,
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

        // 1. 응답 검증
        if let Err(e) = self.verify_response(&handler, &response) {
            tracing::warn!(
                handler = ?handler,
                error = ?e,
                "Invalid response"
            );
            return;
        }

        // 2. 집계 데이터 가져오기 또는 생성
        let agg = self.aggregated
            .entry(commitment)
            .or_insert_with(|| ResponseAggregation {
                block_hash: response.block_hash,
                height: extract_height(&response),
                round: extract_round(&response),
                responses: Vec::new(),
                approve_count: 0,
                reject_count: 0,
                started_at: Instant::now(),
                quorum_achieved: false,
            });

        // 이미 quorum 달성했으면 무시
        if agg.quorum_achieved {
            return;
        }

        // 3. 응답 추가
        agg.responses.push((handler, response.clone()));

        if response.approve {
            agg.approve_count += 1;
        } else {
            agg.reject_count += 1;
        }

        // 4. Quorum 확인
        if agg.approve_count >= self.config.quorum_size {
            tracing::info!(
                block = ?response.block_hash,
                height = agg.height,
                votes = agg.approve_count,
                "Quorum achieved"
            );

            agg.quorum_achieved = true;

            // 5. Certificate 생성 및 전달
            let certificate = self.create_certificate(agg).await;
            self.consensus_tx.send(certificate).await.ok();

            // 6. 메트릭 업데이트
            self.metrics.quorums_achieved.inc();
            self.metrics
                .quorum_time
                .observe(agg.started_at.elapsed().as_secs_f64());

            // 7. 정리
            self.cleanup_aggregation(commitment);
        } else {
            tracing::debug!(
                votes = responses,
                quorum = self.config.quorum_size,
                "Collecting votes"
            );
        }
    }
}

impl VoteMonitor {
    fn verify_response(
        &self,
        handler: &PublicKey,
        response: &VoteResponse,
    ) -> Result<(), Error> {
        // 1. Handler가 validator인지 확인
        if !self.validator_set.contains(handler) {
            return Err(Error::UnknownValidator);
        }

        // 2. 서명 검증
        if !handler.verify(&response.commit(), &response.signature) {
            return Err(Error::InvalidSignature);
        }

        Ok(())
    }

    async fn create_certificate(
        &self,
        agg: &ResponseAggregation,
    ) -> Certificate {
        Certificate {
            block_hash: agg.block_hash,
            height: agg.height,
            round: agg.round,
            signatures: agg.responses
                .iter()
                .map(|(pk, r)| (*pk, r.signature.clone()))
                .collect(),
            timestamp: SystemTime::now(),
        }
    }

    fn cleanup_aggregation(&mut self, commitment: [u8; 32]) {
        self.aggregated.remove(&commitment);
    }
}
```

### 3.2 집계 전략 패턴

```rust
// 전략 1: 단순 카운팅
struct SimpleCountMonitor {
    quorum: usize,
    counts: HashMap<Digest, usize>,
}

impl Monitor for SimpleCountMonitor {
    async fn collected(&mut self, _handler: PublicKey, response: Response, responses: usize) {
        if responses >= self.quorum {
            self.handle_quorum(response).await;
        }
    }
}

// 전략 2: 내용 일치 검증
struct ConsensusMonitor {
    quorum: usize,
    votes: HashMap<BlockHash, Vec<(PublicKey, Response)>>,
}

impl Monitor for ConsensusMonitor {
    async fn collected(&mut self, handler: PublicKey, response: Response, _responses: usize) {
        // 같은 블록에 투표한 노드들 그룹화
        self.votes
            .entry(response.block_hash)
            .or_insert_with(Vec::new)
            .push((handler, response.clone()));

        // 어떤 블록이 quorum 달성했는지 확인
        for (block_hash, voters) in &self.votes {
            if voters.len() >= self.quorum {
                self.handle_consensus(*block_hash, voters).await;
                break;
            }
        }
    }
}

// 전략 3: 가중치 기반 (PoS)
struct WeightedMonitor {
    total_stake: u64,
    threshold: u64, // 2/3 * total_stake
    stake_votes: HashMap<BlockHash, Vec<(PublicKey, u64)>>,
}

impl Monitor for WeightedMonitor {
    async fn collected(&mut self, handler: PublicKey, response: Response, _responses: usize) {
        let stake = self.get_stake(&handler);

        self.stake_votes
            .entry(response.block_hash)
            .or_insert_with(Vec::new)
            .push((handler, stake));

        // Stake 기반 quorum 확인
        for (block_hash, stakes) in &self.stake_votes {
            let total: u64 = stakes.iter().map(|(_, s)| s).sum();

            if total >= self.threshold {
                self.handle_stake_quorum(*block_hash, stakes).await;
                break;
            }
        }
    }
}
```

## 4. Quorum 설정

### 4.1 네트워크 크기별 권장 설정

```rust
fn recommended_config(network_size: NetworkSize) -> CollectorConfig {
    match network_size {
        NetworkSize::Small => {
            // 4-7 validators
            CollectorConfig::new(7)
                .with_timeouts(
                    Duration::from_millis(50),  // Fast path
                    Duration::from_millis(500), // Request timeout
                )
        }

        NetworkSize::Medium => {
            // 10-50 validators
            CollectorConfig::new(25)
                .with_timeouts(
                    Duration::from_millis(100),
                    Duration::from_secs(1),
                )
        }

        NetworkSize::Large => {
            // 50-200 validators
            CollectorConfig::new(100)
                .with_timeouts(
                    Duration::from_millis(200),
                    Duration::from_secs(2),
                )
        }

        NetworkSize::VeryLarge => {
            // 200+ validators
            CollectorConfig::new(200)
                .with_timeouts(
                    Duration::from_millis(500),
                    Duration::from_secs(5),
                )
        }
    }
}
```

### 4.2 동적 Quorum 조정

```rust
struct DynamicQuorum {
    base_quorum: usize,
    current_quorum: usize,
    recent_response_times: VecDeque<Duration>,
}

impl DynamicQuorum {
    fn adjust(&mut self) {
        let avg_time = self.average_response_time();

        // 빠른 응답: quorum 유지 또는 증가
        if avg_time < Duration::from_millis(100) {
            self.current_quorum = self.base_quorum;
        }
        // 느린 응답: quorum 감소 (최소값 유지)
        else if avg_time > Duration::from_secs(1) {
            self.current_quorum = self.base_quorum.max(
                (self.base_quorum * 90) / 100
            );
        }
    }

    fn average_response_time(&self) -> Duration {
        let sum: Duration = self.recent_response_times.iter().sum();
        sum / self.recent_response_times.len() as u32
    }
}
```

## 5. 에러 처리 패턴

### 5.1 재시도 전략

```rust
struct RetryConfig {
    max_attempts: usize,
    base_delay: Duration,
    max_delay: Duration,
    backoff_multiplier: f64,
}

impl RetryConfig {
    fn exponential_backoff() -> Self {
        Self {
            max_attempts: 3,
            base_delay: Duration::from_millis(100),
            max_delay: Duration::from_secs(5),
            backoff_multiplier: 2.0,
        }
    }
}

async fn send_with_retry<O: Originator>(
    originator: &mut O,
    request: O::Request,
    recipients: Vec<O::PublicKey>,
    config: &RetryConfig,
) -> Result<Vec<O::PublicKey>, Error> {
    let mut attempt = 0;
    let mut delay = config.base_delay;

    loop {
        match originator.send(request.clone(), recipients.iter().cloned()).await {
            Ok(sent) => return Ok(sent),
            Err(e) => {
                attempt += 1;

                if attempt >= config.max_attempts {
                    return Err(e);
                }

                tracing::warn!(
                    attempt,
                    delay = ?delay,
                    "Request failed, retrying"
                );

                sleep(delay).await;

                // Exponential backoff
                delay = (delay.as_secs_f64() * config.backoff_multiplier)
                    .min(config.max_delay.as_secs_f64());
                delay = Duration::from_secs_f64(delay);
            }
        }
    }
}
```

### 5.2 Fallback 메커니즘

```rust
struct FallbackOriginator {
    primary: PrimaryNetwork,
    fallback: FallbackNetwork,
    failure_threshold: usize,
    consecutive_failures: usize,
}

impl Originator for FallbackOriginator {
    async fn send(
        &mut self,
        request: Self::Request,
        recipients: impl Iterator<Item = PublicKey>,
    ) -> Result<Vec<PublicKey>, Error> {
        let recipients: Vec<_> = recipients.collect();

        // Primary 시도
        match self.primary.send(request.clone(), recipients.iter().cloned()).await {
            Ok(sent) => {
                self.consecutive_failures = 0;
                Ok(sent)
            }
            Err(_) => {
                self.consecutive_failures += 1;

                // Threshold 초과 시 fallback 사용
                if self.consecutive_failures >= self.failure_threshold {
                    tracing::warn!("Switching to fallback network");
                    self.fallback.send(request, recipients.into_iter()).await
                } else {
                    Err(Error::SendFailed)
                }
            }
        }
    }
}
```

### 5.3 부분 실패 처리

```rust
async fn send_to_subsets(
    originator: &mut impl Originator,
    request: Request,
    all_recipients: Vec<PublicKey>,
    quorum_size: usize,
) -> Result<(), Error> {
    // 1. Quorum 크기만큼 먼저 전송
    let primary_set = &all_recipients[..quorum_size];

    match originator.send(request.clone(), primary_set.iter().cloned()).await {
        Ok(_) => return Ok(()),
        Err(_) => {
            tracing::warn!("Primary set failed, trying backup");
        }
    }

    // 2. 실패 시 추가 노드에게 전송
    let backup_set = &all_recipients[quorum_size..];

    originator.send(request, backup_set.iter().cloned()).await?;

    Ok(())
}
```

## 6. 성능 최적화

### 6.1 배치 처리

```rust
struct BatchedOriginator {
    inner: P2POriginator,
    batch_size: usize,
    pending: Vec<(Request, Vec<PublicKey>)>,
}

impl BatchedOriginator {
    async fn flush(&mut self) -> Result<(), Error> {
        if self.pending.is_empty() {
            return Ok(());
        }

        // 여러 요청을 하나의 메시지로
        let batch = RequestBatch {
            requests: self.pending.iter().map(|(r, _)| r.clone()).collect(),
        };

        // 모든 recipients 합치기
        let all_recipients: HashSet<_> = self.pending
            .iter()
            .flat_map(|(_, recipients)| recipients.iter().cloned())
            .collect();

        // 단일 전송
        self.inner.send(batch, all_recipients.into_iter()).await?;

        self.pending.clear();
        Ok(())
    }

    async fn send_or_batch(
        &mut self,
        request: Request,
        recipients: Vec<PublicKey>,
    ) -> Result<(), Error> {
        self.pending.push((request, recipients));

        if self.pending.len() >= self.batch_size {
            self.flush().await?;
        }

        Ok(())
    }
}
```

### 6.2 조기 중단 최적화

```rust
impl Monitor for EarlyStopMonitor {
    async fn collected(
        &mut self,
        handler: PublicKey,
        response: Response,
        responses: usize,
    ) {
        let commitment = response.commit();

        // Quorum 달성 즉시 중단
        if responses == self.quorum_size {
            // 1. Certificate 생성
            let cert = self.create_certificate_fast(&commitment).await;

            // 2. Originator에게 취소 신호
            self.originator.cancel(commitment);

            // 3. 상위 계층에 전달
            self.notify_consensus(cert).await;

            // 4. 추가 응답 무시 플래그
            self.completed.insert(commitment);
        }

        // 이미 완료된 요청은 무시
        if self.completed.contains(&commitment) {
            return;
        }

        // 정상 처리
        self.aggregate_response(handler, response, responses).await;
    }
}
```

### 6.3 병렬 요청

```rust
async fn collect_multiple_quorums(
    originator: &mut impl Originator,
    monitor: &mut impl Monitor,
    requests: Vec<Request>,
    recipients: Vec<PublicKey>,
) -> Result<Vec<Certificate>, Error> {
    // 모든 요청을 병렬로 전송
    let send_futures = requests.iter().map(|req| {
        originator.send(req.clone(), recipients.iter().cloned())
    });

    let results = join_all(send_futures).await;

    // 에러 처리
    for result in results {
        result?;
    }

    // Monitor가 병렬로 응답 수집
    // (백그라운드에서 자동 처리됨)

    Ok(vec![]) // Certificates는 비동기로 도착
}
```

## 7. 모니터링 및 디버깅

### 7.1 메트릭 수집

```rust
use prometheus::{Counter, Histogram, IntGauge};

struct CollectorMetrics {
    // Originator 메트릭
    requests_sent: Counter,
    send_failures: Counter,
    send_latency: Histogram,

    // Handler 메트릭
    requests_received: Counter,
    requests_processed: Counter,
    requests_rejected: Counter,
    processing_time: Histogram,

    // Monitor 메트릭
    responses_collected: Counter,
    quorums_achieved: Counter,
    quorum_time: Histogram,
    partial_responses: IntGauge,

    // 에러 메트릭
    timeouts: Counter,
    invalid_signatures: Counter,
    network_errors: Counter,
}

impl CollectorMetrics {
    fn new() -> Self {
        Self {
            requests_sent: Counter::new(
                "collector_requests_sent",
                "Total requests sent"
            ).unwrap(),

            quorum_time: Histogram::new(
                "collector_quorum_time_seconds",
                "Time to achieve quorum"
            ).unwrap(),

            // ... 나머지 메트릭
        }
    }

    fn register(&self, registry: &Registry) -> Result<(), Error> {
        registry.register(Box::new(self.requests_sent.clone()))?;
        registry.register(Box::new(self.quorum_time.clone()))?;
        // ... 나머지 등록
        Ok(())
    }
}
```

### 7.2 상세 로깅

```rust
use tracing::{info, warn, error, debug, trace};

impl Monitor for LoggedMonitor {
    async fn collected(
        &mut self,
        handler: PublicKey,
        response: Response,
        responses: usize,
    ) {
        let commitment = response.commit();

        // Trace: 매우 상세한 정보
        trace!(
            commitment = ?commitment,
            handler = ?handler,
            response_count = responses,
            "Response collected"
        );

        // Debug: 디버깅 정보
        debug!(
            commitment = ?commitment,
            responses,
            quorum = self.quorum_size,
            progress = format!("{}/{}", responses, self.quorum_size),
            "Collecting responses"
        );

        // Info: 중요 이벤트
        if responses == self.quorum_size {
            info!(
                commitment = ?commitment,
                responses,
                elapsed = ?self.start_time.elapsed(),
                "Quorum achieved"
            );
        }

        // Warn: 경고
        if responses > self.quorum_size * 2 {
            warn!(
                commitment = ?commitment,
                responses,
                "Excessive responses received"
            );
        }

        // Error: 에러
        if let Err(e) = self.process_response(&handler, &response).await {
            error!(
                commitment = ?commitment,
                handler = ?handler,
                error = ?e,
                "Failed to process response"
            );
        }

        self.inner.collected(handler, response, responses).await;
    }
}
```

### 7.3 디버그 유틸리티

```rust
struct CollectorDebugger {
    request_history: Vec<RequestEvent>,
    response_history: Vec<ResponseEvent>,
}

#[derive(Debug)]
struct RequestEvent {
    commitment: Digest,
    timestamp: Instant,
    recipients: Vec<PublicKey>,
    result: Result<(), Error>,
}

#[derive(Debug)]
struct ResponseEvent {
    commitment: Digest,
    timestamp: Instant,
    handler: PublicKey,
    response_count: usize,
    quorum_achieved: bool,
}

impl CollectorDebugger {
    fn analyze_timeout(&self, commitment: Digest) {
        let request = self.request_history
            .iter()
            .find(|r| r.commitment == commitment);

        let responses: Vec<_> = self.response_history
            .iter()
            .filter(|r| r.commitment == commitment)
            .collect();

        println!("=== Timeout Analysis ===");
        println!("Request: {:?}", request);
        println!("Responses received: {}", responses.len());

        for (i, resp) in responses.iter().enumerate() {
            println!(
                "  {}. Handler {:?} at +{}ms",
                i + 1,
                resp.handler,
                (resp.timestamp - request.unwrap().timestamp).as_millis()
            );
        }

        if let Some(req) = request {
            let missing: Vec<_> = req.recipients
                .iter()
                .filter(|pk| !responses.iter().any(|r| &r.handler == *pk))
                .collect();

            println!("Missing responses from: {:?}", missing);
        }
    }

    fn print_statistics(&self) {
        println!("=== Collector Statistics ===");
        println!("Total requests: {}", self.request_history.len());
        println!("Total responses: {}", self.response_history.len());

        let quorums: usize = self.response_history
            .iter()
            .filter(|r| r.quorum_achieved)
            .count();

        println!("Quorums achieved: {}", quorums);

        let avg_time = self.calculate_average_quorum_time();
        println!("Average quorum time: {:?}", avg_time);
    }
}
```

## 8. 프로덕션 체크리스트

### 8.1 배포 전 확인 사항

```rust
// 1. 설정 검증
fn validate_config(config: &CollectorConfig) -> Result<(), ConfigError> {
    // Byzantine tolerance 확인
    if config.validator_count < 4 {
        return Err(ConfigError::InsufficientValidators);
    }

    let f = (config.validator_count - 1) / 3;
    if config.quorum_size != 2 * f + 1 {
        return Err(ConfigError::InvalidQuorumSize);
    }

    // Timeout 검증
    if config.request_timeout < config.fast_timeout {
        return Err(ConfigError::InvalidTimeouts);
    }

    Ok(())
}

// 2. 네트워크 연결 테스트
async fn test_connectivity(network: &P2PNetwork, peers: &[PublicKey]) -> Result<(), Error> {
    for peer in peers {
        match timeout(Duration::from_secs(5), network.ping(*peer)).await {
            Ok(Ok(_)) => continue,
            _ => return Err(Error::PeerUnreachable(*peer)),
        }
    }

    Ok(())
}

// 3. 암호화 검증
fn verify_crypto_setup(signer: &Signer, validators: &[PublicKey]) -> Result<(), Error> {
    let test_message = b"test";
    let signature = signer.sign(test_message);

    for validator in validators {
        if !validator.verify(test_message, &signature) {
            return Err(Error::SignatureVerificationFailed);
        }
    }

    Ok(())
}
```

### 8.2 운영 모니터링

```rust
async fn monitor_collector_health(metrics: Arc<CollectorMetrics>) {
    loop {
        sleep(Duration::from_secs(60)).await;

        // 1. Quorum 달성률
        let success_rate = calculate_success_rate(&metrics);
        if success_rate < 0.95 {
            alert("Low quorum success rate: {}", success_rate);
        }

        // 2. 평균 응답 시간
        let avg_time = metrics.quorum_time.get_sample_sum()
            / metrics.quorum_time.get_sample_count() as f64;
        if avg_time > 2.0 {
            alert("High average quorum time: {}s", avg_time);
        }

        // 3. 에러율
        let error_rate = metrics.send_failures.get() as f64
            / metrics.requests_sent.get() as f64;
        if error_rate > 0.05 {
            alert("High error rate: {}", error_rate);
        }

        // 4. 부분 응답 감지
        let partial = metrics.partial_responses.get();
        if partial > 10 {
            alert("High number of partial responses: {}", partial);
        }
    }
}

fn alert(format: &str, args: impl std::fmt::Display) {
    eprintln!("🚨 ALERT: {}", format!("{}", args));
    // 실제로는 PagerDuty, Slack 등으로 전송
}
```

## 9. 일반적인 함정과 해결책

### 9.1 중복 응답 처리

```rust
// ❌ 잘못된 방법: 중복 카운트
impl Monitor for BadMonitor {
    async fn collected(&mut self, handler: PublicKey, response: Response, responses: usize) {
        // responses 파라미터는 이미 중복 제거됨
        // 하지만 응답을 다시 저장하면 중복될 수 있음
        self.all_responses.push((handler, response));

        if self.all_responses.len() >= self.quorum {  // ❌ 중복 카운트 가능
            // ...
        }
    }
}

// ✅ 올바른 방법: 파라미터 사용
impl Monitor for GoodMonitor {
    async fn collected(&mut self, handler: PublicKey, response: Response, responses: usize) {
        // responses 파라미터 신뢰
        if responses >= self.quorum {  // ✅ 올바름
            // ...
        }

        // 저장 시 중복 체크
        if !self.seen_handlers.contains(&handler) {
            self.seen_handlers.insert(handler);
            self.responses.push((handler, response));
        }
    }
}
```

### 9.2 메모리 누수 방지

```rust
// ❌ 잘못된 방법: 정리하지 않음
impl Monitor for LeakyMonitor {
    async fn collected(&mut self, handler: PublicKey, response: Response, responses: usize) {
        // 계속 누적
        self.all_responses.push((handler, response));

        if responses >= self.quorum {
            self.process_quorum().await;
            // ❌ 정리하지 않음
        }
    }
}

// ✅ 올바른 방법: 적극적인 정리
impl Monitor for CleanMonitor {
    async fn collected(&mut self, handler: PublicKey, response: Response, responses: usize) {
        let commitment = response.commit();

        // 집계
        self.aggregated
            .entry(commitment)
            .or_insert_with(Vec::new)
            .push((handler, response));

        if responses >= self.quorum {
            self.process_quorum(commitment).await;

            // ✅ 즉시 정리
            self.aggregated.remove(&commitment);
        }

        // 주기적 정리 (timeout된 요청)
        self.cleanup_old_requests();
    }

    fn cleanup_old_requests(&mut self) {
        let now = Instant::now();
        self.aggregated.retain(|_, agg| {
            now.duration_since(agg.started_at) < Duration::from_secs(10)
        });
    }
}
```

### 9.3 Deadlock 방지

```rust
// ❌ 잘못된 방법: 블로킹 호출
impl Handler for BlockingHandler {
    async fn process(
        &mut self,
        originator: PublicKey,
        request: Request,
        sender: oneshot::Sender<Response>,
    ) {
        // ❌ Blocking I/O
        let data = std::fs::read("data.txt").unwrap();

        // ❌ 동기 lock
        let guard = self.mutex.lock().unwrap();

        // ...
    }
}

// ✅ 올바른 방법: 비동기 패턴
impl Handler for AsyncHandler {
    async fn process(
        &mut self,
        originator: PublicKey,
        request: Request,
        sender: oneshot::Sender<Response>,
    ) {
        // ✅ 비동기 I/O
        let data = tokio::fs::read("data.txt").await.unwrap();

        // ✅ 비동기 lock
        let guard = self.async_mutex.lock().await;

        // ✅ Timeout으로 보호
        match timeout(Duration::from_millis(100), self.heavy_work()).await {
            Ok(result) => { /* ... */ }
            Err(_) => { /* timeout */ }
        }
    }
}
```

## 다음 단계

- **[코드 분석](./code-analysis.md)**: 내부 구현 상세 이해
- **[이론 배경](./theory.md)**: Quorum 수학적 기반
- **[Resolver 가이드](../resolver/practical-guide.md)**: 다음 primitive 통합
- **[Consensus 통합](../consensus/practical-guide.md)**: 전체 합의 시스템 구축

## 참고 자료

- [Commonware Collector 문서](https://docs.rs/commonware-collector)
- [Commonware 예제](https://github.com/commonwarexyz/monorepo/tree/main/examples)
- [BFT Consensus 실전](https://www.cube.exchange/what-is/bft-consensus)
- [Byzantine Fault Tolerance 개요](https://arxiv.org/html/2204.03181v3)
