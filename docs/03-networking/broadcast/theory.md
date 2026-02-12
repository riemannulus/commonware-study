# Broadcast Primitive 이론적 배경

이 문서는 브로드캐스트 프로토콜의 이론적 기초, 분산 시스템에서의 브로드캐스팅 문제, 그리고 다양한 브로드캐스트 변형을 다룹니다.

## 목차

1. [브로드캐스트 문제 정의](#브로드캐스트-문제-정의)
2. [브로드캐스트 속성](#브로드캐스트-속성)
3. [브로드캐스트 유형](#브로드캐스트-유형)
4. [메시지 중복 제거](#메시지-중복-제거)
5. [전파 패턴](#전파-패턴)
6. [확장성 분석](#확장성-분석)
7. [신뢰성 vs 성능 트레이드오프](#신뢰성-vs-성능-트레이드오프)

---

## 브로드캐스트 문제 정의

### 문제 진술

**브로드캐스트(Broadcast)**는 분산 시스템에서 한 노드가 보낸 메시지를 **모든 노드가 받도록 보장**하는 문제입니다.

```
Sender         Network         Receivers
  S    -----> [P2P Mesh] ----> R1, R2, R3, ..., Rn

목표: S가 보낸 메시지 m을 모든 R이 받는다
```

### 도전 과제

1. **네트워크 지연**: 메시지 전달 시간이 불균등
2. **노드 장애**: 일부 노드가 죽거나 응답 없음
3. **메시지 손실**: 네트워크 오류로 메시지 유실
4. **중복 수신**: 같은 메시지를 여러 경로로 받음
5. **비잔틴 노드**: 악의적으로 잘못된 메시지 전송

### 기본 가정

Commonware broadcast는 다음을 가정합니다:

- **부분적 동기성 (Partial Synchrony)**: 메시지는 결국 도착 (bound 있음)
- **인증된 통신**: 메시지 출처 검증 가능
- **다수 정직 노드**: 2/3 이상이 정직하게 동작

---

## 브로드캐스트 속성

### 1. Validity (유효성)

**정의**: 정직한 노드가 메시지 m을 브로드캐스트하면, 결국 모든 정직한 노드가 m을 받는다.

```
송신자 S (정직) --broadcast(m)--> 모든 정직한 수신자 R
```

**수학적 표현**:
```
∀ honest node S, ∀ message m:
  S broadcasts m ⇒ ∀ honest node R: R eventually receives m
```

### 2. Agreement (합의)

**정의**: 한 정직한 노드가 메시지 m을 받으면, 모든 정직한 노드도 m을 받는다.

```
R1이 m을 받음 ⇒ R2, R3, ..., Rn도 m을 받음
```

**수학적 표현**:
```
∀ honest nodes R1, R2, ∀ message m:
  R1 receives m ⇒ R2 eventually receives m
```

### 3. Integrity (무결성)

**정의**: 정직한 노드는 같은 메시지를 최대 한 번만 전달한다.

```
R이 m을 받음 ⇒ S가 m을 보냈고, R은 m을 한 번만 처리
```

**수학적 표현**:
```
∀ honest node R, ∀ message m:
  R delivers m ⇒ (S sent m) ∧ (R delivers m exactly once)
```

### 4. Totality (전체성)

**정의**: 모든 정직한 노드는 결국 메시지를 전달한다 (블록되지 않음).

```
∀ honest node R: R eventually delivers some message
```

---

## 브로드캐스트 유형

### 1. Best-Effort Broadcast (BEB)

**정의**: 최선의 노력으로 메시지를 전달하지만, 보장은 없음.

**속성**:
- ✓ Validity (정직한 송신자와 수신자 사이)
- ✗ Agreement (보장 안 됨)
- ✓ Integrity

**사용 사례**:
- 상태 공유 (state gossip)
- 통계 정보 전파
- 긴급하지 않은 알림

**구현**:
```rust
async fn best_effort_broadcast(message: Vec<u8>) -> Result<()> {
    let peers = network.connected_peers();

    for peer_id in peers {
        // 전송만 시도, 실패해도 재시도 안 함
        let _ = network.send(peer_id, message.clone()).await;
    }

    Ok(())
}
```

**장점**:
- 낮은 지연 (~10-20ms)
- 최소 오버헤드
- 간단한 구현

**단점**:
- 메시지 손실 가능
- 일부 노드가 받지 못할 수 있음

### 2. Reliable Broadcast (RB)

**정의**: 모든 정직한 노드가 메시지를 받도록 보장.

**속성**:
- ✓ Validity
- ✓ Agreement
- ✓ Integrity

**사용 사례**:
- 트랜잭션 전파
- 블록 공지
- 합의 메시지

**구현**:
```rust
async fn reliable_broadcast(message: Vec<u8>) -> Result<()> {
    let message_hash = hash(&message);
    let mut acks: HashMap<PeerId, bool> = HashMap::new();

    // 1단계: 모든 피어에게 전송
    for peer_id in network.connected_peers() {
        network.send(peer_id, message.clone()).await?;
    }

    // 2단계: ACK 수집
    let timeout = Duration::from_secs(5);
    let start = Instant::now();

    while start.elapsed() < timeout {
        match network.recv_ack(message_hash).await {
            Ok(peer_id) => {
                acks.insert(peer_id, true);
            }
            Err(_) => break,
        }
    }

    // 3단계: ACK 못 받은 피어에게 재전송
    for peer_id in network.connected_peers() {
        if !acks.contains_key(&peer_id) {
            network.send(peer_id, message.clone()).await?;
        }
    }

    Ok(())
}
```

**장점**:
- 전달 보장
- 모든 노드가 메시지 받음
- 네트워크 파티션 복구 후 동기화

**단점**:
- 높은 지연 (~50-200ms)
- ACK 오버헤드
- 재전송 메커니즘 필요

### 3. Byzantine Reliable Broadcast (BRB)

**정의**: 비잔틴 노드가 있어도 신뢰성 보장.

**속성**:
- ✓ Validity
- ✓ Agreement
- ✓ Integrity
- ✓ Byzantine Fault Tolerance

**추가 보장**:
- **Consistency**: 두 정직한 노드가 같은 송신자로부터 메시지를 받으면, 같은 메시지를 받는다.

**사용 사례**:
- 합의 프로토콜
- 검증된 데이터 전파
- 보안 중요 메시지

**구현** (Bracha's Reliable Broadcast):
```rust
async fn byzantine_reliable_broadcast(message: Vec<u8>) -> Result<()> {
    let n = network.peer_count();
    let f = n / 3; // 최대 비잔틴 노드 수

    // 1단계: SEND - 모든 노드에게 전송
    for peer_id in network.connected_peers() {
        network.send(peer_id, BroadcastMsg::Send(message.clone())).await?;
    }

    let mut echo_votes: HashMap<Hash, usize> = HashMap::new();
    let mut ready_votes: HashMap<Hash, usize> = HashMap::new();

    loop {
        let msg = network.recv().await?;

        match msg {
            // 2단계: ECHO - 메시지 받으면 ECHO 보냄
            BroadcastMsg::Send(m) => {
                let hash = hash(&m);
                for peer_id in network.connected_peers() {
                    network.send(peer_id, BroadcastMsg::Echo(hash)).await?;
                }
            }

            // 3단계: READY - n-f개 ECHO 받으면 READY 보냄
            BroadcastMsg::Echo(hash) => {
                *echo_votes.entry(hash).or_insert(0) += 1;

                if echo_votes[&hash] >= n - f {
                    for peer_id in network.connected_peers() {
                        network.send(peer_id, BroadcastMsg::Ready(hash)).await?;
                    }
                }
            }

            // 4단계: DELIVER - 2f+1개 READY 받으면 전달
            BroadcastMsg::Ready(hash) => {
                *ready_votes.entry(hash).or_insert(0) += 1;

                if ready_votes[&hash] >= 2 * f + 1 {
                    // 메시지 전달
                    deliver_message(message).await?;
                    return Ok(());
                }
            }
        }
    }
}
```

**장점**:
- 비잔틴 내성
- 강력한 일관성 보장
- 악의적 노드 방어

**단점**:
- 매우 높은 지연 (~200-500ms)
- O(n²) 메시지 복잡도
- 높은 대역폭 사용

---

## 메시지 중복 제거

### 중복 문제

브로드캐스트 네트워크에서 메시지는 여러 경로로 전달되어 중복 수신될 수 있습니다.

```
    S
   /|\
  / | \
 A  B  C
  \ | /
   \|/
    R

R은 S의 메시지를 A, B, C로부터 3번 받음
```

### 해결책 1: 메시지 ID 추적

**방법**: 각 메시지에 고유 ID를 부여하고, 본 ID를 추적.

```rust
struct MessageTracker {
    seen_ids: HashSet<MessageId>,
}

impl MessageTracker {
    fn is_duplicate(&mut self, id: MessageId) -> bool {
        !self.seen_ids.insert(id)
    }
}
```

**문제**:
- 메모리 무한 증가
- 오래된 메시지 ID로 메모리 낭비

### 해결책 2: LRU 캐시

**방법**: 고정 크기 LRU 캐시로 최근 메시지만 추적.

```rust
use lru::LruCache;

struct LruDeduplicator {
    cache: LruCache<Hash, ()>,
}

impl LruDeduplicator {
    fn new(capacity: usize) -> Self {
        Self {
            cache: LruCache::new(capacity),
        }
    }

    fn is_duplicate(&mut self, message: &[u8]) -> bool {
        let hash = hash(message);

        if self.cache.contains(&hash) {
            true
        } else {
            self.cache.put(hash, ());
            false
        }
    }
}
```

**장점**:
- 고정 메모리 사용
- O(1) 조회 시간
- 자동 메모리 관리

**단점**:
- 캐시에서 제거된 메시지 재수신 시 중복 처리 가능 (확률 낮음)

### 해결책 3: Bloom Filter

**방법**: 공간 효율적인 확률적 자료구조 사용.

```rust
use bloom::BloomFilter;

struct BloomDeduplicator {
    filter: BloomFilter,
}

impl BloomDeduplicator {
    fn new(capacity: usize, false_positive_rate: f64) -> Self {
        Self {
            filter: BloomFilter::with_rate(false_positive_rate, capacity),
        }
    }

    fn is_duplicate(&mut self, message: &[u8]) -> bool {
        let hash = hash(message);

        if self.filter.contains(&hash) {
            // 아마도 중복 (false positive 가능)
            true
        } else {
            self.filter.insert(&hash);
            false
        }
    }
}
```

**장점**:
- 매우 작은 메모리 (~1 byte per message)
- O(k) 조회 (k는 해시 함수 개수)

**단점**:
- False positive 가능 (새 메시지를 중복으로 판단)
- 제거 불가능 (Counting Bloom Filter 필요)

### 메모리 사용량 비교

| 방법 | 10,000 메시지 | 100,000 메시지 | False Positive |
|------|--------------|----------------|----------------|
| HashSet | ~320 KB | ~3.2 MB | 0% |
| LRU Cache | ~320 KB (고정) | ~320 KB (고정) | 0% (캐시 내) |
| Bloom Filter | ~12 KB | ~120 KB | 1% |

---

## 전파 패턴

### 1. Flooding

**정의**: 모든 피어에게 즉시 전송.

```
    S
   /|\
  A B C
  |\ /|
  | X |
  |/ \|
  D   E

각 노드가 모든 이웃에게 전파
메시지 복잡도: O(n²)
```

**구현**:
```rust
async fn flood_broadcast(message: Vec<u8>) -> Result<()> {
    for peer_id in network.connected_peers() {
        network.send(peer_id, message.clone()).await?;
    }
    Ok(())
}
```

**특성**:
- 지연: O(1) - 단일 홉
- 메시지: O(n²) - 모든 연결에 전송
- 대역폭: 매우 높음

### 2. Gossip Protocol

**정의**: 무작위 k개 피어에게만 전송.

```
    S
   / \
  A   B
  |   |
  C   D

각 노드가 무작위 fanout=2 피어에게 전파
메시지 복잡도: O(n log n)
```

**구현**:
```rust
async fn gossip_broadcast(message: Vec<u8>, fanout: usize) -> Result<()> {
    let peers = network.connected_peers();
    let selected = select_random_peers(&peers, fanout);

    for peer_id in selected {
        network.send(peer_id, message.clone()).await?;
    }

    Ok(())
}

fn select_random_peers(peers: &[PeerId], k: usize) -> Vec<PeerId> {
    use rand::seq::SliceRandom;
    let mut rng = rand::thread_rng();

    let mut selected = peers.to_vec();
    selected.shuffle(&mut rng);
    selected.truncate(k);
    selected
}
```

**특성**:
- 지연: O(log n) - 로그 홉
- 메시지: O(n log n) - 효율적
- 대역폭: 적당함

**최적 fanout 계산**:
```
fanout = log(n) + c

여기서:
- n: 네트워크 크기
- c: 상수 (일반적으로 3-5)

예시:
- n=100: fanout ≈ 7-9
- n=1000: fanout ≈ 10-12
```

### 3. Tree-based

**정의**: 계층적 트리 구조로 전파.

```
        S
       / \
      A   B
     / \ / \
    C  D E  F

각 노드가 자식 노드에게만 전파
메시지 복잡도: O(n)
```

**구현**:
```rust
struct TreeNode {
    children: Vec<PeerId>,
}

async fn tree_broadcast(message: Vec<u8>, node: &TreeNode) -> Result<()> {
    for child_id in &node.children {
        network.send(*child_id, message.clone()).await?;
    }
    Ok(())
}
```

**특성**:
- 지연: O(log n) - 트리 높이
- 메시지: O(n) - 최소
- 대역폭: 최소

**문제**:
- 노드 장애 시 하위 트리 전체 격리
- 트리 재구성 오버헤드

### 비교

| 패턴 | 지연 | 메시지 복잡도 | 대역폭 | 내결함성 |
|------|------|-------------|-------|---------|
| Flooding | O(1) | O(n²) | 매우 높음 | 최고 |
| Gossip | O(log n) | O(n log n) | 적당 | 높음 |
| Tree | O(log n) | O(n) | 최소 | 낮음 |

---

## 확장성 분석

### 네트워크 크기별 성능

#### 소규모 네트워크 (n ≤ 100)

**권장**: Flooding

- 낮은 지연이 중요
- 대역폭 충분
- 간단한 구현

```rust
let config = Config {
    strategy: RoutingStrategy::Flood,
    lru_capacity: 1_000,
    buffer_size: 500,
};
```

#### 중규모 네트워크 (100 < n ≤ 1,000)

**권장**: Gossip (fanout = 10-15)

- 지연과 대역폭 균형
- 높은 내결함성
- 동적 적응 가능

```rust
let config = Config {
    strategy: RoutingStrategy::Gossip {
        fanout: (n as f64).log2() as usize + 5,
    },
    lru_capacity: 10_000,
    buffer_size: 2_000,
};
```

#### 대규모 네트워크 (n > 1,000)

**권장**: Hybrid (Tree + Gossip)

- 트리로 구조적 전파
- Gossip으로 누락 보완
- 계층적 조직

```rust
let config = Config {
    strategy: RoutingStrategy::Hybrid {
        primary: Box::new(TreeRouting::new()),
        secondary: Box::new(GossipRouting::new(10)),
    },
    lru_capacity: 50_000,
    buffer_size: 5_000,
};
```

### 대역폭 분석

#### 메시지 크기별 영향

| 메시지 크기 | 100 노드 | 1,000 노드 | 최적 전략 |
|------------|---------|-----------|---------|
| 1 KB | 100 KB/msg | 1 MB/msg | Flooding |
| 10 KB | 1 MB/msg | 10 MB/msg | Gossip |
| 100 KB | 10 MB/msg | 100 MB/msg | Tree |

#### 대역폭 요구사항

```
Bandwidth = msg_size × fanout × msg_rate

예시 (Gossip, fanout=10):
- 1 KB 메시지, 100 msg/s: 1 MB/s
- 10 KB 메시지, 10 msg/s: 1 MB/s
- 100 KB 메시지, 1 msg/s: 1 MB/s
```

### 지연 분석

#### 홉별 지연

```
Total_Latency = Network_Latency × Hops + Processing_Latency

여기서:
- Network_Latency: 네트워크 전송 시간 (~10-50ms)
- Hops: 홉 수 (Flooding=1, Gossip=log n, Tree=log n)
- Processing_Latency: 메시지 처리 시간 (~1-5ms)
```

#### 예시 계산

**Flooding (n=100)**:
```
Latency = 20ms × 1 + 2ms = 22ms
```

**Gossip (n=100, fanout=10)**:
```
Hops = log₁₀(100) = 2
Latency = 20ms × 2 + 2ms = 42ms
```

**Tree (n=100, branching=4)**:
```
Hops = log₄(100) ≈ 3.3
Latency = 20ms × 3.3 + 2ms = 68ms
```

---

## 신뢰성 vs 성능 트레이드오프

### 트레이드오프 공간

```
High Reliability
    │
    │  Byzantine RB
    │     │
    │     │
    │  Reliable Broadcast
    │     │
    │     │
    │  Best-Effort
    │
    └─────────────────> High Performance
```

### 선택 기준

#### Use Best-Effort Broadcast when:

- [ ] 메시지 손실이 허용됨
- [ ] 낮은 지연이 critical
- [ ] 대역폭 제한이 있음
- [ ] 주기적으로 재전송되는 데이터

**예시**: 노드 상태 heartbeat, 통계 정보

#### Use Reliable Broadcast when:

- [ ] 모든 노드가 메시지를 받아야 함
- [ ] 중간 지연 허용 가능
- [ ] 네트워크가 신뢰할 수 없음
- [ ] 한 번만 전송되는 중요 데이터

**예시**: 트랜잭션, 블록, 설정 업데이트

#### Use Byzantine RB when:

- [ ] 비잔틴 노드 존재 가능
- [ ] 강력한 일관성 필요
- [ ] 보안이 최우선
- [ ] 높은 지연 감수 가능

**예시**: 합의 프로토콜, 검증된 체크포인트

### 성능 지표 비교

| 지표 | Best-Effort | Reliable | Byzantine RB |
|------|-------------|----------|--------------|
| 지연 | 10-50ms | 50-200ms | 200-500ms |
| 대역폭 | 1x | 1.5-2x | 3-5x |
| CPU | 낮음 | 중간 | 높음 |
| 전달 보장 | ~95% | ~99.9% | 100% |
| 비잔틴 내성 | ✗ | ✗ | ✓ |

---

## 실제 시스템 사례

### Bitcoin

- **유형**: Best-Effort Gossip
- **Fanout**: ~8
- **특징**: 단순, 최종적 일관성

### Ethereum

- **유형**: Best-Effort Gossip (devp2p)
- **Fanout**: 동적 (~10-20)
- **특징**: Kademlia DHT 기반 피어 발견

### Tendermint/CometBFT

- **유형**: Reliable Gossip (Gossip + Consensus)
- **Fanout**: ~10
- **특징**: 합의 메시지는 Byzantine RB 수준

### Commonware

- **유형**: Configurable (Best-Effort to Byzantine RB)
- **Fanout**: 설정 가능
- **특징**: 모듈식, 애플리케이션별 최적화 가능

---

## 요약

### 핵심 원칙

1. **신뢰성-성능 트레이드오프**: 애플리케이션 요구사항에 맞춰 선택
2. **중복 제거**: LRU 캐시로 효율적 관리
3. **전파 패턴**: 네트워크 크기에 따라 최적화
4. **확장성**: Gossip 또는 Hybrid로 대규모 네트워크 지원

### 설계 결정 체크리스트

- [ ] 메시지 손실 허용도?
- [ ] 최대 허용 지연?
- [ ] 대역폭 제약?
- [ ] 네트워크 크기?
- [ ] 비잔틴 노드 존재 가능성?

이러한 질문에 답하면 적절한 브로드캐스트 전략을 선택할 수 있습니다.

---

**다음**: [practical-guide.md](./practical-guide.md)에서 실전 통합 방법을 학습하세요.
