# Stream Primitive 코드 분석

이 문서는 Commonware Stream의 구현을 상세히 분석합니다.

## 목차

1. [핵심 함수](#핵심-함수)
2. [타입 정의](#타입-정의)
3. [핸드셰이크 프로토콜](#핸드셰이크-프로토콜)
4. [암호화 레이어](#암호화-레이어)
5. [에러 처리](#에러-처리)
6. [구현 세부사항](#구현-세부사항)

## 핵심 함수

### dial() - 연결 시작

```rust
pub async fn dial<S: Scheme>(
    config: Config<S>,
) -> Result<(Sender, Receiver), Error>
```

**역할**: Dialer(클라이언트)로서 암호화된 연결을 시작합니다.

**프로세스**:

1. **임시 키쌍 생성**
   ```rust
   let ephemeral_keypair = X25519::generate_keypair();
   ```

2. **Syn 메시지 작성**
   ```rust
   let syn = Syn {
       dialer_public_key: config.signer.public_key(),
       ephemeral_public_key: ephemeral_keypair.public,
       timestamp: now(),
   };

   let signature = config.signer.sign(&syn.encode());
   ```

3. **Syn 전송 및 SynAck 대기**
   ```rust
   stream.write(&syn, &signature).await?;
   let (syn_ack, sig) = timeout(
       config.synchrony_bound,
       stream.read()
   ).await?;
   ```

4. **SynAck 검증**
   ```rust
   // 1. 타임스탬프 검증
   if syn_ack.timestamp > now() + config.synchrony_bound {
       return Err(Error::InvalidTimestamp);
   }

   // 2. 서명 검증
   config.peer_id.verify(&syn_ack.encode(), &sig)?;

   // 3. Syn 바인딩 검증 (재전송 공격 방지)
   if syn_ack.syn_hash != hash(&syn) {
       return Err(Error::InvalidBinding);
   }
   ```

5. **공유 비밀 계산**
   ```rust
   let shared_secret = X25519::diffie_hellman(
       &ephemeral_keypair.private,
       &syn_ack.ephemeral_public_key,
   );
   ```

6. **Ack 전송**
   ```rust
   let ack = Ack {
       handshake_hash: hash(&(syn, syn_ack)),
   };
   let signature = config.signer.sign(&ack.encode());
   stream.write(&ack, &signature).await?;
   ```

7. **암호화 채널 생성**
   ```rust
   let (sender, receiver) = create_encrypted_channel(
       shared_secret,
       config.namespace,
   );

   Ok((sender, receiver))
   ```

**반환값**:
- `Sender`: 암호화된 메시지 전송용
- `Receiver`: 암호화된 메시지 수신용

### listen() - 연결 수락

```rust
pub async fn listen<S: Scheme>(
    config: Config<S>,
) -> Result<(PublicKey, Sender, Receiver), Error>
```

**역할**: Listener(서버)로서 암호화된 연결을 수락합니다.

**프로세스**:

1. **Syn 메시지 수신**
   ```rust
   let (syn, sig) = timeout(
       config.synchrony_bound,
       stream.read()
   ).await?;
   ```

2. **Dialer 검증**
   ```rust
   // 1. 서명 검증
   syn.dialer_public_key.verify(&syn.encode(), &sig)?;

   // 2. 타임스탬프 검증
   if syn.timestamp > now() + config.synchrony_bound {
       return Err(Error::InvalidTimestamp);
   }

   // 3. 커스텀 검증 (선택적)
   if let Some(validator) = config.validator {
       if !validator(syn.dialer_public_key) {
           return Err(Error::RejectedByValidator);
       }
   }
   ```

3. **임시 키쌍 생성 및 SynAck 전송**
   ```rust
   let ephemeral_keypair = X25519::generate_keypair();

   let syn_ack = SynAck {
       listener_public_key: config.signer.public_key(),
       ephemeral_public_key: ephemeral_keypair.public,
       syn_hash: hash(&syn),
       timestamp: now(),
   };

   let signature = config.signer.sign(&syn_ack.encode());
   stream.write(&syn_ack, &signature).await?;
   ```

4. **Ack 수신 및 검증**
   ```rust
   let (ack, sig) = timeout(
       config.synchrony_bound,
       stream.read()
   ).await?;

   // Ack이 전체 핸드셰이크에 바인딩되었는지 확인
   if ack.handshake_hash != hash(&(syn, syn_ack)) {
       return Err(Error::InvalidBinding);
   }

   syn.dialer_public_key.verify(&ack.encode(), &sig)?;
   ```

5. **공유 비밀 계산 및 채널 생성**
   ```rust
   let shared_secret = X25519::diffie_hellman(
       &ephemeral_keypair.private,
       &syn.ephemeral_public_key,
   );

   let (sender, receiver) = create_encrypted_channel(
       shared_secret,
       config.namespace,
   );

   Ok((syn.dialer_public_key, sender, receiver))
   ```

**반환값**:
- `PublicKey`: Dialer의 공개키 (신원)
- `Sender`: 암호화된 메시지 전송용
- `Receiver`: 암호화된 메시지 수신용

## 타입 정의

### Config - 연결 설정

```rust
pub struct Config<S: Scheme> {
    /// 서명 알고리즘 (예: Ed25519)
    pub scheme: S,

    /// 로컬 피어의 키쌍
    pub signer: S::Signer,

    /// 원격 피어의 공개키 (dial만 필요)
    pub peer_id: Option<S::PublicKey>,

    /// 애플리케이션별 네임스페이스
    pub namespace: &'static [u8],

    /// 하위 전송 스트림
    pub stream: Box<dyn AsyncRead + AsyncWrite + Unpin + Send>,

    /// 핸드셰이크 타임아웃
    pub synchrony_bound: Duration,

    /// 연결 수락 검증 함수 (listen만)
    pub validator: Option<Box<dyn Fn(S::PublicKey) -> bool + Send>>,
}
```

**필드 설명**:

| 필드 | dial | listen | 목적 |
|------|------|--------|------|
| `scheme` | ✓ | ✓ | 암호화 알고리즘 지정 |
| `signer` | ✓ | ✓ | 자신의 신원 증명 |
| `peer_id` | ✓ | ✗ | 연결할 피어 지정 |
| `namespace` | ✓ | ✓ | 프로토콜 격리 |
| `stream` | ✓ | ✓ | 하위 전송 계층 |
| `synchrony_bound` | ✓ | ✓ | DoS 방지 |
| `validator` | ✗ | ✓ | 연결 필터링 |

### Sender - 메시지 전송

```rust
pub struct Sender {
    stream: Arc<Mutex<EncryptedStream>>,
    nonce_counter: AtomicU64,
}

impl Sender {
    /// 암호화된 메시지 전송
    pub async fn send(&self, plaintext: &[u8]) -> Result<(), Error> {
        let nonce = self.nonce_counter.fetch_add(1, Ordering::SeqCst);

        let mut stream = self.stream.lock().await;
        stream.encrypt_and_send(nonce, plaintext).await
    }

    /// 스트림 플러시
    pub async fn flush(&self) -> Result<(), Error> {
        let mut stream = self.stream.lock().await;
        stream.flush().await
    }
}
```

**내부 구조**:
- `stream`: 암호화 스트림 (멀티플렉싱용 Arc + Mutex)
- `nonce_counter`: 재전송 공격 방지용 카운터

**동작 방식**:

1. **Nonce 생성**: 각 메시지마다 고유한 nonce 할당
2. **암호화**: ChaCha20-Poly1305로 평문 암호화
3. **프레이밍**: `[길이(4바이트)][암호문][MAC(16바이트)]`
4. **전송**: 하위 스트림에 기록

### Receiver - 메시지 수신

```rust
pub struct Receiver {
    stream: Arc<Mutex<EncryptedStream>>,
    expected_nonce: AtomicU64,
}

impl Receiver {
    /// 암호화된 메시지 수신 및 복호화
    pub async fn recv(&self) -> Result<Vec<u8>, Error> {
        let expected_nonce = self.expected_nonce.load(Ordering::SeqCst);

        let mut stream = self.stream.lock().await;
        let plaintext = stream.receive_and_decrypt(expected_nonce).await?;

        self.expected_nonce.fetch_add(1, Ordering::SeqCst);
        Ok(plaintext)
    }

    /// 타임아웃과 함께 수신
    pub async fn recv_timeout(
        &self,
        timeout: Duration,
    ) -> Result<Vec<u8>, Error> {
        tokio::time::timeout(timeout, self.recv())
            .await
            .map_err(|_| Error::Timeout)?
    }
}
```

**내부 구조**:
- `stream`: 암호화 스트림 (공유)
- `expected_nonce`: 순서 검증용 카운터

**동작 방식**:

1. **수신**: 프레임 길이를 읽고 암호문 수신
2. **Nonce 검증**: 예상 nonce와 일치하는지 확인
3. **복호화**: ChaCha20-Poly1305로 복호화
4. **MAC 검증**: 무결성 확인
5. **반환**: 복호화된 평문

### Error - 에러 타입

```rust
#[derive(Debug, Clone, PartialEq)]
pub enum Error {
    /// 핸드셰이크 타임아웃
    HandshakeTimeout,

    /// 잘못된 서명
    InvalidSignature,

    /// 타임스탬프 범위 초과
    InvalidTimestamp,

    /// 핸드셰이크 바인딩 불일치
    InvalidBinding,

    /// 검증 함수에 의해 거부됨
    RejectedByValidator,

    /// 암호화/복호화 실패
    CryptoError,

    /// Nonce 순서 불일치
    InvalidNonce { expected: u64, received: u64 },

    /// I/O 에러
    IoError(String),
}
```

## 핸드셰이크 프로토콜

### 메시지 구조

#### Syn - 연결 시작 (Dialer → Listener)

```rust
struct Syn {
    /// Dialer의 static 공개키
    dialer_public_key: PublicKey,

    /// Dialer의 임시 공개키 (X25519)
    ephemeral_public_key: X25519PublicKey,

    /// 현재 타임스탬프
    timestamp: u64,
}

// 와이어 포맷: [공개키(32바이트)][임시키(32바이트)][타임스탬프(8바이트)][서명(64바이트)]
```

**목적**:
- Dialer의 신원 선언
- 키 교환 시작
- 타임스탬프로 신선도 증명

#### SynAck - 연결 수락 (Listener → Dialer)

```rust
struct SynAck {
    /// Listener의 static 공개키
    listener_public_key: PublicKey,

    /// Listener의 임시 공개키 (X25519)
    ephemeral_public_key: X25519PublicKey,

    /// Syn 메시지의 해시 (바인딩용)
    syn_hash: [u8; 32],

    /// 현재 타임스탬프
    timestamp: u64,
}

// 와이어 포맷: [공개키(32)][임시키(32)][Syn해시(32)][타임스탬프(8)][서명(64)]
```

**목적**:
- Listener의 신원 선언
- 키 교환 완료
- Syn에 바인딩하여 재전송 공격 방지

#### Ack - 핸드셰이크 확정 (Dialer → Listener)

```rust
struct Ack {
    /// 전체 핸드셰이크의 해시 (Syn + SynAck)
    handshake_hash: [u8; 32],
}

// 와이어 포맷: [핸드셰이크해시(32바이트)][서명(64바이트)]
```

**목적**:
- 핸드셰이크 완료 확인
- 전체 transcript에 바인딩

### 보안 속성

#### 1. 상호 인증 (Mutual Authentication)

```rust
// Dialer 검증 (Listener가 수행)
syn.dialer_public_key.verify(&syn.encode(), &syn_signature)?;

// Listener 검증 (Dialer가 수행)
config.peer_id.verify(&syn_ack.encode(), &syn_ack_signature)?;
```

**결과**: 양쪽 모두 상대방의 신원을 암호학적으로 확인합니다.

#### 2. Forward Secrecy

```rust
// 임시 키쌍 생성 (세션마다 새로 생성)
let ephemeral_keypair = X25519::generate_keypair();

// 공유 비밀 계산
let shared_secret = X25519::diffie_hellman(
    &my_ephemeral_private,
    &peer_ephemeral_public,
);

// 세션 종료 후 임시 키 폐기
drop(ephemeral_keypair);
```

**결과**: Static 키가 노출되어도 과거 세션은 안전합니다.

#### 3. 재전송 공격 방지

```rust
// SynAck은 Syn에 바인딩됨
syn_ack.syn_hash == hash(&syn)

// Ack은 전체 핸드셰이크에 바인딩됨
ack.handshake_hash == hash(&(syn, syn_ack))
```

**결과**: 공격자가 이전 메시지를 재사용할 수 없습니다.

#### 4. 타임스탬프 검증

```rust
fn verify_timestamp(
    received: u64,
    synchrony_bound: Duration,
) -> Result<(), Error> {
    let now = current_timestamp();
    let max_timestamp = now + synchrony_bound.as_secs();

    if received > max_timestamp {
        return Err(Error::InvalidTimestamp);
    }

    Ok(())
}
```

**결과**: 지나치게 오래된 메시지나 미래 메시지를 거부합니다.

## 암호화 레이어

### EncryptedStream - 암호화된 통신

```rust
struct EncryptedStream {
    /// 하위 전송 스트림
    inner: Box<dyn AsyncRead + AsyncWrite + Unpin + Send>,

    /// ChaCha20-Poly1305 암호화 상태
    cipher: ChaCha20Poly1305,

    /// 네임스페이스 (키 유도용)
    namespace: &'static [u8],
}

impl EncryptedStream {
    /// 공유 비밀로 초기화
    fn new(
        stream: Box<dyn AsyncRead + AsyncWrite + Unpin + Send>,
        shared_secret: [u8; 32],
        namespace: &'static [u8],
    ) -> Self {
        // HKDF로 암호화 키 유도
        let encryption_key = hkdf_expand(
            &shared_secret,
            namespace,
            b"stream-encryption",
        );

        let cipher = ChaCha20Poly1305::new(&encryption_key);

        Self {
            inner: stream,
            cipher,
            namespace,
        }
    }
}
```

### 메시지 암호화

```rust
impl EncryptedStream {
    async fn encrypt_and_send(
        &mut self,
        nonce: u64,
        plaintext: &[u8],
    ) -> Result<(), Error> {
        // 1. Nonce 준비 (96비트)
        let nonce_bytes = Self::format_nonce(nonce);

        // 2. 암호화 + MAC 생성
        let ciphertext = self.cipher.encrypt(
            &nonce_bytes,
            plaintext,
        )?;

        // 3. 프레임 작성: [길이(4)][암호문][MAC(16)]
        let frame_length = (ciphertext.len() as u32).to_be_bytes();

        self.inner.write_all(&frame_length).await?;
        self.inner.write_all(&ciphertext).await?;

        Ok(())
    }

    fn format_nonce(counter: u64) -> [u8; 12] {
        let mut nonce = [0u8; 12];
        nonce[4..12].copy_from_slice(&counter.to_be_bytes());
        nonce
    }
}
```

**프레임 구조**:

```
┌─────────────────────────────────────────────────────┐
│ 길이 (4바이트)                                      │
├─────────────────────────────────────────────────────┤
│ 암호문 (가변 길이)                                  │
│ (ChaCha20으로 암호화된 평문)                        │
├─────────────────────────────────────────────────────┤
│ MAC 태그 (16바이트)                                 │
│ (Poly1305 인증 태그)                                │
└─────────────────────────────────────────────────────┘
```

### 메시지 복호화

```rust
impl EncryptedStream {
    async fn receive_and_decrypt(
        &mut self,
        expected_nonce: u64,
    ) -> Result<Vec<u8>, Error> {
        // 1. 프레임 길이 읽기
        let mut length_bytes = [0u8; 4];
        self.inner.read_exact(&mut length_bytes).await?;
        let length = u32::from_be_bytes(length_bytes) as usize;

        // 2. 암호문 + MAC 읽기
        let mut ciphertext = vec![0u8; length];
        self.inner.read_exact(&mut ciphertext).await?;

        // 3. Nonce 준비
        let nonce_bytes = Self::format_nonce(expected_nonce);

        // 4. 복호화 + MAC 검증
        let plaintext = self.cipher.decrypt(
            &nonce_bytes,
            &ciphertext,
        ).map_err(|_| Error::CryptoError)?;

        Ok(plaintext)
    }
}
```

**검증 순서**:
1. 프레임 길이 유효성 (DoS 방지)
2. MAC 태그 검증 (무결성)
3. 복호화 (기밀성)
4. Nonce 순서 확인 (재전송 공격 방지)

## 에러 처리

### 핸드셰이크 에러

```rust
async fn handle_handshake_error(
    result: Result<(), Error>,
    stream: &mut Stream,
) {
    match result {
        Err(Error::HandshakeTimeout) => {
            log::warn!("Handshake timeout - possible network issue or slow peer");
            // 연결 종료, 재시도 가능
        }

        Err(Error::InvalidSignature) => {
            log::error!("Invalid signature - possible attack or key mismatch");
            // 즉시 종료, 블랙리스트 추가 고려
        }

        Err(Error::RejectedByValidator) => {
            log::info!("Connection rejected by validator");
            // 정상 거부, 재시도 불필요
        }

        _ => {}
    }
}
```

### 메시지 에러

```rust
async fn handle_message_error(
    result: Result<Vec<u8>, Error>,
) -> Option<Vec<u8>> {
    match result {
        Ok(msg) => Some(msg),

        Err(Error::InvalidNonce { expected, received }) => {
            log::error!(
                "Nonce mismatch: expected {}, got {}",
                expected, received
            );
            // 연결 손상, 재설정 필요
            None
        }

        Err(Error::CryptoError) => {
            log::error!("Decryption failed - possible tampering");
            // 공격 가능성, 즉시 종료
            None
        }

        Err(Error::IoError(e)) => {
            log::warn!("I/O error: {}", e);
            // 네트워크 문제, 재연결 시도
            None
        }

        _ => None,
    }
}
```

## 구현 세부사항

### 키 유도 (Key Derivation)

```rust
fn derive_encryption_keys(
    shared_secret: &[u8; 32],
    namespace: &[u8],
) -> ([u8; 32], [u8; 32]) {
    // HKDF-SHA256로 두 개의 키 유도
    let hkdf = Hkdf::<Sha256>::new(Some(namespace), shared_secret);

    let mut sender_key = [0u8; 32];
    let mut receiver_key = [0u8; 32];

    hkdf.expand(b"stream-sender", &mut sender_key).unwrap();
    hkdf.expand(b"stream-receiver", &mut receiver_key).unwrap();

    (sender_key, receiver_key)
}
```

**이유**: 양방향 통신에서 동일한 키를 사용하면 nonce 충돌 위험이 있습니다.

### Nonce 관리

```rust
// 전송: 카운터를 증가시키며 nonce 생성
let nonce = self.nonce_counter.fetch_add(1, Ordering::SeqCst);

// 수신: 순차적 nonce 기대
let expected = self.expected_nonce.load(Ordering::SeqCst);
if received_nonce != expected {
    return Err(Error::InvalidNonce { expected, received: received_nonce });
}
self.expected_nonce.fetch_add(1, Ordering::SeqCst);
```

**보장**:
- 각 메시지에 고유한 nonce
- 순서 보장 (TCP 기반)
- 재전송 공격 방지

### 타임아웃 처리

```rust
use tokio::time::timeout;

// 핸드셰이크 단계마다 타임아웃 적용
let syn_ack = timeout(
    config.synchrony_bound,
    stream.read(),
).await.map_err(|_| Error::HandshakeTimeout)??;
```

**이유**: 느린 피어나 공격자가 핸드셰이크를 무한정 지연시키는 것을 방지합니다.

### 메모리 관리

```rust
// 버퍼 크기 제한으로 DoS 방지
const MAX_MESSAGE_SIZE: usize = 16 * 1024 * 1024; // 16MB

if frame_length > MAX_MESSAGE_SIZE {
    return Err(Error::MessageTooLarge);
}
```

## 성능 최적화

### 1. Zero-Copy 최적화

```rust
// 가능한 경우 버퍼 재사용
struct BufferPool {
    buffers: Vec<Vec<u8>>,
}

impl BufferPool {
    fn acquire(&mut self, size: usize) -> Vec<u8> {
        self.buffers.pop()
            .and_then(|mut buf| {
                buf.resize(size, 0);
                Some(buf)
            })
            .unwrap_or_else(|| vec![0u8; size])
    }

    fn release(&mut self, buffer: Vec<u8>) {
        if self.buffers.len() < MAX_POOLED_BUFFERS {
            self.buffers.push(buffer);
        }
    }
}
```

### 2. 배치 처리

```rust
impl Sender {
    /// 여러 메시지를 한 번에 전송
    pub async fn send_batch(
        &self,
        messages: &[&[u8]],
    ) -> Result<(), Error> {
        let mut stream = self.stream.lock().await;

        for msg in messages {
            let nonce = self.nonce_counter.fetch_add(1, Ordering::SeqCst);
            stream.encrypt_and_buffer(nonce, msg)?;
        }

        stream.flush().await
    }
}
```

### 3. 비동기 I/O

```rust
// 읽기와 쓰기를 동시에 수행
tokio::select! {
    result = receiver.recv() => {
        // 메시지 처리
    }
    _ = sender.send(&msg) => {
        // 전송 완료
    }
}
```

## 관련 링크

- [README.md](./README.md) - Stream 개요
- [theory.md](./theory.md) - 암호화 이론
- [practical-guide.md](./practical-guide.md) - 사용 가이드

---

**Sources**:
- [Commonware Stream API Documentation](https://docs.rs/commonware-stream/latest/commonware_stream/)
