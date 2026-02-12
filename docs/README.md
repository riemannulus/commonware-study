# Commonware 학습 문서

이 문서는 **Commonware**라는 anti-framework 블록체인 엔진에 대한 종합적인 학습 자료입니다.

## 이 문서는 무엇인가요?

Commonware는 블록체인 코어 엔진을 위한 15개의 독립적인 primitives(기초 단위)로 구성되어 있습니다. 이 문서는:

- **Commonware의 아키텍처와 철학** 설명
- **각 primitive가 어떻게 작동하는지** 상세히 다룸
- **Tendermint 경험이 있는 개발자를 위한** 심화 내용
- **실전 적용 예제** (Alto consensus example)
- **실제 블록체인 구축 가이드** 제공

## 대상 독자

이 문서는 다음을 대상으로 합니다:

- **7년 이상의 블록체인 코어 개발 경험**을 가진 엔지니어
- **Tendermint 또는 유사 합의 엔진** 경험 보유자
- **Byzantine Fault Tolerance (BFT) consensus** 이해도가 높은 개발자
- **분산 시스템의 성능 최적화**에 관심 있는 아키텍트
- **블록체인 인프라스트럭처**를 직접 설계하려는 팀

## 문서 사용 가이드

### 빠른 시작 (30분)

1. [Introduction: Commonware란 무엇인가](./00-introduction/what-is-commonware.md) 읽기
2. [Anti-Framework 철학](./00-introduction/anti-framework-philosophy.md) 이해
3. [아키텍처 개요](./00-introduction/architecture-overview.md)에서 primitive 의존성 그래프 확인

### 체계적 학습 (12-19일)

[학습 경로(Learning Path) 가이드](./LEARNING_PATH.md)를 따라 단계별로 학습하세요.

각 phase는:
- **권장 학습 기간** (일 단위)
- **핵심 개념** (2-3개)
- **실행 가능한 예제**
- **다음 단계로의 연결고리**

### 용어 사전

블록체인 용어나 기술 개념에 대해 궁금하면 [용어 사전(Glossary)](./glossary.md)을 참조하세요. 한국어 설명과 영어 기술 용어를 함께 제공합니다.

## 주요 섹션

### Phase 1: 기초 (01-Foundations)
- **Runtime**: 기본 실행 모델과 스레드 관리
- **Codec**: 데이터 인코딩/디코딩 시스템
- **Parallel**: 병렬 처리 및 동시성 패턴

### Phase 2: 암호학 (02-Cryptography)
- **Cryptography**: 서명, 해싱, 암호화
- **Math**: 타원곡선 수학, 유한체 연산

### Phase 3: 네트워킹 (03-Networking)
- **Stream**: 신뢰성 있는 메시지 스트림
- **P2P**: 피어 탐색 및 연결 관리
- **Broadcast**: 효율적인 메시지 브로드캐스트

### Phase 4: 저장소 (04-Storage)
- **Storage**: 상태 관리 및 저장소 엔진

### Phase 5: 합의 (05-Consensus) - CORE SECTION
- **Collector**: 트랜잭션 수집 및 메모리풀
- **Resolver**: 블록 생성 및 순서 결정
- **Consensus**: Simplex BFT 합의 엔진

### Phase 6: 데이터 가용성 (06-Data Availability)
- **Coding**: Erasure coding 및 Reed-Solomon
- **Conformance**: 데이터 가용성 검증

### Phase 7: 통합 (07-Integration)
- **Alto Walkthrough**: 실전 예제 상세 분석
- **Building Your Chain**: 자신의 블록체인 구축 가이드

## 핵심 특징

### 성능
- **~200ms 블록 시간** 달성
- Tendermint 대비 3배 이상 처리량 증가

### 모듈성
- **15개 독립 primitive** 선택적 조합
- 필요한 것만 선택해서 사용 가능

### Anti-Framework 철학
- 기성 framework의 경직된 구조 거부
- 개발자가 primitive를 자유롭게 조합
- 성능과 유연성의 최적 균형

## 빠른 링크

| 목적 | 링크 |
|------|------|
| 개념 이해 | [Commonware 소개](./00-introduction/what-is-commonware.md) |
| 구조 파악 | [아키텍처 개요](./00-introduction/architecture-overview.md) |
| 단계별 학습 | [학습 경로](./LEARNING_PATH.md) |
| 용어 검색 | [용어 사전](./glossary.md) |
| Consensus 심화 | [Consensus Phase](./05-consensus/) |
| 실전 예제 | [Alto Walkthrough](./07-integration/alto-walkthrough/) |
| 자신의 체인 구축 | [Building Your Chain](./07-integration/building-your-chain/) |

## 표기법 및 컨벤션

### 한국어/영어 혼용

이 문서에서는:
- **기술 용어**: 영어 유지 (예: Byzantine Fault Tolerance, Erasure Coding)
- **설명 문장**: 한국어 사용
- **코드**: 그대로 유지

### 다이어그램

Mermaid 형식으로 작성된 다이어그램을 사용합니다. GitHub 또는 Mermaid 온라인 에디터에서 렌더링됩니다.

### 코드 예제

모든 코드는 다음 언어로 제공될 수 있습니다:
- Rust (주 구현 언어)
- Go (Tendermint 개발자용)
- TypeScript/JavaScript (통합 예제)

## 학습 팁

### 효과적인 학습 방법

1. **순서대로 읽기**: Foundations부터 시작하세요
2. **개념 정리**: 각 phase 끝에서 핵심 개념 정리
3. **코드 읽기**: 예제 코드를 직접 분석
4. **실습**: Building Your Chain에서 직접 구현
5. **비교 학습**: Tendermint와 비교하며 차이점 이해

### 시간 예상

| Phase | 권장 시간 |
|-------|---------|
| 기초 | 1-2일 |
| 암호학 | 2-3일 |
| 네트워킹 | 2-3일 |
| 저장소 | 1-2일 |
| 합의 (핵심) | 3-4일 |
| 데이터 가용성 | 1-2일 |
| 통합 | 2-3일 |
| **총합** | **12-19일** |

## 피드백 및 개선

이 문서가 도움이 되었으면 좋겠습니다. 의견과 제안은 항상 환영합니다.

---

**마지막 업데이트**: 2024년
**버전**: 1.0
