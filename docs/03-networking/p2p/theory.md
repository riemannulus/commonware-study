# P2P Networking 이론 (Theory)

이 문서는 P2P 네트워킹의 이론적 배경과 Commonware P2P primitive의 설계 원리를 설명합니다.

## 목차 (Table of Contents)

1. [P2P 네트워킹 기초](#p2p-네트워킹-기초)
2. [Gossip 프로토콜](#gossip-프로토콜)
3. [피어 발견 메커니즘](#피어-발견-메커니즘)
4. [네트워크 토폴로지](#네트워크-토폴로지)
5. [인증과 암호화](#인증과-암호화)
6. [Rate Limiting과 Fairness](#rate-limiting과-fairness)
7. [네트워크 파티션과 복원력](#네트워크-파티션과-복원력)

---

## P2P 네트워킹 기초

### 중앙화 vs 분산화

**중앙화 (Centralized)**:
```
     Clients
        │
        ↓
   ┌────────┐
   │ Server │ ← 단일 장애 지점
   └────────┘
```

**분산화 (P2P)**:
```
    Peer A ←→ Peer B
       ↕         ↕
    Peer C ←→ Peer D
```

### P2P 네트워크의 특징

| 특성 | 설명 | 장점 | 단점 |
|------|------|------|------|
| **탈중앙화** | 중앙 서버 없음 | 단일 장애 지점 제거 | 조정 복잡성 증가 |
| **확장성** | 피어 추가로 용량 증가 | 수평 확장 용이 | 비균일한 부하 분산 |
| **복원력** | 일부 노드 실패 허용 | 높은 가용성 | 네트워크 파티션 가능 |
| **자율성** | 각 피어가 독립적 | 검열 저항성 | 악의적 행동 가능 |

### CAP 정리와 P2P

분산 시스템은 세 가지 중 두 가지만 보장할 수 있습니다:

**CAP Triangle**:
```
        Consistency
           /\
          /  \
         /    \
        /      \
       /        \
  Availability — Partition Tolerance
```

**P2P 블록체인의 선택**:
- ✅ **Partition Tolerance**: 필수 (네트워크 분할 불가피)
- ⚖️ **Consistency vs Availability**: 트레이드오프
  - Bitcoin/Ethereum: Eventual consistency + High availability
  - BFT 합의: Strong consistency + Lower availability

### 네트워크 모델

**동기 네트워크 (Synchronous)**:
- 메시지 지연 상한 보장
- 현실적이지 않음
- 이론적 분석에 유용

**비동기 네트워크 (Asynchronous)**:
- 메시지 지연 무한 가능
- FLP 불가능성 (완전한 합의 불가능)
- 현실 세계 모델

**부분 동기 네트워크 (Partially Synchronous)**:
- 대부분 동기적, 가끔 비동기적
- 실용적인 합의 프로토콜 가능
- Commonware가 가정하는 모델

---

## Gossip 프로토콜

### Epidemic 알고리즘

Gossip은 전염병 확산과 유사한 메커니즘으로 정보를 전파합니다.

**기본 원리**:
```
Round 1:  Node A → Node B
Round 2:  Node A → Node C, Node B → Node D
Round 3:  4 nodes spreading...
Round n:  All nodes infected
```

### Gossip 변형

#### 1. Push Gossip

노드가 이웃에게 능동적으로 정보를 전송:

```rust
// Pseudo-code
async fn push_gossip(message: Message) {
    loop {
        let peers = select_random_peers(fanout);
        for peer in peers {
            send(peer, message.clone()).await;
        }
        sleep(gossip_interval).await;
    }
}
```

**특징**:
- 빠른 초기 전파
- 후반부 느림 (대부분이 이미 알고 있음)

#### 2. Pull Gossip

노드가 이웃으로부터 정보를 요청:

```rust
// Pseudo-code
async fn pull_gossip() {
    loop {
        let peers = select_random_peers(fanout);
        for peer in peers {
            let messages = request_missing(peer).await;
            process(messages).await;
        }
        sleep(gossip_interval).await;
    }
}
```

**특징**:
- 느린 초기 전파
- 빠른 후반부 (누락 메시지 효율적 보완)

#### 3. Push-Pull Gossip (하이브리드)

두 방식의 장점을 결합:

```rust
// Pseudo-code
async fn push_pull_gossip(message: Message) {
    loop {
        let peers = select_random_peers(fanout);
        for peer in peers {
            // Push: 내가 가진 것 전송
            send(peer, message.clone()).await;

            // Pull: 상대가 가진 것 요청
            let missing = request_missing(peer).await;
            process(missing).await;
        }
        sleep(gossip_interval).await;
    }
}
```

**특징**:
- 모든 단계에서 빠른 전파
- 대부분의 실용적 시스템이 사용

### Gossip 수학적 분석

**전파 시간**:
```
T(n) = O(log n)
```

**메시지 복잡도**:
```
M(n) = O(n log n)
```

**수렴 확률**:
```
P(전체 전파) ≈ 1 - e^(-fanout)
```

**Fanout 선택**:
- Fanout = 3: 약 95% 도달률
- Fanout = 5: 약 99.3% 도달률
- Fanout = 10: 약 99.995% 도달률

### 실제 Gossip 구현 고려사항

#### 중복 제거

```rust
struct GossipTracker {
    seen_messages: LruCache<MessageId, Instant>,
    max_age: Duration,
}

impl GossipTracker {
    fn should_process(&mut self, msg_id: &MessageId) -> bool {
        if self.seen_messages.contains(msg_id) {
            return false; // 이미 본 메시지
        }
        self.seen_messages.put(*msg_id, Instant::now());
        true
    }

    fn cleanup_old(&mut self, now: Instant) {
        self.seen_messages.retain(|_, time| {
            now.duration_since(*time) < self.max_age
        });
    }
}
```

#### Fanout 동적 조정

```rust
struct AdaptiveGossip {
    current_fanout: usize,
    target_delivery_rate: f64,
    actual_delivery_rate: f64,
}

impl AdaptiveGossip {
    fn adjust_fanout(&mut self) {
        if self.actual_delivery_rate < self.target_delivery_rate {
            self.current_fanout += 1; // 전파력 증가
        } else if self.actual_delivery_rate > self.target_delivery_rate * 1.1 {
            self.current_fanout = (self.current_fanout - 1).max(3); // 부하 감소
        }
    }
}
```

#### 우선순위 기반 Gossip

```rust
enum MessagePriority {
    Critical,  // 즉시 전파 (합의 메시지)
    High,      // 빠른 전파 (블록)
    Normal,    // 일반 전파 (트랜잭션)
    Low,       // 느린 전파 (메타데이터)
}

async fn prioritized_gossip(messages: Vec<(Message, MessagePriority)>) {
    // 우선순위별로 다른 fanout 사용
    for (msg, priority) in messages {
        let fanout = match priority {
            MessagePriority::Critical => 10,
            MessagePriority::High => 5,
            MessagePriority::Normal => 3,
            MessagePriority::Low => 2,
        };
        gossip_to_n_peers(msg, fanout).await;
    }
}
```

---

## 피어 발견 메커니즘

### Bootstrap 노드

**역할**:
- 네트워크 진입점 제공
- 초기 피어 목록 제공
- 신규 노드를 기존 네트워크에 연결

**작동 방식**:
```
1. 신규 노드 → Bootstrap 노드 연결
2. Bootstrap → 활성 피어 목록 반환
3. 신규 노드 → 반환된 피어에 연결
4. 신규 노드가 네트워크 일부가 됨
```

**보안 고려사항**:
- Bootstrap 노드 중앙화 위험
- Sybil 공격 가능성
- 해결: 여러 Bootstrap 노드, 피어 검증

### Distributed Hash Table (DHT)

**Kademlia DHT**:
```
거리 함수: d(a, b) = a XOR b

라우팅 테이블:
  Bucket 0: 거리 [2^0, 2^1) 의 피어
  Bucket 1: 거리 [2^1, 2^2) 의 피어
  ...
  Bucket 159: 거리 [2^159, 2^160) 의 피어
```

**피어 조회 알고리즘**:
```rust
async fn find_peer(target: PeerId) -> Option<PeerAddress> {
    let mut closest = k_closest_peers(target);
    let mut queried = HashSet::new();

    loop {
        let to_query: Vec<_> = closest
            .iter()
            .filter(|p| !queried.contains(p))
            .take(alpha) // 병렬성 매개변수
            .collect();

        if to_query.is_empty() {
            break;
        }

        for peer in to_query {
            queried.insert(peer);
            let response = ask_peer_for_closest(peer, target).await;
            closest.extend(response);
            closest.sort_by_distance(target);
            closest.truncate(k);
        }
    }

    closest.first().map(|p| p.address)
}
```

**성능 특성**:
- 조회 시간: O(log n)
- 라우팅 테이블 크기: O(log n)
- 네트워크 크기에 확장 가능

### Gossip 기반 발견

**PeerExchange 프로토콜**:
```rust
struct PeerExchangeMessage {
    /// 내가 아는 피어 목록
    known_peers: Vec<PeerInfo>,

    /// 내가 연결된 피어 수
    connection_count: u32,

    /// 추가 연결 수용 가능 여부
    accepting_connections: bool,
}

async fn peer_exchange_round() {
    let peers = select_random_peers(3);
    for peer in peers {
        // 상호 피어 정보 교환
        let remote_peers = exchange_peers(peer, my_peers).await;

        // 새로운 피어 발견
        for new_peer in remote_peers {
            if should_connect_to(new_peer) {
                connect(new_peer).await;
            }
        }
    }
}
```

**장점**:
- 구현 단순
- 자연스러운 네트워크 형성
- DHT 오버헤드 없음

**단점**:
- 특정 피어 찾기 어려움
- 수렴 시간 길 수 있음

### mDNS (Local Discovery)

로컬 네트워크에서 피어 자동 발견:

```rust
async fn mdns_discovery() {
    let service_name = "_commonware._tcp.local";

    // 서비스 광고
    mdns.advertise(service_name, port).await;

    // 서비스 탐색
    let discovered = mdns.discover(service_name).await;
    for peer in discovered {
        connect_to_local_peer(peer).await;
    }
}
```

**사용 사례**:
- 개발/테스트 환경
- 프라이빗 네트워크
- LAN 클러스터

---

## 네트워크 토폴로지

### 완전 연결 (Full Mesh)

모든 노드가 서로 연결:

```
  A ←→ B
  ↕ ╲╱ ↕
  C ←→ D
```

**특징**:
- 연결 수: n(n-1)/2
- 지연: 최소 (1 hop)
- 확장성: 매우 낮음 (O(n²))

**사용 사례**:
- 검증자 네트워크 (소수 노드)
- Private 합의 네트워크

### 부분 연결 (Partial Mesh)

각 노드가 일부 노드와만 연결:

```
  A ←→ B
  ↕     ↕
  C ←→ D ←→ E
        ↕     ↕
        F ←→ G
```

**특징**:
- 연결 수: k × n (k = 평균 차수)
- 지연: log(n) ~ n
- 확장성: 높음

**사용 사례**:
- Public 블록체인
- 대규모 P2P 네트워크

### 구조화된 토폴로지

#### Ring Topology (DHT)

```
  A → B → C
  ↑       ↓
  F ← E ← D
```

#### Tree Topology

```
        A (root)
       / \
      B   C
     / \ / \
    D  E F  G
```

### Random Graph

무작위 연결:

```rust
fn build_random_graph(nodes: Vec<Node>, avg_degree: usize) -> Graph {
    let mut graph = Graph::new();
    for node in &nodes {
        let neighbors = select_random(nodes, avg_degree);
        for neighbor in neighbors {
            graph.add_edge(node, neighbor);
        }
    }
    graph
}
```

**특징**:
- Erdős-Rényi 모델
- 작은 세계 특성 (small world)
- 평균 경로 길이: O(log n)

### 토폴로지 선택 기준

| 요구사항 | 추천 토폴로지 | 이유 |
|----------|--------------|------|
| 낮은 지연 | Full Mesh | 직접 연결 |
| 높은 확장성 | Partial Mesh / DHT | 연결 수 제한 |
| 간단한 구현 | Random Graph | 관리 오버헤드 최소 |
| 예측 가능성 | Ring / Tree | 구조적 보장 |
| 복원력 | Random Graph | 다중 경로 |

---

## 인증과 암호화

### 피어 인증

**Challenge-Response 프로토콜**:

```
1. A → B: "Hello, I am A" + NonceA
2. B → A: "Hello, I am B" + NonceB + Sign(NonceA, B's key)
3. A → B: Sign(NonceB, A's key)
4. Both verify signatures
```

**구현**:
```rust
async fn authenticate_peer(
    my_key: &PrivateKey,
    peer_pubkey: &PublicKey,
    stream: &mut TcpStream,
) -> Result<()> {
    // 1. 논스 생성 및 전송
    let my_nonce = generate_nonce();
    stream.write_all(&my_nonce).await?;

    // 2. 피어의 논스 및 서명 수신
    let peer_nonce = stream.read_exact(32).await?;
    let peer_signature = stream.read_exact(64).await?;

    // 3. 피어 서명 검증
    peer_pubkey.verify(&my_nonce, &peer_signature)?;

    // 4. 내 서명 전송
    let my_signature = my_key.sign(&peer_nonce);
    stream.write_all(&my_signature).await?;

    Ok(())
}
```

### 전방향 비밀성 (Forward Secrecy)

**Diffie-Hellman 키 교환**:

```
A의 비밀: a
B의 비밀: b

A 공개: g^a mod p
B 공개: g^b mod p

공유 비밀: g^(ab) mod p
```

**Noise Protocol Framework**:
```rust
// Noise_XX pattern (상호 인증)
async fn noise_handshake(
    static_key: &PrivateKey,
    stream: &mut TcpStream,
) -> Result<(CipherState, CipherState)> {
    let mut handshake = NoiseBuilder::new("Noise_XX_25519_ChaChaPoly_BLAKE2s")
        .local_private_key(static_key.as_bytes())
        .build_initiator()?;

    // Handshake 메시지 교환
    let msg1 = handshake.write_message(&[])?;
    stream.write_all(&msg1).await?;

    let msg2 = stream.read_vec().await?;
    handshake.read_message(&msg2)?;

    let msg3 = handshake.write_message(&[])?;
    stream.write_all(&msg3).await?;

    // 대칭키 전환
    let (tx, rx) = handshake.into_transport_mode()?;
    Ok((tx, rx))
}
```

**특징**:
- 세션키 타협 시 과거 세션 안전
- 각 연결마다 고유한 임시 키 사용
- 장기 키 타협 최소화

### 메시지 암호화

**AEAD (Authenticated Encryption with Associated Data)**:

```rust
fn encrypt_message(
    plaintext: &[u8],
    key: &[u8; 32],
    nonce: &[u8; 12],
) -> Vec<u8> {
    let cipher = ChaCha20Poly1305::new(key.into());
    cipher.encrypt(nonce.into(), plaintext).unwrap()
}

fn decrypt_message(
    ciphertext: &[u8],
    key: &[u8; 32],
    nonce: &[u8; 12],
) -> Result<Vec<u8>> {
    let cipher = ChaCha20Poly1305::new(key.into());
    cipher.decrypt(nonce.into(), ciphertext)
        .map_err(|_| Error::DecryptionFailed)
}
```

**보안 특성**:
- **기밀성**: 암호화로 내용 보호
- **무결성**: MAC으로 변조 검증
- **인증**: 발신자 검증

### 중간자 공격 방지

**Certificate Pinning**:
```rust
struct PeerRegistry {
    trusted_peers: HashMap<PeerId, PublicKey>,
}

impl PeerRegistry {
    fn verify_peer(&self, peer_id: &PeerId, pubkey: &PublicKey) -> bool {
        self.trusted_peers
            .get(peer_id)
            .map_or(false, |expected| expected == pubkey)
    }
}
```

**TOFU (Trust On First Use)**:
```rust
async fn connect_with_tofu(
    peer: &PeerInfo,
    registry: &mut PeerRegistry,
) -> Result<Connection> {
    let conn = connect_to_peer(peer).await?;
    let pubkey = conn.peer_public_key();

    match registry.get_key(&peer.id) {
        Some(expected) if expected == pubkey => {
            // 알려진 피어, 키 일치
            Ok(conn)
        }
        Some(_) => {
            // 키 불일치 - MITM 가능성!
            Err(Error::KeyMismatch)
        }
        None => {
            // 새로운 피어 - 첫 방문 시 신뢰
            registry.register(peer.id, pubkey);
            Ok(conn)
        }
    }
}
```

---

## Rate Limiting과 Fairness

### Token Bucket 알고리즘

**원리**:
```
Bucket:
  [●●●●●○○○○○] ← 10 tokens capacity
   ↑
   tokens = 5

Rate: +2 tokens/sec
Cost: 1 token per message

Send: tokens >= cost → tokens -= cost
Wait: tokens < cost → wait until refill
```

**구현 세부사항**:
```rust
struct TokenBucket {
    rate: f64,           // tokens per second
    capacity: usize,     // max tokens
    tokens: f64,         // current tokens
    last_update: Instant,
}

impl TokenBucket {
    fn try_consume(&mut self, cost: usize) -> Result<(), Duration> {
        self.refill();

        if self.tokens >= cost as f64 {
            self.tokens -= cost as f64;
            Ok(())
        } else {
            let needed = cost as f64 - self.tokens;
            let wait = Duration::from_secs_f64(needed / self.rate);
            Err(wait)
        }
    }

    fn refill(&mut self) {
        let now = Instant::now();
        let elapsed = now.duration_since(self.last_update).as_secs_f64();
        let new_tokens = elapsed * self.rate;

        self.tokens = (self.tokens + new_tokens).min(self.capacity as f64);
        self.last_update = now;
    }
}
```

### Max-Min Fairness

**정의**: 어떤 플로우의 할당을 증가시키려면, 더 적은 할당을 가진 다른 플로우를 감소시켜야 함

**Progressive Filling 알고리즘**:
```rust
fn allocate_bandwidth(
    flows: Vec<Flow>,
    total_bandwidth: u64,
) -> Vec<u64> {
    let mut allocation = vec![0; flows.len()];
    let mut remaining = total_bandwidth;
    let mut active: HashSet<_> = (0..flows.len()).collect();

    while !active.is_empty() && remaining > 0 {
        // 균등 분배
        let fair_share = remaining / active.len() as u64;

        // 완료될 플로우 찾기
        let completed: Vec<_> = active
            .iter()
            .filter(|&&i| flows[i].remaining <= fair_share)
            .copied()
            .collect();

        if completed.is_empty() {
            // 모든 플로우에 균등 할당
            for &i in &active {
                allocation[i] += fair_share;
            }
            break;
        }

        // 완료된 플로우 처리
        for i in completed {
            allocation[i] += flows[i].remaining;
            remaining -= flows[i].remaining;
            active.remove(&i);
        }
    }

    allocation
}
```

**예제**:
```
3개 플로우, 100 MB/s 대역폭:
- Flow A: 10 MB 남음
- Flow B: 60 MB 남음
- Flow C: 100 MB 남음

Round 1: 균등 분배 = 100/3 = 33.3 MB/s
  - A 완료 (10 MB 받음)
  - B, C는 33.3 MB/s 받음

Round 2: 남은 대역폭 90 MB/s를 B, C에 균등 분배 = 45 MB/s
  - B: 33.3 + 45 = 78.3 MB/s (총 60 MB 필요)
  - C: 33.3 + 45 = 78.3 MB/s (총 100 MB 필요)

최종:
  - A: 10 MB/s
  - B: 60 MB/s
  - C: 30 MB/s
```

### Weighted Fair Queueing (WFQ)

우선순위 기반 대역폭 할당:

```rust
struct WeightedFlow {
    flow: Flow,
    weight: u32,
    virtual_finish_time: f64,
}

fn weighted_fair_queueing(
    flows: &mut [WeightedFlow],
    bandwidth: u64,
) {
    // 가상 시간 기반 스케줄링
    for flow in flows.iter_mut() {
        let rate = bandwidth as f64 * (flow.weight as f64)
            / flows.iter().map(|f| f.weight).sum::<u32>() as f64;

        flow.virtual_finish_time = virtual_time
            + (flow.packet_size as f64) / rate;
    }

    // 가상 완료 시간 순으로 전송
    flows.sort_by(|a, b|
        a.virtual_finish_time.partial_cmp(&b.virtual_finish_time).unwrap()
    );
}
```

### Backpressure

하위 계층의 부하를 상위 계층에 전파:

```rust
enum SendResult {
    Sent,
    Buffered,
    Backpressure(Duration), // 재시도 시간
}

async fn send_with_backpressure(
    sender: &mut Sender,
    message: Message,
) -> Result<()> {
    loop {
        match sender.try_send(message.clone()).await? {
            SendResult::Sent => return Ok(()),
            SendResult::Buffered => return Ok(()),
            SendResult::Backpressure(delay) => {
                // 상위 계층에서 생성 속도 조절
                sleep(delay).await;
            }
        }
    }
}
```

---

## 네트워크 파티션과 복원력

### 파티션 모델

**완전 파티션**:
```
Group A  |  Group B
A ←→ B   |  C ←→ D
```

**부분 파티션**:
```
A ←→ B ← slow → C ←→ D
```

**일방향 파티션**:
```
A → B (ok)
A ← B (fail)
```

### Split-Brain 문제

파티션 시 각 그룹이 독립적으로 진행:

```
Before:      A ←→ B ←→ C ←→ D

Partition:   A ←→ B  |  C ←→ D

After:       Chain 1  |  Chain 2
             (fork)   |  (fork)
```

**해결 방법**:

1. **Quorum 요구**:
```rust
fn can_make_progress(
    connected_peers: usize,
    total_peers: usize,
) -> bool {
    connected_peers > total_peers / 2
}
```

2. **Leader Election**:
```rust
// Raft-style: 과반수 투표 필요
fn elect_leader(votes: Vec<Vote>) -> Option<Leader> {
    let majority = votes.len() / 2 + 1;
    votes.iter()
        .max_by_key(|v| v.count)
        .filter(|v| v.count >= majority)
        .map(|v| v.candidate)
}
```

3. **Epoch 번호**:
```rust
struct BlockHeader {
    epoch: u64,        // 증가하는 시대 번호
    epoch_proof: Proof, // Quorum 서명
    // ...
}

fn is_valid_block(block: &Block, known_epoch: u64) -> bool {
    block.epoch >= known_epoch
}
```

### 파티션 복구

**상태 동기화**:
```rust
async fn heal_partition(
    local_state: State,
    peer_state: State,
) -> State {
    if local_state.epoch > peer_state.epoch {
        // 로컬이 더 최신
        sync_to_peer(peer, local_state).await;
        local_state
    } else if peer_state.epoch > local_state.epoch {
        // 피어가 더 최신
        sync_from_peer(peer, peer_state).await;
        peer_state
    } else {
        // 동일 epoch - 합의 필요
        resolve_conflict(local_state, peer_state).await
    }
}
```

**Merkle Tree 동기화**:
```rust
async fn sync_with_merkle_tree(
    local_tree: &MerkleTree,
    peer: &Peer,
) -> Result<()> {
    let peer_root = peer.get_merkle_root().await?;

    if local_tree.root() == peer_root {
        return Ok(()); // 동기화됨
    }

    // 차이나는 서브트리 찾기
    let diff = find_diff_subtrees(local_tree, peer, 0).await?;

    // 누락된 데이터만 전송
    for subtree in diff {
        let data = peer.get_subtree_data(subtree).await?;
        local_tree.update(subtree, data)?;
    }

    Ok(())
}
```

### 비잔틴 장애 허용

**BFT 네트워크 요구사항**:
```
f = 최대 비잔틴 노드 수
n = 총 노드 수

안전성: n >= 3f + 1
```

**왜 3f+1인가?**:
```
시나리오: f개 비잔틴, f개 충돌, f+1개 정직

최악의 경우:
- f개 비잔틴: 거짓말
- f개 충돌: 응답 없음
- f+1개 정직: 진실

Quorum = 2f + 1 필요:
- 최소 f+1개 정직 포함 보장
- 과반수 확보
```

**Quorum 교집합**:
```rust
// 임의의 두 quorum은 최소 f+1개 정직 노드 공유
fn quorum_intersection() {
    let n = 3 * f + 1;
    let quorum_size = 2 * f + 1;

    // Q1 ∩ Q2 >= (2f+1) + (2f+1) - n
    //           = 4f + 2 - 3f - 1
    //           = f + 1 정직 노드
}
```

### 자가 치유 (Self-Healing)

**Failure Detection**:
```rust
struct FailureDetector {
    heartbeat_interval: Duration,
    timeout: Duration,
    last_heartbeat: HashMap<PeerId, Instant>,
}

impl FailureDetector {
    async fn run(&mut self) {
        loop {
            sleep(self.heartbeat_interval).await;

            let now = Instant::now();
            let failed: Vec<_> = self.last_heartbeat
                .iter()
                .filter(|(_, &time)| now - time > self.timeout)
                .map(|(id, _)| *id)
                .collect();

            for peer_id in failed {
                self.handle_failure(peer_id).await;
            }
        }
    }

    async fn handle_failure(&mut self, peer_id: PeerId) {
        // 1. 피어 제거
        disconnect(peer_id).await;

        // 2. 다른 피어에게 알림
        broadcast_failure(peer_id).await;

        // 3. 새 피어 찾기
        find_replacement_peer().await;
    }
}
```

**Adaptive Timeout**:
```rust
struct AdaptiveTimeout {
    rtt_avg: Duration,
    rtt_var: Duration,
    alpha: f64, // 평활 계수
    beta: f64,  // 분산 계수
}

impl AdaptiveTimeout {
    fn update_rtt(&mut self, measured_rtt: Duration) {
        let m = measured_rtt.as_secs_f64();
        let avg = self.rtt_avg.as_secs_f64();

        // EWMA (Exponentially Weighted Moving Average)
        let new_avg = self.alpha * m + (1.0 - self.alpha) * avg;
        let new_var = self.beta * (m - avg).abs()
            + (1.0 - self.beta) * self.rtt_var.as_secs_f64();

        self.rtt_avg = Duration::from_secs_f64(new_avg);
        self.rtt_var = Duration::from_secs_f64(new_var);
    }

    fn timeout(&self) -> Duration {
        // TCP-style: RTO = SRTT + 4 * RTTVAR
        self.rtt_avg + self.rtt_var * 4
    }
}
```

### 네트워크 복원력 패턴

#### Circuit Breaker

```rust
enum CircuitState {
    Closed,     // 정상 동작
    Open,       // 실패 - 요청 차단
    HalfOpen,   // 복구 시도
}

struct CircuitBreaker {
    state: CircuitState,
    failure_threshold: usize,
    success_threshold: usize,
    timeout: Duration,
    failures: usize,
    successes: usize,
}

impl CircuitBreaker {
    async fn call<F, T>(&mut self, f: F) -> Result<T>
    where
        F: Future<Output = Result<T>>,
    {
        match self.state {
            CircuitState::Open => {
                // 차단됨 - 즉시 실패
                Err(Error::CircuitOpen)
            }
            CircuitState::HalfOpen => {
                // 복구 시도
                match f.await {
                    Ok(result) => {
                        self.successes += 1;
                        if self.successes >= self.success_threshold {
                            self.state = CircuitState::Closed;
                        }
                        Ok(result)
                    }
                    Err(e) => {
                        self.state = CircuitState::Open;
                        Err(e)
                    }
                }
            }
            CircuitState::Closed => {
                // 정상 동작
                match f.await {
                    Ok(result) => {
                        self.failures = 0;
                        Ok(result)
                    }
                    Err(e) => {
                        self.failures += 1;
                        if self.failures >= self.failure_threshold {
                            self.state = CircuitState::Open;
                            tokio::spawn(async move {
                                sleep(self.timeout).await;
                                self.state = CircuitState::HalfOpen;
                            });
                        }
                        Err(e)
                    }
                }
            }
        }
    }
}
```

#### Exponential Backoff

```rust
async fn retry_with_backoff<F, T>(
    mut f: F,
    max_retries: usize,
) -> Result<T>
where
    F: FnMut() -> Future<Output = Result<T>>,
{
    let mut delay = Duration::from_millis(100);
    let max_delay = Duration::from_secs(60);

    for attempt in 0..max_retries {
        match f().await {
            Ok(result) => return Ok(result),
            Err(e) if attempt == max_retries - 1 => return Err(e),
            Err(_) => {
                // Jitter 추가 (thundering herd 방지)
                let jitter = rand::random::<f64>() * 0.3;
                let actual_delay = delay.mul_f64(1.0 + jitter);

                sleep(actual_delay).await;

                // Exponential increase
                delay = (delay * 2).min(max_delay);
            }
        }
    }

    unreachable!()
}
```

---

## 요약 및 실전 적용

### 핵심 설계 원칙

1. **탈중앙화**: 단일 장애 지점 제거
2. **확장성**: 노드 추가로 용량 증가
3. **복원력**: 부분 실패 허용
4. **보안**: 인증 및 암호화
5. **공정성**: 리소스의 공평한 분배
6. **결정론**: 테스트 가능한 동작

### Commonware P2P가 적용하는 이론

| 이론 | Commonware 구현 |
|------|----------------|
| Gossip 프로토콜 | BitVec gossip, push-pull |
| 피어 발견 | Discovery + Lookup 모드 |
| 네트워크 토폴로지 | Partial mesh (유연한 연결) |
| 인증 | 공개키 기반, 핸드셰이크 |
| Rate limiting | Token bucket + Max-min fairness |
| 파티션 허용 | Quorum 기반 합의 지원 |

### 다음 단계

- **[코드 분석](./code-analysis.md)**: 이론의 실제 구현
- **[실용 가이드](./practical-guide.md)**: 이론을 실전에 적용

## 참조 자료

**학술 논문**:
- "Epidemic Algorithms for Replicated Database Maintenance" (Demers et al., 1987)
- "Chord: A Scalable Peer-to-peer Lookup Service" (Stoica et al., 2001)
- "Kademlia: A Peer-to-peer Information System Based on the XOR Metric" (Maymounkov & Mazières, 2002)
- "Practical Byzantine Fault Tolerance" (Castro & Liskov, 1999)

**도서**:
- "Distributed Systems" by Maarten van Steen & Andrew S. Tanenbaum
- "Distributed Algorithms" by Nancy Lynch

**온라인 리소스**:
- [libp2p Documentation](https://docs.libp2p.io/)
- [Bitcoin Developer Guide](https://developer.bitcoin.org/devguide/)
- [Ethereum P2P Networking](https://ethereum.org/en/developers/docs/networking-layer/)
