# Stream Primitive 실전 가이드

이 문서는 Stream을 실제 애플리케이션에 통합하는 방법을 설명합니다.

## 목차

1. [기본 사용법](#기본-사용법)
2. [에러 처리](#에러-처리)
3. [성능 최적화](#성능-최적화)
4. [P2P와의 통합](#p2p와의-통합)
5. [보안 모범 사례](#보안-모범-사례)
6. [일반적인 함정](#일반적인-함정)
7. [디버깅 가이드](#디버깅-가이드)

## 기본 사용법

### 설정 및 의존성

**Cargo.toml**:
```toml
[dependencies]
commonware-stream = "0.1"
commonware-cryptography = "0.1"
commonware-runtime = "0.1"
tokio = { version = "1", features = ["full"] }
```

### 간단한 클라이언트-서버 예제

#### 서버 (Listener)

```rust
use commonware_stream::{listen, Config};
use commonware_cryptography::Ed25519;
use commonware_runtime::tokio::TokioRuntime;
use tokio::net::TcpListener;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    // 1. 키쌍 생성 (실제로는 안전하게 저장된 키 로드)
    let scheme = Ed25519::new();
    let keypair = scheme.generate_keypair();

    // 2. TCP 리스너 시작
    let listener = TcpListener::bind("127.0.0.1:8080").await?;
    println!("Listening on port 8080...");

    loop {
        // 3. 연결 수락
        let (tcp_stream, peer_addr) = listener.accept().await?;
        println!("Accepted connection from: {}", peer_addr);

        // 4. Stream 핸드셰이크
        let config = Config {
            scheme: scheme.clone(),
            signer: keypair.clone(),
            peer_id: None, // listen 모드에서는 불필요
            namespace: b"my-app-v1",
            stream: Box::new(tcp_stream),
            synchrony_bound: Duration::from_secs(10),
            validator: Some(Box::new(|peer_id| {
                // 허용된 피어만 수락
                println!("Validating peer: {:?}", peer_id);
                true // 또는 화이트리스트 체크
            })),
        };

        match listen(config).await {
            Ok((peer_id, sender, receiver)) => {
                println!("Encrypted channel established with: {:?}", peer_id);

                // 5. 연결 처리 (새 태스크로 스폰)
                tokio::spawn(async move {
                    handle_connection(peer_id, sender, receiver).await
                });
            }
            Err(e) => {
                eprintln!("Handshake failed: {:?}", e);
            }
        }
    }
}

async fn handle_connection(
    peer_id: PublicKey,
    sender: Sender,
    receiver: Receiver,
) -> Result<(), Box<dyn std::error::Error>> {
    loop {
        // 메시지 수신
        match receiver.recv().await {
            Ok(msg) => {
                println!("Received from {:?}: {} bytes", peer_id, msg.len());

                // 에코 응답
                let response = format!("Echo: {} bytes", msg.len());
                sender.send(response.as_bytes()).await?;
            }
            Err(e) => {
                eprintln!("Receive error: {:?}", e);
                break;
            }
        }
    }

    Ok(())
}
```

#### 클라이언트 (Dialer)

```rust
use commonware_stream::{dial, Config};
use commonware_cryptography::Ed25519;
use tokio::net::TcpStream;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    // 1. 키쌍 준비
    let scheme = Ed25519::new();
    let my_keypair = scheme.generate_keypair();

    // 2. 서버의 공개키 (미리 알고 있어야 함)
    let server_public_key = load_server_public_key()?;

    // 3. TCP 연결
    let tcp_stream = TcpStream::connect("127.0.0.1:8080").await?;
    println!("Connected to server");

    // 4. Stream 핸드셰이크
    let config = Config {
        scheme: scheme.clone(),
        signer: my_keypair,
        peer_id: Some(server_public_key),
        namespace: b"my-app-v1",
        stream: Box::new(tcp_stream),
        synchrony_bound: Duration::from_secs(10),
        validator: None, // dial 모드에서는 불필요
    };

    let (sender, receiver) = dial(config).await?;
    println!("Encrypted channel established");

    // 5. 메시지 전송
    sender.send(b"Hello, encrypted world!").await?;

    // 6. 응답 수신
    let response = receiver.recv().await?;
    println!("Received: {}", String::from_utf8_lossy(&response));

    Ok(())
}

fn load_server_public_key() -> Result<PublicKey, Box<dyn std::error::Error>> {
    // 실제로는 파일이나 설정에서 로드
    // 예: base64 디코딩, 파일 읽기 등
    unimplemented!("Load from secure storage")
}
```

### 양방향 통신

```rust
async fn bidirectional_communication(
    sender: Sender,
    receiver: Receiver,
) -> Result<(), Box<dyn std::error::Error>> {
    // 송신과 수신을 동시에 수행
    tokio::select! {
        // 수신 루프
        result = async {
            loop {
                let msg = receiver.recv().await?;
                process_incoming_message(&msg).await?;
            }
            Ok::<_, Box<dyn std::error::Error>>(())
        } => result?,

        // 송신 루프
        result = async {
            loop {
                let msg = prepare_outgoing_message().await?;
                sender.send(&msg).await?;
                tokio::time::sleep(Duration::from_secs(1)).await;
            }
            Ok::<_, Box<dyn std::error::Error>>(())
        } => result?,
    }
}
```

## 에러 처리

### 에러 타입별 처리 전략

```rust
use commonware_stream::Error;

async fn robust_send(
    sender: &Sender,
    msg: &[u8],
) -> Result<(), Box<dyn std::error::Error>> {
    match sender.send(msg).await {
        Ok(()) => Ok(()),

        Err(Error::IoError(e)) => {
            // 네트워크 에러: 재연결 시도
            log::warn!("I/O error: {}, attempting reconnect", e);
            Err(Box::new(Error::IoError(e)))
        }

        Err(Error::CryptoError) => {
            // 암호화 에러: 치명적, 연결 종료
            log::error!("Crypto error - terminating connection");
            Err(Box::new(Error::CryptoError))
        }

        Err(e) => {
            log::error!("Unexpected error: {:?}", e);
            Err(Box::new(e))
        }
    }
}

async fn robust_recv(
    receiver: &Receiver,
) -> Option<Vec<u8>> {
    match receiver.recv().await {
        Ok(msg) => Some(msg),

        Err(Error::InvalidNonce { expected, received }) => {
            log::error!(
                "Nonce mismatch: expected {}, got {} - possible attack",
                expected, received
            );
            None // 연결 종료
        }

        Err(Error::CryptoError) => {
            log::error!("Decryption failed - possible tampering");
            None // 연결 종료
        }

        Err(Error::IoError(e)) if is_recoverable(&e) => {
            log::warn!("Recoverable I/O error: {}", e);
            None // 재시도 가능
        }

        Err(e) => {
            log::error!("Fatal receive error: {:?}", e);
            None
        }
    }
}

fn is_recoverable(error: &str) -> bool {
    error.contains("timeout") || error.contains("would block")
}
```

### 핸드셰이크 에러 처리

```rust
async fn connect_with_retry(
    config: Config,
    max_retries: u32,
) -> Result<(Sender, Receiver), Error> {
    let mut retry_count = 0;
    let mut backoff = Duration::from_secs(1);

    loop {
        match dial(config.clone()).await {
            Ok((sender, receiver)) => {
                log::info!("Connection established");
                return Ok((sender, receiver));
            }

            Err(Error::HandshakeTimeout) if retry_count < max_retries => {
                retry_count += 1;
                log::warn!(
                    "Handshake timeout, retry {}/{}",
                    retry_count, max_retries
                );
                tokio::time::sleep(backoff).await;
                backoff *= 2; // 지수 백오프
            }

            Err(Error::InvalidSignature) => {
                log::error!("Invalid signature - wrong peer or attack");
                return Err(Error::InvalidSignature);
            }

            Err(Error::InvalidTimestamp) => {
                log::error!("Timestamp validation failed - clock skew?");
                return Err(Error::InvalidTimestamp);
            }

            Err(e) => {
                log::error!("Connection failed: {:?}", e);
                return Err(e);
            }
        }
    }
}
```

### 타임아웃과 함께 사용

```rust
use tokio::time::timeout;

async fn send_with_timeout(
    sender: &Sender,
    msg: &[u8],
    deadline: Duration,
) -> Result<(), Error> {
    timeout(deadline, sender.send(msg))
        .await
        .map_err(|_| Error::Timeout)?
}

async fn recv_with_timeout(
    receiver: &Receiver,
    deadline: Duration,
) -> Result<Vec<u8>, Error> {
    timeout(deadline, receiver.recv())
        .await
        .map_err(|_| Error::Timeout)?
}
```

## 성능 최적화

### 배치 전송

```rust
impl Sender {
    /// 여러 메시지를 한 번에 전송 (효율적)
    pub async fn send_batch(
        &self,
        messages: Vec<&[u8]>,
    ) -> Result<(), Error> {
        for msg in messages {
            // 내부 버퍼에만 작성, 즉시 플러시하지 않음
            self.send_buffered(msg).await?;
        }

        // 한 번에 플러시
        self.flush().await
    }
}

// 사용 예
async fn efficient_send(sender: &Sender) -> Result<(), Error> {
    let messages = vec![
        b"message1" as &[u8],
        b"message2",
        b"message3",
    ];

    // 비효율적: 각 메시지마다 syscall
    for msg in &messages {
        sender.send(msg).await?;
    }

    // 효율적: 배치 처리
    sender.send_batch(messages).await?;

    Ok(())
}
```

### 버퍼 재사용

```rust
use std::sync::Arc;
use tokio::sync::Mutex;

struct BufferPool {
    pool: Arc<Mutex<Vec<Vec<u8>>>>,
}

impl BufferPool {
    fn new() -> Self {
        Self {
            pool: Arc::new(Mutex::new(Vec::new())),
        }
    }

    async fn acquire(&self, size: usize) -> Vec<u8> {
        let mut pool = self.pool.lock().await;

        pool.pop().map(|mut buf| {
            buf.clear();
            buf.reserve(size);
            buf
        }).unwrap_or_else(|| Vec::with_capacity(size))
    }

    async fn release(&self, buffer: Vec<u8>) {
        let mut pool = self.pool.lock().await;

        if pool.len() < 10 { // 최대 10개까지만 풀링
            pool.push(buffer);
        }
    }
}

// 사용 예
async fn efficient_receive(
    receiver: &Receiver,
    pool: &BufferPool,
) -> Result<(), Error> {
    loop {
        let buffer = pool.acquire(8192).await;

        let msg = receiver.recv().await?;

        // 메시지 처리
        process_message(&msg).await;

        // 버퍼 반환
        pool.release(buffer).await;
    }
}
```

### 파이프라이닝

```rust
async fn pipelined_send(
    sender: Sender,
    messages: Vec<Vec<u8>>,
) -> Result<(), Error> {
    // 여러 send를 동시에 실행 (순서는 보장됨)
    let mut tasks = Vec::new();

    for msg in messages {
        let sender_clone = sender.clone();
        let task = tokio::spawn(async move {
            sender_clone.send(&msg).await
        });
        tasks.push(task);
    }

    // 모든 전송 완료 대기
    for task in tasks {
        task.await??;
    }

    Ok(())
}
```

### 메시지 압축

```rust
use flate2::Compress;

async fn send_compressed(
    sender: &Sender,
    data: &[u8],
    threshold: usize,
) -> Result<(), Error> {
    if data.len() > threshold {
        // 큰 메시지는 압축
        let compressed = compress(data)?;

        if compressed.len() < data.len() {
            // 압축 헤더 추가
            let mut msg = vec![0x01]; // 압축 플래그
            msg.extend_from_slice(&compressed);
            sender.send(&msg).await?;
        } else {
            // 압축 효과 없음, 원본 전송
            let mut msg = vec![0x00]; // 비압축 플래그
            msg.extend_from_slice(data);
            sender.send(&msg).await?;
        }
    } else {
        // 작은 메시지는 압축하지 않음
        let mut msg = vec![0x00];
        msg.extend_from_slice(data);
        sender.send(&msg).await?;
    }

    Ok(())
}

fn compress(data: &[u8]) -> Result<Vec<u8>, Error> {
    use flate2::write::GzEncoder;
    use std::io::Write;

    let mut encoder = GzEncoder::new(Vec::new(), flate2::Compression::fast());
    encoder.write_all(data)?;
    Ok(encoder.finish()?)
}
```

## P2P와의 통합

### Stream over P2P

```rust
use commonware_p2p::{dial as p2p_dial, Peer};
use commonware_stream::{dial as stream_dial, Config};

async fn establish_encrypted_p2p_connection(
    peer: Peer,
    my_keypair: Keypair,
) -> Result<(Sender, Receiver), Error> {
    // 1. P2P 연결 (라우팅 레이어)
    let p2p_stream = p2p_dial(peer.address).await?;

    // 2. Stream 핸드셰이크 (암호화 레이어)
    let config = Config {
        scheme: Ed25519::new(),
        signer: my_keypair,
        peer_id: Some(peer.public_key),
        namespace: b"my-app-v1",
        stream: Box::new(p2p_stream),
        synchrony_bound: Duration::from_secs(10),
        validator: None,
    };

    let (sender, receiver) = stream_dial(config).await?;

    Ok((sender, receiver))
}
```

### 연결 풀 관리

```rust
use std::collections::HashMap;
use tokio::sync::RwLock;

struct ConnectionPool {
    connections: Arc<RwLock<HashMap<PublicKey, (Sender, Receiver)>>>,
}

impl ConnectionPool {
    fn new() -> Self {
        Self {
            connections: Arc::new(RwLock::new(HashMap::new())),
        }
    }

    async fn get_or_create(
        &self,
        peer_id: PublicKey,
        peer_address: SocketAddr,
        config: Config,
    ) -> Result<(Sender, Receiver), Error> {
        // 읽기 락으로 먼저 확인
        {
            let connections = self.connections.read().await;
            if let Some((sender, receiver)) = connections.get(&peer_id) {
                return Ok((sender.clone(), receiver.clone()));
            }
        }

        // 없으면 새로 생성
        let mut connections = self.connections.write().await;

        // 다시 확인 (double-check locking)
        if let Some((sender, receiver)) = connections.get(&peer_id) {
            return Ok((sender.clone(), receiver.clone()));
        }

        // 실제 연결 생성
        let tcp_stream = TcpStream::connect(peer_address).await?;
        let (sender, receiver) = dial(config).await?;

        connections.insert(peer_id, (sender.clone(), receiver.clone()));

        Ok((sender, receiver))
    }

    async fn remove(&self, peer_id: &PublicKey) {
        let mut connections = self.connections.write().await;
        connections.remove(peer_id);
    }
}
```

### 멀티플렉싱

```rust
async fn multiplex_connections(
    peers: Vec<PublicKey>,
    pool: Arc<ConnectionPool>,
) -> Result<(), Error> {
    let mut tasks = Vec::new();

    for peer_id in peers {
        let pool = pool.clone();

        let task = tokio::spawn(async move {
            let (sender, receiver) = pool.get_or_create(
                peer_id,
                peer_address,
                create_config(),
            ).await?;

            // 각 피어와 독립적으로 통신
            handle_peer_communication(peer_id, sender, receiver).await
        });

        tasks.push(task);
    }

    // 모든 연결 처리
    for task in tasks {
        task.await??;
    }

    Ok(())
}
```

## 보안 모범 사례

### 키 관리

```rust
use std::fs;
use std::path::Path;

/// 키를 안전하게 저장
fn save_keypair_secure(
    keypair: &Keypair,
    path: &Path,
) -> Result<(), Box<dyn std::error::Error>> {
    // 1. 키를 바이트로 직렬화
    let key_bytes = keypair.to_bytes();

    // 2. 파일 권한 설정 (소유자만 읽기)
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::write(path, &key_bytes)?;
        let mut perms = fs::metadata(path)?.permissions();
        perms.set_mode(0o600); // rw-------
        fs::set_permissions(path, perms)?;
    }

    #[cfg(not(unix))]
    {
        fs::write(path, &key_bytes)?;
    }

    Ok(())
}

/// 키를 안전하게 로드
fn load_keypair_secure(
    path: &Path,
) -> Result<Keypair, Box<dyn std::error::Error>> {
    // 1. 파일 권한 확인
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let metadata = fs::metadata(path)?;
        let mode = metadata.permissions().mode();

        if mode & 0o077 != 0 {
            return Err("Key file has insecure permissions".into());
        }
    }

    // 2. 키 로드
    let key_bytes = fs::read(path)?;
    let keypair = Keypair::from_bytes(&key_bytes)?;

    Ok(keypair)
}
```

### 피어 검증

```rust
struct PeerValidator {
    whitelist: Arc<RwLock<HashSet<PublicKey>>>,
    blacklist: Arc<RwLock<HashSet<PublicKey>>>,
}

impl PeerValidator {
    fn new() -> Self {
        Self {
            whitelist: Arc::new(RwLock::new(HashSet::new())),
            blacklist: Arc::new(RwLock::new(HashSet::new())),
        }
    }

    async fn validate(&self, peer_id: PublicKey) -> bool {
        // 1. 블랙리스트 확인
        {
            let blacklist = self.blacklist.read().await;
            if blacklist.contains(&peer_id) {
                log::warn!("Rejected blacklisted peer: {:?}", peer_id);
                return false;
            }
        }

        // 2. 화이트리스트 확인 (선택적)
        {
            let whitelist = self.whitelist.read().await;
            if !whitelist.is_empty() && !whitelist.contains(&peer_id) {
                log::warn!("Rejected non-whitelisted peer: {:?}", peer_id);
                return false;
            }
        }

        true
    }

    async fn add_to_blacklist(&self, peer_id: PublicKey) {
        let mut blacklist = self.blacklist.write().await;
        blacklist.insert(peer_id);
        log::info!("Added peer to blacklist: {:?}", peer_id);
    }
}

// 사용 예
async fn listen_with_validation(
    validator: Arc<PeerValidator>,
) -> Result<(), Error> {
    let config = Config {
        // ... 다른 설정 ...
        validator: Some(Box::new(move |peer_id| {
            // 동기 클로저이므로 블로킹 방식으로 검증
            let validator = validator.clone();
            tokio::runtime::Handle::current().block_on(
                validator.validate(peer_id)
            )
        })),
    };

    let (peer_id, sender, receiver) = listen(config).await?;

    Ok(())
}
```

### Rate Limiting

```rust
use std::time::Instant;

struct RateLimiter {
    max_messages_per_second: u32,
    window: Duration,
    counts: Arc<Mutex<HashMap<PublicKey, Vec<Instant>>>>,
}

impl RateLimiter {
    fn new(max_messages_per_second: u32) -> Self {
        Self {
            max_messages_per_second,
            window: Duration::from_secs(1),
            counts: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    async fn allow(&self, peer_id: PublicKey) -> bool {
        let mut counts = self.counts.lock().await;
        let now = Instant::now();

        let entry = counts.entry(peer_id).or_insert_with(Vec::new);

        // 오래된 항목 제거
        entry.retain(|&instant| now.duration_since(instant) < self.window);

        // 제한 확인
        if entry.len() >= self.max_messages_per_second as usize {
            log::warn!("Rate limit exceeded for peer: {:?}", peer_id);
            return false;
        }

        // 현재 요청 기록
        entry.push(now);
        true
    }
}

// 사용 예
async fn rate_limited_receive(
    peer_id: PublicKey,
    receiver: Receiver,
    rate_limiter: Arc<RateLimiter>,
) -> Result<(), Error> {
    loop {
        let msg = receiver.recv().await?;

        if !rate_limiter.allow(peer_id).await {
            log::warn!("Dropping message due to rate limit");
            continue;
        }

        process_message(&msg).await?;
    }
}
```

## 일반적인 함정

### 1. Nonce 재사용

**잘못된 예**:
```rust
// ❌ 잘못됨: 여러 Sender가 같은 카운터 공유
let sender1 = sender.clone();
let sender2 = sender.clone();

tokio::spawn(async move {
    sender1.send(b"msg1").await.unwrap(); // nonce = 0
});

tokio::spawn(async move {
    sender2.send(b"msg2").await.unwrap(); // nonce = 0 (충돌!)
});
```

**올바른 예**:
```rust
// ✓ 올바름: Sender 내부적으로 원자적 카운터 사용
let sender1 = sender.clone();
let sender2 = sender.clone();

tokio::spawn(async move {
    sender1.send(b"msg1").await.unwrap(); // nonce = 0
});

tokio::spawn(async move {
    sender2.send(b"msg2").await.unwrap(); // nonce = 1 (안전!)
});
```

### 2. 타임아웃 설정 오류

**잘못된 예**:
```rust
// ❌ 너무 짧은 타임아웃: 핸드셰이크 실패 가능
let config = Config {
    synchrony_bound: Duration::from_millis(100), // 너무 짧음!
    // ...
};
```

**올바른 예**:
```rust
// ✓ 적절한 타임아웃: 네트워크 지연 고려
let config = Config {
    synchrony_bound: Duration::from_secs(10), // 충분한 여유
    // ...
};
```

### 3. 에러 무시

**잘못된 예**:
```rust
// ❌ 에러 무시: 보안 문제 발생 가능
match receiver.recv().await {
    Ok(msg) => process(msg).await,
    Err(_) => {}, // 무시하면 안 됨!
}
```

**올바른 예**:
```rust
// ✓ 에러 처리: 공격 탐지 및 대응
match receiver.recv().await {
    Ok(msg) => process(msg).await,
    Err(Error::CryptoError) => {
        log::error!("Crypto error - possible attack!");
        disconnect_peer().await;
        return Err(Error::CryptoError);
    }
    Err(e) => {
        log::error!("Receive error: {:?}", e);
        return Err(e);
    }
}
```

### 4. 피어 검증 생략

**잘못된 예**:
```rust
// ❌ 검증 없음: 모든 피어 수락
let config = Config {
    validator: None, // 위험!
    // ...
};
```

**올바른 예**:
```rust
// ✓ 피어 검증: 허용된 피어만 수락
let config = Config {
    validator: Some(Box::new(|peer_id| {
        is_authorized_peer(peer_id)
    })),
    // ...
};
```

### 5. 연결 누수

**잘못된 예**:
```rust
// ❌ 연결 정리 안 함: 리소스 누수
loop {
    let (sender, receiver) = dial(config).await?;
    // 사용 후 정리하지 않음
}
```

**올바른 예**:
```rust
// ✓ 명시적 정리: Drop 또는 close
loop {
    let (sender, receiver) = dial(config).await?;

    use_connection(&sender, &receiver).await?;

    // Drop으로 자동 정리
    drop(sender);
    drop(receiver);
}
```

## 디버깅 가이드

### 로깅 활성화

```rust
use tracing::{info, warn, error, debug};
use tracing_subscriber;

fn setup_logging() {
    tracing_subscriber::fmt()
        .with_max_level(tracing::Level::DEBUG)
        .init();
}

async fn debug_handshake(config: Config) -> Result<(Sender, Receiver), Error> {
    debug!("Starting handshake with peer: {:?}", config.peer_id);

    let start = Instant::now();

    match dial(config).await {
        Ok((sender, receiver)) => {
            info!("Handshake completed in {:?}", start.elapsed());
            Ok((sender, receiver))
        }
        Err(e) => {
            error!("Handshake failed after {:?}: {:?}", start.elapsed(), e);
            Err(e)
        }
    }
}
```

### 메시지 추적

```rust
async fn trace_messages(
    peer_id: PublicKey,
    sender: Sender,
    receiver: Receiver,
) -> Result<(), Error> {
    let mut send_count = 0u64;
    let mut recv_count = 0u64;

    loop {
        tokio::select! {
            msg = receiver.recv() => {
                recv_count += 1;
                let msg = msg?;
                debug!(
                    "Recv #{} from {:?}: {} bytes",
                    recv_count, peer_id, msg.len()
                );
                process_message(&msg).await?;
            }

            _ = tokio::time::sleep(Duration::from_secs(1)) => {
                let response = prepare_response().await?;
                send_count += 1;
                debug!(
                    "Send #{} to {:?}: {} bytes",
                    send_count, peer_id, response.len()
                );
                sender.send(&response).await?;
            }
        }
    }
}
```

### 연결 상태 모니터링

```rust
struct ConnectionMetrics {
    bytes_sent: AtomicU64,
    bytes_received: AtomicU64,
    messages_sent: AtomicU64,
    messages_received: AtomicU64,
    errors: AtomicU64,
}

impl ConnectionMetrics {
    fn new() -> Self {
        Self {
            bytes_sent: AtomicU64::new(0),
            bytes_received: AtomicU64::new(0),
            messages_sent: AtomicU64::new(0),
            messages_received: AtomicU64::new(0),
            errors: AtomicU64::new(0),
        }
    }

    fn report(&self) {
        info!(
            "Connection metrics - Sent: {} msgs ({} bytes), Recv: {} msgs ({} bytes), Errors: {}",
            self.messages_sent.load(Ordering::Relaxed),
            self.bytes_sent.load(Ordering::Relaxed),
            self.messages_received.load(Ordering::Relaxed),
            self.bytes_received.load(Ordering::Relaxed),
            self.errors.load(Ordering::Relaxed),
        );
    }
}

async fn monitored_send(
    sender: &Sender,
    msg: &[u8],
    metrics: &ConnectionMetrics,
) -> Result<(), Error> {
    match sender.send(msg).await {
        Ok(()) => {
            metrics.bytes_sent.fetch_add(msg.len() as u64, Ordering::Relaxed);
            metrics.messages_sent.fetch_add(1, Ordering::Relaxed);
            Ok(())
        }
        Err(e) => {
            metrics.errors.fetch_add(1, Ordering::Relaxed);
            Err(e)
        }
    }
}
```

### 핸드셰이크 실패 진단

```rust
async fn diagnose_handshake_failure(error: Error) {
    match error {
        Error::HandshakeTimeout => {
            error!("Diagnosis: Handshake timeout");
            error!("Possible causes:");
            error!("  1. Network latency too high");
            error!("  2. Peer is slow or unresponsive");
            error!("  3. synchrony_bound too small");
            error!("  4. Firewall blocking connection");
        }

        Error::InvalidSignature => {
            error!("Diagnosis: Invalid signature");
            error!("Possible causes:");
            error!("  1. Wrong peer public key");
            error!("  2. Man-in-the-middle attack");
            error!("  3. Corrupted network data");
        }

        Error::InvalidTimestamp => {
            error!("Diagnosis: Invalid timestamp");
            error!("Possible causes:");
            error!("  1. Clock skew between peers");
            error!("  2. NTP not synchronized");
            error!("  3. System time incorrect");
        }

        Error::RejectedByValidator => {
            error!("Diagnosis: Rejected by validator");
            error!("Possible causes:");
            error!("  1. Peer not in whitelist");
            error!("  2. Peer in blacklist");
            error!("  3. Custom validation logic");
        }

        _ => {
            error!("Diagnosis: Unknown error: {:?}", error);
        }
    }
}
```

## 통합 예제: 완전한 채팅 애플리케이션

```rust
use commonware_stream::{dial, listen, Config, Sender, Receiver};
use tokio::io::{self, AsyncBufReadExt, BufReader};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = std::env::args().collect();

    match args.get(1).map(|s| s.as_str()) {
        Some("server") => run_server().await,
        Some("client") => run_client(&args[2]).await,
        _ => {
            eprintln!("Usage: {} [server|client <server_addr>]", args[0]);
            Ok(())
        }
    }
}

async fn run_server() -> Result<(), Box<dyn std::error::Error>> {
    let scheme = Ed25519::new();
    let keypair = scheme.generate_keypair();

    let listener = TcpListener::bind("0.0.0.0:8080").await?;
    println!("Server listening on port 8080");
    println!("Public key: {:?}", keypair.public_key());

    loop {
        let (tcp_stream, addr) = listener.accept().await?;
        println!("Connection from: {}", addr);

        let config = Config {
            scheme: scheme.clone(),
            signer: keypair.clone(),
            peer_id: None,
            namespace: b"chat-v1",
            stream: Box::new(tcp_stream),
            synchrony_bound: Duration::from_secs(10),
            validator: None,
        };

        tokio::spawn(async move {
            match listen(config).await {
                Ok((peer_id, sender, receiver)) => {
                    println!("Encrypted chat with: {:?}", peer_id);
                    handle_chat(sender, receiver).await.ok();
                }
                Err(e) => eprintln!("Handshake failed: {:?}", e),
            }
        });
    }
}

async fn run_client(server_addr: &str) -> Result<(), Box<dyn std::error::Error>> {
    let scheme = Ed25519::new();
    let keypair = scheme.generate_keypair();

    // 서버의 공개키는 실제로는 설정 파일에서 로드
    let server_public_key = load_server_public_key()?;

    let tcp_stream = TcpStream::connect(server_addr).await?;
    println!("Connected to server");

    let config = Config {
        scheme,
        signer: keypair,
        peer_id: Some(server_public_key),
        namespace: b"chat-v1",
        stream: Box::new(tcp_stream),
        synchrony_bound: Duration::from_secs(10),
        validator: None,
    };

    let (sender, receiver) = dial(config).await?;
    println!("Encrypted channel established");

    handle_chat(sender, receiver).await
}

async fn handle_chat(
    sender: Sender,
    receiver: Receiver,
) -> Result<(), Box<dyn std::error::Error>> {
    let stdin = BufReader::new(io::stdin());
    let mut lines = stdin.lines();

    tokio::select! {
        // 수신 루프
        result = async {
            loop {
                match receiver.recv().await {
                    Ok(msg) => {
                        let text = String::from_utf8_lossy(&msg);
                        println!("Peer: {}", text);
                    }
                    Err(e) => {
                        eprintln!("Receive error: {:?}", e);
                        break;
                    }
                }
            }
            Ok::<_, Box<dyn std::error::Error>>(())
        } => result?,

        // 송신 루프
        result = async {
            while let Some(line) = lines.next_line().await? {
                sender.send(line.as_bytes()).await?;
            }
            Ok::<_, Box<dyn std::error::Error>>(())
        } => result?,
    }
}
```

## 관련 링크

- [README.md](./README.md) - Stream 개요
- [code-analysis.md](./code-analysis.md) - 코드 상세 분석
- [theory.md](./theory.md) - 암호화 이론

---

**Sources**:
- [Commonware Stream Documentation](https://docs.rs/commonware-stream/latest/commonware_stream/)
- [Tokio Documentation](https://docs.rs/tokio)
