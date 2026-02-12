# Stream Primitive 개요

**Stream**은 Commonware의 네트워킹 계층에서 **암호화된 point-to-point 통신**을 제공하는 primitive입니다. 두 피어 간의 안전하고 인증된 메시지 교환을 담당합니다.

## 왜 Stream Primitive가 필요한가?

블록체인 네트워크에서는 **보안이 중요한 직접 통신**이 필수적입니다:

- 합의 노드 간 메시지 교환
- 트랜잭션 릴레이
- 블록 동기화
- 피어 간 프라이빗 통신

이러한 통신은 다음을 보장해야 합니다:

1. **기밀성(Confidentiality)**: 메시지 내용이 외부에 노출되지 않음
2. **무결성(Integrity)**: 메시지가 변조되지 않음
3. **인증(Authentication)**: 통신 상대방의 신원 확인
4. **재전송 공격 방지(Replay Protection)**: 이전 메시지의 재사용 차단

## 핵심 개념

### 1. 암호화 프로토콜

Stream은 현대적인 암호화 기법을 조합하여 안전한 통신 채널을 구축합니다:

| 구성 요소 | 기술 | 역할 |
|----------|------|------|
| **대칭 암호화** | ChaCha20-Poly1305 | 메시지 암호화 및 인증 |
| **키 교환** | X25519 (ECDH) | 임시 공유 비밀 생성 |
| **서명** | Static key signatures | 피어 신원 인증 |
| **핸드셰이크** | 3-way protocol | 연결 설정 및 검증 |

### 2. 핵심 타입

```rust
// 연결 설정
pub async fn dial(config: Config) -> Result<(Sender, Receiver)>;
pub async fn listen(config: Config) -> Result<(PublicKey, Sender, Receiver)>;

// 메시지 송수신
pub struct Sender { /* 암호화된 메시지 전송 */ }
pub struct Receiver { /* 암호화된 메시지 수신 */ }
```

**Dial vs Listen**:
- `dial()`: 클라이언트 역할, 연결을 시작하는 피어
- `listen()`: 서버 역할, 연결을 수락하는 피어

### 3. 통신 흐름

```
Dialer (클라이언트)                    Listener (서버)
      |                                       |
      |  [1] Syn (공개키 + 서명)              |
      |-------------------------------------->|
      |                                       | (검증 및 수락 여부 결정)
      |  [2] SynAck (응답 + 서명)             |
      |<--------------------------------------|
      |  [3] Ack (최종 확인)                  |
      |-------------------------------------->|
      |                                       |
      |  [암호화된 메시지 교환]               |
      |<------------------------------------->|
```

## 주요 특징

### ✅ 제공하는 보안 속성

| 속성 | 설명 |
|------|------|
| **상호 인증** | 양쪽 피어의 신원을 static key로 검증 |
| **Forward Secrecy** | 임시 키로 암호화, 과거 세션 보호 |
| **재전송 공격 방지** | 핸드셰이크 transcript 바인딩 |
| **타임아웃 보호** | 핸드셰이크 완료 시간 제한 |
| **메시지 무결성** | Poly1305 MAC으로 변조 탐지 |

### ⚠️ 제공하지 않는 속성

| 제한 사항 | 이유 및 영향 |
|-----------|--------------|
| **피어 익명성** | 핸드셰이크 중 공개키가 평문으로 노출 |
| **트래픽 분석 저항** | 메시지 크기가 그대로 노출됨 |
| **Future Secrecy** | Static key 유출 시 미래 세션도 노출 |
| **0-RTT 재개** | 매번 전체 핸드셰이크 필요 |

## 사용 사례

### 1. 합의 프로토콜 통신

```
Validator A ----------[Stream]---------- Validator B
            (암호화된 합의 메시지)
```

- 합의 투표 메시지
- 블록 제안 전송
- 검증자 간 조정

### 2. P2P 네트워크 기반

Stream은 P2P primitive 위에서 동작하여 **암호화 계층**을 추가합니다:

```
Application Layer (Consensus, Storage)
         ↓
    Stream (암호화)
         ↓
    P2P (라우팅)
         ↓
    Runtime (비동기 I/O)
```

### 3. 프라이빗 채널

- 검증자 간 프라이빗 트랜잭션 공유
- 민감한 상태 동기화
- 인증된 관리 명령

## 주요 문서

이 디렉토리에는 다음 문서들이 포함되어 있습니다:

1. **[code-analysis.md](./code-analysis.md)** - 코드 구조 및 구현 상세 분석
   - `dial()` 및 `listen()` 구현
   - `Sender`/`Receiver` 내부 구조
   - 핸드셰이크 프로토콜 상세
   - 암호화 레이어 분석

2. **[theory.md](./theory.md)** - 암호화 이론 배경
   - ChaCha20-Poly1305 AEAD 설명
   - X25519 타원곡선 Diffie-Hellman
   - 인증 암호화(Authenticated Encryption)
   - 핸드셰이크 보안 속성
   - Mermaid 시퀀스 다이어그램

3. **[practical-guide.md](./practical-guide.md)** - 실전 사용 가이드
   - 암호화된 연결 설정 방법
   - 에러 처리 패턴
   - 성능 고려사항
   - P2P와의 통합

## 빠른 시작

### Dialer (연결 시작)

```rust
use commonware_stream::{dial, Config};
use commonware_cryptography::Scheme;

let config = Config {
    scheme: Ed25519::new(),
    signer: my_keypair,
    peer_id: remote_peer_public_key,
    namespace: b"my-app",
    stream: tcp_connection,
    synchrony_bound: Duration::from_secs(10),
};

let (sender, receiver) = dial(config).await?;

// 암호화된 메시지 전송
sender.send(b"Hello, encrypted world!").await?;
```

### Listener (연결 수락)

```rust
use commonware_stream::{listen, Config};

let config = Config {
    scheme: Ed25519::new(),
    signer: my_keypair,
    namespace: b"my-app",
    stream: tcp_connection,
    synchrony_bound: Duration::from_secs(10),
    // validator: 연결 수락 여부를 결정하는 콜백
    validator: |peer_id| {
        // 허용된 피어인지 확인
        allowed_peers.contains(&peer_id)
    },
};

let (peer_id, sender, receiver) = listen(config).await?;
println!("Accepted connection from: {:?}", peer_id);

// 암호화된 메시지 수신
let msg = receiver.recv().await?;
```

## 설정 파라미터

| 파라미터 | 타입 | 설명 |
|----------|------|------|
| `scheme` | `Scheme` | 서명 알고리즘 (예: Ed25519) |
| `signer` | `Signer` | 로컬 피어의 키쌍 |
| `peer_id` | `PublicKey` | 원격 피어의 공개키 (dial만) |
| `namespace` | `&[u8]` | 애플리케이션별 구분자 |
| `stream` | `AsyncRead + AsyncWrite` | 하위 전송 계층 |
| `synchrony_bound` | `Duration` | 핸드셰이크 타임아웃 |
| `validator` | `Fn(PublicKey) -> bool` | 연결 수락 검증 (listen만) |

## 성능 특성

| 메트릭 | 값 | 비고 |
|--------|-----|------|
| 핸드셰이크 오버헤드 | ~1-2 RTT | X25519 키 교환 + 서명 검증 |
| 암호화 처리량 | ~3-5 GB/s | CPU 의존적 (ChaCha20) |
| 인증 오버헤드 | 16 bytes/메시지 | Poly1305 MAC 태그 |
| 메모리 사용량 | ~8KB/연결 | 버퍼 및 암호화 상태 |

**참고**: ChaCha20은 AES-NI가 없는 환경에서 AES보다 빠릅니다.

## 다른 Primitive와의 관계

```
Application (Consensus, Storage)
         ↓
    Stream (암호화된 통신)
         ↓
    P2P (피어 발견 및 라우팅)
         ↓
    Runtime (비동기 I/O)
         ↓
    Cryptography (서명/검증)
```

**의존성**:
- **Runtime**: 비동기 I/O 및 타이머
- **Cryptography**: 키 교환, 서명, 암호화
- **P2P**: 하위 전송 계층 (선택적)

## 다음 단계

1. **[코드 분석](./code-analysis.md)**으로 구현 상세 이해
2. **[이론 배경](./theory.md)**으로 암호화 원리 학습
3. **[실전 가이드](./practical-guide.md)**로 통합 방법 습득
4. **관련 Primitive**: [P2P](../p2p/README.md), [Broadcast](../broadcast/README.md)

## 관련 링크

- [Commonware Stream API 문서](https://docs.rs/commonware-stream/latest/commonware_stream/)
- [ChaCha20-Poly1305 설명](https://en.wikipedia.org/wiki/ChaCha20-Poly1305)
- [X25519 키 교환](https://cr.yp.to/ecdh.html)
- [Commonware 아키텍처 개요](../../00-introduction/architecture-overview.md)

---

**학습 시간**: 5-7시간
**난이도**: ⭐⭐⭐☆☆ (중상급)
**중요도**: ⭐⭐⭐⭐⭐ (필수)

**Sources**:
- [Commonware Stream API Documentation](https://docs.rs/commonware-stream/latest/commonware_stream/)
- [ChaCha20-Poly1305 Wikipedia](https://en.wikipedia.org/wiki/ChaCha20-Poly1305)
