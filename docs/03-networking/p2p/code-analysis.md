# P2P Primitive 코드 분석 (Code Analysis)

이 문서는 Commonware P2P primitive의 구현 상세사항을 분석합니다.

## 목차 (Table of Contents)

1. [핵심 Trait 정의](#핵심-trait-정의)
2. [Authenticated 구현](#authenticated-구현)
3. [Simulated 구현](#simulated-구현)
4. [타입 시스템](#타입-시스템)
5. [내부 아키텍처](#내부-아키텍처)

---

## 핵심 Trait 정의

### 1. UnlimitedSender Trait

무제한으로 메시지를 전송할 수 있는 인터페이스입니다.

```rust
pub trait UnlimitedSender: Clone + Send + Sync + 'static {
    /// 피어를 식별하는 공개키 타입
    type PublicKey: PublicKey;

    /// 에러 타입
    type Error: Debug + StdError + Send + Sync + 'static;

    /// 메시지를 지정된 수신자에게 전송
    fn send(
        &mut self,
        recipients: Recipients<Self::PublicKey>,
        message: impl Into<IoBufMut> + Send,
        priority: bool,
    ) -> impl Future<Output = Result<Vec<Self::PublicKey>, Self::Error>> + Send;
}
```

**핵심 특징**:
- **Rate limiting 없음**: 즉시 전송 시도
- **반환값**: 전송 실패한 피어의 공개키 목록
- **우선순위 지원**: `priority` 플래그로 긴급 메시지 우선 처리
- **Zero-copy**: `Into<IoBufMut>`로 효율적인 버퍼 관리

**사용 사례**:
```rust
// 모든 피어에게 긴급 메시지 전송
let failed_peers = sender.send(
    Recipients::All,
    urgent_message,
    true, // high priority
).await?;

if !failed_peers.is_empty() {
    log::warn!("Failed to send to {} peers", failed_peers.len());
}
```

### 2. LimitedSender Trait

Rate limiting을 지원하는 메시지 전송 인터페이스입니다.

```rust
pub trait LimitedSender: Clone + Send + Sync + 'static {
    type PublicKey: PublicKey;

    /// Rate limit을 확인한 후 반환되는 CheckedSender
    type Checked<'a>: CheckedSender<PublicKey = Self::PublicKey> + Send
    where Self: 'a;

    /// 수신자의 rate limit 상태를 확인
    /// 성공 시 CheckedSender 반환, 실패 시 재시도 가능 시간 반환
    fn check<'a>(
        &'a mut self,
        recipients: Recipients<Self::PublicKey>,
    ) -> impl Future<Output = Result<Self::Checked<'a>, SystemTime>> + Send;
}
```

**작동 원리**:
1. `check()` 호출로 수신자의 rate limit 확인
2. 성공 시 `CheckedSender` 획득
3. `CheckedSender`로 실제 메시지 전송

**사용 패턴**:
```rust
// 2단계 전송 프로세스
match sender.check(Recipients::All).await {
    Ok(checked) => {
        // Rate limit 통과 - 전송 가능
        let failed = checked.send(message, false).await?;
    }
    Err(retry_at) => {
        // Rate limit 도달 - 대기 필요
        let delay = retry_at.duration_since(SystemTime::now())?;
        sleep(delay).await;
    }
}
```

### 3. CheckedSender Trait

Rate limit을 통과한 메시지 전송을 수행합니다.

```rust
pub trait CheckedSender: Send {
    type PublicKey: PublicKey;
    type Error: Debug + StdError + Send + Sync + 'static;

    /// Rate limit 확인이 완료된 메시지 전송
    fn send(
        self,
        message: impl Into<IoBufMut> + Send,
        priority: bool,
    ) -> impl Future<Output = Result<Vec<Self::PublicKey>, Self::Error>> + Send;
}
```

**특징**:
- `self`를 소비 (한 번만 사용 가능)
- 수신자는 이미 `check()`에서 결정됨
- Rate limit 체크 완료 상태 보장

### 4. Sender Trait

`LimitedSender`를 확장한 통합 인터페이스입니다.

```rust
pub trait Sender: LimitedSender {
    /// 내부적으로 rate limiting 처리
    /// 모든 수신자가 제한된 경우 빈 Vec 반환
    fn send(
        &mut self,
        recipients: Recipients<Self::PublicKey>,
        message: impl Into<IoBufMut> + Send,
        priority: bool,
    ) -> impl Future<Output = Result<Vec<Self::PublicKey>, Self::Error>> + Send;
}
```

**장점**:
- Rate limiting을 자동으로 처리
- 단순한 API (check + send 분리 불필요)
- 모든 피어가 제한된 경우 graceful degradation

### 5. Receiver Trait

피어로부터 메시지를 수신하는 인터페이스입니다.

```rust
pub trait Receiver: Debug + Send + 'static {
    type Error: Debug + StdError + Send + Sync;
    type PublicKey: PublicKey;

    /// 메시지 수신 (블로킹)
    fn recv(
        &mut self,
    ) -> impl Future<Output = Result<Message<Self::PublicKey>, Self::Error>> + Send;
}
```

**Message 타입**:
```rust
/// (발신자 공개키, 암호 해독된 데이터)
pub type Message<P> = (P, IoBuf);
```

**사용 패턴**:
```rust
// 메시지 수신 루프
loop {
    match receiver.recv().await {
        Ok((sender_key, data)) => {
            log::info!("Received from {:?}: {} bytes", sender_key, data.len());
            handle_message(sender_key, data).await;
        }
        Err(e) => {
            log::error!("Receive error: {}", e);
            break;
        }
    }
}
```

### 6. Manager Trait

피어 집합을 관리하는 인터페이스입니다.

```rust
pub trait Manager: Debug + Clone + Send + 'static {
    type PublicKey: PublicKey;
    type Peers;

    /// 피어 집합 업데이트
    fn update(
        &mut self,
        id: u64,
        peers: Self::Peers
    ) -> impl Future<Output = ()> + Send;

    /// 특정 ID의 피어 집합 조회
    fn peer_set(
        &mut self,
        id: u64
    ) -> impl Future<Output = Option<Set<Self::PublicKey>>> + Send;

    /// 피어 변경 알림 구독
    fn subscribe(
        &mut self,
    ) -> impl Future<Output = mpsc::UnboundedReceiver<(
        u64,                      // peer set ID
        Set<Self::PublicKey>,     // added peers
        Set<Self::PublicKey>,     // removed peers
    )>> + Send;
}
```

**사용 사례**:
```rust
// 피어 집합 관리
let peer_set_id = 1;

// 1. 새로운 피어 등록
manager.update(peer_set_id, new_peers).await;

// 2. 현재 피어 조회
if let Some(peers) = manager.peer_set(peer_set_id).await {
    println!("Current peers: {:?}", peers);
}

// 3. 변경 알림 구독
let mut subscription = manager.subscribe().await;
while let Some((id, added, removed)) = subscription.recv().await {
    println!("Peer set {} changed: +{}, -{}", id, added.len(), removed.len());
}
```

### 7. Blocker Trait

악의적이거나 문제가 있는 피어를 차단하는 인터페이스입니다.

```rust
pub trait Blocker: Clone + Send + 'static {
    type PublicKey: PublicKey;

    /// 피어 차단
    fn block(
        &mut self,
        peer: Self::PublicKey
    ) -> impl Future<Output = ()> + Send;
}
```

**사용 패턴**:
```rust
// 악의적인 피어 차단
if is_malicious(&peer_key) {
    blocker.block(peer_key.clone()).await;
    log::warn!("Blocked malicious peer: {:?}", peer_key);
}
```

---

## Authenticated 구현

Authenticated 모듈은 프로덕션 환경에서 사용하는 실제 네트워크 구현입니다.

### 아키텍처

```
authenticated/
├── discovery/          # 피어 발견 모드
│   ├── actors/         # 백그라운드 작업
│   ├── channels.rs     # 채널 관리
│   ├── config.rs       # 설정
│   ├── metrics.rs      # 메트릭
│   ├── network.rs      # 네트워크 코어
│   └── types.rs        # 타입 정의
├── lookup/             # 피어 조회 모드
│   ├── actors/         # 백그라운드 작업
│   ├── channels.rs     # 채널 관리
│   ├── config.rs       # 설정
│   ├── metrics.rs      # 메트릭
│   ├── network.rs      # 네트워크 코어
│   └── types.rs        # 타입 정의
├── data.rs             # 공통 데이터 구조
├── mailbox.rs          # 메시지 큐
├── relay.rs            # 릴레이 로직
└── mod.rs              # 모듈 정의
```

### Discovery Mode

**목적**: 피어 주소를 미리 알 수 없는 분산 환경

**핵심 컴포넌트**:

1. **Bootstrappers**
   - 네트워크 진입점
   - 초기 피어 목록 제공
   - Gossip을 통한 피어 전파

2. **Peer Discovery**
   - 주기적인 피어 정보 교환
   - Gossip 프로토콜 사용
   - 자동 연결 관리

3. **Connection Management**
   - 동적 연결 설정
   - 연결 상태 모니터링
   - 재연결 로직

**설정 예제**:
```rust
use commonware_p2p::authenticated::discovery::{Config, Network};

let config = Config {
    bootstrappers: vec![
        "node1.example.com:8080".parse()?,
        "node2.example.com:8080".parse()?,
    ],
    max_peers: 100,
    discovery_interval: Duration::from_secs(30),
    connection_timeout: Duration::from_secs(10),
    ..Default::default()
};

let network = Network::new(runtime, crypto, config).await?;
```

**작동 흐름**:
```
1. Bootstrapper 연결
   ↓
2. 초기 피어 목록 수신
   ↓
3. 피어에 연결 시도
   ↓
4. Gossip으로 새로운 피어 발견
   ↓
5. 주기적으로 피어 업데이트
```

### Lookup Mode

**목적**: 피어 주소를 미리 알고 있는 폐쇄형 네트워크

**핵심 컴포넌트**:

1. **Peer Registry**
   - 공개키 → 주소 매핑
   - 정적 피어 목록
   - 빠른 조회

2. **Direct Connection**
   - 즉시 연결 시도
   - Discovery 오버헤드 없음
   - 낮은 지연시간

3. **Fixed Topology**
   - 사전 정의된 네트워크 구조
   - 예측 가능한 연결
   - 단순한 관리

**설정 예제**:
```rust
use commonware_p2p::authenticated::lookup::{Config, Network};
use std::collections::HashMap;

let mut peer_addresses = HashMap::new();
peer_addresses.insert(peer1_pubkey, "10.0.0.1:8080".parse()?);
peer_addresses.insert(peer2_pubkey, "10.0.0.2:8080".parse()?);
peer_addresses.insert(peer3_pubkey, "10.0.0.3:8080".parse()?);

let config = Config {
    peers: peer_addresses,
    connection_timeout: Duration::from_secs(5),
    ..Default::default()
};

let network = Network::new(runtime, crypto, config).await?;
```

**작동 흐름**:
```
1. Registry에서 피어 주소 조회
   ↓
2. 직접 연결 시도
   ↓
3. 핸드셰이크 및 인증
   ↓
4. 연결 준비 완료
```

### 공통 기능

#### Mailbox

메시지 큐 추상화:

```rust
pub struct Mailbox<T> {
    sender: mpsc::Sender<T>,
}

pub struct UnboundedMailbox<T> {
    sender: mpsc::UnboundedSender<T>,
}
```

**특징**:
- 백프레셔 관리 (Mailbox)
- 무제한 큐 (UnboundedMailbox)
- 타입 안전성

#### Relay

피어 간 메시지 릴레이:

```rust
// 릴레이를 통한 간접 통신
// A → B → C
relay.forward(from_a, to_c, message).await?;
```

**사용 사례**:
- NAT 뒤의 노드 연결
- 직접 연결 불가능한 피어
- 네트워크 파티션 우회

#### Data Structures

공통 데이터 구조:

```rust
// 피어 정보
struct PeerInfo {
    public_key: PublicKey,
    address: Address,
    last_seen: Instant,
    connection_status: ConnectionStatus,
}

// 연결 상태
enum ConnectionStatus {
    Connecting,
    Connected,
    Disconnected,
    Failed(Error),
}
```

#### Metrics

성능 모니터링:

```rust
// Prometheus 메트릭
- p2p_messages_sent_total
- p2p_messages_received_total
- p2p_connections_active
- p2p_bytes_sent_total
- p2p_bytes_received_total
- p2p_connection_errors_total
```

---

## Simulated 구현

테스트 환경을 위한 네트워크 시뮬레이션 구현입니다.

### 아키텍처

```
simulated/
├── bandwidth.rs     # 대역폭 제약 시뮬레이션
├── ingress.rs       # 수신 트래픽 관리
├── metrics.rs       # 메트릭 수집
├── network.rs       # 네트워크 시뮬레이션 코어
├── transmitter.rs   # 송신 제어
└── mod.rs           # 모듈 정의
```

### Network 구조

```rust
pub struct Network<P: PublicKey> {
    // 피어 간 연결 상태
    connections: HashMap<(P, P), Link>,

    // 메시지 큐
    message_queue: PriorityQueue<SimulatedMessage>,

    // 시뮬레이션 시간
    current_time: Instant,

    // 설정
    config: Config,
}
```

### Link 설정

각 피어 연결의 특성을 시뮬레이션:

```rust
pub struct Link {
    /// 기본 지연 시간
    latency: Duration,

    /// 지연 시간 변동 (jitter)
    jitter: Duration,

    /// 패킷 손실률 (0.0 ~ 1.0)
    drop_rate: f64,

    /// 데이터 손상률
    corruption_rate: f64,

    /// 대역폭 제한 (bytes/sec)
    bandwidth: Option<u64>,
}
```

**사용 예제**:
```rust
let unstable_link = Link {
    latency: Duration::from_millis(100),
    jitter: Duration::from_millis(50),
    drop_rate: 0.05,  // 5% 패킷 손실
    corruption_rate: 0.01,  // 1% 데이터 손상
    bandwidth: Some(1_000_000),  // 1 MB/s
};
```

### 대역폭 시뮬레이션

**Progressive Filling 알고리즘**:

```rust
// Max-min fairness 대역폭 할당
pub struct BandwidthScheduler {
    // 각 전송의 남은 데이터
    transfers: Vec<Transfer>,

    // 총 가용 대역폭
    total_bandwidth: u64,
}

impl BandwidthScheduler {
    fn allocate(&mut self) -> Vec<(TransferId, u64)> {
        // 1. 모든 전송에 균등하게 할당
        let fair_share = self.total_bandwidth / self.transfers.len();

        // 2. 완료되는 전송 찾기
        // 3. 남은 대역폭을 재분배
        // 4. 반복
    }
}
```

**특징**:
- **Max-min fairness**: 공정한 대역폭 분배
- **Progressive filling**: 동적 스케줄링
- **Transmission delay**: 실제 전송 시간 시뮬레이션
- **Network latency**: 물리적 지연 별도 모델링

### Oracle 인터페이스

동적 네트워크 조작:

```rust
pub struct Oracle<P: PublicKey> {
    network: Arc<Mutex<Network<P>>>,
}

impl<P: PublicKey> Oracle<P> {
    /// 링크 특성 변경
    pub async fn update_link(&mut self, from: P, to: P, link: Link) {
        // 실시간 링크 품질 조작
    }

    /// 피어 추가
    pub async fn add_peer(&mut self, peer: P) {
        // 동적 피어 추가
    }

    /// 피어 제거
    pub async fn remove_peer(&mut self, peer: P) {
        // 네트워크 파티션 시뮬레이션
    }

    /// 네트워크 파티션 생성
    pub async fn partition(&mut self, group_a: Vec<P>, group_b: Vec<P>) {
        // 두 그룹 간 연결 차단
    }
}
```

### 결정론적 실행

**Deterministic Runtime과 통합**:

```rust
use commonware_runtime::deterministic::Runtime;

let runtime = Runtime::new_with_seed(12345);
let network = simulated::Network::new(runtime.clock());

// 동일한 seed → 동일한 실행 결과
runtime.block_on(async {
    // 재현 가능한 네트워크 시나리오
    test_consensus_under_partition().await;
});
```

**장점**:
- 버그 재현 가능
- 희귀 시나리오 테스트
- CI/CD에서 안정적인 테스트

### Control 인터페이스

피어별 제어:

```rust
pub struct Control<P: PublicKey> {
    peer: P,
    network: Arc<Mutex<Network<P>>>,
}

impl<P: PublicKey> Control<P> {
    /// 송신 대역폭 제한
    pub fn set_egress_bandwidth(&mut self, limit: u64) {
        // 특정 피어의 송신 제한
    }

    /// 수신 대역폭 제한
    pub fn set_ingress_bandwidth(&mut self, limit: u64) {
        // 특정 피어의 수신 제한
    }

    /// 일시적 연결 차단
    pub fn disconnect(&mut self, duration: Duration) {
        // 일시적 오프라인 시뮬레이션
    }
}
```

### 테스트 시나리오 예제

```rust
#[test]
async fn test_network_partition() {
    let runtime = DeterministicRuntime::new();
    let network = simulated::Network::new(runtime.clock());
    let oracle = network.oracle();

    // 초기 네트워크: 4개 피어, 완전 연결
    let peers = vec![peer_a, peer_b, peer_c, peer_d];

    // 파티션 생성: [A, B] | [C, D]
    oracle.partition(
        vec![peer_a, peer_b],
        vec![peer_c, peer_d],
    ).await;

    // 합의 실패 확인
    assert!(consensus.is_stuck().await);

    // 파티션 복구
    oracle.heal_partition().await;

    // 합의 재개 확인
    assert!(consensus.makes_progress().await);
}

#[test]
async fn test_high_latency() {
    let network = simulated::Network::new(clock);
    let oracle = network.oracle();

    // 높은 지연 시간 설정
    oracle.update_link(peer_a, peer_b, Link {
        latency: Duration::from_secs(5),
        jitter: Duration::from_secs(2),
        ..Default::default()
    }).await;

    // 타임아웃 동작 확인
    test_timeout_handling().await;
}

#[test]
async fn test_bandwidth_contention() {
    let network = simulated::Network::new(clock);

    // 제한된 대역폭
    let link = Link {
        bandwidth: Some(1_000_000), // 1 MB/s
        ..Default::default()
    };

    // 동시 전송 시작
    let transfers = vec![
        send_large_message(peer_a, data_10mb),
        send_large_message(peer_b, data_10mb),
        send_large_message(peer_c, data_10mb),
    ];

    // Max-min fairness 확인
    // 각각 ~333 KB/s 받아야 함
    verify_fair_allocation(transfers).await;
}
```

---

## 타입 시스템

### Recipients Enum

메시지 수신자 지정:

```rust
pub enum Recipients<P: PublicKey> {
    /// 모든 연결된 피어
    All,

    /// 특정 피어 목록
    Some(Vec<P>),

    /// 단일 피어
    One(P),
}
```

**최적화**:
- `All`: 브로드캐스트 최적화
- `Some`: 멀티캐스트
- `One`: 유니캐스트 (직접 연결)

### Address Types

#### Ingress Enum

연결 수신 주소:

```rust
pub enum Ingress {
    /// IP 주소 기반
    Socket(SocketAddr),

    /// DNS 이름 기반
    Dns {
        host: Hostname,
        port: u16,
    },
}

impl Ingress {
    /// 포트 번호 반환
    pub fn port(&self) -> u16 {
        match self {
            Ingress::Socket(addr) => addr.port(),
            Ingress::Dns { port, .. } => *port,
        }
    }

    /// IP 주소 반환 (DNS는 None)
    pub fn ip(&self) -> Option<IpAddr> {
        match self {
            Ingress::Socket(addr) => Some(addr.ip()),
            Ingress::Dns { .. } => None,
        }
    }

    /// 주소 유효성 검증
    pub fn is_valid(
        &self,
        allow_private_ips: bool,
        allow_dns: bool,
    ) -> bool {
        match self {
            Ingress::Socket(addr) => {
                if !allow_private_ips && addr.ip().is_private() {
                    return false;
                }
                true
            }
            Ingress::Dns { .. } => allow_dns,
        }
    }

    /// DNS 해석
    pub async fn resolve(
        &self,
        resolver: &Resolver,
    ) -> Result<Vec<SocketAddr>> {
        match self {
            Ingress::Socket(addr) => Ok(vec![*addr]),
            Ingress::Dns { host, port } => {
                let ips = resolver.lookup_ip(host).await?;
                Ok(ips.iter()
                    .map(|ip| SocketAddr::new(ip, *port))
                    .collect())
            }
        }
    }

    /// Private IP 필터링과 함께 해석
    pub async fn resolve_filtered(
        &self,
        resolver: &Resolver,
        allow_private_ips: bool,
    ) -> Result<Vec<SocketAddr>> {
        let addrs = self.resolve(resolver).await?;
        if allow_private_ips {
            Ok(addrs)
        } else {
            Ok(addrs.into_iter()
                .filter(|addr| !addr.ip().is_private())
                .collect())
        }
    }
}
```

#### Address Enum

완전한 피어 주소:

```rust
pub enum Address {
    /// 송수신 동일 주소 (일반적인 경우)
    Symmetric(SocketAddr),

    /// 송수신 다른 주소 (NAT 환경)
    Asymmetric {
        /// 외부에서 연결할 때 사용하는 주소
        ingress: Ingress,

        /// 이 피어가 필터링할 때 사용하는 주소
        egress: SocketAddr,
    },
}

impl Address {
    /// 연결 수신 주소
    pub fn ingress(&self) -> &Ingress {
        match self {
            Address::Symmetric(addr) =>
                &Ingress::Socket(*addr),
            Address::Asymmetric { ingress, .. } =>
                ingress,
        }
    }

    /// 필터링용 IP 주소
    pub fn egress_ip(&self) -> IpAddr {
        match self {
            Address::Symmetric(addr) => addr.ip(),
            Address::Asymmetric { egress, .. } => egress.ip(),
        }
    }

    /// 필터링용 소켓 주소
    pub fn egress(&self) -> SocketAddr {
        match self {
            Address::Symmetric(addr) => *addr,
            Address::Asymmetric { egress, .. } => *egress,
        }
    }
}
```

**사용 사례**:

```rust
// 1. Symmetric: 일반적인 서버
let address = Address::Symmetric("192.168.1.100:8080".parse()?);

// 2. Asymmetric: NAT 뒤의 노드
let address = Address::Asymmetric {
    // 외부에서 public IP로 연결
    ingress: Ingress::Socket("1.2.3.4:8080".parse()?),
    // 내부에서는 private IP로 필터링
    egress: "192.168.1.100:8080".parse()?,
};

// 3. DNS 기반
let address = Address::Asymmetric {
    ingress: Ingress::Dns {
        host: "node.example.com".parse()?,
        port: 8080,
    },
    egress: "10.0.0.1:8080".parse()?,
};
```

### Message Type

수신된 메시지:

```rust
/// (발신자 공개키, 암호 해독된 데이터)
pub type Message<P> = (P, IoBuf);
```

**특징**:
- 인증 보장: 공개키로 발신자 검증
- Zero-copy: `IoBuf`로 효율적인 메모리 사용
- 간단한 인터페이스

### Channel Type

통신 채널 식별자:

```rust
pub type Channel = u64;
```

**사용 사례**:
- 여러 프로토콜 멀티플렉싱
- 우선순위별 채널 분리
- 논리적 연결 분리

---

## 내부 아키텍처

### Connection Lifecycle

```
┌─────────────────┐
│   Disconnected  │ ← 초기 상태
└────────┬────────┘
         │ connect()
         ▼
┌─────────────────┐
│   Connecting    │ ← TCP 연결 시도
└────────┬────────┘
         │ handshake()
         ▼
┌─────────────────┐
│  Authenticating │ ← 암호학적 핸드셰이크
└────────┬────────┘
         │ verify()
         ▼
┌─────────────────┐
│    Connected    │ ← 메시지 송수신 가능
└────────┬────────┘
         │ error / close()
         ▼
┌─────────────────┐
│   Disconnected  │
└─────────────────┘
```

### Message Flow

```
Sender                    Network                  Receiver
  │                          │                         │
  │ send(msg)               │                         │
  ├─────────────────────────>│                         │
  │                          │ 1. Rate limit check    │
  │                          │ 2. Serialize            │
  │                          │ 3. Encrypt              │
  │                          │ 4. Transmit             │
  │                          ├─────────────────────────>│
  │                          │                         │ recv()
  │                          │                         │ ┌──────────┐
  │                          │                         │ │ Decrypt  │
  │                          │                         │ │ Verify   │
  │                          │                         │ │ Parse    │
  │                          │                         │ └──────────┘
  │ Result<failed_peers>    │                         │
  │<─────────────────────────┤                         │
  │                          │                         │ Ok(msg)
  │                          │                         │<──────────
```

### Actor Model

Authenticated 구현은 actor 모델을 사용합니다:

```
┌──────────────────────────────────────────┐
│          Network (Facade)                │
│  - Sender/Receiver/Manager 구현          │
└────────────┬─────────────────────────────┘
             │ 명령 전달
             ▼
┌──────────────────────────────────────────┐
│           Actors (Workers)               │
│  ┌─────────────┬──────────────────────┐  │
│  │ Connection  │  Discovery/Lookup    │  │
│  │ Actor       │  Actor               │  │
│  │             │                      │  │
│  │ - 연결 관리 │  - 피어 발견         │  │
│  │ - 재연결    │  - 주소 해석         │  │
│  │ - 핸드셰이크│  - 상태 동기화       │  │
│  └─────────────┴──────────────────────┘  │
│  ┌─────────────┬──────────────────────┐  │
│  │ Send Actor  │  Recv Actor          │  │
│  │             │                      │  │
│  │ - 메시지 큐 │  - 메시지 수신       │  │
│  │ - 우선순위  │  - 역직렬화          │  │
│  │ - Rate limit│  - 검증              │  │
│  └─────────────┴──────────────────────┘  │
└──────────────────────────────────────────┘
```

### Rate Limiting

Token bucket 알고리즘:

```rust
struct RateLimiter {
    /// 초당 토큰 생성 속도
    rate: u64,

    /// 최대 버스트 크기
    capacity: u64,

    /// 현재 토큰 수
    tokens: u64,

    /// 마지막 갱신 시간
    last_update: Instant,
}

impl RateLimiter {
    fn try_acquire(&mut self, cost: u64) -> Result<(), SystemTime> {
        self.refill();

        if self.tokens >= cost {
            self.tokens -= cost;
            Ok(())
        } else {
            // 토큰이 충분할 때까지 대기 시간 계산
            let needed = cost - self.tokens;
            let wait_time = Duration::from_secs(needed / self.rate);
            Err(SystemTime::now() + wait_time)
        }
    }

    fn refill(&mut self) {
        let now = Instant::now();
        let elapsed = now - self.last_update;
        let new_tokens = (elapsed.as_secs() * self.rate)
            .min(self.capacity - self.tokens);

        self.tokens += new_tokens;
        self.last_update = now;
    }
}
```

### 메모리 관리

Zero-copy 버퍼 관리:

```rust
// IoBuf/IoBufMut: io-uring 스타일 버퍼
// - 사전 할당된 버퍼 풀
// - Zero-copy 전송
// - Reference counting

let buf = IoBufMut::new(8192);
// 버퍼에 데이터 쓰기
write_message(&mut buf, &message);

// 버퍼 동결 (읽기 전용)
let frozen = buf.freeze();

// 여러 곳에서 동일 버퍼 참조 (zero-copy)
sender1.send(frozen.clone()).await?;
sender2.send(frozen.clone()).await?;
// frozen이 drop될 때 버퍼 풀로 반환
```

### Error Handling

```rust
#[derive(Debug, thiserror::Error)]
pub enum P2PError {
    #[error("connection failed: {0}")]
    ConnectionFailed(String),

    #[error("handshake failed: {0}")]
    HandshakeFailed(String),

    #[error("authentication failed")]
    AuthenticationFailed,

    #[error("rate limit exceeded, retry at {0:?}")]
    RateLimitExceeded(SystemTime),

    #[error("peer not found: {0:?}")]
    PeerNotFound(PublicKey),

    #[error("network error: {0}")]
    NetworkError(#[from] std::io::Error),

    #[error("serialization error: {0}")]
    SerializationError(String),
}
```

### 성능 최적화

1. **Connection Pooling**: 재사용 가능한 연결 유지
2. **Zero-copy**: 버퍼 복사 최소화
3. **Batch Processing**: 메시지 일괄 처리
4. **Priority Queue**: 우선순위 기반 스케줄링
5. **Lock-free Structures**: 동시성 최적화

---

## 다음 단계

- **[이론적 배경](./theory.md)**: P2P 네트워킹 이론 및 Gossip 프로토콜
- **[실용 가이드](./practical-guide.md)**: 실전 사용법 및 모범 사례

## 참조

- [GitHub 소스 코드](https://github.com/commonwarexyz/monorepo/tree/main/p2p)
- [API 문서](https://docs.rs/commonware-p2p)
