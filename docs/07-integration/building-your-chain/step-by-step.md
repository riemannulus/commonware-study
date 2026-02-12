# 단계별 가이드: 블록체인 구축하기

이 가이드는 Commonware를 사용하여 **처음부터 끝까지** 블록체인을 구축하는 7단계 프로세스를 제공합니다.

> **중요**: 이 가이드는 [Alto 블록체인](https://github.com/commonwarexyz/alto)의 실제 구현 패턴을 기반으로 합니다.

## 전체 흐름

```
Step 1: 프로젝트 설정
   ↓
Step 2: Types 정의 (Block, Consensus Scheme)
   ↓
Step 3: Application 구현 (commonware_consensus::Application)
   ↓
Step 4: Engine 구현 (Actor 조합)
   ↓
Step 5: P2P 네트워킹 설정 (authenticated::Network)
   ↓
Step 6: 전체 통합 (Validator binary)
   ↓
Step 7: 테스트 작성 (deterministic::Runner)
```

---

## Step 1: 프로젝트 설정

### 1.1 새 Cargo 프로젝트 생성

```bash
cargo new my-blockchain
cd my-blockchain
```

### 1.2 디렉토리 구조 설계

Alto 패턴을 따른 구조:

```
my-blockchain/
├── Cargo.toml
├── chain/                    # 핵심 블록체인 구현
│   ├── Cargo.toml
│   └── src/
│       ├── lib.rs           # 설정 및 테스트
│       ├── bin/
│       │   └── validator.rs # Validator 진입점
│       ├── engine.rs        # Actor 조합
│       └── application.rs   # State machine
├── types/                    # 공유 타입 정의
│   ├── Cargo.toml
│   └── src/
│       ├── lib.rs
│       ├── block.rs
│       └── consensus.rs
└── config.yaml              # 노드 설정
```

### 1.3 Cargo.toml 의존성

`chain/Cargo.toml`:

```toml
[package]
name = "my-chain"
version = "0.1.0"
edition = "2021"

[[bin]]
name = "validator"
path = "src/bin/validator.rs"

[dependencies]
# 공유 타입
my-types = { path = "../types" }

# Commonware Core
commonware-runtime = "0.2"
commonware-codec = "0.2"
commonware-utils = "0.2"
commonware-macros = "0.2"

# Cryptography
commonware-cryptography = "0.2"

# Networking
commonware-p2p = "0.2"
commonware-stream = "0.2"
commonware-broadcast = "0.2"
commonware-resolver = "0.2"

# Storage
commonware-storage = "0.2"

# Consensus
commonware-consensus = "0.2"

# Utilities
bytes = "1.7"
futures = "0.3"
governor = "0.10"
prometheus-client = "0.23"
rand = "0.8"
tracing = "0.1"
tracing-subscriber = "0.3"

[dev-dependencies]
# 결정론적 테스트용
```

`types/Cargo.toml`:

```toml
[package]
name = "my-types"
version = "0.1.0"
edition = "2021"

[dependencies]
commonware-codec = "0.2"
commonware-cryptography = "0.2"
bytes = "1.7"
```

---

## Step 2: Types 정의

### 2.1 Consensus Scheme 정의

`types/src/consensus.rs`:

```rust
use commonware_cryptography::{bls12381, ed25519};

/// BLS12-381 threshold signatures with ed25519 public keys
///
/// Alto와 동일한 패턴:
/// - Validator 신원: ed25519 public key
/// - 합의 서명: BLS12-381 threshold (효율적인 집계)
pub type Scheme = bls12381::Scheme<ed25519::PublicKey>;

/// 합의에서 사용하는 타입 별칭
pub type PublicKey = ed25519::PublicKey;
pub type Signature = bls12381::Signature;
pub type Notarization = commonware_consensus::Notarization<Scheme>;
pub type Finalization = commonware_consensus::Finalization<Scheme>;
```

### 2.2 Block 구조 정의

`types/src/block.rs`:

```rust
use bytes::{Buf, BufMut};
use commonware_codec::{Decode, Encode, EncodeSize, FixedSize, Read, Result, Write};
use commonware_cryptography::sha256::{Digest, DIGEST_LENGTH};

/// Minimal 블록 구조 (Alto 패턴)
///
/// 블록체인의 핵심만 포함:
/// - parent: 이전 블록 해시
/// - height: 블록 높이
/// - timestamp: 생성 시간
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Block {
    /// 이전 블록의 digest
    pub parent: Digest,
    /// 블록 높이 (0부터 시작)
    pub height: u64,
    /// 블록 생성 타임스탬프 (밀리초)
    pub timestamp: u64,
    /// 사전 계산된 digest (캐싱)
    digest: Digest,
}

impl Block {
    pub fn new(parent: Digest, height: u64, timestamp: u64) -> Self {
        let mut block = Self {
            parent,
            height,
            timestamp,
            digest: Digest::default(),
        };
        block.digest = block.compute_digest();
        block
    }

    pub fn digest(&self) -> Digest {
        self.digest
    }

    fn compute_digest(&self) -> Digest {
        use commonware_cryptography::sha256::hash;
        let mut data = Vec::with_capacity(DIGEST_LENGTH + 16);
        data.extend_from_slice(&self.parent);
        data.extend_from_slice(&self.height.to_be_bytes());
        data.extend_from_slice(&self.timestamp.to_be_bytes());
        hash(&data)
    }
}

/// Genesis 블록
pub fn genesis() -> Block {
    use commonware_cryptography::sha256::hash;
    // Alto와 동일: SHA256("commonware is neat")
    let genesis_digest = hash(b"commonware is neat");
    Block::new(genesis_digest, 0, 0)
}

// Codec 구현
impl FixedSize for Block {
    const SIZE: usize = DIGEST_LENGTH + 8 + 8 + DIGEST_LENGTH;
}

impl Write for Block {
    fn write(&self, buf: &mut impl BufMut) {
        buf.put_slice(&self.parent);
        buf.put_u64(self.height);
        buf.put_u64(self.timestamp);
        buf.put_slice(&self.digest);
    }
}

impl Read for Block {
    type Cfg = ();
    fn read_cfg(buf: &mut impl Buf, _: &()) -> Result<Self> {
        let mut parent = [0u8; DIGEST_LENGTH];
        buf.copy_to_slice(&mut parent);
        let height = buf.get_u64();
        let timestamp = buf.get_u64();
        let mut digest = [0u8; DIGEST_LENGTH];
        buf.copy_to_slice(&mut digest);

        Ok(Self { parent, height, timestamp, digest })
    }
}

impl Encode for Block {}
impl Decode for Block {}
```

### 2.3 상수 및 유틸리티

`types/src/lib.rs`:

```rust
pub mod block;
pub mod consensus;

pub use block::{genesis, Block};
pub use consensus::{Finalization, Notarization, PublicKey, Scheme, Signature};

/// 네임스페이스 (서명 도메인 분리)
pub const NAMESPACE: &[u8] = b"my-blockchain-v1";

/// Epoch 설정 (validator set 변경 주기)
/// Alto는 단순화를 위해 무한 epoch 사용
pub const EPOCH: u64 = 0;
pub const EPOCH_LENGTH: u64 = u64::MAX;

/// 통신 채널 ID
pub const CHANNEL_CONSENSUS: u8 = 0;
pub const CHANNEL_RECOVERED: u8 = 1;
pub const CHANNEL_RESOLVER: u8 = 2;
pub const CHANNEL_BROADCAST: u8 = 3;
pub const CHANNEL_MARSHAL: u8 = 4;
```

---

## Step 3: Application 구현

### 3.1 Application trait 구현

`chain/src/application.rs`:

```rust
use commonware_consensus::{Application, Commitable, Digestible, Heightable};
use commonware_cryptography::sha256::Digest;
use my_types::{genesis, Block};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// Minimal Application 구현
///
/// 실제 상태 머신 로직 없이 consensus 메커니즘만 시연
pub struct MyApplication {
    /// 동기화 시간 허용 범위 (500ms)
    synchrony_bound: Duration,
}

impl MyApplication {
    pub fn new() -> Self {
        Self {
            synchrony_bound: Duration::from_millis(500),
        }
    }

    fn current_time_ms(&self) -> u64 {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_millis() as u64
    }
}

impl Application for MyApplication {
    type Context = ();

    /// Genesis 블록 반환
    fn genesis(&self) -> (Digest, u64) {
        let g = genesis();
        (g.digest(), g.height)
    }

    /// 새 블록 제안 (Leader가 호출)
    fn propose(&mut self, parent: Digest, height: u64, _context: Self::Context) -> Block {
        let timestamp = self.current_time_ms();
        Block::new(parent, height, timestamp)
    }

    /// 블록 검증 (모든 validator가 호출)
    fn verify(&self, parent: Digest, block: &Block) -> bool {
        // 1. Parent 일치 확인
        if block.parent != parent {
            tracing::warn!("Parent mismatch");
            return false;
        }

        // 2. Timestamp 검증 (미래 블록 방지)
        let now = self.current_time_ms();
        let bound = self.synchrony_bound.as_millis() as u64;

        if block.timestamp > now + bound {
            tracing::warn!(
                block_time = block.timestamp,
                current = now,
                "Block timestamp too far in future"
            );
            return false;
        }

        true
    }
}

// 필수 trait 구현
impl Digestible for Block {
    fn digest(&self) -> Digest {
        self.digest()
    }
}

impl Heightable for Block {
    fn height(&self) -> u64 {
        self.height
    }
}

impl Commitable for Block {
    fn parent(&self) -> Digest {
        self.parent
    }
}
```

---

## Step 4: Engine 구현

### 4.1 Actor 조합

`chain/src/engine.rs`:

```rust
use commonware_broadcast::buffered;
use commonware_consensus::{simplex, marshal, Marshaled};
use commonware_runtime::{Clock, Metrics, Spawner, Storage};
use commonware_storage::archive::immutable;
use futures::future::try_join_all;
use my_types::{Block, Finalization, Notarization, Scheme, NAMESPACE};
use rand::{CryptoRng, Rng};
use std::time::Duration;

use crate::application::MyApplication;

/// Engine: 모든 actor를 조합하는 핵심 구조체
///
/// Alto 패턴: 4개의 concurrent actor
/// 1. Buffer - 메시지 버퍼링
/// 2. Marshal - 상태 조율
/// 3. Marshaled - Application 래퍼
/// 4. Consensus (Simplex) - BFT 합의
pub struct Engine<E> {
    context: E,
    scheme: Scheme,
    application: MyApplication,
}

impl<E> Engine<E>
where
    E: Clock + Rng + CryptoRng + Spawner + Storage + Metrics + Clone + Send + 'static,
{
    pub fn new(context: E, scheme: Scheme) -> Self {
        Self {
            context,
            scheme,
            application: MyApplication::new(),
        }
    }

    pub async fn run(
        self,
        pending_receiver: buffered::Receiver<E>,
        pending_sender: buffered::Sender<E>,
        // ... 추가 채널들
    ) -> Result<(), Box<dyn std::error::Error>> {
        let ctx = self.context.clone();

        // 1. Storage 초기화 (Freezer tables)
        let finalizations_archive = immutable::Archive::init(
            ctx.clone(),
            immutable::Config {
                partition: "finalizations".to_string(),
                ..Default::default()
            },
        ).await?;

        let blocks_archive = immutable::Archive::init(
            ctx.clone(),
            immutable::Config {
                partition: "blocks".to_string(),
                ..Default::default()
            },
        ).await?;

        // 2. Marshal Actor 생성
        let (marshal, marshaled) = marshal::Actor::new(
            ctx.clone(),
            marshal::Config {
                scheme: self.scheme.clone(),
                finalizations: finalizations_archive,
                blocks: blocks_archive,
                ..Default::default()
            },
        );

        // 3. Marshaled Application 래퍼
        let marshaled_app = Marshaled::new(marshaled, self.application);

        // 4. Simplex Consensus Engine 생성
        let consensus = simplex::Engine::new(
            ctx.clone(),
            simplex::Config {
                namespace: NAMESPACE.to_vec(),
                scheme: self.scheme,
                automaton: marshaled_app.clone(),
                relay: marshaled_app.clone(),
                leader_timeout: Duration::from_secs(1),
                notarization_timeout: Duration::from_secs(2),
                finalization_timeout: Duration::from_secs(2),
                activity_timeout: Duration::from_secs(10),
                skip_timeout: Duration::from_secs(5),
                ..Default::default()
            },
        );

        // 5. Buffer Engine 생성
        let buffer = buffered::Engine::new(
            ctx.clone(),
            buffered::Config {
                pending: pending_receiver,
                ..Default::default()
            },
        );

        // 6. 모든 actor를 병렬 실행
        // Fail-stop: 하나라도 실패하면 전체 중단
        let buffer_handle = ctx.clone().spawn(|_| buffer.run());
        let marshal_handle = ctx.clone().spawn(|_| marshal.run());
        let consensus_handle = ctx.clone().spawn(|_| consensus.run());

        try_join_all(vec![buffer_handle, marshal_handle, consensus_handle]).await?;

        Ok(())
    }
}
```

---

## Step 5: P2P 네트워킹 설정

### 5.1 Validator Binary

`chain/src/bin/validator.rs`:

```rust
use commonware_p2p::authenticated;
use commonware_runtime::{tokio, Runner, Spawner, Clock, Metrics};
use governor::Quota;
use my_chain::Engine;
use my_types::{Scheme, PublicKey, NAMESPACE, EPOCH, CHANNEL_CONSENSUS};
use std::net::SocketAddr;
use std::num::NonZeroU32;
use std::path::PathBuf;

#[derive(Debug)]
struct Config {
    /// 로컬 바인드 주소
    listen_addr: SocketAddr,
    /// 데이터 디렉토리
    directory: PathBuf,
    /// Worker 스레드 수
    worker_threads: usize,
    /// 메시지 백로그
    message_backlog: usize,
    /// Validator 참가자 목록
    participants: Vec<PublicKey>,
    /// BLS polynomial share (DKG에서 생성)
    polynomial_share: Vec<u8>,
}

fn main() {
    // 로깅 설정
    tracing_subscriber::fmt()
        .with_max_level(tracing::Level::INFO)
        .init();

    // 설정 로드 (실제로는 파일이나 CLI에서)
    let config = load_config();

    // Tokio Runtime 설정
    let runtime_cfg = tokio::Config::default()
        .with_worker_threads(config.worker_threads)
        .with_storage_directory(config.directory.clone())
        .with_tcp_nodelay(Some(true));

    let runner = tokio::Runner::new(runtime_cfg);

    // 런타임 시작
    runner.start(|context| async move {
        run_validator(context, config).await
    });
}

async fn run_validator<E>(context: E, config: Config)
where
    E: Spawner + Clock + Metrics + Clone + Send + 'static,
{
    // 1. BLS Scheme 생성
    let scheme = Scheme::new(
        NAMESPACE,
        config.participants.clone(),
        &config.polynomial_share,
    ).expect("Failed to create scheme");

    // 2. P2P 네트워크 설정
    let p2p_cfg = authenticated::Config {
        address: config.listen_addr,
        ..Default::default()
    };

    let (mut network, mut oracle) = authenticated::Network::new(
        context.clone(),
        p2p_cfg,
    );

    // 3. Validator set 등록
    oracle.update(EPOCH, config.participants.clone()).await;

    // 4. 통신 채널 등록 (Rate limiting 포함)
    let rate = Quota::per_second(NonZeroU32::new(128).unwrap());
    let backlog = config.message_backlog;

    let (pending_sender, pending_receiver) = network.register(
        CHANNEL_CONSENSUS,
        rate,
        backlog,
    );

    // 추가 채널들...
    // let (recovered_sender, recovered_receiver) = network.register(CHANNEL_RECOVERED, ...);
    // let (resolver_sender, resolver_receiver) = network.register(CHANNEL_RESOLVER, ...);
    // let (broadcast_sender, broadcast_receiver) = network.register(CHANNEL_BROADCAST, ...);
    // let (marshal_sender, marshal_receiver) = network.register(CHANNEL_MARSHAL, ...);

    // 5. 네트워크 시작
    let network_handle = context.clone().spawn(|_| network.run());

    // 6. Engine 생성 및 실행
    let engine = Engine::new(context.clone(), scheme);
    let engine_handle = context.clone().spawn(|_| {
        engine.run(pending_receiver, pending_sender)
    });

    tracing::info!(
        addr = %config.listen_addr,
        validators = config.participants.len(),
        "Validator started"
    );

    // 7. 모든 컴포넌트 대기
    futures::future::try_join_all(vec![network_handle, engine_handle])
        .await
        .expect("Validator failed");
}

fn load_config() -> Config {
    // 실제 구현에서는 YAML/TOML 파일이나 CLI에서 로드
    todo!("Load config from file")
}
```

---

## Step 6: 전체 통합

### 6.1 라이브러리 모듈

`chain/src/lib.rs`:

```rust
pub mod application;
pub mod engine;

pub use application::MyApplication;
pub use engine::Engine;

/// 테스트용 설정
#[cfg(test)]
pub mod tests {
    use super::*;
    use commonware_runtime::{deterministic, Runner, Spawner};
    use my_types::{Scheme, PublicKey};

    /// 결정론적 테스트 환경 생성
    pub fn create_test_env(seed: u64, n_validators: usize) {
        let cfg = deterministic::Config::default()
            .with_seed(seed);

        let runner = deterministic::Runner::new(cfg);

        runner.start(|context| async move {
            // 테스트 로직
            println!("Test environment ready with {} validators", n_validators);
        });
    }
}
```

### 6.2 설정 파일 예시

`config.yaml`:

```yaml
# Validator 설정
validator:
  listen_addr: "0.0.0.0:8080"
  metrics_port: 9090
  directory: "/var/lib/my-blockchain"
  worker_threads: 4

# 네트워크 설정
network:
  message_backlog: 16384
  max_peers: 50

# 참가자 목록 (ed25519 public keys)
participants:
  - "abc123..."
  - "def456..."
  - "ghi789..."

# BLS 설정 (DKG에서 생성)
bls:
  polynomial_share: "..."
```

---

## Step 7: 테스트 작성

### 7.1 결정론적 테스트

`chain/tests/integration.rs`:

```rust
use commonware_runtime::{deterministic, Runner, Spawner, Clock};
use my_chain::{Engine, MyApplication};
use my_types::{genesis, Block};
use std::time::Duration;

#[test]
fn test_genesis_block() {
    let g = genesis();
    assert_eq!(g.height, 0);
    assert_eq!(g.timestamp, 0);
}

#[test]
fn test_block_verification() {
    let cfg = deterministic::Config::default()
        .with_seed(12345);

    let runner = deterministic::Runner::new(cfg);

    runner.start(|context| async move {
        let app = MyApplication::new();

        // Genesis
        let (genesis_digest, genesis_height) = app.genesis();
        assert_eq!(genesis_height, 0);

        // 새 블록 제안
        let block = app.propose(genesis_digest, 1, ());
        assert_eq!(block.height, 1);
        assert_eq!(block.parent, genesis_digest);

        // 검증
        assert!(app.verify(genesis_digest, &block));

        // 잘못된 parent로 검증 실패
        let wrong_parent = [0u8; 32];
        assert!(!app.verify(wrong_parent, &block));
    });
}

#[test]
fn test_deterministic_consensus_simulation() {
    // 여러 번 실행해도 동일한 결과
    for seed in [1, 2, 3] {
        let cfg = deterministic::Config::default()
            .with_seed(seed)
            .with_timeout(Duration::from_secs(60));

        let runner = deterministic::Runner::new(cfg);

        runner.start(|context| async move {
            // 시뮬레이션된 시간 - 실제 시간 경과 없음
            context.sleep(Duration::from_secs(3600)).await;

            // 1시간 후의 상태 검증
            // ...
        });
    }
}

#[test]
fn test_network_partition_recovery() {
    let cfg = deterministic::Config::default()
        .with_seed(42);

    let runner = deterministic::Runner::new(cfg);

    runner.start(|context| async move {
        // TODO: 네트워크 파티션 시뮬레이션
        // deterministic runtime으로 재현 가능한 테스트
    });
}
```

### 7.2 성능 벤치마크

```rust
#[cfg(test)]
mod benchmarks {
    use super::*;
    use std::time::Instant;

    #[test]
    #[ignore] // cargo test -- --ignored
    fn benchmark_block_creation() {
        let app = MyApplication::new();
        let (genesis_digest, _) = app.genesis();

        let start = Instant::now();
        let iterations = 10_000;

        for i in 0..iterations {
            let _ = app.propose(genesis_digest, i + 1, ());
        }

        let elapsed = start.elapsed();
        println!(
            "Created {} blocks in {:?} ({:.2} blocks/sec)",
            iterations,
            elapsed,
            iterations as f64 / elapsed.as_secs_f64()
        );
    }
}
```

---

## 다음 단계

이제 기본적인 블록체인 구조가 완성되었습니다. 다음으로:

1. **[Best Practices](./best-practices.md)** - 프로덕션 준비를 위한 고급 주제
2. **[Alto 분석](../alto-walkthrough/README.md)** - 실제 구현 참조
3. **트랜잭션 추가** - `MyApplication`에 실제 상태 전환 로직 구현
4. **Validator Set 변경** - `commonware-reshare`로 DKG 구현

---

## 핵심 요약

| 컴포넌트 | Commonware Primitive | 역할 |
|----------|---------------------|------|
| Runtime | `commonware_runtime::tokio` | 비동기 실행 환경 |
| Types | `commonware_codec` | 직렬화/역직렬화 |
| Crypto | `commonware_cryptography::bls12381` | Threshold signatures |
| Network | `commonware_p2p::authenticated` | 인증된 P2P 통신 |
| Buffer | `commonware_broadcast::buffered` | 메시지 버퍼링 |
| Storage | `commonware_storage::archive::immutable` | 불변 데이터 저장 |
| Consensus | `commonware_consensus::simplex` | BFT 합의 |
| Marshal | `commonware_consensus::marshal` | 상태 조율 |

**핵심 패턴**:
- `runner.start(|context| async { ... })` - Runtime 진입점
- `context.clone().spawn(|ctx| ...)` - 감독 트리 기반 작업 생성
- `try_join_all(handles)` - Fail-stop actor 조합
- `deterministic::Runner` - 재현 가능한 테스트

---

**예상 완료 시간**: 8-12시간
**난이도**: ⭐⭐⭐⭐☆ (고급)
**다음**: [Best Practices](./best-practices.md)
