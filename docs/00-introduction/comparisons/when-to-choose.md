# 프레임워크 선택 가이드

이 문서는 Commonware, CometBFT/Cosmos SDK, Reth, Geth, Substrate 중에서 귀사의 프로젝트에 가장 적합한 프레임워크를 선택하는 데 도움을 줍니다.

## 빠른 의사결정 트리

### Step 1: 기본 질문

```
Q1: 무엇을 만들려는가?

A) 새로운 블록체인 구축       → Step 2로
B) Ethereum 클라이언트           → Reth 또는 Geth
C) Ethereum 노드 운영            → Geth
D) 기존 체인 위의 L2             → Step 2로
```

### Step 2: 성능 요구사항

```
Q2: 최종성(finality) 요구사항은?

A) Sub-second 필수 (`<500ms`)     → Commonware
B) 빠른 최종성 (1-10초)          → Step 3으로
C) 느린 최종성 (1분+) 가능       → Reth 또는 Geth
```

### Step 3: 개발 속도 vs 커스터마이제이션

```
Q3: 다음 중 우선순위는?

A) 빠른 배포 (1-4주)             → Cosmos SDK / Substrate
B) 최대 성능과 자유도            → Commonware
C) 높은 Byzantine tolerance      → CometBFT / Cosmos SDK
```

### Step 4: 생태계 요구사항

```
Q4: 생태계 통합이 필요한가?

A) Cosmos 생태계 (IBC)           → Cosmos SDK
B) Polkadot 생태계 (parachain)   → Substrate
C) 독립적 (생태계 불필요)        → Commonware
D) Ethereum 생태계              → Reth
```

## 상세 결정 매트릭스

### 성능 벡터

| 프레임워크 | 블록 시간 | 최종성 | tps | 적합한 경우 |
|-----------|---------|--------|-----|-----------|
| **Commonware** | 200ms | `<100ms` | 5K-50K+ | 최고 성능 필요 |
| **CometBFT** | 1-7초 | ~6초 | 1K-5K | 빠른 배포 + 높은 안전성 |
| **Cosmos SDK** | 1-7초 | ~6초 | 1K-5K | Cosmos 생태계 |
| **Substrate** | 6초 | 6초 | 100-1K | Polkadot parachain |
| **Reth** | 12초 | ~13분 | 15-50 | Ethereum 호환성 |
| **Geth** | 12초 | ~13분 | 15-50 | Ethereum 클라이언트 |

### 개발 벡터

| 프레임워크 | 개발 시간 | 학습곡선 | 코드 재사용 | 적합한 경우 |
|-----------|---------|---------|----------|-----------|
| **Commonware** | 2-4개월 | 높음 | 적음 | 시간 충분, 완전 제어 |
| **CometBFT** | 2-4주 | 낮음 | 중간 | 빠른 배포 필요 |
| **Cosmos SDK** | 1-2주 | 낮음 | 많음 | 가장 빠른 배포 |
| **Substrate** | 2-4주 | 중간 | 많음 (팔렛) | 중간 속도 개발 |
| **Reth** | 1-3주 | 중간 | 높음 | Ethereum 호환성 |
| **Geth** | `<1주` | 낮음 | 매우 높음 | 즉시 배포 |

## 사용 사례별 추천

### 사용 사례 1: 고주파 거래 플랫폼 (HFT)

**요구사항:**
- 200ms 이하 지연 시간
- 수만 tps
- Sub-second 최종성
- 맞춤형 거래 타입

**추천: Commonware (확실함)**

```
이유:
✓ Sub-second 최종성 (필수)
✓ 매우 낮은 지연 시간 (`<200ms`)
✓ 수만 tps 가능
✓ 맞춤형 거래 타입 지원
✓ 최소 오버헤드

대안 없음:
✗ CometBFT: 1-7초 블록 시간
✗ Cosmos SDK: 낮은 tps
✗ Substrate: 6초 블록 시간
✗ Reth/Geth: 12초 블록 시간
```

**구현 예:**
```rust
// Commonware로 고주파 거래 플랫폼
pub struct TradingEngine {
    order_book: OrderBook,
    matching_engine: Matcher,
}

impl StateTransition for TradingEngine {
    fn apply(&mut self, block: &Block) -> Result<()> {
        // 200ms마다 블록 생성
        // 주문 매칭 및 실행
        // Sub-second 최종성
        self.matching_engine.match_orders()?;
        Ok(())
    }
}
```

---

### 사용 사례 2: 일반 L1 블록체인

**요구사항:**
- 빠른 시장 진입 (1-4주)
- 기본적인 토큰 기능
- 검증자 관리
- 커뮤니티 필요

**추천: Cosmos SDK (가장 빠름)**

```
이유:
✓ 1-2주 개발 (가장 빠름)
✓ 기본 모듈 재사용 가능
✓ 많은 예제 및 문서
✓ 큰 커뮤니티 지원

차선책: Substrate
- Polkadot parachain 고려 시
- 2-4주 개발

✗ Commonware: 2-4개월 개발 (너무 오래)
```

**구현 예:**
```go
// Cosmos SDK로 L1 체인
type MyApp struct {
    *baseapp.BaseApp
}

func NewApp() *MyApp {
    // bank 모듈, staking 모듈 추가
    // 커스텀 모듈 추가
    // 1-2주 내 완성
}
```

---

### 사용 사례 3: Cosmos 생태계 참여

**요구사항:**
- Cosmos Hub와 상호운용성
- IBC 토큰 전송
- Cosmos 생태계 dApps

**추천: Cosmos SDK (필수)**

```
이유:
✓ IBC 내장 (필수)
✓ Cosmos Hub와 브릿지 가능
✓ 자산 상호이전 (IBC-20)
✓ Cosmos 커뮤니티 지원

다른 선택지 없음:
✗ Commonware: IBC 없음, 브릿지 필요
✗ Substrate: IBC 없음
✗ Reth/Geth: Ethereum 클라이언트
```

**구현 예:**
```go
// Cosmos SDK + IBC
import "github.com/cosmos/ibc-go"

// IBC 모듈 추가
ibc.NewAppModule(ibcKeeper)

// Cosmos Hub와 자동 상호운용
```

---

### 사용 사례 4: Polkadot Parachain

**요구사항:**
- Polkadot 보안 활용
- 다른 parachain과 상호운용
- FRAME 팔렛 재사용

**추천: Substrate (필수)**

```
이유:
✓ Polkadot 파라체인 전용
✓ 공유 보안 (shared security)
✓ FRAME 팔렛 재사용
✓ Polkadot 커뮤니티

다른 선택지 없음:
✗ Commonware: 파라체인 불가능
✗ Cosmos SDK: Polkadot 호환 불가
✗ Reth/Geth: Ethereum 클라이언트
```

**구현 예:**
```rust
// Substrate Parachain
#[pallet::pallet]
pub mod pallet {
    // FRAME 팔렛 조합
    // Polkadot 파라체인
    // Cumulus로 Polkadot 연결
}
```

---

### 사용 사례 5: Ethereum 호환 L2

**요구사항:**
- Solidity 스마트 컨트랙트 지원
- MetaMask 호환성
- Ethereum 도구 재사용
- 빠른 배포

**추천: Reth 기반 L2 (또는 Arbitrum/Optimism)**

```
이유:
✓ Ethereum 호환성 (필수)
✓ EVM 지원
✓ 기존 도구 및 지갑 호환
✓ Solidity 스마트 컨트랙트

차선책: 기존 L2 (Arbitrum, Optimism)
- 완전한 Ethereum 호환성
- 더 성숙한 인프라

✗ Commonware: EVM 없음, dApp 호환 불가
✗ Cosmos SDK: Ethereum 호환성 없음
```

**구현 예:**
```rust
// Reth 기반 Ethereum L2
// EVM 호환 L2 구축
// Ethereum 도구와 호환
```

---

### 사용 사례 6: 프라이빗 엔터프라이즈 블록체인

**요구사항:**
- 낮은 지연 시간
- 높은 처리량
- 프라이빗 합의 (PoA 등)
- 커스텀 비즈니스 로직

**추천: Commonware**

```
이유:
✓ 완전한 커스터마이제이션
✓ 프라이빗 합의 가능
✓ 높은 처리량 (수천 tps)
✓ 최소 오버헤드

차선책: CometBFT with PoA
- 빠른 배포 원할 시

✗ Cosmos SDK: 일반 목적, 오버헤드
✗ Substrate: 팔렛 제약
```

**구현 예:**
```rust
// Commonware 프라이빗 체인
pub struct EnterpriseChain {
    state: CompanyState,
    validators: Vec<ValidatorId>,  // PoA
}

impl StateTransition for EnterpriseChain {
    fn apply(&mut self, block: &Block) -> Result<()> {
        // 커스텀 비즈니스 규칙
        // 프라이빗 합의 (PoA)
        // 프라이빗 네트워크
        Ok(())
    }
}
```

---

### 사용 사례 7: 고성능 스테이킹 프로토콜

**요구사항:**
- Sub-second 최종성
- 높은 staking tps
- 정교한 보상 메커니즘
- 검증자 관리

**추천: Commonware (최고 성능)**

```
이유:
✓ Sub-second 최종성
✓ 높은 staking 처리량
✓ 커스텀 보상 로직
✓ 높은 효율성

차선책: CometBFT
- 빠른 배포 원할 시
- 약간의 성능 트레이드오프

✗ Substrate: 6초 블록 시간
✗ Cosmos SDK: 1-7초 블록 시간
```

---

### 사용 사례 8: Ethereum 노드 운영

**요구사항:**
- 기존 Ethereum 클라이언트
- JSON-RPC 제공
- 높은 가용성
- 표준 도구 지원

**추천: Geth (또는 Reth)**

```
이유:
✓ Ethereum 표준 클라이언트
✓ 완전한 Ethereum 호환성
✓ JSON-RPC API
✓ 많은 운영 도구

차선책: Reth
- Rust 성능 원할 시

✗ Commonware: 클라이언트가 아님
✗ Cosmos SDK: Ethereum 클라이언트 아님
```

---

## 결정 체크리스트

### Commonware를 선택해야 할 때

다음 항목에 **모두** 체크되면 Commonware 추천:

```
프로젝트 특성:
□ 새로운 블록체인 설계 또는 L2
□ Sub-second 최종성 필수
□ 수천 tps가 필요
□ 맞춤형 합의 메커니즘 필요
□ 완전한 제어 필요
□ 높은 성능이 중요

팀 역량:
□ 경험 많은 Rust 엔지니어 있음
□ 분산 시스템 이해
□ 블록체인 설계 경험
□ 2-4개월 개발 가능

결론: 3개 이상 체크 → Commonware 고려
```

### Cosmos SDK를 선택해야 할 때

다음 항목에 **3개 이상** 체크되면 Cosmos SDK 추천:

```
프로젝트 특성:
□ 빠른 시장 진입 필수 (1-2주)
□ Cosmos 생태계 참여
□ IBC 상호운용성 필요
□ 기본 토큰 체인
□ 기존 모듈 재사용 원함

개발:
□ Go 팀 있음
□ 빠른 개발 선호
□ 많은 문서 필요

결론: 3개 이상 체크 → Cosmos SDK 고려
```

### Substrate를 선택해야 할 때

다음 항목에 **3개 이상** 체크되면 Substrate 추천:

```
프로젝트 특성:
□ Polkadot 파라체인 목표
□ Polkadot 보안 활용하려는가
□ 2-4주 개발 기간 가능
□ FRAME 팔렛 재사용 도움
□ Rust 팀 있음

결론: 3개 이상 체크 → Substrate 고려
```

### Reth를 선택해야 할 때

다음 항목에 **모두** 체크되면 Reth 추천:

```
프로젝트 특성:
□ Ethereum 호환성 필수
□ EVM 스마트 컨트랙트 필요
□ Solidity 지원 필요
□ Ethereum 도구 재사용 원함
□ MetaMask 호환성 필수

결론: 모두 체크 → Reth 고려
```

### Geth를 선택해야 할 때

다음 항목에 **모두** 체크되면 Geth 추천:

```
프로젝트 특성:
□ Ethereum 노드 운영
□ JSON-RPC 제공 필요
□ 검증자로 참여
□ 기존 Ethereum 인프라 사용
□ 표준 Ethereum 클라이언트 원함

결론: 모두 체크 → Geth 고려
```

## 성능 vs 개발 속도 트레이드오프

```
┌─────────────────────────────────────────┐
│ 성능 (블록 시간)                        │
│                    Commonware (200ms)   │
│                        ↓                │
│                    CometBFT (1-7s)      │
│                    Cosmos SDK (1-7s)    │
│                        ↓                │
│                    Substrate (6s)       │
│                        ↓                │
│                    Reth/Geth (12s)      │
│                                         │
├─────────────────────────────────────────┤
│ 개발 시간                               │
│  빠름 ←─────────────────→ 느림          │
│  Geth  Cosmos  Substrate  Commonware    │
│  `<1w`   1-2w    2-4w      2-4개월        │
└─────────────────────────────────────────┘

선택 가이드:
- 성능 최고, 개발 최대: Commonware
- 개발 최고, 성능 중상: Cosmos SDK
- 균형: Substrate
- Ethereum 호환: Reth
- Ethereum 클라이언트: Geth
```

## 생태계 비교

```
┌─────────────────────────────────────────┐
│ 생태계별 최적 선택                      │
├─────────────────────────────────────────┤
│ Ethereum 생태계     → Reth 또는 Geth   │
│ Cosmos 생태계       → Cosmos SDK        │
│ Polkadot 생태계     → Substrate        │
│ 독립적 L1           → Commonware       │
│ 프라이빗 엔터프라이즈→ Commonware      │
└─────────────────────────────────────────┘
```

## 최종 권장 의사결정 트리

```
START
 │
 ├─ Ethereum 호환 필요?
 │   ├─ YES → Ethereum 클라이언트 필요?
 │   │        ├─ YES → Geth
 │   │        └─ NO  → Reth (L2)
 │   │
 │   └─ NO → Step 2
 │
 ├─ Step 2: Sub-second 최종성 필수?
 │   ├─ YES → Commonware
 │   │
 │   └─ NO → Step 3
 │
 ├─ Step 3: 생태계 통합 필요?
 │   ├─ Cosmos → Cosmos SDK
 │   ├─ Polkadot → Substrate
 │   └─ 없음 → Step 4
 │
 └─ Step 4: 개발 속도 vs 성능
     ├─ 속도 우선 (1-2주) → Cosmos SDK
     ├─ 균형 (2-4주) → Substrate
     └─ 성능 우선 → Commonware
```

## 참고 링크

각 프레임워크에 대한 상세 비교:

- [vs-cometbft.md](./vs-cometbft.md) - CometBFT 비교
- [vs-reth.md](./vs-reth.md) - Reth 비교
- [vs-geth.md](./vs-geth.md) - Geth 비교
- [vs-substrate.md](./vs-substrate.md) - Substrate 비교
- [vs-cosmos-sdk.md](./vs-cosmos-sdk.md) - Cosmos SDK 비교

## 추가 고려사항

### 팀 역량

| 팀 유형 | 추천 |
|--------|------|
| **Rust 전문가** | Commonware, Substrate, Reth |
| **Go 전문가** | Cosmos SDK, CometBFT, Geth |
| **멀티 언어** | Cosmos SDK |
| **블록체인 초보자** | Cosmos SDK |

### 시장 진입 속도

| 목표 | 추천 |
|------|------|
| **`<1주`** | Geth |
| **1-2주** | Cosmos SDK |
| **2-4주** | Substrate, CometBFT |
| **1-3개월** | Commonware |

### 성능 요구사항

| 목표 | 추천 |
|------|------|
| **Sub-second** | Commonware |
| **1-10초** | CometBFT, Cosmos SDK, Substrate |
| **10+초** | Reth, Geth |

## 결론

**최종 조언:**

1. **성능과 자유도가 최고 우선**: Commonware
2. **빠른 배포와 생태계**: Cosmos SDK
3. **Ethereum 호환성**: Reth (L2) 또는 Geth (노드)
4. **Polkadot 참여**: Substrate
5. **프라이빗 엔터프라이즈**: Commonware

선택 후, 각 프레임워크의 공식 문서를 참조하여 자세한 구현 가이드를 확인하세요.
