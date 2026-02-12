# Commonware 문서 인덱스

이 페이지는 Commonware 학습 문서의 전체 구조를 보여줍니다.

## 문서 지도

### 시작하기

1. **[README.md](./README.md)** - 프로젝트 소개
   - Commonware가 무엇인지 빠르게 이해
   - 대상 독자 소개
   - 문서 사용 가이드
   - 주요 섹션 개요

2. **[LEARNING_PATH.md](./LEARNING_PATH.md)** - 체계적 학습 경로 (12-19일)
   - 7개 phase별 학습 계획
   - 각 phase의 목표와 시간 예상
   - 핵심 질문과 체크리스트
   - Tendermint 비교 가이드
   - 효율적 학습 팁

3. **[glossary.md](./glossary.md)** - 용어 사전
   - 80개 이상의 블록체인 기술 용어
   - 한국어 설명과 영어 기술 용어
   - 카테고리별 인덱스
   - 자주 묻는 질문 (FAQ)

### 소개 (00-Introduction)

#### 개념 이해

4. **[what-is-commonware.md](./00-introduction/what-is-commonware.md)**
   - Commonware의 정의와 핵심 철학
   - 15개 독립적 primitives 소개
   - 성능 특성 (~200ms block time)
   - Commonware 선택 이유
   - 아키텍처 계층 구조

5. **[anti-framework-philosophy.md](./00-introduction/anti-framework-philosophy.md)**
   - Framework vs Anti-Framework 비교
   - Framework의 문제점 분석
   - Anti-Framework의 철학과 이점
   - 구체적 예제 (Tendermint 비교)
   - 트레이드오프 분석

6. **[architecture-overview.md](./00-introduction/architecture-overview.md)**
   - 7개 계층 구조 시각화
   - 15개 Primitive 의존성 그래프
   - 각 Primitive의 역할과 상호작용
   - 데이터 흐름 다이어그램
   - 성능 최적화 포인트

### Phase 1: 기초 (01-Foundations) - 1-2일

**디렉토리**: `01-foundations/`
- `runtime/` - 비동기 작업 실행 모델
- `codec/` - 데이터 직렬화/역직렬화
- `parallel/` - 병렬 및 동시성 처리

### Phase 2: 암호학 (02-Cryptography) - 2-3일

**디렉토리**: `02-cryptography/`
- `cryptography/` - 디지털 서명, 해싱, 커밋먼트
- `math/` - 타원곡선 및 유한체 연산

### Phase 3: 네트워킹 (03-Networking) - 2-3일

**디렉토리**: `03-networking/`
- `stream/` - 신뢰성 있는 메시지 스트림
- `p2p/` - 피어 발견 및 연결 관리
- `broadcast/` - 효율적 메시지 브로드캐스트

### Phase 4: 저장소 (04-Storage) - 1-2일

**디렉토리**: `04-storage/`
- `storage/` - 상태 저장 및 조회 시스템

### Phase 5: 합의 (05-Consensus) - 3-4일 [CORE]

**디렉토리**: `05-consensus/`
- `collector/` - 트랜잭션 수집 및 정렬
- `resolver/` - 블록 생성 및 순서 결정
- `consensus/` - Simplex BFT 합의 엔진

### Phase 6: 데이터 가용성 (06-Data Availability) - 1-2일

**디렉토리**: `06-data-availability/`
- `coding/` - Erasure coding (Reed-Solomon)
- `conformance/` - 데이터 가용성 검증

### Phase 7: 통합 (07-Integration) - 2-3일

**디렉토리**: `07-integration/`
- `alto-walkthrough/` - Alto consensus 엔진 상세 분석
- `building-your-chain/` - 자신의 블록체인 구축 가이드

---

## 빠른 네비게이션

### 학습 목표별 읽을 순서

#### "Commonware가 뭔지 30분 안에 알고 싶어"
1. [README.md](./README.md) (15분)
2. [what-is-commonware.md](./00-introduction/what-is-commonware.md) (15분)

#### "Tendermint와의 차이를 명확히 알고 싶어"
1. [anti-framework-philosophy.md](./00-introduction/anti-framework-philosophy.md)
2. [LEARNING_PATH.md](./LEARNING_PATH.md#phase-5-tendermint-비교-가이드)의 Phase 5 섹션

#### "전체 구조를 한눈에 보고 싶어"
1. [architecture-overview.md](./00-introduction/architecture-overview.md)

#### "용어가 헷갈려"
1. [glossary.md](./glossary.md) - 해당 용어 검색

#### "12-19일 집중 학습하고 싶어"
1. [LEARNING_PATH.md](./LEARNING_PATH.md) - 처음부터 끝까지

#### "Consensus만 집중 학습하고 싶어"
1. [LEARNING_PATH.md](./LEARNING_PATH.md#phase-5-합의-consensus---3-4일-core-section)의 Phase 5
2. `05-consensus/` 디렉토리의 상세 문서

#### "실전 예제 보고 싶어"
1. [integration/alto-walkthrough](./07-integration/alto-walkthrough/README.md)

#### "자신의 블록체인 만들고 싶어"
1. [integration/building-your-chain](./07-integration/building-your-chain/README.md)

---

## 문서 통계

### 생성된 핵심 문서

| 문서 | 용도 | 대상 |
|------|------|------|
| README.md | 프로젝트 소개 | 모든 개발자 |
| LEARNING_PATH.md | 학습 계획 | 12-19일 심화 학습자 |
| glossary.md | 용어 참조 | 기술 용어 확인 필요시 |
| what-is-commonware.md | 개념 이해 | 초급-중급 |
| anti-framework-philosophy.md | 철학 이해 | 설계 사상 궁금한 사람 |
| architecture-overview.md | 구조 파악 | 중급-상급 |

### Phase별 문서 구조

- **Phase 1-4**: Foundations, Cryptography, Networking, Storage
- **Phase 5 (CORE)**: Consensus (Collector, Resolver, Consensus)
- **Phase 6**: Data Availability (Coding, Conformance)
- **Phase 7**: Integration (Alto Walkthrough, Building Your Chain)

---

## 읽기 순서 가이드

### 추천 순서

```
시작
 │
 ├─→ README.md (프로젝트 개요)
 │    │
 │    └─→ 30분 빨리 배우기
 │         └─→ what-is-commonware.md
 │         └─→ architecture-overview.md
 │
 └─→ LEARNING_PATH.md (체계적 학습)
      │
      ├─→ Phase 1: Foundations (1-2일)
      ├─→ Phase 2: Cryptography (2-3일)
      ├─→ Phase 3: Networking (2-3일)
      ├─→ Phase 4: Storage (1-2일)
      ├─→ Phase 5: Consensus (3-4일) ← CORE
      ├─→ Phase 6: Data Availability (1-2일)
      └─→ Phase 7: Integration (2-3일)

전체 소요: 12-19일
```

---

## 대상 독자 프로필

### Primary Target
- **경력**: 7년 이상 블록체인 코어 개발
- **배경**: Tendermint 또는 유사 BFT consensus 경험
- **기술력**: Byzantine Fault Tolerance 이해도 높음
- **목표**: 고성능 커스텀 블록체인 엔진 구축

### Secondary Target
- **경력**: 3-7년 블록체인 경험
- **관심**: Consensus 알고리즘 심화 학습
- **목표**: 기존 framework 한계 극복

### Not Recommended For
- **경력**: 1년 이하 블록체인 경험
- **배경**: Framework에 의존하려는 개발자
- **시간**: 심화 학습을 위한 충분한 시간이 없는 경우

---

## 학습 팁

### 효과적인 사용 방법

1. **순서대로 읽기**: 처음부터 끝까지 순서 유지
2. **개념 정리**: 각 phase마다 핵심 개념 정리
3. **코드 분석**: 문서와 함께 구현 코드 읽기
4. **실습**: Phase 7에서 직접 구축
5. **비교 학습**: Tendermint와 비교하며 학습

### 시간 절약 팁

- **경험많은 개발자**: Phase 1-2 빠르게 진행 (각 1일)
- **Tendermint 경험자**: Phase 3-4 빠르게 (각 0.5일), Phase 5 집중 (3-4일)
- **특정 관심사**: 해당 Phase만 선택적 학습 가능

### 체크포인트

각 Phase 완료 후 다음을 확인하세요:
- [ ] 핵심 개념 이해 (관련 질문에 답변 가능)
- [ ] 코드 이해 (주요 구현 분석 완료)
- [ ] 다음 Phase와의 연결성 파악
- [ ] 실습 과제 완료 (해당하는 경우)

---

## 용어 검색 빠른 가이드

자주 찾는 용어:

| 용어 | 설명 | 검색 |
|------|------|------|
| BFT | Byzantine Fault Tolerance | [glossary.md#bft](./glossary.md#bft-byzantine-fault-tolerance) |
| Simplex BFT | Commonware 합의 알고리즘 | [glossary.md#simplex-bft](./glossary.md#simplex-bft) |
| BLS12-381 | 암호 곡선 | [glossary.md#bls12-381](./glossary.md#bls12-381) |
| Erasure Coding | 데이터 가용성 | [glossary.md#erasure-coding](./glossary.md#erasure-coding) |
| Tendermint | 비교 대상 프레임워크 | [glossary.md#tendermint](./glossary.md#tendermint) |
| MEV | 채굴 가능한 가치 | [glossary.md#mev](./glossary.md#mev-maximal-extractable-value) |

전체 용어 목록은 [glossary.md](./glossary.md)를 참조하세요.

---

## 최근 업데이트

| 항목 | 상태 | 날짜 |
|------|------|------|
| README.md | 완료 | 2024 |
| LEARNING_PATH.md | 완료 | 2024 |
| glossary.md | 완료 (80+ 용어) | 2024 |
| what-is-commonware.md | 완료 | 2024 |
| anti-framework-philosophy.md | 완료 | 2024 |
| architecture-overview.md | 완료 | 2024 |
| Phase 1-7 상세 문서 | 예정 | TBD |

---

## 피드백 및 개선

이 문서가 도움이 되길 바랍니다. 개선 제안이나 오류 지적은 환영합니다.

---

**시작하기**: [README.md](./README.md)로 이동
