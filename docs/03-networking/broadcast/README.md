# Broadcast Primitive 개요

**Broadcast**는 Commonware의 네트워킹 계층에서 메시지를 여러 피어에게 효율적으로 전파하는 primitive입니다. P2P 네트워크에서 신뢰성 있는 메시지 전달을 보장하며, 중복 제거와 백프레셔 처리를 통해 확장성을 제공합니다.

## 왜 Broadcast Primitive가 필요한가?

블록체인 시스템은 본질적으로 **데이터를 모든 노드에 전파**해야 합니다:

- 트랜잭션 전파
- 블록 공지
- 합의 메시지 브로드캐스팅
- 투표 및 제안 공유

이러한 작업을 효율적으로 수행하려면 **최적화된 브로드캐스트 메커니즘**이 필요합니다. Broadcast는 다음을 제공합니다:

1. **메시지 중복 제거**: 같은 메시지를 여러 번 받아도 한 번만 처리
2. **효율적 전파**: 네트워크 토폴로지를 고려한 최적 라우팅
3. **백프레셔 처리**: 과부하 시 메시지 버퍼링 및 제어
4. **LRU 기반 캐싱**: 최근 메시지 추적으로 중복 방지

## 핵심 개념

### 1. Broadcaster Trait

메시지 브로드캐스팅을 위한 핵심 인터페이스입니다.

```rust
pub trait Broadcaster {
    fn broadcast(&self, message: Vec<u8>) -> impl Future<Output = Result<()>>;
    fn subscribe(&self) -> Receiver<Vec<u8>>;
}
```

**역할**:
- 네트워크 전체에 메시지 전파
- 메시지 수신 채널 제공
- 비동기 전송 보장

### 2. Engine

브로드캐스트 로직을 실제로 구현하는 엔진입니다.

**주요 기능**:
- 메시지 라우팅 및 전달
- 피어 연결 관리
- 메시지 버퍼링
- 재전송 로직

### 3. Mailbox

메시지 수신 및 처리를 담당하는 추상화입니다.

**역할**:
- 수신된 메시지 큐잉
- 메시지 디코딩 및 검증
- 중복 메시지 필터링
- 애플리케이션 계층에 전달

### 4. LRU 기반 중복 제거

최근에 본 메시지를 LRU(Least Recently Used) 캐시로 추적합니다.

**작동 원리**:
- 메시지 해시를 LRU 캐시에 저장
- 같은 해시를 가진 메시지 수신 시 무시
- 캐시가 가득 차면 가장 오래된 항목 제거
- 메모리 사용량 제한

## 두 가지 브로드캐스트 유형

### Best-Effort Broadcast

| 특성 | 설명 |
|------|------|
| **보장** | 최선의 노력, 손실 가능 |
| **지연** | 낮음 (~10-50ms) |
| **오버헤드** | 최소 |
| **사용 사례** | 긴급하지 않은 데이터, 상태 공유 |

### Reliable Broadcast

| 특성 | 설명 |
|------|------|
| **보장** | 최종적 전달 보장 |
| **지연** | 중간 (~50-200ms) |
| **오버헤드** | 재전송 메커니즘 |
| **사용 사례** | 트랜잭션, 블록, 합의 메시지 |

## 주요 문서

이 디렉토리에는 다음 문서들이 포함되어 있습니다:

1. **[code-analysis.md](./code-analysis.md)** - 코드 구조 및 구현 상세 분석
   - Broadcaster trait 정의
   - Engine 구현 세부사항
   - Mailbox 메시지 처리
   - LRU 캐시 메커니즘

2. **[theory.md](./theory.md)** - 이론적 배경
   - 브로드캐스트 프로토콜 이론
   - Reliable vs Best-Effort 비교
   - 메시지 중복 제거 전략
   - 확장성 고려사항

3. **[practical-guide.md](./practical-guide.md)** - 실전 사용 가이드
   - 브로드캐스트 네트워크 설정
   - 버퍼 크기 구성
   - 메시지 전파 처리
   - Consensus와 통합

## 빠른 시작

### 기본 브로드캐스트 사용

```rust
use commonware_broadcast::{Engine, Broadcaster};
use commonware_p2p::Network;
use commonware_runtime::tokio::TokioRuntime;

let runtime = TokioRuntime::new();
let network = Network::new(/* config */);
let broadcaster = Engine::new(runtime, network, /* config */);

runtime.block_on(async {
    // 메시지 브로드캐스트
    let message = b"New block available";
    broadcaster.broadcast(message.to_vec()).await?;

    // 메시지 수신
    let mut receiver = broadcaster.subscribe();
    while let Some(message) = receiver.recv().await {
        println!("Received: {:?}", message);
    }
});
```

### LRU 캐시 구성

```rust
use commonware_broadcast::{Engine, Config};

let config = Config {
    // 최대 10,000개 메시지 해시 캐싱
    lru_capacity: 10_000,

    // 버퍼 크기: 1,000개 메시지
    buffer_size: 1_000,

    // 재전송 간격
    retry_interval: Duration::from_millis(100),
};

let broadcaster = Engine::with_config(runtime, network, config);
```

## 다른 Primitive와의 관계

```
Runtime (기초)
    ↓
Network Stack
    ↓
    ├─→ P2P (피어 발견)
    ├─→ Stream (양방향 통신)
    └─→ Broadcast (다자간 전파) ← 현재
        ↓
        └─→ Consensus (합의 메시지 브로드캐스트)
```

**Broadcast가 의존하는 것들:**

- **P2P**: 피어 연결 관리 및 발견
- **Stream**: 개별 피어와의 메시지 전송
- **Runtime**: 비동기 작업 스케줄링
- **Cryptography**: 메시지 서명 및 검증 (선택적)

**Broadcast를 사용하는 것들:**

- **Consensus**: 제안 및 투표 전파
- **Collector**: 트랜잭션 풀 동기화
- **Data Availability**: 데이터 샤드 공유

## 성능 특성

### Latency (지연)

| 네트워크 크기 | Best-Effort | Reliable |
|--------------|-------------|----------|
| 10 노드 | 10-20ms | 20-50ms |
| 100 노드 | 50-100ms | 100-200ms |
| 1,000 노드 | 100-200ms | 200-500ms |

### Throughput (처리량)

| 메시지 크기 | 처리량 (메시지/초) |
|------------|------------------|
| 1 KB | ~10,000 |
| 10 KB | ~5,000 |
| 100 KB | ~1,000 |

### 메모리 사용량

```
LRU Cache: capacity × 32 bytes (해시)
Buffer: buffer_size × avg_message_size
Total: ~10 MB (기본 구성)
```

## 확장성 고려사항

### 네트워크 토폴로지

1. **Full Mesh**: 모든 노드가 직접 연결 (소규모)
2. **Gossip**: 무작위 피어에게 전파 (중규모)
3. **Tree**: 계층적 전파 (대규모)

### 백프레셔 처리

```rust
// 버퍼가 가득 찬 경우
if buffer.is_full() {
    // 오래된 메시지 제거
    buffer.evict_oldest();

    // 또는 전송 속도 제한
    rate_limiter.wait().await;
}
```

### 메시지 우선순위

```rust
enum Priority {
    Critical,  // 합의 메시지
    High,      // 블록
    Normal,    // 트랜잭션
    Low,       // 상태 공유
}
```

## 일반적인 문제와 해결책

### 1. 메시지 폭풍 (Message Storm)

**증상**: 네트워크에 메시지가 넘쳐남

**해결**:
- LRU 캐시로 중복 제거
- 전송률 제한
- 백프레셔 메커니즘

### 2. 파티션 내성

**증상**: 네트워크 분할 시 메시지 손실

**해결**:
- Reliable broadcast 사용
- 재연결 시 동기화
- 메시지 재전송

### 3. 메모리 누수

**증상**: LRU 캐시가 무한 증가

**해결**:
- 고정 크기 LRU 캐시
- 주기적 정리
- 메시지 TTL (Time-To-Live)

## 다음 단계

1. **[코드 분석](./code-analysis.md)**을 읽고 구현 상세 이해
2. **[이론 배경](./theory.md)**으로 브로드캐스트 프로토콜 심화 학습
3. **[실전 가이드](./practical-guide.md)**로 실제 통합 방법 습득
4. **다음 Primitive**: [Consensus](../../05-consensus/consensus/README.md) 학습

## 관련 링크

- [P2P Primitive](../p2p/README.md)
- [Stream Primitive](../stream/README.md)
- [Consensus 통합](../../05-consensus/consensus/README.md)
- [Commonware 아키텍처 개요](../../00-introduction/architecture-overview.md)

---

**학습 시간**: 2-3시간
**난이도**: ⭐⭐⭐☆☆ (중급)
**중요도**: ⭐⭐⭐⭐☆ (핵심)
