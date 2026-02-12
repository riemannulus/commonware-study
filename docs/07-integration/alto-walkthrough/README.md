# Alto Blockchain Walkthrough

Alto는 Commonware Library로 구축된 최소한의 (그리고 매우 빠른) blockchain 구현체입니다. Commonware의 모든 핵심 primitive를 실전에서 어떻게 사용하는지 보여주는 reference implementation입니다.

## 개요

Alto는 다음을 보여주는 실전 예제입니다:
- **Minimal Design**: 핵심 기능에만 집중한 간결한 구조
- **High Performance**: 최적화된 설정으로 낮은 latency와 높은 throughput 달성
- **Production-Ready**: 적대적 환경(adversarial environments)에서의 배포를 고려한 설계
- **Modular Architecture**: Commonware의 독립적이고 교체 가능한 module들의 조합

### 성능 지표

Commonware 팀의 보고서에 따르면 Alto는:
- **Block Time**: 약 200ms (20% 감소)
- **Finality Time**: 약 300ms (20% 감소)
- **CPU Usage**: 전체적으로 65% 감소

이는 modular 설정 최적화가 throughput과 latency에 미치는 영향을 보여주는 실용적 benchmark입니다.

## Alto가 시연하는 것

### 1. Commonware Primitives 통합

Alto는 Commonware의 14개 primitive를 모두 사용합니다:

| Primitive | 역할 |
|-----------|------|
| `commonware-consensus` | Simplex BFT consensus protocol |
| `commonware-runtime` | 비동기 task 및 transaction 실행 환경 |
| `commonware-p2p` | Peer-to-peer 네트워킹 및 보안 데이터 전송 |
| `commonware-storage` | Merkle Mountain Range(MMR) 기반 데이터 구조 |
| `commonware-cryptography` | BLS12-381 threshold signatures 및 DKG |
| `commonware-broadcast` | Message 및 event 배포 |
| `commonware-stream` | Module 간 event 및 data streaming |
| `commonware-codec` | Encoding/decoding protocols |
| `commonware-resolver` | Service discovery 및 resolution |
| `commonware-parallel` | 병렬 처리 |
| `commonware-math` | 수학 연산 |
| `commonware-utils` | 범용 유틸리티 |
| `commonware-macros` | 컴파일 타임 code generation |
| `commonware-deployer` | Deployment 유틸리티 (AWS EC2) |

### 2. Byzantine Fault Tolerant Consensus

Alto는 Simplex consensus protocol을 사용합니다:
- BLS12-381 threshold cryptography 기반
- Random leader election
- 설정 가능한 timeout parameters for view changes
- Notarization 및 finalization voting

### 3. Minimal State Machine

Alto의 application layer는 의도적으로 minimal합니다:
- Genesis state: `SHA256("commonware is neat")` at height 0
- Block 구조: parent digest, height, timestamp만 포함
- Transaction 실행 로직 없음 (consensus mechanism에 집중)
- Temporal ordering 및 synchrony bounds 검증

이는 실제 application logic을 추가하기 위한 template입니다.

## 프로젝트 구조

Alto는 6개의 주요 module로 구성됩니다:

```
alto/
├── chain/          # 핵심 blockchain 구현
├── client/         # Alto와 상호작용하는 interface
├── explorer/       # 네트워크 활동 시각화 도구
├── inspector/      # Activity 모니터링을 위한 디버깅 도구
├── indexer/        # Chain data 쿼리를 위한 service layer
└── types/          # Module 간 공유되는 type 정의
```

### Chain Module 내부 구조

```
chain/src/
├── lib.rs          # 주요 configuration 및 초기화 로직
├── engine.rs       # 핵심 consensus engine (4개의 actor)
├── application.rs  # State machine 및 block 검증
├── indexer.rs      # Block indexing 기능
└── utils.rs        # 유틸리티 함수
```

## 로컬에서 Alto 실행하기

### 사전 요구사항

- Rust 및 Cargo (최신 stable 버전)
- Git

### 설치 및 실행

```bash
# 1. Repository 클론
git clone https://github.com/commonwarexyz/alto.git
cd alto

# 2. 프로젝트 빌드
cargo build --release

# 3. 로컬 validator 실행 (개발 모드)
cargo run --release --bin chain

# 4. 테스트 실행
cargo test
```

### 설정 파라미터

Alto는 다음과 같은 tunable system parameters를 지원합니다:

```rust
Config {
    // 암호화 파라미터
    private_key: ...,
    polynomial_share: ...,

    // 네트워크 설정
    port: 8080,
    metrics_port: 9090,
    worker_threads: 4,

    // Peer 관리
    allowed_peers: vec![...],
    bootstrappers: vec![...],

    // Queue 크기
    message_backlog: 16384,    // 기본값
    mailbox_size: 16384,       // 기본값
    signature_threads: 2,      // 기본값
    deque_size: 10,           // 기본값
}
```

### AWS EC2 배포

Alto는 `commonware-deployer`를 사용한 원격 cloud infrastructure 배포를 지원합니다:

```bash
# 여러 지역에 걸쳐 배포
# - Validator nodes: c8g.large 인스턴스
# - Monitoring nodes: c8g.4xlarge 인스턴스

cargo run --bin deployer -- deploy \
    --regions us-east-1,us-west-2,eu-west-1 \
    --validators 5
```

### 모니터링

선택적 Grafana dashboard를 통한 성능 추적:

```bash
# Metrics endpoint
curl http://localhost:9090/metrics

# CPU profiling (Firefox Profiler와 통합)
cargo install samply
samply record cargo run --release
```

## Storage 고려사항

### Disk 사용량

- **시간당 사용량**: Validator당 약 10-30MB (throughput에 따라)
- **Views per second**: ~5-13 views/second
- **장기 프로젝션**: 25-75GB 할당량이 일반적 workload에서 3개월 내 소진

### Freezer Tables

- 초기 크기: 1MB (14-bit index) for deterministic testing
- Chunk 크기: ~3MB chunks with compression
- Journal 크기: 1GB target sizes
- Replay buffer: 8MB for recent state recovery

## 다음 단계

- [Architecture 상세 분석](./architecture.md) - Alto의 내부 설계 및 component 상호작용
- [Code Walkthrough](./code-walkthrough.md) - 주요 코드 흐름 및 구현 세부사항

## 주의사항

⚠️ **ALPHA 소프트웨어**: Alto는 현재 experimental 상태입니다. Breaking changes와 잠재적 불안정성이 예상됩니다. Production 환경에 배포하기 전에 철저한 테스트를 수행하세요.

## 참고 자료

- [Alto GitHub Repository](https://github.com/commonwarexyz/alto)
- [Alto 공식 문서](https://alto.commonware.xyz/)
- [Commonware 공식 웹사이트](https://commonware.xyz/)
- [Commonware Monorepo](https://github.com/commonwarexyz/monorepo)

## 라이선스

Alto는 dual license로 제공됩니다:
- Apache License 2.0
- MIT License

사용자는 둘 중 하나를 선택할 수 있습니다.

## 보안

보안 취약점을 발견하면 `SECURITY.md` 파일의 responsible disclosure policy를 따라 보고해주세요.

## 커뮤니티

질문이나 지원이 필요하면 [GitHub Discussions](https://github.com/commonwarexyz/alto/discussions)를 방문하세요.
