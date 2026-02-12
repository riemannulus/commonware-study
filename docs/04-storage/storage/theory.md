# Storage Primitive 이론적 배경 (Theory)

이 문서는 Commonware storage primitive의 이론적 기반을 설명합니다.

## 1. 블록체인 저장소의 요구사항

### 1.1 핵심 요구사항

블록체인 시스템의 저장소는 다음을 만족해야 합니다:

1. **무결성 (Integrity)**: 데이터 변조 감지 가능
2. **검증 가능성 (Verifiability)**: 증명 생성 및 검증
3. **효율성 (Efficiency)**: 빠른 읽기/쓰기
4. **확장성 (Scalability)**: 대용량 데이터 처리
5. **내구성 (Durability)**: 영속적 저장

### 1.2 저장소 패턴

| 패턴 | 특징 | 사용 사례 |
|------|------|----------|
| **Append-only Log** | 순차 쓰기, 불변 | 블록 체인, 트랜잭션 로그 |
| **Content-Addressed** | 해시 기반 주소 | 불변 데이터, 중복 제거 |
| **Key-Value Store** | 빠른 조회 | 애플리케이션 상태 |
| **Merkle Tree** | Cryptographic proof | Light client, 검증 |

## 2. Merkle Tree 기초

### 2.1 기본 개념

**Merkle Tree**는 데이터 무결성을 보장하는 트리 구조입니다.

```
         Root (H_ABCD)
           /        \
    H_AB                H_CD
    /    \              /    \
  H_A    H_B          H_C    H_D
   |      |            |      |
   A      B            C      D
(leaves)
```

**특징**:
- 리프는 실제 데이터의 해시
- 내부 노드는 자식 노드들의 해시
- 루트는 전체 데이터의 commitment

### 2.2 Merkle Proof

**Inclusion Proof**: 특정 데이터가 트리에 포함되어 있음을 증명

```rust
// B가 트리에 포함되어 있음을 증명
Proof = [H_A (left sibling), H_CD (right sibling)]

// 검증:
// 1. H_B 계산
// 2. H_AB = hash(H_A || H_B) 계산
// 3. H_ABCD = hash(H_AB || H_CD) 계산
// 4. H_ABCD == Root 확인
```

**증명 크기**: O(log n) - n은 리프 수

**검증 시간**: O(log n) - 각 레벨에서 한 번씩 해싱

### 2.3 한계

전통적인 Merkle Tree의 문제점:

1. **재균형 필요**: 새 데이터 추가 시 트리 재구성
2. **비효율적 업데이트**: O(n) 재계산 필요
3. **Append-only에 비효율적**: 블록체인은 주로 append

→ **해결책**: Merkle Mountain Range (MMR)

## 3. Merkle Mountain Range (MMR) 이론

### 3.1 개념

**MMR**은 append-only에 최적화된 Merkle 구조입니다.

핵심 아이디어:
- 완전 이진 트리(perfect binary tree)들의 집합
- 각 트리의 루트를 "peak"라고 부름
- 새 리프 추가 시 작은 트리들을 병합

### 3.2 구조

```
Height

  3                              14
                                /  \
                               /    \
                              /      \
                             /        \
  2                 6              13           18
                   / \            /  \         /  \
                  /   \          /    \       /    \
  1              2     5        9     12     17    (21)
                / \   / \      / \   /  \   /  \
  0            0   1 3   4    7   8 10  11 15  16 (19 20)

Leaves:       0   1 2   3    4   5  6   7  8   9 (10 11)

Peaks: [14, 18]  (두 개의 완전 이진 트리)
```

**높이 h의 완전 이진 트리**:
- 노드 수: 2^(h+1) - 1
- 리프 수: 2^h

**현재 리프 수 = 10**:
- 10 = 8 + 2 = 2^3 + 2^1
- 높이 3인 트리 1개 (8 리프)
- 높이 1인 트리 1개 (2 리프)

### 3.3 MMR 위치 (Position) 계산

MMR에서 노드는 post-order traversal 순서로 번호가 매겨집니다.

**리프 인덱스 → MMR 위치 변환**:

```rust
fn leaf_index_to_pos(leaf_index: u64) -> usize {
    // Formula: 2 * leaf_index - popcount(leaf_index)
    // popcount = 이진 표현에서 1의 개수

    2 * leaf_index as usize - leaf_index.count_ones() as usize
}
```

**예제**:
```
leaf_index = 0  (binary: 0000) → pos = 0 - 0 = 0
leaf_index = 1  (binary: 0001) → pos = 2 - 1 = 1
leaf_index = 2  (binary: 0010) → pos = 4 - 1 = 3
leaf_index = 3  (binary: 0011) → pos = 6 - 2 = 4
leaf_index = 4  (binary: 0100) → pos = 8 - 1 = 7
```

### 3.4 높이 계산

```rust
fn pos_height(pos: usize) -> u32 {
    // 위치의 높이는 이진 표현의 trailing zeros와 관련
    let pos = pos as u64 + 1;

    let mut h = 0;
    while (pos & (1 << (h + 1))) != 0 {
        h += 1;
    }

    h
}
```

**예제**:
```
pos = 0 (binary: 001) → height = 0 (리프)
pos = 1 (binary: 010) → height = 0 (리프)
pos = 2 (binary: 011) → height = 1 (내부 노드)
pos = 5 (binary: 110) → height = 1 (내부 노드)
pos = 6 (binary: 111) → height = 2 (내부 노드)
```

### 3.5 Append 연산

새 리프를 추가할 때:

1. **리프 추가**: 새 리프를 끝에 추가
2. **Bagging (병합)**: 같은 높이의 트리들을 병합

```
초기: Peaks = [14, 18]  (heights: 3, 1)
               8 리프 + 2 리프 = 10 리프

1. 리프 10 추가:
   Position 19에 추가

2. 높이 체크:
   - 위치 19: 높이 0
   - 직전 peak 18: 높이 1
   - 높이 다름 → 병합 불가

   Peaks = [14, 18, 19]

3. 리프 11 추가:
   Position 20에 추가

4. 병합 시작:
   - 위치 20 (h=0)과 위치 19 (h=0)를 병합
   - 새 노드 21 (h=1) 생성
   - 위치 21 (h=1)과 위치 18 (h=1)를 병합
   - 새 노드 22 (h=2) 생성

   Peaks = [14, 22]
```

**Bagging 알고리즘**:

```rust
fn append(&mut self, leaf_hash: Hash) {
    let mut pos = self.nodes.len();
    let mut hash = leaf_hash;

    // 1. 리프 추가
    self.nodes.push(hash);

    // 2. 병합 반복
    while self.can_merge(pos) {
        let sibling_pos = self.sibling(pos);
        let sibling_hash = self.nodes[sibling_pos];

        // 부모 생성
        pos = self.nodes.len();
        hash = Hash::combine(&sibling_hash, &hash);
        self.nodes.push(hash);
    }
}

fn can_merge(&self, pos: usize) -> bool {
    // 같은 높이의 왼쪽 형제가 있으면 병합 가능
    let height = pos_height(pos);
    let sibling_pos = pos - (1 << (height + 1)) + 1;

    sibling_pos < self.nodes.len() &&
    pos_height(sibling_pos) == height
}
```

### 3.6 MMR Root 계산

MMR의 루트는 모든 peak들을 오른쪽부터 왼쪽으로 bagging하여 계산합니다.

```
Peaks = [P1, P2, P3]

Root = hash(hash(P1, P2), P3)
```

```rust
fn root(&self) -> Hash {
    if self.peaks.is_empty() {
        return Hash::zero();
    }

    let mut hashes: Vec<Hash> = self.peaks.iter()
        .map(|&pos| self.nodes[pos])
        .collect();

    // 오른쪽부터 왼쪽으로 bagging
    while hashes.len() > 1 {
        let right = hashes.pop().unwrap();
        let left = hashes.pop().unwrap();
        hashes.push(Hash::combine(&left, &right));
    }

    hashes[0]
}
```

### 3.7 MMR Proof 생성

리프 L에 대한 증명:

1. **Peak까지 경로**: L에서 해당 peak까지의 sibling 해시들
2. **Peak Bagging**: 다른 peak들의 해시

```
리프 4에 대한 증명 (peak 14에 속함):

1. Peak까지:
   - Position 7 (리프 4)
   - Sibling: Position 8 (리프 5) → H_8
   - Parent: Position 9
   - Sibling: Position 12 → H_12
   - Parent: Position 13
   - Sibling: Position 6 → H_6
   - Parent: Position 14 (peak)

2. Peak bagging:
   - 다른 peak: Position 18 → H_18

Proof = [H_8, H_12, H_6, H_18]
```

**증명 크기**:
- Peak까지: O(log n)
- Peak bagging: O(log log n)
- **총**: O(log n)

### 3.8 MMR vs Merkle Tree 비교

| 특성 | Merkle Tree | MMR |
|------|------------|-----|
| **Append 복잡도** | O(n) | O(log n) |
| **재균형 필요** | 예 | 아니오 |
| **Proof 크기** | O(log n) | O(log n) |
| **검증 복잡도** | O(log n) | O(log n) |
| **메모리 사용** | O(n) | O(n) |
| **사용 사례** | 정적 데이터 | Append-only |

**MMR의 장점**:
1. Append-only 워크로드에 최적
2. 재균형 불필요 (성능 예측 가능)
3. 점진적 증명 업데이트 가능

**MMR의 단점**:
1. 임의 위치 수정 불가
2. 삭제 불가
3. 알고리즘 복잡도 높음

## 4. Binary Merkle Tree (BMT) 이론

### 4.1 구조

BMT는 완전 이진 트리로 구성됩니다.

```
        Root (0)
       /        \
    (1)          (2)
   /   \        /   \
 (3)   (4)    (5)   (6)
 / \   / \    / \   / \
L0 L1 L2 L3  L4 L5 L6 L7
```

**인덱싱**:
- 루트: 0
- 왼쪽 자식: 2*i + 1
- 오른쪽 자식: 2*i + 2
- 부모: (i - 1) / 2

### 4.2 구축

```rust
fn build(leaves: &[Hash]) -> Vec<Hash> {
    let n = leaves.len().next_power_of_two();
    let mut nodes = vec![Hash::zero(); 2 * n - 1];

    // 1. 리프 복사 (오른쪽 정렬)
    let leaf_start = n - 1;
    for (i, &leaf) in leaves.iter().enumerate() {
        nodes[leaf_start + i] = leaf;
    }

    // 2. 패딩 (zero hash)
    for i in leaves.len()..n {
        nodes[leaf_start + i] = Hash::zero();
    }

    // 3. Bottom-up 구축
    for i in (0..leaf_start).rev() {
        let left = nodes[2 * i + 1];
        let right = nodes[2 * i + 2];
        nodes[i] = Hash::combine(&left, &right);
    }

    nodes
}
```

**복잡도**:
- 시간: O(n)
- 공간: O(n)

### 4.3 Proof 생성

```rust
fn prove(leaf_index: usize) -> Vec<Hash> {
    let n = leaves.len().next_power_of_two();
    let mut pos = n - 1 + leaf_index;
    let mut proof = Vec::new();

    while pos > 0 {
        // 형제 찾기
        let sibling_pos = if pos % 2 == 1 {
            pos + 1  // 왼쪽 자식
        } else {
            pos - 1  // 오른쪽 자식
        };

        proof.push(nodes[sibling_pos]);

        // 부모로 이동
        pos = (pos - 1) / 2;
    }

    proof
}
```

### 4.4 Batch Proof

여러 리프에 대한 증명을 효율적으로 생성:

```
리프 [L1, L3, L5]에 대한 증명:

필요한 노드:
- L1: L0, (4), (2)
- L3: L2, (4), (2)
- L5: L4, (6), (2)

중복 제거:
- (4)는 L1과 L3이 공유
- (2)는 모두 공유

최종 proof: [L0, L2, L4, (4), (6), (2)]
```

**최적화**:
```rust
fn batch_prove(leaf_indices: &[usize]) -> Vec<Hash> {
    let mut needed = HashSet::new();

    for &index in leaf_indices {
        let mut pos = leaf_start + index;
        while pos > 0 {
            let sibling = if pos % 2 == 1 { pos + 1 } else { pos - 1 };
            needed.insert(sibling);
            pos = (pos - 1) / 2;
        }
    }

    // 제공된 리프는 제외
    for &index in leaf_indices {
        needed.remove(&(leaf_start + index));
    }

    needed.into_iter()
        .map(|pos| nodes[pos])
        .collect()
}
```

## 5. 인증된 자료구조 (Authenticated Data Structures)

### 5.1 QMDB: Authenticated AVL Tree

**AVL Tree**는 자가 균형 이진 탐색 트리입니다.

**균형 조건**:
```
|height(left) - height(right)| ≤ 1
```

**회전 (Rotation)**:

Left Rotation:
```
    y                x
   / \              / \
  x   C    →       A   y
 / \                  / \
A   B                B   C
```

Right Rotation:
```
    y                x
   / \              / \
  x   C    ←       A   y
 / \                  / \
A   B                B   C
```

### 5.2 인증 (Authentication)

각 노드는 해시를 포함:

```rust
struct Node {
    key: K,
    value: V,
    left: Option<Box<Node>>,
    right: Option<Box<Node>>,
    height: u32,
    hash: Hash,  // 인증
}

fn compute_hash(node: &Node) -> Hash {
    let left_hash = node.left.as_ref()
        .map_or(Hash::zero(), |n| n.hash);
    let right_hash = node.right.as_ref()
        .map_or(Hash::zero(), |n| n.hash);

    Hash::combine_all(&[
        &hash(&node.key),
        &hash(&node.value),
        &left_hash,
        &right_hash,
    ])
}
```

**회전 시 해시 업데이트**:
```rust
fn rotate_left(node: &mut Node) {
    // ... 포인터 조작 ...

    // 해시 업데이트 (bottom-up)
    node.update_hash();
    right.update_hash();
}
```

### 5.3 Membership Proof

키 K가 트리에 있음을 증명:

```
Proof = [경로상 형제 노드들의 해시]

검증:
1. 리프에서 시작: hash(K, V)
2. 각 레벨에서 형제와 결합
3. 루트 도달 시 비교
```

### 5.4 Non-membership Proof

키 K가 트리에 **없음**을 증명:

```
1. K가 있어야 할 위치 찾기 (탐색)
2. 그 위치의 실제 키 K' 반환 (K' < K < K'' 또는 경계)
3. K'에 대한 membership proof
```

**예제**:
```
트리: [10, 20, 30, 40, 50]
증명: 25가 없음

1. 25는 20과 30 사이에 있어야 함
2. 20과 30에 대한 membership proof 제공
3. 20 < 25 < 30이므로 25는 없음
```

### 5.5 Range Query Proof

범위 [start, end]의 모든 키-값 쌍과 증명:

```
Proof = {
    results: [(K1, V1), (K2, V2), ...],
    boundary_proofs: [
        non_membership(start-1),
        membership(K1),
        membership(K2),
        ...,
        non_membership(end+1),
    ]
}

검증:
1. 모든 Ki가 [start, end] 범위 내
2. 결과가 정렬되어 있음
3. 경계 증명 검증 (빠짐없이 포함)
```

## 6. Append-only vs Mutable Storage

### 6.1 Append-only Storage

**특징**:
- 한 번 쓰면 수정 불가
- 순차 쓰기로 높은 성능
- 간단한 일관성 보장

**장점**:
1. **성능**: 순차 I/O는 랜덤 I/O보다 100배 빠름
2. **단순성**: 동시성 제어 불필요
3. **감사 가능성**: 완전한 히스토리 유지

**단점**:
1. **공간 사용**: 모든 히스토리 저장
2. **쿼리**: 최신 데이터 찾기 어려움

**사용 사례**:
- 블록 체인
- 트랜잭션 로그
- 이벤트 소싱

### 6.2 Mutable Storage

**특징**:
- 데이터 수정 가능
- 인플레이스 업데이트
- Key-value 인터페이스

**장점**:
1. **공간 효율**: 최신 상태만 유지
2. **빠른 쿼리**: 직접 조회

**단점**:
1. **복잡성**: 동시성 제어 필요
2. **히스토리 손실**: 이전 상태 알 수 없음

**사용 사례**:
- 애플리케이션 상태
- Account balances
- Smart contract storage

### 6.3 Hybrid Approach

Commonware는 두 가지를 모두 제공:

```
Append-only:
- AuthenticatedJournal (블록 헤더)
- ImmutableArchive (최종화된 블록)

Mutable:
- QMDB (애플리케이션 상태)
- PrunableArchive (히스토리 관리)
```

## 7. Proof 생성 및 검증 이론

### 7.1 Proof 크기 최적화

**목표**: Light client를 위한 작은 증명

**기법**:

1. **Merkle Tree**: O(log n) proof
2. **Batch Proof**: 공통 경로 공유
3. **Compressed Proof**: 중복 제거

**예제**:
```
단일 proof:
- 리프 1: [S1, P1, P2] = 3 해시

배치 proof (리프 1, 2):
- 공유 경로: P1, P2
- 개별: S1 (리프 1), S2 (리프 2)
- 총: [S1, S2, P1, P2] = 4 해시 (개별 6 해시 대비 절약)
```

### 7.2 검증 복잡도

| 구조 | Proof 크기 | 검증 시간 | 검증 연산 |
|------|----------|---------|---------|
| Merkle Tree | O(log n) | O(log n) | log n 해싱 |
| MMR | O(log n) | O(log n) | log n 해싱 |
| AVL Tree | O(log n) | O(log n) | log n 해싱 |

**Light Client 최적화**:
```rust
// 병렬 검증
fn verify_batch_parallel(proofs: &[Proof]) -> bool {
    proofs.par_iter()
        .all(|proof| verify_single(proof))
}

// 증분 검증 (이전 상태 재사용)
fn verify_incremental(
    prev_root: Hash,
    updates: &[Update],
    new_root: Hash,
) -> bool {
    let mut root = prev_root;
    for update in updates {
        root = apply_update(root, update);
    }
    root == new_root
}
```

### 7.3 Zero-Knowledge Proofs (미래)

Commonware는 향후 ZK proof 통합 가능:

```
Merkle Proof (현재):
- 크기: O(log n)
- 검증: O(log n)
- 생성: O(log n)

ZK-SNARK Proof:
- 크기: O(1) (고정)
- 검증: O(1)
- 생성: O(n) (무거움)
```

**트레이드오프**:
- Merkle: 생성 빠름, 증명 큼
- ZK: 생성 느림, 증명 작음

## 8. Storage 최적화 이론

### 8.1 Write Amplification

**문제**: 한 번의 논리적 쓰기가 여러 번의 물리적 쓰기를 유발

**예제**:
```
Merkle Tree 업데이트:
- 리프 1개 변경
- 경로상 log n 개 노드 업데이트
- Write amplification = log n
```

**해결책**:

1. **Copy-on-Write**: 변경된 부분만 새로 할당
2. **Batching**: 여러 업데이트를 모아서 한 번에
3. **LSM-Tree**: Log-structured merge tree

### 8.2 Read Amplification

**문제**: 한 번의 논리적 읽기가 여러 번의 물리적 읽기를 유발

**예제**:
```
Segmented Journal:
- 데이터가 여러 세그먼트에 분산
- 각 세그먼트 별도 읽기
- Read amplification = 세그먼트 수
```

**해결책**:

1. **Caching**: 자주 읽는 데이터 캐시
2. **Indexing**: 빠른 위치 찾기
3. **Memory-mapped I/O**: OS page cache 활용

### 8.3 Space Amplification

**문제**: 논리적 데이터보다 물리적 저장 공간이 많이 필요

**예제**:
```
Authenticated Storage:
- 실제 데이터: n 바이트
- Merkle tree: n * log n 바이트 (각 경로 저장)
- Space amplification = log n
```

**해결책**:

1. **Pruning**: 오래된 데이터 삭제
2. **Compression**: 데이터 압축
3. **Reference Counting**: 중복 제거

### 8.4 최적화 목표

| 워크로드 | 최적화 대상 | 권장 구조 |
|---------|----------|---------|
| Heavy Write | Write amplification | Append-only |
| Heavy Read | Read amplification | Indexed KV |
| Large Data | Space amplification | Prunable |
| Mixed | Balance | Segmented + Cache |

## 9. 일관성 모델 (Consistency Models)

### 9.1 Crash Consistency

**문제**: 시스템 충돌 시 일관된 상태 유지

**해결책**: Write-Ahead Logging (WAL)

```
1. Operation log에 먼저 기록
2. Log를 디스크에 sync
3. 실제 데이터 업데이트
4. 완료 마킹

복구:
- Log를 replay하여 미완료 작업 완료
```

### 9.2 ACID 속성

**Atomicity**: 전체 성공 또는 전체 실패
- Journal의 append는 atomic

**Consistency**: 일관성 규칙 유지
- Merkle root가 항상 유효한 상태 반영

**Isolation**: 동시 작업 격리
- RwLock으로 읽기/쓰기 격리

**Durability**: 영속성 보장
- fsync()로 디스크 동기화

### 9.3 Eventual Consistency

분산 환경에서:

```
노드 A: state_A
노드 B: state_B

일시적으로 state_A ≠ state_B 가능
최종적으로는 state_A = state_B 수렴
```

Commonware의 보장:
- Consensus를 통해 최종 일관성 달성
- Merkle root로 상태 검증

## 10. 성능 분석

### 10.1 시간 복잡도

| 작업 | Contiguous | Authenticated | Segmented | MMR | BMT | QMDB |
|------|-----------|--------------|-----------|-----|-----|------|
| Append | O(1) | O(log n) | O(1)* | O(log n) | O(n) | O(log n) |
| Read | O(1) | O(1) | O(1)* | O(1) | O(1) | O(log n) |
| Proof Gen | - | O(log n) | - | O(log n) | O(log n) | O(log n) |
| Verify | - | O(log n) | - | O(log n) | O(log n) | O(log n) |
| Prune | - | - | O(k) | - | - | O(k log n) |

*세그먼트 내에서

### 10.2 공간 복잡도

| 구조 | 데이터 | 인덱스 | 증명 구조 | 총 |
|------|-------|-------|---------|-----|
| Contiguous | n | O(1) | - | O(n) |
| Authenticated | n | O(n) | O(n) | O(n) |
| MMR | n | - | O(n) | O(n) |
| QMDB | n | O(n) | O(n) | O(n) |

### 10.3 벤치마크 예상치

```
환경: NVMe SSD, 4 cores

Contiguous Journal:
- Append: ~1M ops/sec
- Read: ~2M ops/sec

Authenticated Journal:
- Append: ~100K ops/sec (Merkle 계산)
- Prove: ~50K proofs/sec

MMR:
- Append: ~200K ops/sec
- Prove: ~100K proofs/sec

QMDB:
- Set: ~50K ops/sec
- Get: ~100K ops/sec
```

## 다음 단계

- **[코드 분석](./code-analysis.md)**: 구현 상세 확인
- **[실전 가이드](./practical-guide.md)**: 실제 사용법
- **[Cryptography Primitive](../../02-cryptography/cryptography/theory.md)**: 해싱 및 서명 이론

---

**학습 시간**: 3-4시간
**난이도**: ⭐⭐⭐⭐☆ (고급)
**수학 배경**: 트리 구조, 해시 함수, 복잡도 분석
