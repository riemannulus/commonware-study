# Collector 이론적 배경

이 문서는 Collector primitive의 이론적 기반을 다룹니다. Quorum collection, Byzantine Fault Tolerance, 그리고 response aggregation의 수학적/이론적 측면을 설명합니다.

## 1. Byzantine Fault Tolerance (BFT) 기초

### 1.1 Byzantine Generals Problem

**문제 정의**: 서로 멀리 떨어진 장군들이 메시지를 통해 합의에 도달해야 하지만, 일부 장군은 배신자(Byzantine)일 수 있습니다.

```
정직한 장군 A: "공격하자" → 장군 B
배신자 장군 C: "공격하자" → 장군 B
                "후퇴하자" → 장군 D (거짓말!)
```

**핵심 질문**:
- 배신자가 있어도 정직한 장군들이 합의할 수 있는가?
- 몇 명의 배신자까지 견딜 수 있는가?

### 1.2 Byzantine Fault Tolerance 정리

**Lamport의 정리** (1982):

> n개의 노드 중 f개가 Byzantine일 때, 합의에 도달하려면:
>
> **n ≥ 3f + 1**

**증명 스케치**:

```
총 노드: n
Byzantine: f
정직한 노드: n - f

정직한 노드의 과반수가 필요:
    (n - f) > n/2
    2(n - f) > n
    2n - 2f > n
    n > 2f
    n ≥ 2f + 1  (정수 조건)

하지만 Byzantine 노드가 다른 정직한 노드인 척할 수 있으므로:
    n ≥ 3f + 1  (실제 필요 조건)
```

**예시**:

| Byzantine 노드 (f) | 최소 전체 노드 (n) | Quorum (2f+1) |
|-------------------|-------------------|--------------|
| 0 | 1 | 1 |
| 1 | 4 | 3 |
| 2 | 7 | 5 |
| 3 | 10 | 7 |
| 10 | 31 | 21 |

### 1.3 왜 2f+1인가?

**Quorum size = 2f + 1**

```
전체 노드: n = 3f + 1
Quorum: q = 2f + 1

증명:
1. 정직한 노드: n - f = 3f + 1 - f = 2f + 1
2. Quorum은 반드시 정직한 노드를 포함:
   q = 2f + 1 ≤ (정직한 노드 수)
3. 두 Quorum의 교집합은 반드시 존재:
   q₁ ∩ q₂ ≥ (2f+1) + (2f+1) - (3f+1) = f + 1
   즉, 최소 f+1개 노드가 겹침
   → 적어도 1개는 정직한 노드 (f개는 Byzantine일 수 있으므로)
```

**시각적 설명**:

```
n = 7 (f = 2)
┌──────────────────────────────────┐
│  정직한 노드 (5개)                │
│  ┌─────────────────────────┐     │
│  │  Quorum 1 (5개)         │     │
│  │  ┌──────────────────┐   │     │
│  │  │  Quorum 2 (5개)  │   │     │
│  │  │  ┌──────────┐    │   │     │
│  │  │  │ 교집합   │    │   │     │
│  │  │  │ (3개)    │    │   │     │
│  │  │  │ 최소 1개 │    │   │     │
│  │  │  │ 정직     │    │   │     │
│  │  │  └──────────┘    │   │     │
│  │  └──────────────────┘   │     │
│  └─────────────────────────┘     │
│  Byzantine (2개)                 │
└──────────────────────────────────┘
```

## 2. Quorum Collection 이론

### 2.1 정의

**Quorum**: 시스템의 의사결정에 충분한 노드들의 부분집합

```rust
// 수학적 정의
struct Quorum {
    members: Set<PublicKey>,
    size: usize,
}

impl Quorum {
    fn is_valid(&self) -> bool {
        // Byzantine tolerance: n = 3f + 1
        let n = total_nodes();
        let f = (n - 1) / 3;
        let min_quorum = 2 * f + 1;

        self.size >= min_quorum
    }
}
```

### 2.2 Quorum Intersection Property

**정리**: 모든 quorum 쌍은 최소 하나의 정직한 노드를 공유한다.

**증명**:

```
Q₁, Q₂: 두 개의 quorum
|Q₁| = |Q₂| = 2f + 1

|Q₁ ∩ Q₂| ≥ |Q₁| + |Q₂| - n
         = (2f+1) + (2f+1) - (3f+1)
         = 4f + 2 - 3f - 1
         = f + 1

Byzantine 노드: 최대 f개
따라서 Q₁ ∩ Q₂에 최소 1개의 정직한 노드 존재
```

**의미**: 두 quorum이 도달한 결정은 반드시 일관성이 있다.

### 2.3 Safety와 Liveness

**Safety (안전성)**: 나쁜 일이 절대 일어나지 않는다

```
안전성 보장:
- 두 개의 서로 다른 블록이 동시에 finalize되지 않는다
- Quorum intersection이 이를 보장

증명:
Block A가 finalize → Quorum Q_A가 찬성
Block B가 finalize → Quorum Q_B가 찬성

Q_A ∩ Q_B ≥ f + 1 (정직한 노드 최소 1개)
→ 정직한 노드는 A와 B 둘 다 찬성 불가능
→ 모순
→ A ≠ B이면 동시 finalize 불가능
```

**Liveness (생존성)**: 좋은 일이 결국 일어난다

```
생존성 조건:
- 정직한 노드 ≥ 2f + 1
- 네트워크가 결국 동기화됨
- Byzantine 노드 ≤ f

→ 정직한 노드들만으로 quorum 형성 가능
→ 시스템이 계속 진행
```

### 2.4 Partial Synchrony

**가정**: 네트워크는 비동기적이지만, 알 수 없는 시점 GST(Global Stabilization Time) 이후에는 동기화된다.

```
시간
│
├─ [비동기 기간] ─────────┤─ GST ─┤─ [동기 기간] ─────→
│                                 │
│  메시지 지연: 무한정              │  메시지 지연: Δ 이내
│  Liveness 보장 불가              │  Liveness 보장
│  Safety는 항상 유지              │  Safety 유지
```

**Collector의 대응**:

```rust
impl Collector {
    async fn collect_with_adaptive_timeout(&mut self) {
        // GST 전: 긴 타임아웃
        let mut timeout = Duration::from_secs(10);

        loop {
            match self.try_collect_quorum(timeout).await {
                Ok(quorum) => return quorum,
                Err(Timeout) => {
                    // GST 후로 추정: 타임아웃 감소
                    timeout = timeout / 2;
                    if timeout < MIN_TIMEOUT {
                        timeout = MIN_TIMEOUT;
                    }
                }
            }
        }
    }
}
```

## 3. Response Aggregation 전략

### 3.1 단순 카운팅

**전략**: 응답 개수만 센다

```rust
struct SimpleAggregator {
    count: usize,
    quorum: usize,
}

impl SimpleAggregator {
    fn add_response(&mut self, _response: Response) -> bool {
        self.count += 1;
        self.count >= self.quorum
    }
}
```

**장점**: 간단하고 빠름
**단점**: 응답 내용 검증 없음

### 3.2 일치 검증

**전략**: 응답이 일치하는지 확인

```rust
struct ConsensusAggregator {
    responses: HashMap<BlockHash, Vec<PublicKey>>,
    quorum: usize,
}

impl ConsensusAggregator {
    fn add_response(&mut self, responder: PublicKey, response: Response) -> Option<BlockHash> {
        // 같은 블록에 투표한 노드들
        self.responses
            .entry(response.block_hash)
            .or_insert_with(Vec::new)
            .push(responder);

        // Quorum이 같은 블록에 투표했는지 확인
        for (block, voters) in &self.responses {
            if voters.len() >= self.quorum {
                return Some(*block);
            }
        }

        None
    }
}
```

**Safety 증명**:

```
두 블록 A, B가 quorum 달성:
voters(A) ≥ 2f + 1
voters(B) ≥ 2f + 1

voters(A) ∩ voters(B) ≥ f + 1

정직한 노드는 하나의 블록에만 투표
→ 최소 1개의 정직한 노드가 A와 B 모두 투표 (모순)
→ 두 블록이 동시에 quorum 달성 불가능
```

### 3.3 가중치 기반 (Weighted)

**전략**: 노드마다 다른 가중치(stake)

```rust
struct WeightedAggregator {
    responses: Vec<(PublicKey, Response, u64)>, // (voter, response, stake)
    total_stake: u64,
}

impl WeightedAggregator {
    fn add_response(&mut self, voter: PublicKey, response: Response, stake: u64) -> bool {
        self.responses.push((voter, response, stake));

        // 총 stake 계산
        let vote_stake: u64 = self.responses
            .iter()
            .map(|(_, _, s)| s)
            .sum();

        // 2/3 stake 달성
        vote_stake * 3 >= self.total_stake * 2
    }
}
```

**PoS (Proof of Stake) 적용**:

```
Byzantine stake: s_b ≤ S/3 (총 stake의 1/3)
정직한 stake: s_h ≥ 2S/3

Quorum: 2S/3 이상의 stake
→ 정직한 노드들만으로 달성 가능
```

### 3.4 Threshold Signature (BLS)

**전략**: 서명을 집계하여 단일 증명 생성

```rust
struct ThresholdAggregator {
    signatures: Vec<(PublicKey, Signature)>,
    threshold: usize,
}

impl ThresholdAggregator {
    fn add_response(&mut self, voter: PublicKey, sig: Signature) -> Option<AggregatedSignature> {
        self.signatures.push((voter, sig));

        if self.signatures.len() >= self.threshold {
            // BLS 서명 집계
            let agg_sig = self.signatures
                .iter()
                .map(|(_, s)| s)
                .fold(Signature::identity(), |acc, s| acc.aggregate(s));

            Some(agg_sig)
        } else {
            None
        }
    }
}
```

**크기 비교**:

| 방식 | Certificate 크기 | 검증 비용 |
|------|----------------|---------|
| Ed25519 (개별) | O(n) ~= 64n bytes | O(n) |
| BLS (집계) | O(1) ~= 96 bytes | O(n) (pairing) |
| Threshold BLS | O(1) ~= 96 bytes | O(1) (단일 pairing) |

## 4. Timeout 이론

### 4.1 Timeout의 필요성

**문제**: Byzantine 노드가 응답하지 않으면?

```
정직한 노드: 4개
Byzantine: 1개 (응답 안 함)
Quorum: 3개

시나리오 1: Byzantine에게 요청 전송
    → 4개 응답 수신 → Quorum 달성 ✓

시나리오 2: Byzantine 포함 3명에게만 요청
    → 2개 응답 수신 → Quorum 미달성
    → 무한 대기? ✗

해결: Timeout 후 추가 노드에게 요청
```

### 4.2 최적 Timeout 계산

**모델**:
- RTT (Round Trip Time): 메시지 왕복 시간
- p: 네트워크 지연 분포

```rust
// 통계 기반 timeout
struct AdaptiveTimeout {
    rtts: Vec<Duration>,
}

impl AdaptiveTimeout {
    fn calculate(&self) -> Duration {
        let mean = self.mean_rtt();
        let std_dev = self.std_dev_rtt();

        // 99% 신뢰 구간
        mean + 3 * std_dev
    }

    fn mean_rtt(&self) -> Duration {
        self.rtts.iter().sum::<Duration>() / self.rtts.len() as u32
    }

    fn std_dev_rtt(&self) -> Duration {
        let mean = self.mean_rtt();
        let variance = self.rtts
            .iter()
            .map(|rtt| {
                let diff = rtt.as_secs_f64() - mean.as_secs_f64();
                diff * diff
            })
            .sum::<f64>() / self.rtts.len() as f64;

        Duration::from_secs_f64(variance.sqrt())
    }
}
```

### 4.3 Layered Timeout 전략

**아이디어**: 여러 단계의 timeout

```
t₀: 빠른 peer (< 100ms)
    ↓ timeout
t₁: 일반 peer (< 500ms)
    ↓ timeout
t₂: 느린 peer (< 2s)
    ↓ timeout
t₃: 재시도 또는 실패

각 단계에서 추가 peer에게 요청
```

```rust
async fn collect_with_layered_timeout(&mut self) -> Result<Quorum, Error> {
    // Layer 0: Fast peers
    let fast_peers = self.select_fast_peers(self.quorum);
    self.send_to(fast_peers).await?;

    if let Ok(quorum) = timeout(Duration::from_millis(100), self.wait_quorum()).await {
        return Ok(quorum);
    }

    // Layer 1: More peers
    let more_peers = self.select_additional_peers(f);
    self.send_to(more_peers).await?;

    if let Ok(quorum) = timeout(Duration::from_millis(500), self.wait_quorum()).await {
        return Ok(quorum);
    }

    // Layer 2: All remaining peers
    let all_peers = self.all_remaining_peers();
    self.send_to(all_peers).await?;

    timeout(Duration::from_secs(2), self.wait_quorum())
        .await
        .map_err(|_| Error::Timeout)
}
```

### 4.4 Timeout과 Liveness

**정리**: GST 이후 충분히 큰 timeout이면 liveness 보장

```
GST 이후:
- 메시지 지연: ≤ Δ
- 정직한 노드: ≥ 2f + 1

timeout = 2Δ + ε (처리 시간)
→ 정직한 노드들로부터 응답 수신 보장
→ Quorum 달성 보장
→ Liveness 성립
```

## 5. Certificate 이론

### 5.1 Certificate 정의

**Certificate**: Quorum의 합의를 증명하는 데이터 구조

```rust
struct Certificate {
    // 합의 내용
    content: BlockHash,

    // 증명
    proof: Proof,
}

enum Proof {
    // 개별 서명
    Individual {
        signatures: Vec<(PublicKey, Signature)>,
    },

    // 집계 서명
    Aggregated {
        signers: Vec<PublicKey>,
        signature: AggregatedSignature,
    },

    // Threshold 서명
    Threshold {
        signature: ThresholdSignature,
    },
}
```

### 5.2 Certificate 검증

**검증 조건**:

1. **Quorum 크기**: |signers| ≥ 2f + 1
2. **서명 유효성**: 각 서명이 올바름
3. **Signer 유효성**: 모두 validator set에 포함
4. **내용 일치**: 모두 같은 내용에 서명

```rust
impl Certificate {
    fn verify(&self, validator_set: &ValidatorSet) -> Result<(), Error> {
        match &self.proof {
            Proof::Individual { signatures } => {
                // 1. Quorum 크기
                if signatures.len() < validator_set.quorum_size() {
                    return Err(Error::InsufficientSignatures);
                }

                // 2. 각 서명 검증
                for (pk, sig) in signatures {
                    if !validator_set.contains(pk) {
                        return Err(Error::UnknownValidator);
                    }

                    if !pk.verify(&self.content, sig) {
                        return Err(Error::InvalidSignature);
                    }
                }

                Ok(())
            }

            Proof::Aggregated { signers, signature } => {
                // Quorum 크기
                if signers.len() < validator_set.quorum_size() {
                    return Err(Error::InsufficientSignatures);
                }

                // 집계 서명 검증
                let agg_pk = signers.iter()
                    .map(|pk| validator_set.get_bls_key(pk))
                    .fold(PublicKey::identity(), |acc, pk| acc.aggregate(pk));

                if !agg_pk.verify(&self.content, signature) {
                    return Err(Error::InvalidAggregatedSignature);
                }

                Ok(())
            }

            Proof::Threshold { signature } => {
                // Threshold 서명 검증
                let threshold_pk = validator_set.threshold_public_key();
                if !threshold_pk.verify(&self.content, signature) {
                    return Err(Error::InvalidThresholdSignature);
                }

                Ok(())
            }
        }
    }
}
```

### 5.3 Certificate 체인

**개념**: Certificate들이 체인을 형성

```
Block 1 → Certificate 1
            ↓
Block 2 → Certificate 2 (references Cert 1)
            ↓
Block 3 → Certificate 3 (references Cert 2)
```

**Safety 증명**:

```
Certificate C_n이 block B_n을 증명
Certificate C_{n+1}이 block B_{n+1}을 증명

B_{n+1}은 B_n을 parent로 참조
→ C_{n+1}은 암묵적으로 C_n을 인정
→ 체인의 일관성 보장
```

## 6. 실전 적용 예제

### 6.1 Complete Collector 이론 모델

```rust
/// Byzantine tolerance 파라미터
struct ByzantineParams {
    /// 전체 노드 수
    n: usize,

    /// 허용 가능한 Byzantine 노드 수
    f: usize,
}

impl ByzantineParams {
    fn new(n: usize) -> Result<Self, Error> {
        // n ≥ 3f + 1 검증
        let f = (n - 1) / 3;

        if n < 3 * f + 1 {
            return Err(Error::InsufficientNodes);
        }

        Ok(Self { n, f })
    }

    fn quorum_size(&self) -> usize {
        2 * self.f + 1
    }

    fn can_tolerate(&self, byzantine: usize) -> bool {
        byzantine <= self.f
    }

    fn min_honest(&self) -> usize {
        self.n - self.f
    }
}

// 사용 예제
let params = ByzantineParams::new(7)?; // n=7, f=2
assert_eq!(params.quorum_size(), 5);
assert!(params.can_tolerate(2));
assert_eq!(params.min_honest(), 5);
```

### 6.2 Quorum Intersection 시뮬레이션

```rust
fn verify_quorum_intersection(n: usize) {
    let params = ByzantineParams::new(n).unwrap();
    let quorum_size = params.quorum_size();

    // 모든 가능한 quorum 쌍을 테스트
    let all_nodes: Vec<_> = (0..n).collect();

    // Quorum 생성 (조합)
    for q1 in all_nodes.combinations(quorum_size) {
        for q2 in all_nodes.combinations(quorum_size) {
            // 교집합 계산
            let intersection: HashSet<_> = q1.iter().collect();
            let intersection_size = q2.iter()
                .filter(|node| intersection.contains(node))
                .count();

            // 검증: |Q1 ∩ Q2| ≥ f + 1
            assert!(
                intersection_size >= params.f + 1,
                "Quorum intersection property violated"
            );
        }
    }

    println!("✓ Quorum intersection verified for n={}", n);
}

// 테스트
verify_quorum_intersection(4);  // f=1
verify_quorum_intersection(7);  // f=2
verify_quorum_intersection(10); // f=3
```

## 7. 성능 분석

### 7.1 메시지 복잡도

| 단계 | 메시지 수 | 설명 |
|------|---------|------|
| Request broadcast | O(n) | Originator → n개 Handler |
| Response collection | O(n) | n개 Handler → Monitor |
| **총합** | **O(n)** | 선형 복잡도 |

**최적화된 복잡도**:

```
Optimistic case (빠른 quorum):
- Request: 2f+1 = O(f)
- Response: 2f+1 = O(f)
- 총합: O(f)

Pessimistic case (timeout):
- Request: n = O(n)
- Response: 2f+1 (quorum만 수집)
- 총합: O(n)
```

### 7.2 시간 복잡도

```
T_total = T_send + T_network + T_process + T_verify

T_send = O(1) per peer
T_network = RTT ≈ 10-100ms
T_process = O(1) per request
T_verify = O(1) or O(n) (서명 방식에 따라)

Parallel processing:
T_total ≈ RTT + max(T_verify)
```

### 7.3 대역폭 분석

**Certificate 크기**:

```
Ed25519 (개별):
- 서명: 64 bytes × (2f+1)
- 공개키: 32 bytes × (2f+1)
- 총합: 96 × (2f+1) bytes
- 예: f=33 → 6.3 KB

BLS12-381 (집계):
- 서명: 96 bytes (고정)
- 공개키 목록: 48 bytes × (2f+1)
- 총합: 96 + 48 × (2f+1) bytes
- 예: f=33 → 3.3 KB

절감: ~50%
```

## 다음 단계

- **[코드 분석](./code-analysis.md)**: 이론의 실제 구현
- **[실전 가이드](./practical-guide.md)**: 프로덕션 환경 적용
- **[Consensus 이론](../consensus/theory.md)**: Collector 위에 구축되는 합의

## 참고 자료

- [Byzantine Generals Problem (Lamport, 1982)](https://www.microsoft.com/en-us/research/publication/byzantine-generals-problem/)
- [Practical Byzantine Fault Tolerance](http://pmg.csail.mit.edu/papers/osdi99.pdf)
- [BFT Consensus Algorithms Survey](https://arxiv.org/html/2204.03181v3)
- [Commonware Simplex BFT](https://docs.rs/commonware-consensus/latest/commonware_consensus/simplex/index.html)
- [HQ Replication Protocol](https://dl.acm.org/doi/10.5555/1298455.1298473)
