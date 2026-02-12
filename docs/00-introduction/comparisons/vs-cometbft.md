# Commonware vs CometBFT (Tendermint)

## 개요

CometBFT (구 Tendermint)는 높은 처리량의 BFT (Byzantine Fault Tolerant) 합의 엔진입니다. Commonware의 Simplex 합의 메커니즘과는 근본적으로 다른 철학을 가지고 있습니다.

## 합의 메커니즘 비교

### Commonware: Simplex

**특징:**
- Single-leader round-robin 합의
- Sub-second 최종성
- 낮은 네트워크 오버헤드
- 검증자 간 조정 최소화

**장점:**
- 매우 빠른 최종성
- 네트워크 대역폭 효율적
- 예측 가능한 성능

**단점:**
- 낮은 Byzantine tolerance (1/3 < f < 1/2)
- 더 단순한 모델로 인한 제한사항

```
Simplex 라운드 구조:
┌─────────────────────────────────────┐
│ Leader Selection (Round-robin)      │
├─────────────────────────────────────┤
│ Propose → Prevote → Precommit       │
├─────────────────────────────────────┤
│ Finality (즉시)                     │
└─────────────────────────────────────┘
```

### CometBFT: Tendermint BFT

**특징:**
- Multi-round Byzantine Fault Tolerant 합의
- 1/3 이상의 Byzantine node까지 견딤
- PBFT (Practical Byzantine Fault Tolerance) 기반
- 높은 안전성 보장

**장점:**
- 더 강한 Byzantine tolerance (f < 1/3)
- 검증된 안전성 모델
- 광범위한 배포 기록

**단점:**
- 높은 합의 오버헤드
- 느린 최종성 (1-7초)
- 더 복잡한 상태 관리

```
Tendermint 라운드 구조:
┌──────────────────────────────────────────┐
│ Round N                                  │
├──────────────────────────────────────────┤
│ Propose (Proposer 선택)                  │
│ ↓                                        │
│ Prevote (검증자 2/3+ 동의 필요)          │
│ ↓                                        │
│ Precommit (검증자 2/3+ 커밋 필요)        │
│ ↓                                        │
│ Commit Block (Byzantine tolerance)      │
└──────────────────────────────────────────┘
```

## 성능 비교

| 지표 | Commonware | CometBFT |
|------|-----------|----------|
| **블록 시간** | ~200ms | 1-7초 |
| **최종성** | `<100ms` | ~6초 |
| **합의 라운드** | 1 라운드 (고정) | 다중 라운드 (가변) |
| **네트워크 메시지** | 2O(n) | 4O(n²) (최악의 경우) |
| **Byzantine tolerance** | 1/3 < f < 1/2 | f < 1/3 |
| **처리량 (tps)** | 높음 (구현 의존) | 매우 높음 (Cosmos: 수천 tps) |

### 성능 예시

**Commonware:**
```
Block time:     200ms
Finality:       `<100ms`
Round trips:    3 (Propose → Prevote → Precommit)
Total time:     200ms
```

**CometBFT (일반적 시나리오):**
```
Block time:     1-3초
Finality:       ~6초
Round trips:    가변 (2-4 라운드)
Total time:     6초+
```

## 아키텍처 비교

### Commonware: Primitives-First

```
┌─────────────────────────────────────────┐
│     Application Layer                   │
│  (사용자 정의 로직)                      │
└─────────────────────────────────────────┘
                 ↓
┌─────────────────────────────────────────┐
│     Simplex Consensus                   │
│  (최소 기본 요소)                       │
└─────────────────────────────────────────┘
                 ↓
┌─────────────────────────────────────────┐
│     Network Layer (Libp2p)             │
│     Storage Layer (사용자 선택)          │
│     Crypto Layer (사용자 선택)           │
└─────────────────────────────────────────┘
```

**특징:**
- 최소한의 프레임워크 제약
- 완전한 커스터마이제이션 가능
- 성능 최적화를 위한 유연성

### CometBFT: Integrated Framework

```
┌─────────────────────────────────────────┐
│     ABCI (Application Blockchain        │
│     Interface)                          │
└─────────────────────────────────────────┘
                 ↓
┌─────────────────────────────────────────┐
│     CometBFT Consensus Engine           │
│  (Tendermint BFT)                       │
│     - Mempool                           │
│     - Block Validation                  │
│     - State Commit                      │
└─────────────────────────────────────────┘
                 ↓
┌─────────────────────────────────────────┐
│     P2P Network                         │
│     Storage                             │
│     Crypto                              │
└─────────────────────────────────────────┘
```

**특징:**
- ABCI를 통한 애플리케이션 분리
- 통합된 메모리풀 (mempool) 관리
- 자동 합의 처리

## 네트워킹 비교

### Commonware
- **프로토콜**: 사용자 선택 (기본값: libp2p)
- **메시지 형식**: 유연함
- **피어 관리**: 애플리케이션이 제어
- **네트워크 오버헤드**: 최소화 가능

### CometBFT
- **프로토콜**: CometBFT 기본 제공
- **메시지 형식**: 정해짐 (protobuf)
- **피어 관리**: 프레임워크가 처리
- **네트워크 오버헤드**: 합의에 최적화

## 스토리지 비교

### Commonware
- **상태 저장소**: 애플리케이션이 선택
- **블록 저장**: 애플리케이션이 구현
- **인덱싱**: 사용자 정의 가능
- **쿼리**: 완전 커스터마이즈 가능

예시:
```rust
// 사용자가 자신의 상태 머신 구현
pub struct MyState {
    db: Arc<dyn StateStore>,
    // ...
}

impl StateTransition for MyState {
    fn apply(&mut self, block: &Block) -> Result<()> {
        // 커스텀 로직
    }
}
```

### CometBFT
- **상태 저장소**: ABCI를 통해 애플리케이션이 관리
- **블록 저장**: CometBFT가 관리
- **인덱싱**: 기본 제공
- **쿼리**: ABCI Query 인터페이스

예시:
```go
// ABCI 애플리케이션
type MyApp struct {
    db dbm.DB
}

func (app *MyApp) CheckTx(req types.RequestCheckTx) types.ResponseCheckTx {
    // 트랜잭션 검증
}

func (app *MyApp) DeliverTx(req types.RequestDeliverTx) types.ResponseDeliverTx {
    // 상태 전환
}
```

## 개발 경험 비교

### Commonware
**초기 설정:**
- 의존성 많음 (네트워킹, 스토리지, 합의 통합 필요)
- 설정 시간: 1-2주

**개발 흐름:**
```
1. 상태 머신 설계
2. 네트워킹 스택 선택
3. 저장소 구현
4. Simplex 합의 통합
5. 테스트 및 최적화
```

**학습곡선:** 높음
- Rust 숙련도 필요
- 분산 시스템 개념 이해 필수
- 각 구성 요소를 직접 통합해야 함

### CometBFT
**초기 설정:**
- 빠른 시작 (설정 옵션으로 구성)
- 설정 시간: 1-2시간

**개발 흐름:**
```
1. ABCI 애플리케이션 작성
2. config.toml 설정
3. 테스트 및 배포
```

**학습곡선:** 낮음
- ABCI 인터페이스 이해만 필요
- 기본적인 Go 지식으로 시작 가능
- 많은 문서와 예제 존재

## 사용 사례 비교

### Commonware가 적합한 경우:
1. **Sub-second 최종성이 필수**
   - 고빈도 거래 시스템
   - 실시간 금융 애플리케이션

2. **맞춤형 합의 메커니즘이 필요**
   - 특정 안전성 요구사항
   - 성능 극대화 필요

3. **네트워크 대역폭 제약**
   - IoT 체인
   - 위성 기반 네트워크

4. **극도의 성능 최적화**
   - 수천 개의 tps가 필요
   - 밀리초 단위의 지연 시간 중요

### CometBFT가 적합한 경우:
1. **빠른 배포가 중요**
   - 시장 진입 속도 중요
   - MVP 개발

2. **높은 Byzantine tolerance 필요**
   - 신뢰할 수 없는 검증자
   - 공개 블록체인

3. **Cosmos 생태계 참여**
   - IBC 상호운용성
   - 기존 Cosmos 체인과 통합

4. **광범위한 지원과 커뮤니티**
   - 충분한 개발자 풀
   - 많은 레퍼런스 구현

## 기술 비교 요약

| 차원 | Commonware | CometBFT |
|------|-----------|----------|
| **합의 모델** | Single-leader round-robin | Multi-round BFT |
| **최종성** | Sub-second | ~6초 |
| **복잡성** | 낮음 | 중간 |
| **메시지 오버헤드** | O(n) | O(n²) |
| **Byzantine tolerance** | f > 1/3 | f < 1/3 |
| **확장성** | 높음 (수평) | 중간 |
| **커뮤니티** | 작음 | 매우 큼 |
| **프로덕션 준비** | 베타 | 성숙함 |
| **언어** | Rust | Go |

## 마이그레이션 고려사항

### CometBFT에서 Commonware로
**도전 과제:**
- Simplex 합의 모델로의 재설계 필요
- 상태 머신 재구현
- Byzantine tolerance 수준 변경
- 네트워킹 스택 변경

**이점:**
- Sub-second 최종성 달성
- 네트워크 대역폭 감소 (30-50%)
- 합의 오버헤드 감소

### Commonware에서 CometBFT로
**도전 과제:**
- 높은 Byzantine tolerance로의 재설계
- ABCI 인터페이스 구현
- 합의 메커니즘 변경

**이점:**
- 성숙한 인프라
- 더 큰 커뮤니티
- 더 많은 도구와 라이브러리

## 성능 벤치마크 (이론적)

### 네트워크 대역폭

**Commonware (Simplex):**
```
합의 메시지당: ~2KB (Propose, Prevote, Precommit)
블록당 라운드: 1라운드
블록당 메시지: 2O(n) ≈ 1MB (100개 검증자)
처리량: 200ms/블록 = 5 blocks/sec
대역폭: 5 MB/s (검증자당 약 50KB/s)
```

**CometBFT (Tendermint BFT):**
```
합의 메시지당: ~2-4KB
블록당 라운드: 2-4라운드 (평균 2)
블록당 메시지: 4O(n²) ≈ 40MB (100개 검증자, 최악의 경우)
처리량: 2s/블록 = 0.5 blocks/sec
대역폭: 1-2 MB/s (검증자당 약 100-200KB/s)
```

## 권장사항

### Commonware 선택:
- [ ] Sub-second 최종성이 중요한가?
- [ ] 네트워크 효율성이 우선인가?
- [ ] 맞춤형 합의가 필요한가?
- [ ] Rust 팀 역량이 있는가?

**모두 '예'라면 Commonware 고려**

### CometBFT 선택:
- [ ] 빠른 개발이 중요한가?
- [ ] 높은 Byzantine tolerance 필요한가?
- [ ] Cosmos 생태계 참여하려는가?
- [ ] 풍부한 문서와 지원 필요한가?

**모두 '예'라면 CometBFT 고려**

## 참고 자료

- [Commonware Consensus](../../05-consensus/consensus/README.md)
- [CometBFT 공식 문서](https://docs.cometbft.com/)
- Tendermint 백서: https://arxiv.org/abs/1807.04938
