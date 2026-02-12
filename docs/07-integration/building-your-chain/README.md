# 나만의 블록체인 만들기 (Building Your Own Chain)

## 개요

이 가이드는 Commonware의 15개 primitives를 사용하여 **처음부터 끝까지 자신만의 블록체인을 구축**하는 방법을 설명합니다. Commonware의 anti-framework 철학에 따라, 필요한 것만 선택하고 조합하여 맞춤형 블록체인을 만들 수 있습니다.

## 무엇을 만들 것인가?

이 가이드를 완료하면 다음과 같은 **최소한이지만 완전히 기능하는 블록체인**을 구축할 수 있습니다:

```
┌─────────────────────────────────────────┐
│      Your Blockchain Application        │
├─────────────────────────────────────────┤
│  - Simple UTXO State Machine            │
│  - Transaction Validation               │
│  - Block Execution                      │
├─────────────────────────────────────────┤
│         Simplex BFT Consensus           │
│  (~200ms block time, BFT safety)        │
├─────────────────────────────────────────┤
│      P2P Network + Broadcast            │
│  (Authenticated peers, gossip)          │
├─────────────────────────────────────────┤
│         Storage + Cryptography          │
│  (Merkle proofs, BLS signatures)        │
├─────────────────────────────────────────┤
│      Runtime + Codec + Parallel         │
│  (Async execution, serialization)       │
└─────────────────────────────────────────┘
```

### 핵심 기능

✅ **Byzantine Fault Tolerance**: f < n/3 validator failures 허용
✅ **빠른 블록 시간**: ~200ms finality
✅ **서명 집계**: BLS threshold signatures
✅ **상태 증명**: Merkle tree proofs
✅ **P2P 네트워킹**: 인증된 피어 간 통신
✅ **테스트 가능**: Deterministic runtime으로 완벽한 재현

## 사전 준비사항 (Prerequisites)

### 필수 지식

| 항목 | 수준 | 설명 |
|------|------|------|
| **Rust** | 중급 이상 | Traits, async/await, lifetimes 이해 필수 |
| **비동기 프로그래밍** | 중급 | Tokio, Futures 기본 개념 |
| **블록체인 개념** | 고급 | State machine, consensus, Byzantine faults |
| **분산 시스템** | 고급 | CAP theorem, network partitions |

### 학습 경로 완료 여부

이 가이드를 시작하기 전에 다음을 완료하는 것을 **강력히 권장**합니다:

- [ ] [Phase 1: Foundations](../../01-foundations/runtime/README.md) - Runtime, Codec, Parallel
- [ ] [Phase 2: Cryptography](../../02-cryptography/cryptography/README.md) - Signatures, Hashing
- [ ] [Phase 3: Networking](../../03-networking/p2p/README.md) - P2P, Stream, Broadcast
- [ ] [Phase 4: Storage](../../04-storage/storage/README.md) - State management
- [ ] [Phase 5: Consensus](../../05-consensus/consensus/README.md) - Simplex BFT (가장 중요!)

**최소 요구사항**: Phase 5 (Consensus)까지 이해한 상태에서 시작하세요.

### 개발 환경 설정

```bash
# Rust 설치 (최신 stable)
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh

# Rust 버전 확인 (1.75.0 이상 권장)
rustc --version

# 필수 도구 설치
cargo install cargo-watch  # 자동 빌드
cargo install cargo-audit  # 보안 검사

# Commonware 프로젝트 클론 (참조용)
git clone https://github.com/commonwarexyz/monorepo.git commonware
```

## 학습 목표

이 가이드를 완료하면 다음을 달성할 수 있습니다:

### 1. 아키텍처 설계 능력
- Primitive 선택 및 조합 의사결정
- 계층 간 의존성 관리
- 성능과 복잡도의 트레이드오프 이해

### 2. 구현 능력
- `Automaton` trait 구현으로 state machine 정의
- Simplex BFT와 application 통합
- 네트워크 계층과 consensus 연결

### 3. 최적화 능력
- 병목 지점 파악 및 개선
- Parallel primitive 활용
- 메모리 및 CPU 효율성 향상

### 4. 테스트 능력
- Deterministic runtime으로 재현 가능한 테스트 작성
- Byzantine 시나리오 시뮬레이션
- 통합 테스트 구축

## 문서 구조

### 1. [단계별 가이드 (Step-by-Step)](./step-by-step.md)

7단계로 나누어 차근차근 블록체인을 구축합니다:

```
Step 1: 프로젝트 설정
Step 2: Application 정의 (Automaton trait)
Step 3: 네트워킹 설정 (P2P + Broadcast)
Step 4: Consensus 초기화 (Simplex BFT)
Step 5: Storage 추가 (State management)
Step 6: 전체 통합 (Main function)
Step 7: 테스트 작성 (Deterministic runtime)
```

각 단계마다 **완전한 코드 예제**와 **상세한 설명**이 포함되어 있습니다.

### 2. [모범 사례 (Best Practices)](./best-practices.md)

프로덕션 준비를 위한 고급 주제:

- 보안 고려사항
- 성능 최적화 기법
- 모니터링 및 디버깅
- 배포 체크리스트
- 일반적인 함정과 해결책

## 빠른 시작 (Quick Start)

시간이 부족한 경우, 다음 순서로 빠르게 시작할 수 있습니다:

```bash
# 1. 새 프로젝트 생성
cargo new my-blockchain
cd my-blockchain

# 2. Cargo.toml에 의존성 추가
cat >> Cargo.toml <<EOF
[dependencies]
commonware-runtime = "0.1"
commonware-cryptography = "0.1"
commonware-p2p = "0.1"
commonware-consensus = "0.1"
commonware-storage = "0.1"
EOF

# 3. step-by-step.md를 따라 구현
# 4. 테스트 실행
cargo test

# 5. 실행
cargo run --release
```

## 예상 소요 시간

| 단계 | 시간 | 난이도 |
|------|------|--------|
| Step 1: 프로젝트 설정 | 30분 | ⭐☆☆☆☆ |
| Step 2: Application 정의 | 2시간 | ⭐⭐⭐☆☆ |
| Step 3: 네트워킹 설정 | 2시간 | ⭐⭐⭐☆☆ |
| Step 4: Consensus 초기화 | 3시간 | ⭐⭐⭐⭐☆ |
| Step 5: Storage 추가 | 2시간 | ⭐⭐⭐☆☆ |
| Step 6: 전체 통합 | 1시간 | ⭐⭐☆☆☆ |
| Step 7: 테스트 작성 | 2시간 | ⭐⭐⭐⭐☆ |
| **총계** | **12-14시간** | **⭐⭐⭐☆☆** |

추가로 **Best Practices** 학습에 4-6시간이 소요됩니다.

## 학습 접근 방식

### 권장: 상향식 (Bottom-Up)

```
1. Foundations 이해 → 2. Primitives 조합 → 3. Application 구축
```

각 primitive의 역할을 먼저 이해하고, 이들을 조합하여 전체 시스템을 구축합니다.

### 대안: 하향식 (Top-Down)

```
1. Alto 예제 분석 → 2. 커스터마이즈 → 3. Primitives 교체
```

[Alto Walkthrough](../alto-walkthrough/README.md)를 먼저 분석하고, 자신의 요구사항에 맞게 수정합니다.

## Commonware vs Traditional Frameworks

### Cosmos SDK로 블록체인 만들기

```go
// Cosmos SDK: Framework가 모든 것을 제공
func NewApp(...) *App {
    // 고정된 구조
    return baseapp.NewBaseApp(...)
}
```

**장점**: 빠른 시작
**단점**: 커스터마이징 제한, 성능 오버헤드

### Commonware로 블록체인 만들기

```rust
// Commonware: 필요한 것만 조합
struct MyChain {
    consensus: SimplexBFT,      // 선택
    storage: MyStorage,         // 커스텀
    network: P2PNetwork,        // 선택
}

impl Automaton for MyChain {
    // 자유로운 구현
}
```

**장점**: 완전한 제어, 최적 성능
**단점**: 초기 학습 곡선

## 성능 목표

이 가이드를 완료하면 다음과 같은 성능을 달성할 수 있습니다:

| 지표 | 목표 | Tendermint 비교 |
|------|------|-----------------|
| **Block Time** | ~200-300ms | 3-5배 빠름 |
| **Throughput** | 1000+ TPS | 2-3배 높음 |
| **Finality** | Immediate | 동일 (BFT) |
| **Validator 수** | 4-20 (권장) | 동일 |
| **Message Complexity** | O(n) | O(n²)보다 효율적 |

## 지원 및 커뮤니티

### 문제 해결

1. **문서 검색**: 각 primitive의 README 및 theory 문서 참조
2. **코드 예제**: Alto 구현 분석
3. **Glossary**: [용어 사전](../../glossary.md) 활용
4. **GitHub Issues**: Commonware 저장소에 질문

### 추가 리소스

- [Commonware 공식 문서](../../README.md)
- [학습 경로](../../LEARNING_PATH.md)
- [Alto Walkthrough](../alto-walkthrough/README.md)
- [아키텍처 개요](../../00-introduction/architecture-overview.md)

## 다음 단계

이제 **[단계별 가이드](./step-by-step.md)**로 이동하여 첫 번째 블록체인 구축을 시작하세요!

```
┌─────────────────────────────────────────┐
│  당신의 블록체인 여정이 시작됩니다!       │
│                                         │
│  Step 1: 프로젝트 설정 →                │
│  Step 2: Automaton 구현 →               │
│  ...                                    │
│  Step 7: 테스트 완료 ✓                  │
└─────────────────────────────────────────┘
```

---

**예상 완료 시간**: 12-14시간 (학습 완료 후)
**난이도**: ⭐⭐⭐☆☆ (중급-고급)
**목표**: 완전히 기능하는 BFT 블록체인 구축
