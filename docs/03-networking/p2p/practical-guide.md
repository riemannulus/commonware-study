# P2P Primitive 실용 가이드 (Practical Guide)

이 문서는 Commonware P2P primitive를 실제 프로젝트에서 사용하는 방법을 안내합니다.

## 목차 (Table of Contents)

1. [시작하기](#시작하기)
2. [Discovery Mode 설정](#discovery-mode-설정)
3. [Lookup Mode 설정](#lookup-mode-설정)
4. [메시지 송수신](#메시지-송수신)
5. [피어 관리](#피어-관리)
6. [테스트 전략](#테스트-전략)
7. [성능 최적화](#성능-최적화)
8. [일반적인 문제와 해결책](#일반적인-문제와-해결책)

---

## 시작하기

### 의존성 추가

```toml
[dependencies]
commonware-p2p = "0.0.65"
commonware-runtime = "0.0.65"
commonware-cryptography = "0.0.65"
commonware-stream = "0.0.65"
```

### 기본 설정

```rust
use commonware_p2p::{Sender, Receiver, Manager, Blocker};
use commonware_runtime::Runner;
use commonware_cryptography::{Ed25519, Scheme};

#[tokio::main]
async fn main() -> Result<()> {
    // 1. Runtime 생성
    let runtime = commonware_runtime::tokio::TokioRuntime::new();

    // 2. 암호화 키 생성
    let (private_key, public_key) = Ed25519::generate();

    // 3. 네트워크 선택 (Discovery 또는 Lookup)
    // ... (다음 섹션 참조)

    Ok(())
}
```

---

## Discovery Mode 설정

### 언제 사용하는가?

- ✅ Public 블록체인 네트워크
- ✅ 피어 주소를 미리 알 수 없는 경우
- ✅ 동적인 피어 참여/이탈
- ✅ 대규모 네트워크

### 기본 설정

```rust
use commonware_p2p::authenticated::discovery::{Config, Network};
use std::net::SocketAddr;

async fn setup_discovery_network(
    runtime: impl Runner,
    private_key: Ed25519PrivateKey,
) -> Result<(
    impl Sender,
    impl Receiver,
    impl Manager,
    impl Blocker,
)> {
    // Bootstrap 노드 설정
    let bootstrappers = vec![
        "bootstrap1.example.com:8080".parse()?,
        "bootstrap2.example.com:8080".parse()?,
        "bootstrap3.example.com:8080".parse()?,
    ];

    // 설정 생성
    let config = Config {
        // 바인드할 로컬 주소
        listen_addr: "0.0.0.0:8080".parse()?,

        // Bootstrap 노드 목록
        bootstrappers,

        // 최대 연결 피어 수
        max_peers: 100,

        // 피어 발견 주기
        discovery_interval: Duration::from_secs(30),

        // 연결 타임아웃
        connection_timeout: Duration::from_secs(10),

        // 핸드셰이크 타임아웃
        handshake_timeout: Duration::from_secs(5),

        // Rate limiting
        max_message_size: 10 * 1024 * 1024, // 10 MB
        send_rate_limit: 1000, // messages per second

        // 재연결 설정
        reconnect_delay: Duration::from_secs(5),
        max_reconnect_attempts: 5,

        ..Default::default()
    };

    // 네트워크 생성
    let network = Network::new(
        runtime,
        private_key,
        config,
    ).await?;

    // Trait 인터페이스 추출
    let sender = network.sender();
    let receiver = network.receiver();
    let manager = network.manager();
    let blocker = network.blocker();

    Ok((sender, receiver, manager, blocker))
}
```

### Bootstrap 노드 역할 설정

```rust
async fn run_bootstrap_node(
    runtime: impl Runner,
    private_key: Ed25519PrivateKey,
) -> Result<()> {
    let config = Config {
        listen_addr: "0.0.0.0:8080".parse()?,

        // Bootstrap 노드는 자신을 bootstrap으로 지정하지 않음
        bootstrappers: vec![],

        // 더 많은 연결 수용
        max_peers: 500,

        // 더 빈번한 피어 정보 교환
        discovery_interval: Duration::from_secs(10),

        // Bootstrap 노드는 적극적으로 광고
        advertise_interval: Duration::from_secs(5),

        ..Default::default()
    };

    let network = Network::new(runtime, private_key, config).await?;

    // Bootstrap 노드는 계속 실행
    loop {
        sleep(Duration::from_secs(60)).await;
        let stats = network.stats().await;
        log::info!(
            "Bootstrap node stats: {} connected peers, {} total seen",
            stats.connected_peers,
            stats.total_peers_seen,
        );
    }
}
```

### 고급 Discovery 설정

```rust
let config = Config {
    // ... 기본 설정 ...

    // 피어 선택 전략
    peer_selection_strategy: PeerSelectionStrategy::Diverse {
        // 다양한 IP 대역대 선호
        subnet_diversity: true,
        // 지리적 다양성
        geo_diversity: true,
    },

    // 피어 점수 시스템
    peer_scoring: PeerScoringConfig {
        // 응답 시간에 따른 점수
        latency_weight: 0.3,
        // 메시지 전달 성공률에 따른 점수
        reliability_weight: 0.5,
        // 연결 지속 시간에 따른 점수
        stability_weight: 0.2,

        // 최소 점수 (이하는 연결 해제)
        min_score: 0.3,
    },

    // 고급 Discovery 옵션
    discovery_mode: DiscoveryMode::Aggressive {
        // 초기 연결 시 더 많은 피어 시도
        initial_burst: 20,
        // 목표 연결 수에 도달할 때까지 계속 시도
        target_connections: 50,
    },

    ..Default::default()
};
```

---

## Lookup Mode 설정

### 언제 사용하는가?

- ✅ Private 네트워크
- ✅ 검증자/합의 네트워크
- ✅ 피어 주소를 사전에 알고 있는 경우
- ✅ 낮은 지연시간이 중요한 경우

### 기본 설정

```rust
use commonware_p2p::authenticated::lookup::{Config, Network};
use std::collections::HashMap;

async fn setup_lookup_network(
    runtime: impl Runner,
    private_key: Ed25519PrivateKey,
    known_peers: HashMap<Ed25519PublicKey, SocketAddr>,
) -> Result<(
    impl Sender,
    impl Receiver,
    impl Manager,
    impl Blocker,
)> {
    let config = Config {
        // 바인드할 로컬 주소
        listen_addr: "0.0.0.0:8080".parse()?,

        // 알려진 피어 목록
        peers: known_peers,

        // 연결 타임아웃
        connection_timeout: Duration::from_secs(5),

        // 핸드셰이크 타임아웃
        handshake_timeout: Duration::from_secs(3),

        // Rate limiting
        max_message_size: 10 * 1024 * 1024,
        send_rate_limit: 2000,

        // 재연결 설정
        reconnect_delay: Duration::from_secs(3),
        max_reconnect_attempts: 10,

        ..Default::default()
    };

    let network = Network::new(runtime, private_key, config).await?;

    let sender = network.sender();
    let receiver = network.receiver();
    let manager = network.manager();
    let blocker = network.blocker();

    Ok((sender, receiver, manager, blocker))
}
```

### 검증자 네트워크 예제

```rust
async fn setup_validator_network(
    runtime: impl Runner,
    private_key: Ed25519PrivateKey,
    validator_set: Vec<ValidatorInfo>,
) -> Result<Network> {
    // 검증자 목록을 피어 매핑으로 변환
    let mut peers = HashMap::new();
    for validator in validator_set {
        peers.insert(validator.public_key, validator.address);
    }

    let config = Config {
        listen_addr: "0.0.0.0:8080".parse()?,
        peers,

        // 검증자 네트워크는 낮은 지연시간 중요
        connection_timeout: Duration::from_secs(3),
        handshake_timeout: Duration::from_secs(2),

        // 높은 처리량 필요
        send_rate_limit: 5000,
        max_message_size: 50 * 1024 * 1024, // 50 MB

        // 빠른 재연결
        reconnect_delay: Duration::from_secs(1),
        max_reconnect_attempts: 20,

        // 우선순위 메시지 지원
        priority_queue_size: 1000,

        ..Default::default()
    };

    Network::new(runtime, private_key, config).await
}
```

### 동적 피어 업데이트

```rust
async fn update_peer_registry(
    manager: &mut impl Manager,
    new_peers: HashMap<Ed25519PublicKey, SocketAddr>,
) -> Result<()> {
    // 피어 집합 ID (여러 집합 관리 가능)
    let peer_set_id = 1;

    // 새로운 피어 목록으로 업데이트
    manager.update(peer_set_id, new_peers).await;

    // 변경 사항 확인
    if let Some(current_peers) = manager.peer_set(peer_set_id).await {
        log::info!("Updated peer set: {} peers", current_peers.len());
    }

    Ok(())
}
```

---

## 메시지 송수신

### 기본 메시지 전송

```rust
use commonware_p2p::Recipients;

async fn send_message(
    sender: &mut impl Sender,
    message: Vec<u8>,
) -> Result<()> {
    // 모든 피어에게 전송
    let failed_peers = sender.send(
        Recipients::All,
        message,
        false, // priority
    ).await?;

    if !failed_peers.is_empty() {
        log::warn!("Failed to send to {} peers", failed_peers.len());
    }

    Ok(())
}
```

### 특정 피어에게 전송

```rust
async fn send_to_specific_peer(
    sender: &mut impl Sender,
    peer_key: Ed25519PublicKey,
    message: Vec<u8>,
) -> Result<()> {
    let failed = sender.send(
        Recipients::One(peer_key),
        message,
        false,
    ).await?;

    if !failed.is_empty() {
        log::error!("Failed to send to peer {:?}", peer_key);
    }

    Ok(())
}
```

### 여러 피어에게 전송 (멀티캐스트)

```rust
async fn send_to_subset(
    sender: &mut impl Sender,
    peer_keys: Vec<Ed25519PublicKey>,
    message: Vec<u8>,
) -> Result<()> {
    let failed = sender.send(
        Recipients::Some(peer_keys.clone()),
        message,
        false,
    ).await?;

    let success_count = peer_keys.len() - failed.len();
    log::info!("Sent to {}/{} peers", success_count, peer_keys.len());

    Ok(())
}
```

### 우선순위 메시지

```rust
async fn send_urgent_message(
    sender: &mut impl Sender,
    message: Vec<u8>,
) -> Result<()> {
    // priority = true로 설정
    let failed = sender.send(
        Recipients::All,
        message,
        true, // 높은 우선순위
    ).await?;

    Ok(())
}
```

### Rate Limiting 처리

```rust
use commonware_p2p::LimitedSender;

async fn send_with_rate_limiting(
    sender: &mut impl LimitedSender,
    message: Vec<u8>,
) -> Result<()> {
    loop {
        match sender.check(Recipients::All).await {
            Ok(checked_sender) => {
                // Rate limit 통과
                let failed = checked_sender.send(message, false).await?;
                return Ok(());
            }
            Err(retry_at) => {
                // Rate limit 도달 - 대기
                let now = SystemTime::now();
                let delay = retry_at.duration_since(now)?;

                log::debug!("Rate limited, waiting {:?}", delay);
                sleep(delay).await;
            }
        }
    }
}
```

### 메시지 수신

```rust
async fn receive_messages(
    mut receiver: impl Receiver,
) -> Result<()> {
    loop {
        match receiver.recv().await {
            Ok((sender_key, data)) => {
                log::info!(
                    "Received {} bytes from {:?}",
                    data.len(),
                    sender_key
                );

                // 메시지 처리
                handle_message(sender_key, data).await?;
            }
            Err(e) => {
                log::error!("Receive error: {}", e);
                // 에러에 따라 재시도 또는 종료
                if is_fatal_error(&e) {
                    return Err(e);
                }
            }
        }
    }
}

async fn handle_message(
    sender: Ed25519PublicKey,
    data: IoBuf,
) -> Result<()> {
    // 메시지 역직렬화
    let message: MyMessage = deserialize(&data)?;

    // 메시지 타입별 처리
    match message {
        MyMessage::Block(block) => handle_block(sender, block).await,
        MyMessage::Transaction(tx) => handle_transaction(sender, tx).await,
        MyMessage::Vote(vote) => handle_vote(sender, vote).await,
    }
}
```

### 비동기 메시지 핸들러

```rust
async fn run_message_loop(
    mut receiver: impl Receiver,
    handler: Arc<dyn MessageHandler>,
) -> Result<()> {
    // 동시 메시지 처리를 위한 채널
    let (tx, mut rx) = mpsc::channel(100);

    // 수신 태스크
    tokio::spawn(async move {
        loop {
            match receiver.recv().await {
                Ok((sender, data)) => {
                    tx.send((sender, data)).await.ok();
                }
                Err(e) => {
                    log::error!("Receiver error: {}", e);
                    break;
                }
            }
        }
    });

    // 처리 태스크 (병렬 처리)
    while let Some((sender, data)) = rx.recv().await {
        let handler = handler.clone();
        tokio::spawn(async move {
            if let Err(e) = handler.handle(sender, data).await {
                log::error!("Handler error: {}", e);
            }
        });
    }

    Ok(())
}
```

---

## 피어 관리

### 피어 상태 모니터링

```rust
async fn monitor_peers(
    mut manager: impl Manager,
) -> Result<()> {
    // 피어 변경 구독
    let mut subscription = manager.subscribe().await;

    while let Some((set_id, added, removed)) = subscription.recv().await {
        log::info!(
            "Peer set {} changed: +{} peers, -{} peers",
            set_id,
            added.len(),
            removed.len()
        );

        // 추가된 피어 처리
        for peer in added {
            log::info!("New peer connected: {:?}", peer);
            on_peer_connected(peer).await;
        }

        // 제거된 피어 처리
        for peer in removed {
            log::info!("Peer disconnected: {:?}", peer);
            on_peer_disconnected(peer).await;
        }
    }

    Ok(())
}
```

### 피어 집합 관리

```rust
struct PeerSetManager {
    manager: Box<dyn Manager>,
    sets: HashMap<u64, HashSet<Ed25519PublicKey>>,
}

impl PeerSetManager {
    async fn create_set(&mut self, set_id: u64, peers: Vec<Ed25519PublicKey>) {
        self.sets.insert(set_id, peers.iter().cloned().collect());
        self.manager.update(set_id, peers).await;
    }

    async fn add_to_set(&mut self, set_id: u64, peer: Ed25519PublicKey) {
        if let Some(set) = self.sets.get_mut(&set_id) {
            set.insert(peer.clone());
            let peers: Vec<_> = set.iter().cloned().collect();
            self.manager.update(set_id, peers).await;
        }
    }

    async fn remove_from_set(&mut self, set_id: u64, peer: &Ed25519PublicKey) {
        if let Some(set) = self.sets.get_mut(&set_id) {
            set.remove(peer);
            let peers: Vec<_> = set.iter().cloned().collect();
            self.manager.update(set_id, peers).await;
        }
    }

    async fn get_set(&self, set_id: u64) -> Option<Vec<Ed25519PublicKey>> {
        self.sets.get(&set_id).map(|set| set.iter().cloned().collect())
    }
}
```

### 피어 차단

```rust
struct MaliciousPeerDetector {
    blocker: Box<dyn Blocker>,
    violations: HashMap<Ed25519PublicKey, usize>,
    threshold: usize,
}

impl MaliciousPeerDetector {
    async fn report_violation(&mut self, peer: Ed25519PublicKey) {
        let count = self.violations.entry(peer.clone()).or_insert(0);
        *count += 1;

        log::warn!("Peer {:?} violation count: {}", peer, count);

        if *count >= self.threshold {
            log::error!("Blocking malicious peer: {:?}", peer);
            self.blocker.block(peer).await;
        }
    }

    fn reset_violations(&mut self, peer: &Ed25519PublicKey) {
        self.violations.remove(peer);
    }
}

// 사용 예제
async fn validate_message(
    detector: &mut MaliciousPeerDetector,
    sender: Ed25519PublicKey,
    message: &Message,
) -> Result<()> {
    if !is_valid_signature(message) {
        detector.report_violation(sender.clone()).await;
        return Err(Error::InvalidSignature);
    }

    if !is_valid_format(message) {
        detector.report_violation(sender.clone()).await;
        return Err(Error::InvalidFormat);
    }

    Ok(())
}
```

### 피어 통계 수집

```rust
struct PeerStats {
    peer: Ed25519PublicKey,
    messages_sent: u64,
    messages_received: u64,
    bytes_sent: u64,
    bytes_received: u64,
    connection_time: Instant,
    last_message_time: Instant,
    average_latency: Duration,
}

struct NetworkMonitor {
    stats: HashMap<Ed25519PublicKey, PeerStats>,
}

impl NetworkMonitor {
    fn record_sent(&mut self, peer: &Ed25519PublicKey, bytes: usize) {
        if let Some(stats) = self.stats.get_mut(peer) {
            stats.messages_sent += 1;
            stats.bytes_sent += bytes as u64;
        }
    }

    fn record_received(
        &mut self,
        peer: &Ed25519PublicKey,
        bytes: usize,
        latency: Duration,
    ) {
        if let Some(stats) = self.stats.get_mut(peer) {
            stats.messages_received += 1;
            stats.bytes_received += bytes as u64;
            stats.last_message_time = Instant::now();

            // EWMA로 평균 지연시간 업데이트
            let alpha = 0.1;
            let new_latency = stats.average_latency.as_secs_f64() * (1.0 - alpha)
                + latency.as_secs_f64() * alpha;
            stats.average_latency = Duration::from_secs_f64(new_latency);
        }
    }

    fn get_stats(&self, peer: &Ed25519PublicKey) -> Option<&PeerStats> {
        self.stats.get(peer)
    }

    fn print_summary(&self) {
        log::info!("=== Network Statistics ===");
        for (peer, stats) in &self.stats {
            log::info!(
                "Peer {:?}: sent={} recv={} latency={:?}",
                peer,
                stats.messages_sent,
                stats.messages_received,
                stats.average_latency,
            );
        }
    }
}
```

---

## 테스트 전략

### Simulated Network 사용

```rust
use commonware_p2p::simulated::{Network, Config, Link};
use commonware_runtime::deterministic::Runtime;

#[tokio::test]
async fn test_message_delivery() {
    // 결정론적 runtime
    let runtime = Runtime::new_with_seed(42);

    // Simulated network 설정
    let config = Config {
        default_link: Link {
            latency: Duration::from_millis(50),
            jitter: Duration::from_millis(10),
            drop_rate: 0.0,
            corruption_rate: 0.0,
            bandwidth: None,
        },
    };

    let network = Network::new(runtime.clock(), config);

    // 피어 생성
    let peer_a = create_peer(&network, "A");
    let peer_b = create_peer(&network, "B");

    // 메시지 전송
    peer_a.send(Recipients::One(peer_b.public_key()), b"hello").await?;

    // 메시지 수신 확인
    let (sender, data) = peer_b.recv().await?;
    assert_eq!(sender, peer_a.public_key());
    assert_eq!(&data[..], b"hello");
}
```

### 네트워크 파티션 테스트

```rust
#[tokio::test]
async fn test_network_partition() {
    let runtime = Runtime::new();
    let network = Network::new(runtime.clock(), Config::default());
    let oracle = network.oracle();

    // 4개 피어 생성
    let peers = create_peers(&network, 4);

    // 파티션 생성: [A, B] | [C, D]
    oracle.partition(
        vec![peers[0].public_key(), peers[1].public_key()],
        vec![peers[2].public_key(), peers[3].public_key()],
    ).await;

    // A → C 메시지 전송 시도
    let result = peers[0].send(
        Recipients::One(peers[2].public_key()),
        b"should fail",
    ).await;

    // 전송 실패 확인
    assert!(result.is_err() || !result.unwrap().is_empty());

    // 파티션 복구
    oracle.heal_partition().await;

    // A → C 메시지 재시도
    let result = peers[0].send(
        Recipients::One(peers[2].public_key()),
        b"should succeed",
    ).await;

    // 전송 성공 확인
    assert!(result.is_ok());
    assert!(result.unwrap().is_empty());
}
```

### 지연시간 테스트

```rust
#[tokio::test]
async fn test_high_latency() {
    let runtime = Runtime::new();
    let network = Network::new(runtime.clock(), Config::default());
    let oracle = network.oracle();

    let peer_a = create_peer(&network, "A");
    let peer_b = create_peer(&network, "B");

    // 높은 지연시간 설정
    oracle.update_link(
        peer_a.public_key(),
        peer_b.public_key(),
        Link {
            latency: Duration::from_secs(5),
            jitter: Duration::from_secs(2),
            ..Default::default()
        },
    ).await;

    let start = Instant::now();

    // 메시지 전송
    peer_a.send(Recipients::One(peer_b.public_key()), b"delayed").await?;

    // 메시지 수신
    let _ = peer_b.recv().await?;

    let elapsed = start.elapsed();

    // 최소 5초 지연 확인
    assert!(elapsed >= Duration::from_secs(5));
}
```

### 대역폭 제약 테스트

```rust
#[tokio::test]
async fn test_bandwidth_limit() {
    let runtime = Runtime::new();
    let network = Network::new(runtime.clock(), Config::default());
    let oracle = network.oracle();

    let peer_a = create_peer(&network, "A");
    let peer_b = create_peer(&network, "B");

    // 대역폭 제한: 1 MB/s
    oracle.update_link(
        peer_a.public_key(),
        peer_b.public_key(),
        Link {
            bandwidth: Some(1_000_000),
            ..Default::default()
        },
    ).await;

    let data_size = 10_000_000; // 10 MB
    let large_message = vec![0u8; data_size];

    let start = Instant::now();

    // 큰 메시지 전송
    peer_a.send(Recipients::One(peer_b.public_key()), large_message).await?;

    // 메시지 수신
    let _ = peer_b.recv().await?;

    let elapsed = start.elapsed();

    // 최소 10초 소요 (10 MB / 1 MB/s)
    assert!(elapsed >= Duration::from_secs(10));
}
```

### 패킷 손실 테스트

```rust
#[tokio::test]
async fn test_packet_loss() {
    let runtime = Runtime::new();
    let network = Network::new(runtime.clock(), Config::default());
    let oracle = network.oracle();

    let peer_a = create_peer(&network, "A");
    let peer_b = create_peer(&network, "B");

    // 50% 패킷 손실
    oracle.update_link(
        peer_a.public_key(),
        peer_b.public_key(),
        Link {
            drop_rate: 0.5,
            ..Default::default()
        },
    ).await;

    let attempts = 100;
    let mut successes = 0;

    for i in 0..attempts {
        let result = peer_a.send(
            Recipients::One(peer_b.public_key()),
            format!("message {}", i).as_bytes(),
        ).await;

        if result.is_ok() && result.unwrap().is_empty() {
            successes += 1;
        }
    }

    // 약 50% 성공 확인 (±10% 허용)
    assert!(successes >= 40 && successes <= 60);
}
```

### 통합 테스트

```rust
#[tokio::test]
async fn test_full_network_scenario() {
    let runtime = Runtime::new();
    let network = Network::new(runtime.clock(), Config::default());

    // 10개 피어 생성
    let peers = create_peers(&network, 10);

    // 메시지 브로드캐스트
    let message = b"hello everyone";
    peers[0].send(Recipients::All, message).await?;

    // 모든 피어가 메시지 수신 확인
    for i in 1..peers.len() {
        let (sender, data) = peers[i].recv().await?;
        assert_eq!(sender, peers[0].public_key());
        assert_eq!(&data[..], message);
    }

    // 통계 확인
    let stats = network.stats().await;
    assert_eq!(stats.messages_sent, 9); // 1 sender → 9 receivers
    assert_eq!(stats.messages_delivered, 9);
}
```

---

## 성능 최적화

### Zero-Copy 버퍼 사용

```rust
use commonware_utils::io::{IoBuf, IoBufMut};

fn prepare_message_zerocopy() -> IoBufMut {
    // 버퍼 풀에서 할당
    let mut buf = IoBufMut::new(8192);

    // 데이터 작성
    buf.put_u32(MAGIC_NUMBER);
    buf.put_slice(&header_bytes);
    buf.put_slice(&payload_bytes);

    buf
}

async fn send_zerocopy(
    sender: &mut impl Sender,
    buf: IoBufMut,
) -> Result<()> {
    // 버퍼를 freeze하여 읽기 전용으로 변환
    let frozen = buf.freeze();

    // 여러 피어에게 전송 (zero-copy)
    sender.send(Recipients::All, frozen, false).await?;

    Ok(())
}
```

### 배치 처리

```rust
async fn batch_send(
    sender: &mut impl Sender,
    messages: Vec<Message>,
) -> Result<()> {
    // 메시지를 배치로 그룹화
    const BATCH_SIZE: usize = 100;

    for batch in messages.chunks(BATCH_SIZE) {
        // 배치를 직렬화
        let serialized = serialize_batch(batch)?;

        // 한 번에 전송
        sender.send(Recipients::All, serialized, false).await?;
    }

    Ok(())
}
```

### 병렬 전송

```rust
async fn parallel_send(
    sender: impl Sender + Clone,
    peer_messages: Vec<(Ed25519PublicKey, Vec<u8>)>,
) -> Result<Vec<Result<()>>> {
    let tasks: Vec<_> = peer_messages
        .into_iter()
        .map(|(peer, message)| {
            let mut sender = sender.clone();
            tokio::spawn(async move {
                sender.send(Recipients::One(peer), message, false).await
            })
        })
        .collect();

    let results = futures::future::join_all(tasks).await;
    Ok(results.into_iter().map(|r| r.unwrap()).collect())
}
```

### 압축

```rust
use flate2::write::GzEncoder;
use flate2::Compression;

fn compress_message(data: &[u8]) -> Result<Vec<u8>> {
    let mut encoder = GzEncoder::new(Vec::new(), Compression::default());
    encoder.write_all(data)?;
    Ok(encoder.finish()?)
}

async fn send_compressed(
    sender: &mut impl Sender,
    data: &[u8],
) -> Result<()> {
    // 큰 메시지만 압축
    let message = if data.len() > 1024 {
        compress_message(data)?
    } else {
        data.to_vec()
    };

    sender.send(Recipients::All, message, false).await?;
    Ok(())
}
```

### 연결 풀링

```rust
struct ConnectionPool {
    connections: HashMap<Ed25519PublicKey, Connection>,
    max_idle_time: Duration,
}

impl ConnectionPool {
    async fn get_connection(
        &mut self,
        peer: &Ed25519PublicKey,
    ) -> Result<&mut Connection> {
        // 기존 연결 재사용
        if let Some(conn) = self.connections.get_mut(peer) {
            if conn.is_alive() {
                return Ok(conn);
            }
        }

        // 새 연결 생성
        let conn = Connection::connect(peer).await?;
        self.connections.insert(peer.clone(), conn);
        Ok(self.connections.get_mut(peer).unwrap())
    }

    async fn cleanup_idle(&mut self) {
        let now = Instant::now();
        self.connections.retain(|_, conn| {
            now.duration_since(conn.last_used()) < self.max_idle_time
        });
    }
}
```

### 메트릭 및 프로파일링

```rust
use prometheus::{Counter, Histogram, Registry};

struct NetworkMetrics {
    messages_sent: Counter,
    messages_received: Counter,
    send_latency: Histogram,
    recv_latency: Histogram,
}

impl NetworkMetrics {
    fn new(registry: &Registry) -> Self {
        Self {
            messages_sent: Counter::new("p2p_messages_sent", "Total sent")
                .unwrap(),
            messages_received: Counter::new("p2p_messages_received", "Total received")
                .unwrap(),
            send_latency: Histogram::new("p2p_send_latency", "Send latency")
                .unwrap(),
            recv_latency: Histogram::new("p2p_recv_latency", "Receive latency")
                .unwrap(),
        }
    }

    fn record_send(&self, latency: Duration) {
        self.messages_sent.inc();
        self.send_latency.observe(latency.as_secs_f64());
    }

    fn record_recv(&self, latency: Duration) {
        self.messages_received.inc();
        self.recv_latency.observe(latency.as_secs_f64());
    }
}
```

---

## 일반적인 문제와 해결책

### 문제 1: 피어 연결 실패

**증상**: 피어에 연결할 수 없음

**원인**:
- 방화벽 차단
- NAT 문제
- 잘못된 주소
- 피어 오프라인

**해결책**:
```rust
async fn diagnose_connection_failure(
    peer: &PeerInfo,
) -> Result<()> {
    // 1. 네트워크 도달성 확인
    if !is_reachable(&peer.address).await {
        log::error!("Peer {} is not reachable", peer.address);
        return Err(Error::Unreachable);
    }

    // 2. DNS 해석 확인
    if let Ingress::Dns { host, port } = &peer.ingress {
        let resolved = resolve_dns(host).await?;
        log::info!("DNS resolved to: {:?}", resolved);
    }

    // 3. 핸드셰이크 시도
    match attempt_handshake(peer).await {
        Ok(_) => log::info!("Handshake successful"),
        Err(e) => log::error!("Handshake failed: {}", e),
    }

    Ok(())
}
```

### 문제 2: 메시지 손실

**증상**: 전송한 메시지가 도착하지 않음

**원인**:
- 네트워크 혼잡
- Rate limiting
- 피어 오버로드

**해결책**:
```rust
async fn reliable_send(
    sender: &mut impl Sender,
    recipient: Ed25519PublicKey,
    message: Vec<u8>,
    max_retries: usize,
) -> Result<()> {
    let mut retries = 0;

    loop {
        let failed = sender.send(
            Recipients::One(recipient.clone()),
            message.clone(),
            false,
        ).await?;

        if failed.is_empty() {
            return Ok(()); // 성공
        }

        retries += 1;
        if retries >= max_retries {
            return Err(Error::MaxRetriesExceeded);
        }

        // Exponential backoff
        let delay = Duration::from_millis(100 * 2u64.pow(retries as u32));
        sleep(delay).await;
    }
}
```

### 문제 3: 메모리 누수

**증상**: 메모리 사용량이 계속 증가

**원인**:
- 버퍼 누적
- 연결 정리 안 됨
- 메시지 큐 증가

**해결책**:
```rust
struct BoundedReceiver {
    receiver: Box<dyn Receiver>,
    buffer: VecDeque<Message>,
    max_buffer_size: usize,
}

impl BoundedReceiver {
    async fn recv(&mut self) -> Result<Message> {
        // 버퍼 크기 제한
        if self.buffer.len() >= self.max_buffer_size {
            // 가장 오래된 메시지 제거
            self.buffer.pop_front();
            log::warn!("Buffer full, dropping oldest message");
        }

        // 새 메시지 수신
        let message = self.receiver.recv().await?;
        Ok(message)
    }
}
```

### 문제 4: Rate Limiting 과다

**증상**: 메시지 전송이 자주 제한됨

**원인**:
- Rate limit 설정이 너무 낮음
- 버스트 트래픽

**해결책**:
```rust
// Rate limit 동적 조정
struct AdaptiveRateLimiter {
    current_rate: u64,
    target_rate: u64,
    limit_count: u64,
}

impl AdaptiveRateLimiter {
    fn adjust(&mut self) {
        if self.limit_count > 10 {
            // 자주 제한되면 레이트 증가
            self.current_rate = (self.current_rate * 120 / 100)
                .min(self.target_rate);
            self.limit_count = 0;
            log::info!("Increased rate limit to {}", self.current_rate);
        }
    }

    fn record_limit(&mut self) {
        self.limit_count += 1;
    }
}
```

### 문제 5: 느린 피어

**증상**: 일부 피어가 응답이 느림

**원인**:
- 네트워크 지연
- 피어 과부하
- 대역폭 제약

**해결책**:
```rust
struct TimeoutManager {
    timeouts: HashMap<Ed25519PublicKey, Duration>,
    default_timeout: Duration,
}

impl TimeoutManager {
    async fn send_with_timeout(
        &mut self,
        sender: &mut impl Sender,
        peer: Ed25519PublicKey,
        message: Vec<u8>,
    ) -> Result<()> {
        let timeout = self.timeouts.get(&peer)
            .copied()
            .unwrap_or(self.default_timeout);

        match tokio::time::timeout(
            timeout,
            sender.send(Recipients::One(peer.clone()), message, false),
        ).await {
            Ok(Ok(_)) => {
                // 성공 - 타임아웃 감소
                self.decrease_timeout(&peer);
                Ok(())
            }
            Ok(Err(e)) => Err(e),
            Err(_) => {
                // 타임아웃 - 타임아웃 증가
                self.increase_timeout(&peer);
                Err(Error::Timeout)
            }
        }
    }

    fn increase_timeout(&mut self, peer: &Ed25519PublicKey) {
        let timeout = self.timeouts.entry(peer.clone())
            .or_insert(self.default_timeout);
        *timeout = (*timeout * 2).min(Duration::from_secs(60));
    }

    fn decrease_timeout(&mut self, peer: &Ed25519PublicKey) {
        if let Some(timeout) = self.timeouts.get_mut(peer) {
            *timeout = (*timeout * 9 / 10).max(self.default_timeout);
        }
    }
}
```

---

## 모범 사례 체크리스트

### 설계 단계
- [ ] 네트워크 모드 선택 (Discovery vs Lookup)
- [ ] 피어 수 추정 및 설정
- [ ] Rate limiting 요구사항 분석
- [ ] 메시지 크기 및 빈도 계획
- [ ] 보안 요구사항 정의

### 구현 단계
- [ ] 에러 처리 구현
- [ ] 재시도 로직 추가
- [ ] 타임아웃 설정
- [ ] 로깅 및 모니터링
- [ ] 메트릭 수집

### 테스트 단계
- [ ] 단위 테스트 작성
- [ ] 통합 테스트 작성
- [ ] 네트워크 파티션 테스트
- [ ] 부하 테스트
- [ ] 카오스 엔지니어링

### 배포 단계
- [ ] 프로덕션 설정 검토
- [ ] 모니터링 대시보드 설정
- [ ] 알람 설정
- [ ] 롤백 계획 수립
- [ ] 문서화 완료

---

## 다음 단계

- **[코드 분석](./code-analysis.md)**: 구현 세부사항 이해
- **[이론적 배경](./theory.md)**: P2P 네트워킹 이론 학습
- **[README](./README.md)**: 전체 개요 복습

## 참조

**공식 문서**:
- [Docs.rs: commonware-p2p](https://docs.rs/commonware-p2p)
- [GitHub 저장소](https://github.com/commonwarexyz/monorepo/tree/main/p2p)

**관련 가이드**:
- [Stream Primitive Guide](../stream/practical-guide.md)
- [Broadcast Primitive Guide](../broadcast/practical-guide.md)

**소스 자료**:
- [Commonware 소개](https://commonware.xyz/blogs/introducing-commonware)
- [Crates.io: commonware-p2p](https://crates.io/crates/commonware-p2p)

Sources:
- [GitHub: commonwarexyz/monorepo](https://github.com/commonwarexyz/monorepo)
- [monorepo/p2p at main · commonwarexyz/monorepo](https://github.com/commonwarexyz/monorepo/tree/main/p2p)
- [commonware-p2p - Rust](https://docs.rs/commonware-p2p)
- [Introducing Commonware](https://commonware.xyz/blogs/introducing-commonware)
- [commonware-p2p - crates.io: Rust Package Registry](https://crates.io/crates/commonware-p2p)
