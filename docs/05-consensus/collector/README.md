# Collector Primitive 개요

**Collector**는 Commonware의 합의 계층에서 **요청(request)에 대한 응답(response)을 수집하고 집계**하는 역할을 담당하는 primitive입니다. BFT 합의 시스템에서 quorum을 형성하기 위해 필수적인 구성 요소입니다.

## 왜 Collector Primitive가 필요한가?

Byzantine Fault Tolerant (BFT) 합의 시스템에서는 **단일 노드의 응답만으로는 신뢰할 수 없습니다**. 악의적인 노드가 있을 수 있기 때문에, 충분한 수의 노드(quorum)로부터 일관된 응답을 받아야만 안전하게 진행할 수 있습니다.

Collector는 다음과 같은 문제를 해결합니다:

1. **Quorum 수집**: 2f+1개의 응답을 수집하여 certificate 생성
2. **응답 추적**: 어떤 peer로부터 응답을 받았는지 추적
3. **타임아웃 관리**: 응답이 오지 않는 경우 적절히 처리
4. **중복 제거**: 같은 peer로부터의 중복 응답 방지
5. **취소 관리**: 더 이상 필요 없는 요청 취소

### 실제 사용 예시

```
Proposer (제안자)
    │
    ├─→ Request 1 → Peer A ─→ Response
    ├─→ Request 1 → Peer B ─→ Response
    ├─→ Request 1 → Peer C ─→ Response
    ├─→ Request 1 → Peer D ─→ Response (byzantine, 무시)
    │
    └─→ Collector: 3/4 응답 수집 완료 → Quorum 달성!
```

## 핵심 개념

### 1. 세 가지 핵심 Trait

Collector는 세 가지 trait을 통해 역할을 명확히 분리합니다:

#### Originator (요청 발신자)

요청을 보내고 응답을 기다리는 주체입니다.

```rust
pub trait Originator {
    type PublicKey;
    type Request: Committable + Digestible + Codec;

    // 요청을 recipients에게 전송
    async fn send(
        &mut self,
        request: Self::Request,
        recipients: impl Iterator<Item = Self::PublicKey>,
    ) -> Result<Vec<Self::PublicKey>, Error>;

    // 요청 추적 취소
    fn cancel(&mut self, commitment: Digest);
}
```

**역할**:
- 요청 메시지를 여러 peer에게 전송
- 전송 성공/실패 추적
- 불필요한 요청 취소

#### Handler (요청 처리자)

들어오는 요청을 처리하고 응답을 생성하는 주체입니다.

```rust
pub trait Handler {
    type PublicKey;
    type Request: Committable + Digestible + Codec;
    type Response: Committable + Digestible + Codec;

    // 들어오는 요청 처리
    async fn process(
        &mut self,
        originator: Self::PublicKey,
        request: Self::Request,
        sender: oneshot::Sender<Self::Response>,
    );
}
```

**역할**:
- 요청 메시지 검증
- 응답 생성 (옵션)
- oneshot channel을 통한 응답 전송

#### Monitor (응답 수집 모니터)

응답을 집계하고 quorum 달성 여부를 판단하는 주체입니다.

```rust
pub trait Monitor {
    type PublicKey;
    type Response: Committable + Digestible + Codec;

    // handler로부터 응답 수집
    async fn collected(
        &mut self,
        handler: Self::PublicKey,
        response: Self::Response,
        responses: usize, // 현재까지 수집된 응답 수
    );
}
```

**역할**:
- 응답 카운트 추적
- Quorum 달성 감지 (2f+1)
- 집계된 데이터 처리

### 2. Committable과 Digestible

Collector에서 사용되는 모든 메시지는 다음 trait을 구현해야 합니다:

```rust
// 메시지의 commitment (해시)를 생성
pub trait Committable {
    type Commitment;
    fn commit(&self) -> Self::Commitment;
}

// 메시지의 digest (요약)를 생성
pub trait Digestible {
    type Digest;
    fn digest(&self) -> Self::Digest;
}
```

**왜 필요한가?**
- **Commitment**: 요청/응답을 고유하게 식별
- **Digest**: 경량 비교 및 중복 감지
- **추적**: 어떤 요청에 대한 응답인지 매칭

### 3. P2P Implementation

Collector는 `p2p` 모듈을 통해 실제 네트워크 통신을 구현합니다:

```
collector::p2p
    ├─→ Originator 구현 (P2P 네트워크 위에서)
    ├─→ Handler 구현 (수신 메시지 처리)
    └─→ Monitor 구현 (응답 집계)
```

**특징**:
- P2P 네트워크 추상화 위에서 동작
- 암호화된 연결 사용
- 인증된 peer 통신

## 주요 문서

이 디렉토리에는 다음 문서들이 포함되어 있습니다:

1. **[code-analysis.md](./code-analysis.md)** - 코드 구조 및 구현 상세 분석
   - Originator, Handler, Monitor trait 상세 분석
   - P2P collector 구현 분석
   - 메시지 흐름 및 상태 관리
   - 실제 코드 예제

2. **[theory.md](./theory.md)** - 이론적 배경
   - Quorum collection의 이론
   - BFT에서 quorum이 중요한 이유
   - Response aggregation 전략
   - Timeout 처리 이론

3. **[practical-guide.md](./practical-guide.md)** - 실전 사용 가이드
   - Application에서 collector 사용하기
   - Custom handler 구현
   - Quorum 설정
   - Error handling 패턴

## 빠른 시작

### 기본 사용 예제

```rust
use commonware_collector::{Originator, Handler, Monitor};

// 1. Originator로 요청 전송
let mut originator = MyOriginator::new();
let request = MyRequest { data: "vote for block 100" };
let recipients = vec![peer1, peer2, peer3, peer4];

originator.send(request, recipients.into_iter()).await?;

// 2. Handler에서 요청 처리
impl Handler for MyHandler {
    async fn process(&mut self, originator: PublicKey, request: MyRequest, sender: oneshot::Sender<MyResponse>) {
        // 요청 검증
        if self.validate(&request) {
            let response = MyResponse { vote: true };
            let _ = sender.send(response);
        }
    }
}

// 3. Monitor로 응답 집계
impl Monitor for MyMonitor {
    async fn collected(&mut self, handler: PublicKey, response: MyResponse, responses: usize) {
        println!("Received response from {}: {:?} (total: {})", handler, response, responses);

        // Quorum 달성 확인 (2f+1)
        if responses >= self.quorum_size() {
            println!("Quorum achieved! Processing certificate...");
            self.process_certificate(response).await;
        }
    }
}
```

## 다른 Primitive와의 관계

```
Runtime (비동기 실행)
    ↓
P2P (네트워크 통신)
    ↓
Stream (메시지 스트림)
    ↓
Collector (응답 수집) ← 여기
    ↓
    ├─→ Resolver (블록 순서 결정)
    └─→ Consensus (합의 프로토콜)
```

**의존성**:
- **Runtime**: 비동기 작업 실행
- **P2P**: Peer 통신
- **Stream**: 신뢰성 있는 메시지 전송
- **Cryptography**: 서명 검증

**사용처**:
- **Consensus**: Vote 수집 및 quorum 형성
- **Resolver**: Block proposal 수집
- **Application**: Custom 합의 로직

## 성능 특성

### 메시지 복잡도

| 작업 | 복잡도 | 설명 |
|------|--------|------|
| 요청 전송 | O(n) | n = recipients 수 |
| 응답 수집 | O(1) | 단일 응답 처리 |
| Quorum 확인 | O(1) | 카운터 비교 |
| 취소 | O(1) | HashMap 삭제 |

### 네트워크 오버헤드

```
요청 1개 → n개 peer → n개 응답
네트워크 메시지: O(n)
필요한 quorum: 2f+1 (n = 3f+1)
```

**최적화**:
- **조기 중단**: Quorum 달성 후 추가 응답 무시
- **타임아웃**: 느린 peer 대기 시간 제한
- **배치 처리**: 여러 요청을 묶어 전송

## 실전 고려사항

### 1. Quorum Size 설정

```rust
// Byzantine 노드 f개 허용
let n = 3 * f + 1;  // 전체 노드 수
let quorum = 2 * f + 1;  // 필요한 응답 수

// 예: f=1 (1개 악의적 노드 허용)
// n = 4, quorum = 3
```

### 2. Timeout 전략

```rust
// 빠른 응답 우선
let fast_timeout = Duration::from_millis(100);
let slow_timeout = Duration::from_millis(500);

// Quorum 달성 못하면 재시도
if !achieved_quorum {
    retry_with_different_peers().await;
}
```

### 3. Byzantine 노드 처리

```rust
// 응답 검증
if !verify_signature(&response) {
    // 무시하고 다음 응답 대기
    continue;
}

// 일관성 없는 응답 감지
if response.conflicts_with(&previous_responses) {
    // Byzantine 행동 의심
    report_suspicious_peer(handler);
}
```

## 다음 단계

1. **[코드 분석](./code-analysis.md)**을 읽고 구현 상세 이해
2. **[이론 배경](./theory.md)**으로 quorum collection 심화 학습
3. **[실전 가이드](./practical-guide.md)**로 실제 통합 방법 습득
4. **다음 Primitive**: [Resolver](../resolver/README.md) 학습

## 관련 링크

- [Commonware Consensus 문서](https://docs.rs/commonware-consensus/latest/commonware_consensus/)
- [Commonware Collector Crate](https://crates.io/crates/commonware-collector)
- [GitHub Monorepo](https://github.com/commonwarexyz/monorepo)
- [Simplex BFT 설명](https://docs.rs/commonware-consensus/latest/commonware_consensus/simplex/index.html)
- [학습 경로](../../LEARNING_PATH.md)

## 참고 자료

- [Commonware Simplex Consensus](https://docs.rs/commonware-consensus/latest/commonware_consensus/simplex/index.html) - Quorum 기반 BFT 합의
- [BFT Consensus 개요](https://www.cube.exchange/what-is/bft-consensus) - Byzantine Fault Tolerance 기초
- [Commonware GitHub](https://github.com/commonwarexyz/monorepo) - 소스 코드 및 예제

---

**학습 시간**: 6-8시간
**난이도**: ⭐⭐⭐⭐☆ (고급)
**중요도**: ⭐⭐⭐⭐⭐ (필수 - Consensus 핵심)
