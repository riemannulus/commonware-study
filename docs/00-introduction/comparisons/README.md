# Commonware 비교 가이드

이 섹션은 Commonware를 다른 주요 블록체인 프레임워크와 비교합니다. 경험 많은 블록체인 개발자들이 자신의 프로젝트에 가장 적합한 프레임워크를 선택할 수 있도록 도울 목적으로 작성되었습니다.

## 비교 대상 프레임워크

### CometBFT (구 Tendermint)
- **타입**: 합의 엔진 (Consensus Engine)
- **언어**: Go
- **특징**: BFT 합의, 높은 처리량, Cosmos 생태계

자세한 내용: [vs-cometbft.md](./vs-cometbft.md)

### Reth
- **타입**: Ethereum 클라이언트 구현
- **언어**: Rust
- **특징**: 모듈식 아키텍처, Ethereum 호환성, 고성능

자세한 내용: [vs-reth.md](./vs-reth.md)

### Geth (Go Ethereum)
- **타입**: Ethereum 클라이언트
- **언어**: Go
- **특징**: 참조 구현, 광범위한 채택, 모놀리식 구조

자세한 내용: [vs-geth.md](./vs-geth.md)

### Substrate/Polkadot
- **타입**: 블록체인 프레임워크
- **언어**: Rust
- **특징**: FRAME 팔렛 시스템, 모듈식, Polkadot 생태계

자세한 내용: [vs-substrate.md](./vs-substrate.md)

### Cosmos SDK
- **타입**: 블록체인 프레임워크
- **언어**: Go
- **특징**: 모듈 기반, IBC, 빠른 개발 속도

자세한 내용: [vs-cosmos-sdk.md](./vs-cosmos-sdk.md)

## 핵심 특성 비교표

| 특성 | Commonware | CometBFT | Reth | Geth | Substrate | Cosmos SDK |
|------|-----------|----------|------|------|-----------|-----------|
| **언어** | Rust | Go | Rust | Go | Rust | Go |
| **아키텍처** | Primitives 기반 | 통합 프레임워크 | 모듈식 클라이언트 | 모놀리식 | 팔렛 기반 | 모듈 기반 |
| **블록 시간** | 200ms | 1-7s | 12s* | 12s* | 6s (기본값) | 5-10s |
| **최종성** | Sub-second | ~6s | ~13s | ~13s | ~6s | ~5-10s |
| **합의** | Simplex | BFT | PoW/PoS | PoW/PoS | GRANDPA/BABE | Tendermint |
| **학습곡선** | 높음 | 낮음 | 중간 | 낮음 | 높음 | 낮음 |
| **프로덕션 준비** | 베타 | 성숙함 | 성숙함 | 성숙함 | 성숙함 | 성숙함 |

*Ethereum 호환성 유지의 경우

## 선택 가이드

### Commonware를 선택해야 할 때:
- Sub-second 최종성이 필요한 경우
- 맞춤형 합의 메커니즘이 필요한 경우
- 성숙한 Rust 팀이 있는 경우
- 특정 성능 요구사항이 엄격한 경우

### CometBFT/Cosmos를 선택해야 할 때:
- 빠른 개발 속도가 중요한 경우
- IBC 상호운용성이 필요한 경우
- Go 기반 인프라를 선호하는 경우
- Cosmos 생태계 참여가 목표인 경우

### Reth를 선택해야 할 때:
- Ethereum 호환성이 필수인 경우
- 기존 Ethereum 도구 활용이 필요한 경우
- EVM 기반 스마트 컨트랙트가 필요한 경우

### Substrate를 선택해야 할 때:
- Polkadot 생태계에 참여할 계획인 경우
- 높은 수준의 모듈화가 필요한 경우
- Rust 팀이 있고 학습 곡선을 감수할 수 있는 경우

## 성능 특성 비교

### 블록 생성 시간
```
Commonware:  ~200ms (매우 빠름)
CometBFT:    1-7s (빠름)
Substrate:   6s (중간)
Cosmos SDK:  5-10s (중간)
Reth:        12s (Ethereum 호환성)
Geth:        12s (Ethereum 호환성)
```

### 최종성 (Finality)
```
Commonware:  Sub-second (즉시)
CometBFT:    ~6s (매우 빠름)
Substrate:   ~6s (매우 빠름)
Cosmos SDK:  ~5-10s (빠름)
Reth:        ~13s (비교적 느림)
Geth:        ~13s (비교적 느림)
```

## 아키텍처 철학 비교

### Commonware: Primitives-First
- 최소 기본 요소(primitives)만 제공
- 최대 유연성
- 높은 커스터마이제이션 비용

### CometBFT: Framework-Integrated
- 턴키(turnkey) 솔루션
- 빠른 시작
- 유연성 제한

### Substrate: Pallet-Based
- 모듈식 구성 요소 (팔렛)
- 중간 수준의 유연성
- Polkadot 특화

### Cosmos SDK: Module System
- 느슨하게 결합된 모듈
- 중간 수준의 유연성
- IBC 상호운용성

## 개발 속도 비교

| 프레임워크 | 초기 설정 | 기본 체인 | 커스텀 로직 | 배포 |
|-----------|---------|---------|----------|------|
| **Commonware** | 1-2주 | 2-4주 | 높음 | 높음 |
| **CometBFT** | 1-2일 | 1주 | 중간 | 낮음 |
| **Reth** | 2-3일 | 2주 | 중간 | 낮음 |
| **Substrate** | 1-2주 | 2-4주 | 중간 | 낮음 |
| **Cosmos SDK** | 1-2일 | 1주 | 낮음 | 매우낮음 |

## 언어 및 생태계

| 프레임워크 | 주 언어 | 스크립트 언어 | 개발자 커뮤니티 | 채용 시장 |
|-----------|--------|------------|-------------|---------|
| **Commonware** | Rust | Rust | 작음 (증가중) | 제한적 |
| **CometBFT** | Go | Go | 중간 | 중간 |
| **Reth** | Rust | Rust | 중간 (증가중) | 제한적 |
| **Substrate** | Rust | Rust | 중간 | 중간 |
| **Cosmos SDK** | Go | JavaScript/Python | 큼 | 큼 |

## 다음 단계

각 프레임워크에 대한 상세 비교를 보려면:

1. [vs-cometbft.md](./vs-cometbft.md) - CometBFT와의 기술적 차이
2. [vs-reth.md](./vs-reth.md) - Reth와의 용도 비교
3. [vs-geth.md](./vs-geth.md) - Geth와의 아키텍처 비교
4. [vs-substrate.md](./vs-substrate.md) - Substrate와의 모듈화 비교
5. [vs-cosmos-sdk.md](./vs-cosmos-sdk.md) - Cosmos SDK와의 개발 속도 비교
6. [when-to-choose.md](./when-to-choose.md) - 결정 가이드

또는 아래 섹션을 탐색하세요:

- [01-foundations](../../01-foundations/parallel/README.md) - 핵심 기초 개념
- [05-consensus](../../05-consensus/consensus/README.md) - 합의 메커니즘
- [03-networking](../../03-networking/p2p/README.md) - 네트워크 아키텍처
