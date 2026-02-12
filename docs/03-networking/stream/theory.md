# Stream Primitive 이론적 배경

이 문서는 Stream의 암호화 및 보안 이론을 설명합니다.

## 목차

1. [인증 암호화 (AEAD)](#인증-암호화-aead)
2. [ChaCha20-Poly1305](#chacha20-poly1305)
3. [X25519 키 교환](#x25519-키-교환)
4. [핸드셰이크 보안 분석](#핸드셰이크-보안-분석)
5. [공격 시나리오와 방어](#공격-시나리오와-방어)
6. [성능 분석](#성능-분석)

## 인증 암호화 (AEAD)

### AEAD란?

**AEAD (Authenticated Encryption with Associated Data)**는 다음을 동시에 제공합니다:

1. **기밀성 (Confidentiality)**: 평문을 암호화
2. **무결성 (Integrity)**: 변조 탐지
3. **인증 (Authentication)**: 송신자 검증

### 왜 일반 암호화만으로는 부족한가?

```
[나쁜 예] 암호화만 사용
평문: "Send 100 coins to Alice"
암호문: 0x4f3a2b1c...

공격자가 암호문을 변조:
변조된 암호문: 0x4f3a2b1d...
복호화: "Send 999 coins to Alice" (탐지 불가!)
```

**문제**: 암호화는 기밀성만 보장하고 무결성은 보장하지 않습니다.

### AEAD의 해결책

```
[좋은 예] AEAD 사용
평문: "Send 100 coins to Alice"
암호화 + MAC: (암호문, 인증 태그)

공격자가 암호문을 변조:
변조된 암호문: 0x4f3a2b1d...
복호화 시도: MAC 검증 실패! ❌
```

**결과**: 변조된 메시지는 즉시 탐지되고 거부됩니다.

### AEAD의 입출력

```rust
// 암호화
fn encrypt(
    key: [u8; 32],          // 비밀 키
    nonce: [u8; 12],        // 한 번만 사용되는 숫자
    plaintext: &[u8],       // 평문
    associated_data: &[u8], // 암호화하지 않지만 인증할 데이터
) -> (Vec<u8>, [u8; 16])    // (암호문, MAC 태그)

// 복호화
fn decrypt(
    key: [u8; 32],
    nonce: [u8; 12],
    ciphertext: &[u8],
    tag: [u8; 16],
    associated_data: &[u8],
) -> Result<Vec<u8>, Error> // 평문 또는 에러
```

**중요**: Nonce는 같은 키로 절대 재사용하면 안 됩니다!

## ChaCha20-Poly1305

### ChaCha20: 스트림 암호

**원리**: 의사난수 스트림을 생성하여 평문과 XOR 연산

```
키 + Nonce → ChaCha20 → 의사난수 스트림
                            ⊕ (XOR)
평문 ────────────────────────┘
                            │
                            ▼
                         암호문
```

**수학적 표현**:
```
암호문[i] = 평문[i] ⊕ 스트림[i]
평문[i] = 암호문[i] ⊕ 스트림[i]  (복호화)
```

### ChaCha20의 장점

1. **소프트웨어 최적화**
   - AES와 달리 특수 하드웨어(AES-NI) 불필요
   - ARM, 모바일, IoT 기기에서 빠름

2. **병렬 처리 가능**
   - 각 블록을 독립적으로 처리
   - 멀티코어 CPU 활용

3. **타이밍 공격 저항성**
   - 테이블 룩업 없음
   - 일정한 실행 시간

### ChaCha20 라운드 함수

```
상태 (16개의 32비트 워드):
┌─────┬─────┬─────┬─────┐
│ C   │ C   │ C   │ C   │  C = 상수
├─────┼─────┼─────┼─────┤
│ K   │ K   │ K   │ K   │  K = 키 (256비트)
├─────┼─────┼─────┼─────┤
│ K   │ K   │ K   │ K   │
├─────┼─────┼─────┼─────┤
│ CNT │ CNT │ N   │ N   │  CNT = 카운터, N = Nonce
└─────┴─────┴─────┴─────┘

20 라운드 연산 후:
┌─────┬─────┬─────┬─────┐
│  스트림 블록 (64바이트)  │
└───────────────────────────┘
```

**쿼터 라운드 (기본 연산)**:
```rust
fn quarter_round(a: &mut u32, b: &mut u32, c: &mut u32, d: &mut u32) {
    *a = a.wrapping_add(*b); *d ^= *a; *d = d.rotate_left(16);
    *c = c.wrapping_add(*d); *b ^= *c; *b = b.rotate_left(12);
    *a = a.wrapping_add(*b); *d ^= *a; *d = d.rotate_left(8);
    *c = c.wrapping_add(*d); *b ^= *c; *b = b.rotate_left(7);
}
```

**연산**: 덧셈, XOR, 회전 (모두 빠른 연산)

### Poly1305: MAC 알고리즘

**역할**: 메시지 무결성 및 인증 보장

**원리**: 다항식 평가 기반 MAC

```
메시지를 16바이트 블록으로 나누기:
M = [M₁, M₂, ..., Mₙ]

MAC 계산:
H = ((M₁ * r^n + M₂ * r^(n-1) + ... + Mₙ * r) mod p) + s

여기서:
- r: 비밀 키에서 유도된 랜덤 값
- p: 큰 소수 (2^130 - 5)
- s: 비밀 키에서 유도된 시크릿
```

**특징**:
- **빠름**: 단일 패스로 MAC 계산
- **안전함**: 128비트 보안 강도
- **단순함**: 구현이 간단하고 검증 가능

### ChaCha20-Poly1305 조합

```
┌──────────────────────────────────────────────┐
│          ChaCha20-Poly1305 AEAD              │
├──────────────────────────────────────────────┤
│                                              │
│  입력: 키, Nonce, 평문, AAD                  │
│                                              │
│  1단계: Poly1305 키 생성                     │
│     poly_key = ChaCha20(key, nonce, 0)       │
│                                              │
│  2단계: 평문 암호화                          │
│     암호문 = 평문 ⊕ ChaCha20(key, nonce, 1+) │
│                                              │
│  3단계: MAC 계산                             │
│     tag = Poly1305(poly_key, AAD || 암호문)  │
│                                              │
│  출력: (암호문, tag)                         │
└──────────────────────────────────────────────┘
```

**보안 속성**:
- **IND-CPA**: 선택 평문 공격에 안전
- **INT-CTXT**: 암호문 무결성 보장
- **Nonce 요구사항**: 절대 재사용 금지

## X25519 키 교환

### 타원곡선 Diffie-Hellman

**목표**: 두 당사자가 안전하지 않은 채널에서 공유 비밀을 생성

### Curve25519 타원곡선

```
y² = x³ + 486662x² + x  (mod 2^255 - 19)
```

**선택 이유**:
1. **성능**: 빠른 스칼라 곱셈
2. **보안**: 128비트 보안 강도
3. **안전한 구현**: 타이밍 공격 저항성 내장
4. **표준화**: RFC 7748

### X25519 프로토콜

```
Alice                                    Bob
──────                                  ─────

1. 개인키 생성:
   a ← random(32 bytes)                 b ← random(32 bytes)

2. 공개키 계산:
   A = [a]G                             B = [b]G
   (G는 베이스 포인트)

3. 공개키 교환:
   A ────────────────────────────────→ B
   A ←──────────────────────────────── B

4. 공유 비밀 계산:
   shared = [a]B                        shared = [b]A
          = [a]([b]G)                          = [b]([a]G)
          = [ab]G                              = [ab]G
          (동일한 값!)
```

**수학적 보장**:
- Alice는 `b`를 모름
- Bob은 `a`를 모름
- 하지만 둘 다 `[ab]G`를 계산 가능

### 이산 로그 문제

**공격자의 목표**: `A`에서 `a` 복원

```
주어진 것: A = [a]G
찾아야 할 것: a
```

**현재 상태**: Curve25519에서는 계산적으로 불가능 (2^128 연산 필요)

### X25519 구현 (개념적)

```rust
// 공개키 생성
pub fn generate_public_key(secret: [u8; 32]) -> [u8; 32] {
    let basepoint = [9u8; 32]; // Curve25519 베이스 포인트
    scalar_mult(&secret, &basepoint)
}

// 공유 비밀 계산
pub fn compute_shared_secret(
    my_secret: [u8; 32],
    peer_public: [u8; 32],
) -> [u8; 32] {
    scalar_mult(&my_secret, &peer_public)
}

// 타원곡선 스칼라 곱셈 (핵심 연산)
fn scalar_mult(scalar: &[u8; 32], point: &[u8; 32]) -> [u8; 32] {
    // Montgomery ladder 알고리즘
    // (일정한 시간 실행, 타이밍 공격 방지)
    // ... 복잡한 타원곡선 연산 ...
}
```

### Stream에서의 사용

```rust
// Dialer
let dialer_ephemeral_private = random_bytes();
let dialer_ephemeral_public = X25519::public_key(dialer_ephemeral_private);

// Syn 메시지로 dialer_ephemeral_public 전송

// Listener
let listener_ephemeral_private = random_bytes();
let listener_ephemeral_public = X25519::public_key(listener_ephemeral_private);

// SynAck 메시지로 listener_ephemeral_public 전송

// 양쪽이 공유 비밀 계산
let shared_secret = X25519::diffie_hellman(
    my_ephemeral_private,
    peer_ephemeral_public,
);

// 공유 비밀로 암호화 키 유도
let encryption_key = HKDF(shared_secret, "stream-encryption");
```

## 핸드셰이크 보안 분석

### 핸드셰이크 시퀀스 다이어그램

```mermaid
sequenceDiagram
    participant D as Dialer
    participant N as Network
    participant L as Listener

    Note over D: 1. 임시 키쌍 생성<br/>ephemeral_private_D<br/>ephemeral_public_D

    D->>N: Syn<br/>[static_public_D, ephemeral_public_D, timestamp]<br/>+ signature_D
    N->>L: Syn 전달

    Note over L: 2. Syn 검증<br/>- 서명 확인<br/>- 타임스탬프 확인<br/>- validator 호출

    Note over L: 3. 임시 키쌍 생성<br/>ephemeral_private_L<br/>ephemeral_public_L

    L->>N: SynAck<br/>[static_public_L, ephemeral_public_L, hash(Syn), timestamp]<br/>+ signature_L
    N->>D: SynAck 전달

    Note over D: 4. SynAck 검증<br/>- 서명 확인<br/>- Syn 바인딩 확인<br/>- 타임스탬프 확인

    Note over D,L: 5. 양쪽이 공유 비밀 계산<br/>shared = DH(ephemeral_private, ephemeral_public_peer)

    D->>N: Ack<br/>[hash(Syn || SynAck)]<br/>+ signature_D
    N->>L: Ack 전달

    Note over L: 6. Ack 검증<br/>- 핸드셰이크 바인딩 확인

    Note over D,L: 7. 암호화 채널 설정<br/>key = HKDF(shared, namespace)

    D->>L: Encrypted Message
    L->>D: Encrypted Message

    Note over D,L: 암호화된 통신 진행
```

### 보안 목표 및 달성 방법

#### 1. 상호 인증 (Mutual Authentication)

**목표**: Alice와 Bob이 서로의 신원을 확인

**달성 방법**:
```
Dialer: static 키로 Syn과 Ack에 서명
Listener: static 키로 SynAck에 서명

검증:
✓ Listener가 Syn 서명 검증 → Dialer 인증 완료
✓ Dialer가 SynAck 서명 검증 → Listener 인증 완료
```

**공격 시나리오**: 중간자(MitM)가 Alice인 척 시도
```
Attacker → Listener: Syn + forged_signature
Listener: verify(Syn, forged_signature) → FAIL ❌
연결 거부
```

#### 2. Forward Secrecy

**목표**: Static 키 유출 시에도 과거 세션 보호

**달성 방법**:
```
매 연결마다 새로운 임시 키쌍 생성:
- dialer_ephemeral (세션 종료 후 삭제)
- listener_ephemeral (세션 종료 후 삭제)

암호화 키 = HKDF(DH(임시 키들), ...)

결과: 임시 키가 삭제되면 과거 세션 복호화 불가능
```

**공격 시나리오**: 공격자가 static 키를 탈취
```
공격자가 획득: static_private_Alice, static_private_Bob
과거 녹취 데이터: encrypted_session_1, encrypted_session_2, ...

복호화 시도:
- ephemeral_private들은 이미 삭제됨
- 공유 비밀 재계산 불가능
- 복호화 실패 ✓
```

#### 3. 재전송 공격 방지

**목표**: 공격자가 이전 메시지를 재사용하지 못하도록 방어

**달성 방법**:
```
SynAck은 Syn에 바인딩:
syn_ack.syn_hash = hash(syn)

Ack은 전체 핸드셰이크에 바인딩:
ack.handshake_hash = hash(syn || syn_ack)

검증:
if syn_ack.syn_hash != hash(received_syn) {
    reject()
}
```

**공격 시나리오**: 공격자가 이전 핸드셰이크 재사용 시도
```
1. 정상 핸드셰이크 녹취:
   Syn₁, SynAck₁, Ack₁

2. 나중에 Syn₁ 재전송:
   Attacker → Listener: Syn₁

3. Listener의 응답:
   Listener → Attacker: SynAck₂ (새로운 임시 키 포함)
   단, syn_ack₂.syn_hash = hash(Syn₁)

4. 공격자가 이전 Ack₁ 재전송:
   Attacker → Listener: Ack₁

5. 검증 실패:
   ack₁.handshake_hash != hash(Syn₁ || SynAck₂)
   거부됨! ❌
```

#### 4. 세션 고유성 (Session Uniqueness)

**목표**: 각 세션이 고유한 암호화 키 사용

**달성 방법**:
```
임시 키쌍: 매번 새로 생성
공유 비밀: DH(ephemeral_keys) → 매번 다름
암호화 키: HKDF(공유 비밀, namespace) → 매번 다름

결과: 동일한 피어 간에도 각 세션이 독립적
```

#### 5. 타임스탬프 기반 신선도

**목표**: 오래된 메시지 거부

**달성 방법**:
```rust
fn verify_freshness(
    timestamp: u64,
    synchrony_bound: Duration,
) -> Result<(), Error> {
    let now = current_time();
    let max_age = synchrony_bound.as_secs();

    if timestamp > now + max_age {
        return Err(Error::TimestampTooFarInFuture);
    }

    if timestamp < now - max_age {
        return Err(Error::TimestampTooOld);
    }

    Ok(())
}
```

**허용 범위**:
```
현재 시각 - synchrony_bound ≤ timestamp ≤ 현재 시각 + synchrony_bound
```

## 공격 시나리오와 방어

### 1. 중간자 공격 (Man-in-the-Middle)

**공격**:
```
Alice ←→ Attacker ←→ Bob
```

**방어**:
```
1. Alice는 Bob의 static public key를 미리 알고 있음
2. SynAck 서명 검증:
   if !bob_public_key.verify(syn_ack, signature) {
       reject()
   }
3. 공격자는 Bob의 private key가 없어 유효한 서명 생성 불가
```

### 2. 재전송 공격 (Replay Attack)

**공격**: 이전 핸드셰이크 메시지 재전송

**방어**:
```
각 메시지가 이전 메시지에 바인딩:
- SynAck → Syn의 해시 포함
- Ack → (Syn + SynAck)의 해시 포함

오래된 메시지는 해시 불일치로 거부
```

### 3. DoS 공격

#### 3.1 핸드셰이크 리소스 고갈

**공격**: 수많은 Syn 메시지로 서버 과부하

**방어**:
```rust
// 타임아웃으로 느린 핸드셰이크 중단
timeout(synchrony_bound, accept_connection()).await?;

// 동시 핸드셰이크 수 제한
let semaphore = Semaphore::new(MAX_CONCURRENT_HANDSHAKES);
let _permit = semaphore.acquire().await?;
```

#### 3.2 대용량 메시지 공격

**공격**: 매우 큰 메시지 전송으로 메모리 고갈

**방어**:
```rust
const MAX_MESSAGE_SIZE: usize = 16 * 1024 * 1024; // 16MB

let length = read_u32().await?;
if length > MAX_MESSAGE_SIZE {
    return Err(Error::MessageTooLarge);
}
```

### 4. 트래픽 분석 (Traffic Analysis)

**공격**: 암호화된 메시지의 크기와 타이밍 분석

**현재 상태**: Stream은 패딩을 제공하지 않음

**영향**:
```
공격자가 관찰 가능:
- 메시지 크기 (대략적인 내용 유추)
- 메시지 빈도 (활동 패턴)
- 통신 패턴 (누가 누구와 통신하는지)
```

**완화 방법** (애플리케이션 레벨):
```rust
// 메시지 패딩
fn pad_message(msg: &[u8], target_size: usize) -> Vec<u8> {
    let mut padded = msg.to_vec();
    padded.resize(target_size, 0);
    padded
}

// 더미 메시지 전송
async fn send_dummy_traffic() {
    loop {
        tokio::time::sleep(random_interval()).await;
        sender.send(&[0u8; 1024]).await?;
    }
}
```

### 5. Nonce 재사용 공격

**공격**: 동일한 (키, nonce) 쌍으로 두 메시지 암호화 시 평문 유출

**원리**:
```
C₁ = M₁ ⊕ Stream(key, nonce)
C₂ = M₂ ⊕ Stream(key, nonce)

C₁ ⊕ C₂ = (M₁ ⊕ Stream) ⊕ (M₂ ⊕ Stream)
         = M₁ ⊕ M₂

공격자가 M₁을 추측하면 M₂를 복구 가능!
```

**방어**:
```rust
// 엄격한 nonce 관리
let nonce = self.counter.fetch_add(1, Ordering::SeqCst);

// 수신 측에서 순서 검증
if received_nonce != self.expected_nonce {
    return Err(Error::NonceReused);
}
```

## 성능 분석

### 암호화 벤치마크

**ChaCha20-Poly1305 처리량** (단일 코어):

| 플랫폼 | 처리량 | 레이턴시 (1KB) |
|--------|--------|----------------|
| x86_64 (3GHz) | ~3.5 GB/s | ~0.3 μs |
| ARM (2GHz) | ~1.8 GB/s | ~0.6 μs |
| ARM (모바일) | ~800 MB/s | ~1.3 μs |

**비교: AES-GCM**:

| 플랫폼 | ChaCha20 | AES-GCM (AES-NI) | AES-GCM (소프트웨어) |
|--------|----------|------------------|----------------------|
| x86 (AES-NI) | 3.5 GB/s | 5.0 GB/s | 400 MB/s |
| ARM | 1.8 GB/s | 1.2 GB/s | 300 MB/s |

**결론**: AES-NI가 있으면 AES-GCM이 빠르지만, 없으면 ChaCha20이 훨씬 빠름

### 핸드셰이크 오버헤드

```
┌────────────────────────────┬──────────┬─────────┐
│ 단계                       │ 시간     │ 누적    │
├────────────────────────────┼──────────┼─────────┤
│ 임시 키쌍 생성 (X25519)    │ 50 μs    │ 50 μs   │
│ Syn 서명 (Ed25519)         │ 80 μs    │ 130 μs  │
│ 네트워크 RTT (Syn→SynAck)  │ 10 ms    │ 10.13 ms│
│ SynAck 서명 검증           │ 120 μs   │ 10.25 ms│
│ 공유 비밀 계산 (X25519)    │ 50 μs    │ 10.30 ms│
│ Ack 서명                   │ 80 μs    │ 10.38 ms│
│ 네트워크 RTT (Ack 전송)    │ 5 ms     │ 15.38 ms│
└────────────────────────────┴──────────┴─────────┘

총 핸드셰이크 시간: ~15-20ms (네트워크 의존적)
```

**최적화 기회**:
- Ed25519 서명을 미리 계산 (가능한 경우)
- 핸드셰이크 완료 전에 데이터 전송 시작 (0.5-RTT)

### 메시지 오버헤드

```
평문 크기: N 바이트

전송되는 데이터:
- 길이 필드: 4 바이트
- 암호문: N 바이트 (ChaCha20은 크기 불변)
- MAC 태그: 16 바이트

총: N + 20 바이트

오버헤드: 20 바이트 (고정)
비율: 20/N (작은 메시지일수록 비율 높음)

예시:
- 100 바이트 메시지: 20% 오버헤드
- 1KB 메시지: 2% 오버헤드
- 16KB 메시지: 0.1% 오버헤드
```

### 메모리 사용량

**연결당 메모리**:

```
Sender:
- 암호화 상태: ~256 바이트 (ChaCha20)
- 송신 버퍼: 4-8 KB (설정 가능)
- Nonce 카운터: 8 바이트

Receiver:
- 복호화 상태: ~256 바이트
- 수신 버퍼: 4-8 KB
- 예상 nonce: 8 바이트

총: ~8-16 KB/연결
```

**확장성**:

```
1,000 연결: ~8-16 MB
10,000 연결: ~80-160 MB
100,000 연결: ~800 MB - 1.6 GB
```

## 이론적 한계

### 제공하지 않는 보안 속성

#### 1. Future Secrecy

**정의**: Static key 유출 시 미래 세션도 보호

**현재 상태**: ❌ 제공하지 않음

**이유**:
```
공격자가 static_private_Alice를 탈취한 경우:
1. 새로운 연결 시작: Syn 전송
2. Alice의 SynAck 가로채기
3. Alice인 척 Ack 전송 (private key로 서명)
4. 미래 세션 복호화 가능
```

**해결책**: Key rotation 및 post-compromise security 메커니즘 필요 (예: Signal Protocol의 ratcheting)

#### 2. 메타데이터 보호

**노출되는 정보**:
- 피어의 공개키 (평문으로 전송)
- 메시지 크기
- 메시지 타이밍
- 연결 패턴

**완화 방법**:
- Tor/Mixnet으로 네트워크 계층 익명화
- 애플리케이션 레벨 패딩
- Cover traffic (더미 메시지)

#### 3. 서비스 거부 방어

**여전히 가능한 공격**:
- 대량 연결 시도
- 느린 핸드셰이크 (slowloris 스타일)
- 자원 고갈 공격

**완화 방법**:
- Rate limiting
- IP 기반 블랙리스팅
- Proof-of-work 챌린지

## 관련 표준 및 참고자료

### RFC 및 표준

- **RFC 7539**: ChaCha20 and Poly1305 for IETF Protocols
- **RFC 7748**: Elliptic Curves for Security (X25519)
- **RFC 8439**: ChaCha20-Poly1305 AEAD Construction

### 학술 논문

1. **"ChaCha, a variant of Salsa20"** - Daniel J. Bernstein
2. **"The Poly1305-AES message-authentication code"** - Daniel J. Bernstein
3. **"Curve25519: new Diffie-Hellman speed records"** - Daniel J. Bernstein

### 보안 분석

- **"A Security Analysis of the ChaCha20-Poly1305 AEAD"** (2014)
- **"On the Security of the TLS Protocol: A Systematic Analysis"** (2013)

## 다음 단계

1. **[코드 분석](./code-analysis.md)**으로 구현 세부사항 학습
2. **[실전 가이드](./practical-guide.md)**로 안전한 사용 방법 습득
3. **관련 Primitive**: [Cryptography](../../02-cryptography/cryptography/README.md)

---

**Sources**:
- [RFC 7539 - ChaCha20-Poly1305](https://tools.ietf.org/html/rfc7539)
- [RFC 7748 - X25519](https://tools.ietf.org/html/rfc7748)
- [Commonware Stream Documentation](https://docs.rs/commonware-stream/latest/commonware_stream/)
- [ChaCha20-Poly1305 Wikipedia](https://en.wikipedia.org/wiki/ChaCha20-Poly1305)
