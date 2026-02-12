# P2P Primitive (P2P 프리미티브)

Commonware의 P2P primitive는 인증된 피어들과 암호화된 연결을 통해 통신하는 기능을 제공합니다.

## 개요 (Overview)

P2P primitive는 고정된 피어 집합과의 안전하고 효율적인 통신을 가능하게 하는 네트워킹 계층입니다. 각 연결은 암호학적으로 인증되고 암호화되어 있으며, 다양한 네트워크 토폴로지와 배포 시나리오를 지원합니다.

**핵심 특징**:
- ✅ 인증된 피어 통신 (Authenticated peer communication)
- ✅ 암호화된 연결 (Encrypted connections)
- ✅ 유연한 네트워크 모드 (Discovery vs Lookup)
- ✅ Rate limiting 지원
- ✅ 우선순위 메시지 전송
- ✅ 테스트용 시뮬레이션 환경

## 상태 (Status)

⚠️ **ALPHA**: 프로덕션 사용 권장하지 않음. 주요 변경 및 불안정성 예상.

- **버전**: 0.0.65
- **라이선스**: MIT OR Apache-2.0
- **문서 커버리지**: 85.58%
- **저장소**: [commonwarexyz/monorepo](https://github.com/commonwarexyz/monorepo/tree/main/p2p)

## 핵심 개념 (Key Concepts)

### 1. 두 가지 네트워크 모드

P2P primitive는 배포 시나리오에 따라 두 가지 운영 모드를 제공합니다:

#### Discovery Mode (발견 모드)
**사용 시기**: 피어의 주소를 사전에 알 수 없는 경우

- Bootstrapper 노드를 통해 네트워크에 연결
- 피어 주소를 동적으로 발견
- 분산 환경에서 유용
- Public 블록체인 네트워크에 적합

```rust
// Discovery mode 예제 (pseudo-code)
let network = authenticated::discovery::Network::new(config)
    .with_bootstrappers(vec![bootstrapper_addr])
    .build();
```

#### Lookup Mode (조회 모드)
**사용 시기**: 피어의 주소를 사전에 알고 있는 경우

- 피어 식별자로 직접 조회
- 고정된 피어 집합
- 프라이빗 네트워크에 적합
- 더 빠른 연결 설정

```rust
// Lookup mode 예제 (pseudo-code)
let network = authenticated::lookup::Network::new(config)
    .with_known_peers(peer_registry)
    .build();
```

### 2. 핵심 Trait 인터페이스

P2P primitive는 5개의 핵심 trait을 통해 네트워킹 기능을 추상화합니다:

| Trait | 목적 | 주요 메서드 |
|-------|------|------------|
| **Sender** | 메시지 전송 (rate limiting 포함) | `send()` |
| **UnlimitedSender** | 무제한 메시지 전송 | `send()` |
| **Receiver** | 메시지 수신 | `recv()` |
| **Manager** | 피어 집합 관리 | `update()`, `peer_set()` |
| **Blocker** | 피어 차단 | `block()` |

### 3. 메시지 수신자 지정

메시지를 보낼 때 다양한 수신자 패턴을 지원합니다:

```rust
pub enum Recipients<P: PublicKey> {
    All,              // 모든 연결된 피어
    Some(Vec<P>),     // 특정 피어 목록
    One(P),           // 단일 피어
}
```

### 4. 주소 타입

P2P 네트워킹에서 사용되는 두 가지 주소 타입:

```rust
pub enum Address {
    // 동일한 주소로 송수신
    Symmetric(SocketAddr),

    // 다른 주소로 송수신 (NAT 환경)
    Asymmetric {
        ingress: Ingress,    // 수신 주소
        egress: SocketAddr,  // 송신 주소
    }
}

pub enum Ingress {
    Socket(SocketAddr),              // IP 기반
    Dns { host: Hostname, port: u16 } // DNS 기반
}
```

## 아키텍처 (Architecture)

```
┌─────────────────────────────────────────────┐
│           Application Layer                 │
│    (Your blockchain/consensus logic)        │
└────────────┬────────────────────────────────┘
             │ Uses traits:
             │ - Sender/Receiver
             │ - Manager/Blocker
             ▼
┌─────────────────────────────────────────────┐
│         P2P Primitive (Trait Layer)         │
│  ┌─────────────┬──────────────────────────┐ │
│  │  Sender     │  Receiver  │  Manager    │ │
│  │  Blocker    │  (traits)                │ │
│  └─────────────┴──────────────────────────┘ │
└────────────┬────────────────────────────────┘
             │ Implemented by:
             ├─> Authenticated (프로덕션)
             └─> Simulated (테스트)
             ▼
┌─────────────────────────────────────────────┐
│        Implementation Layer                 │
│  ┌──────────────────┬──────────────────┐   │
│  │  Authenticated   │   Simulated      │   │
│  │  ├─ Discovery    │   - Latency      │   │
│  │  └─ Lookup       │   - Drops        │   │
│  │                  │   - Corruption   │   │
│  └──────────────────┴──────────────────┘   │
└────────────┬────────────────────────────────┘
             │ Depends on:
             ├─> commonware-stream (연결 관리)
             ├─> commonware-cryptography (인증)
             └─> commonware-runtime (비동기)
             ▼
┌─────────────────────────────────────────────┐
│         Lower-Level Primitives              │
│  Stream │ Cryptography │ Runtime           │
└─────────────────────────────────────────────┘
```

## 주요 구성 요소 (Main Components)

### Authenticated Module
프로덕션용 인증 네트워크 구현:

- **Discovery**: Bootstrapper 기반 피어 발견
- **Lookup**: 사전 정의된 피어 조회
- **Data**: 피어 데이터 관리
- **Mailbox**: 메시지 큐 관리
- **Relay**: 피어 간 릴레이

### Simulated Module
테스트용 네트워크 시뮬레이션:

- **Network**: 시뮬레이션 네트워크 코어
- **Oracle**: 동적 네트워크 수정 인터페이스
- **Bandwidth**: 대역폭 제약 시뮬레이션
- **Metrics**: 성능 메트릭 수집

### Types Module
공통 타입 정의:

- **Address**: 피어 주소 (Symmetric/Asymmetric)
- **Ingress**: 연결 주소 (Socket/DNS)

## 빠른 시작 (Quick Start)

### 기본 사용 패턴

```rust
use commonware_p2p::{Sender, Receiver, Recipients};

// 1. 네트워크 생성 (authenticated 또는 simulated)
let (mut sender, mut receiver, manager, blocker) =
    create_network(config).await?;

// 2. 메시지 전송
let message = b"Hello, peer!";
let failed = sender.send(
    Recipients::All,
    message,
    false, // priority
).await?;

// 3. 메시지 수신
let (sender_public_key, received_data) = receiver.recv().await?;
println!("Received from {:?}: {:?}", sender_public_key, received_data);

// 4. 피어 관리
manager.update(peer_set_id, new_peers).await;

// 5. 피어 차단
blocker.block(malicious_peer_key).await;
```

## 성능 특성 (Performance Characteristics)

### Authenticated Network
- **연결 설정**: ~100-500ms (핸드셰이크 포함)
- **메시지 지연**: 네트워크 지연 + 암호화 오버헤드 (~1-5ms)
- **처리량**: 수만 msg/sec (하드웨어 의존)
- **동시 연결**: 수백~수천 피어

### Simulated Network
- **결정론적 실행**: 재현 가능한 메시지 순서
- **대역폭 시뮬레이션**: Max-min fairness 할당
- **Zero 오버헤드**: 제약이 없을 때

## 사용 사례 (Use Cases)

| 시나리오 | 추천 모드 | 이유 |
|---------|----------|------|
| Public 블록체인 | Discovery | 동적 피어 발견 필요 |
| Private 네트워크 | Lookup | 고정된 피어 집합 |
| 테스트 | Simulated | 결정론적 실행 |
| 검증자 네트워크 | Lookup | 알려진 검증자 |
| Full 노드 네트워크 | Discovery | 동적 참여/탈퇴 |

## 의존성 (Dependencies)

P2P primitive는 다음 Commonware primitive에 의존합니다:

```
p2p
 ├── stream (연결 관리, 핸드셰이크)
 ├── cryptography (키 교환, 서명)
 ├── runtime (비동기 실행)
 ├── codec (직렬화/역직렬화)
 └── utils (헬퍼 함수)
```

## 보안 고려사항 (Security Considerations)

1. **인증 (Authentication)**: 모든 피어는 공개키로 인증
2. **암호화 (Encryption)**: 모든 연결은 암호화됨
3. **Rate Limiting**: DoS 공격 방지
4. **피어 차단 (Blocking)**: 악의적인 피어 격리
5. **핸드셰이크 검증**: MITM 공격 방지

## 다음 단계 (Next Steps)

1. **[코드 분석](./code-analysis.md)**: Trait 정의 및 구현 상세 분석
2. **[이론적 배경](./theory.md)**: P2P 네트워킹 및 Gossip 프로토콜 이론
3. **[실용 가이드](./practical-guide.md)**: 실전 사용법 및 모범 사례

## 관련 문서 (Related Documentation)

- [Stream Primitive](../stream/README.md) - 하위 계층 연결 관리
- [Broadcast Primitive](../broadcast/README.md) - 상위 계층 메시지 전파
- [Cryptography Primitive](../../02-cryptography/cryptography/README.md) - 암호화 기초
- [Runtime Primitive](../../01-foundations/runtime/README.md) - 비동기 실행

## 참조 (References)

**소스 코드**:
- [GitHub: commonwarexyz/monorepo/p2p](https://github.com/commonwarexyz/monorepo/tree/main/p2p)
- [Docs.rs: commonware-p2p](https://docs.rs/commonware-p2p)
- [Crates.io: commonware-p2p](https://crates.io/crates/commonware-p2p)

**추가 자료**:
- [Commonware 소개](https://commonware.xyz/blogs/introducing-commonware)
- [Anti-Framework Philosophy](../../00-introduction/anti-framework-philosophy.md)

---

**학습 시간**: 6-8시간
**난이도**: ⭐⭐⭐☆☆ (중상급)
**중요도**: ⭐⭐⭐⭐⭐ (필수 - 모든 네트워킹 기반)
