# Storage Primitive (저장소 프리미티브)

Commonware의 storage 프리미티브는 블록체인 및 분산 시스템을 위한 고성능 저장소 추상화를 제공합니다.

## 개요 (Overview)

이 라이브러리는 다양한 저장소 패턴(journal, archive, authenticated data structures)을 위한 통합 인터페이스를 제공합니다. 각 추상화는 특정 사용 사례에 최적화되어 있으며, cryptographic proof 생성과 verification을 네이티브로 지원합니다.

## 핵심 컴포넌트 (Core Components)

### 1. Persistable Trait
모든 저장 가능한 타입이 구현해야 하는 핵심 trait입니다.

```rust
pub trait Persistable {
    fn encode(&self) -> Vec<u8>;
    fn decode(bytes: &[u8]) -> Result<Self>;
}
```

**역할**:
- 타입 안전한 직렬화/역직렬화
- Codec primitive와 통합
- 저장소 계층 간 추상화

### 2. Journal (로그 기반 저장소)

**Journal**은 append-only log 구조로, 순차적 쓰기에 최적화되어 있습니다.

#### Authenticated Journal
```rust
pub struct AuthenticatedJournal<T: Persistable> {
    // Cryptographic commitment to all entries
    // Merkle-based proof generation
}
```

**특징**:
- 각 entry에 대한 cryptographic proof
- Tamper-evident (변조 감지 가능)
- Light client verification 지원

**사용 사례**:
- 블록 헤더 체인
- 트랜잭션 로그
- 합의 메시지 기록

#### Contiguous Journal
```rust
pub struct ContiguousJournal<T: Persistable> {
    // Sequential, dense storage
    // Fast sequential reads
}
```

**특징**:
- 빠른 순차 읽기/쓰기
- 메모리 효율적
- 간단한 구조

**사용 사례**:
- 로컬 이벤트 로그
- 디버그 트레이스
- 임시 데이터 버퍼

#### Segmented Journal
```rust
pub struct SegmentedJournal<T: Persistable> {
    // Divided into fixed-size segments
    // Efficient pruning and rotation
}
```

**특징**:
- 세그먼트 단위 관리
- 효율적인 pruning
- 병렬 읽기 가능

**사용 사례**:
- 대용량 트랜잭션 로그
- 로테이션 필요한 시스템 로그
- 아카이빙이 필요한 데이터

### 3. Archive (불변 저장소)

**Archive**는 한 번 쓰면 변경할 수 없는(immutable) 데이터 저장소입니다.

#### Immutable Archive
```rust
pub struct ImmutableArchive<T: Persistable> {
    // Write-once, read-many
    // Content-addressed storage
}
```

**특징**:
- Content-addressed (해시 기반 주소)
- 완전한 불변성
- 강력한 무결성 보장

**사용 사례**:
- 최종화된 블록
- Snapshot 저장
- 감사 기록

#### Prunable Archive
```rust
pub struct PrunableArchive<T: Persistable> {
    // Immutable but deletable
    // Space-efficient historical data
}
```

**특징**:
- 불변이지만 삭제 가능
- 공간 효율적
- 선택적 히스토리 유지

**사용 사례**:
- 오래된 블록 데이터
- 프루닝 가능한 상태 히스토리
- 아카이브 스토리지

### 4. Merkle Mountain Range (MMR)

**MMR**은 append-only Merkle tree 구조로, 효율적인 proof 생성에 최적화되어 있습니다.

```rust
pub struct MMR<H: Hasher> {
    // Peaks: List of perfect binary tree roots
    // Append-only structure
    // O(log n) proof size
}
```

**특징**:
- Append-only (재계산 최소화)
- Balanced proof size
- Efficient proof generation
- No rebalancing required

**구조**:
```
Height
  3:                    14
                       /  \
  2:                  /    \
                     /      \
  1:        6       13
           / \     / \
  0:      2   5   9  12     17
         / \ / \ / \ / \   / \
Leaves: 0 1 3 4 7 8 10 11 15 16
```

**사용 사례**:
- 블록 헤더 commitment
- 트랜잭션 set proof
- Light client sync
- State commitment

### 5. Binary Merkle Tree (BMT)

**BMT**는 전통적인 Merkle tree 구조로, 완전한 set에 대한 proof를 제공합니다.

```rust
pub struct BMT<H: Hasher> {
    // Perfect binary tree
    // Membership proofs
    // O(log n) verification
}
```

**특징**:
- 완전 이진 트리
- Membership proof
- Batch proof 지원
- 표준 Merkle proof

**사용 사례**:
- 트랜잭션 Merkle root
- 상태 proof
- Inclusion proof

### 6. QMDB (Authenticated Database)

**QMDB** (Query-able Merkle Database)는 key-value 저장소에 cryptographic authentication을 결합한 것입니다.

```rust
pub struct QMDB<K, V>
where
    K: Ord + Persistable,
    V: Persistable,
{
    // Authenticated key-value store
    // Merkle tree backed
    // Proof generation for queries
}
```

**특징**:
- Key-value 인터페이스
- 모든 쿼리에 대한 proof 생성
- Efficient updates
- Range query 지원

**사용 사례**:
- 애플리케이션 상태
- Account storage
- Smart contract state
- Verified queries

## 저장소 추상화 선택 가이드

| 요구사항 | 추천 추상화 |
|---------|----------|
| 순차적 append-only 데이터 | Contiguous Journal |
| Proof가 필요한 로그 | Authenticated Journal |
| 대용량 로그 + pruning | Segmented Journal |
| 불변 블록 저장 | Immutable Archive |
| 히스토리 pruning | Prunable Archive |
| Light client proof | MMR |
| 트랜잭션 Merkle root | BMT |
| 상태 저장 + proof | QMDB |

## 데이터 흐름

```
Application Data
       ↓
  Persistable trait
       ↓
  Codec (serialization)
       ↓
┌──────┴──────┐
│   Storage   │
│  Primitive  │
└──────┬──────┘
       ↓
┌──────┴──────────────────┐
│  Journal / Archive / DB │
└──────┬──────────────────┘
       ↓
┌──────┴──────┐
│ Cryptography│
│  (MMR/BMT)  │
└──────┬──────┘
       ↓
  Merkle Proof
```

## 주요 문서

이 디렉토리에는 다음 문서들이 포함되어 있습니다:

1. **[code-analysis.md](./code-analysis.md)** - 코드 구조 및 구현 상세 분석
   - Persistable trait 분석
   - Journal 구현 비교
   - Archive 구현 상세
   - MMR vs BMT 비교
   - QMDB 구조

2. **[theory.md](./theory.md)** - 이론적 배경
   - Merkle Mountain Range 이론
   - Append-only vs mutable storage
   - Proof 생성 및 검증
   - Storage 최적화 이론

3. **[practical-guide.md](./practical-guide.md)** - 실전 사용 가이드
   - 올바른 저장소 선택
   - Persistable 구현
   - MMR을 이용한 proof 생성
   - 성능 최적화

## 빠른 시작

### Authenticated Journal 사용

```rust
use commonware_storage::{AuthenticatedJournal, Persistable};

// Journal 생성
let mut journal = AuthenticatedJournal::new("blocks.journal")?;

// 항목 추가
journal.append(&block)?;

// Proof 생성
let proof = journal.prove(block_index)?;

// 검증
assert!(journal.verify(&proof, &block, block_index));
```

### MMR 사용

```rust
use commonware_storage::mmr::MMR;
use commonware_cryptography::Sha256;

// MMR 생성
let mut mmr = MMR::<Sha256>::new();

// 리프 추가
mmr.append(&leaf_hash)?;

// Proof 생성
let proof = mmr.prove(leaf_index)?;

// 검증
assert!(mmr.verify(&proof, &leaf_hash, leaf_index, &root));
```

### QMDB 사용

```rust
use commonware_storage::qmdb::QMDB;

// 데이터베이스 초기화
let mut db = QMDB::new("state.db")?;

// 데이터 저장
db.set(key, value)?;

// 쿼리 with proof
let (value, proof) = db.get_with_proof(&key)?;

// Proof 검증
assert!(db.verify_proof(&proof, &key, &value, &root));
```

## 다른 Primitive와의 관계

```
Storage (저장소)
    ↓ 의존
    ├─→ Codec (직렬화)
    ├─→ Cryptography (해싱, 서명)
    └─→ Runtime (비동기 I/O)

    ↑ 사용됨
    ├─→ Consensus (블록 저장)
    ├─→ Collector (트랜잭션 저장)
    └─→ Application (상태 관리)
```

**Storage가 의존하는 것**:
- **Codec**: 데이터 직렬화/역직렬화
- **Cryptography**: Merkle tree, 해싱
- **Runtime**: 비동기 디스크 I/O

**Storage를 사용하는 것**:
- **Consensus**: 블록 저장 및 검증
- **Collector**: 트랜잭션 메모리풀
- **Application**: 애플리케이션 상태

## 성능 특성

### Journal 성능

| 구현 | Append | Read | Proof 생성 | Proof 크기 |
|------|--------|------|----------|----------|
| Contiguous | O(1) | O(1) | N/A | N/A |
| Authenticated | O(log n) | O(1) | O(log n) | O(log n) |
| Segmented | O(1)* | O(1)* | N/A | N/A |

*세그먼트 내에서

### Merkle Structure 성능

| 구조 | Append | Proof 생성 | Proof 크기 | 재균형 |
|------|--------|----------|----------|--------|
| MMR | O(log n) | O(log n) | O(log n) | 불필요 |
| BMT | O(n) | O(log n) | O(log n) | 필요 |

### QMDB 성능

| 작업 | 복잡도 | Proof 크기 |
|------|--------|----------|
| Get | O(log n) | O(log n) |
| Set | O(log n) | O(log n) |
| Range Query | O(k log n) | O(k log n) |

*k = 쿼리 결과 수

## 보안 고려사항 (Security Considerations)

1. **Proof 검증**: 모든 proof는 반드시 검증 필요
2. **Root 관리**: Merkle root는 안전하게 저장 및 전파
3. **Tamper Detection**: Authenticated structure는 변조 감지 가능
4. **Pruning 정책**: 프루닝 시 필요한 데이터 보존 확인
5. **Concurrent Access**: 동시 쓰기 시 일관성 보장

## AuthenticatedBitMap

**AuthenticatedBitMap**은 bit 단위 데이터에 대한 cryptographic proof를 제공하는 특수 자료구조입니다.

```rust
pub struct AuthenticatedBitMap {
    // Merkle tree over bit segments
    // Efficient proof for bit ranges
}
```

**특징**:
- Bit 단위 증명
- 효율적인 range proof
- 압축된 저장

**사용 사례**:
- Validator 참여 기록
- Voting bitmap
- Availability bitmap (Data Availability)

## 다음 단계

1. **[코드 분석](./code-analysis.md)**을 읽고 구현 상세 이해
2. **[이론 배경](./theory.md)**으로 Merkle 구조 심화 학습
3. **[실전 가이드](./practical-guide.md)**로 실제 통합 방법 습득
4. **다음 Primitive**: [Consensus](../../05-consensus/consensus/README.md) 학습

## 관련 링크

- [Codec Primitive](../../01-foundations/codec/README.md)
- [Cryptography Primitive](../../02-cryptography/cryptography/README.md)
- [Commonware 아키텍처 개요](../../00-introduction/architecture-overview.md)
- [학습 경로](../../LEARNING_PATH.md)

---

**학습 시간**: 4-6시간
**난이도**: ⭐⭐⭐☆☆ (중상급)
**중요도**: ⭐⭐⭐⭐☆ (매우 중요)
