# Storage Primitive 코드 분석 (Code Analysis)

이 문서는 Commonware storage primitive의 구현 상세를 분석합니다.

## 1. Persistable Trait 분석

### Trait 정의

```rust
/// Trait for types that can be persisted to storage
pub trait Persistable: Sized {
    /// Encode the value into bytes
    fn encode(&self) -> Vec<u8>;

    /// Decode bytes into the value
    fn decode(bytes: &[u8]) -> Result<Self, CodecError>;

    /// Optional: Get encoded size without actually encoding
    fn encoded_size(&self) -> usize {
        self.encode().len()
    }
}
```

### 설계 원칙

1. **타입 안전성**: `Sized` bound로 컴파일 타임 크기 보장
2. **에러 처리**: `Result` 타입으로 디코딩 실패 명시적 처리
3. **최적화 가능**: `encoded_size()`로 사전 메모리 할당 가능

### 구현 예제

```rust
use commonware_codec::{Encoder, Decoder};

#[derive(Debug, Clone)]
pub struct Block {
    pub height: u64,
    pub hash: [u8; 32],
    pub parent_hash: [u8; 32],
    pub timestamp: u64,
    pub transactions: Vec<Transaction>,
}

impl Persistable for Block {
    fn encode(&self) -> Vec<u8> {
        let mut encoder = Encoder::new();
        encoder.write_u64(self.height);
        encoder.write_bytes(&self.hash);
        encoder.write_bytes(&self.parent_hash);
        encoder.write_u64(self.timestamp);
        encoder.write_u32(self.transactions.len() as u32);
        for tx in &self.transactions {
            encoder.write_bytes(&tx.encode());
        }
        encoder.finish()
    }

    fn decode(bytes: &[u8]) -> Result<Self, CodecError> {
        let mut decoder = Decoder::new(bytes);
        let height = decoder.read_u64()?;
        let hash = decoder.read_bytes_fixed::<32>()?;
        let parent_hash = decoder.read_bytes_fixed::<32>()?;
        let timestamp = decoder.read_u64()?;
        let tx_count = decoder.read_u32()?;

        let mut transactions = Vec::with_capacity(tx_count as usize);
        for _ in 0..tx_count {
            let tx_bytes = decoder.read_bytes()?;
            transactions.push(Transaction::decode(&tx_bytes)?);
        }

        Ok(Block {
            height,
            hash,
            parent_hash,
            timestamp,
            transactions,
        })
    }

    fn encoded_size(&self) -> usize {
        8 + 32 + 32 + 8 + 4 +
        self.transactions.iter().map(|tx| tx.encoded_size()).sum::<usize>()
    }
}
```

## 2. Journal 구현 분석

### 2.1 Authenticated Journal

**핵심 자료구조**:

```rust
pub struct AuthenticatedJournal<T: Persistable> {
    /// Path to the journal file
    path: PathBuf,

    /// Merkle Mountain Range for authentication
    mmr: MMR<Sha256>,

    /// Entry count
    count: u64,

    /// File handle
    file: File,

    /// Index: position -> (offset, size)
    index: HashMap<u64, (u64, usize)>,

    _phantom: PhantomData<T>,
}
```

**주요 메서드**:

```rust
impl<T: Persistable> AuthenticatedJournal<T> {
    /// Create or open a journal
    pub fn new(path: impl AsRef<Path>) -> Result<Self> {
        let file = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .open(&path)?;

        let mmr = MMR::new();
        let index = HashMap::new();

        Ok(Self {
            path: path.as_ref().to_path_buf(),
            mmr,
            count: 0,
            file,
            index,
            _phantom: PhantomData,
        })
    }

    /// Append an entry to the journal
    pub fn append(&mut self, entry: &T) -> Result<u64> {
        // 1. Encode entry
        let bytes = entry.encode();
        let size = bytes.len();

        // 2. Hash for MMR
        let hash = Sha256::hash(&bytes);

        // 3. Append to MMR
        self.mmr.append(hash)?;

        // 4. Write to file
        let offset = self.file.seek(SeekFrom::End(0))?;
        self.file.write_all(&(size as u32).to_le_bytes())?;
        self.file.write_all(&bytes)?;
        self.file.sync_all()?;

        // 5. Update index
        let position = self.count;
        self.index.insert(position, (offset, size));
        self.count += 1;

        Ok(position)
    }

    /// Read an entry by position
    pub fn read(&self, position: u64) -> Result<T> {
        let (offset, size) = self.index.get(&position)
            .ok_or(Error::EntryNotFound)?;

        let mut file = File::open(&self.path)?;
        file.seek(SeekFrom::Start(*offset + 4))?; // Skip size prefix

        let mut bytes = vec![0u8; *size];
        file.read_exact(&mut bytes)?;

        T::decode(&bytes)
    }

    /// Generate a proof for an entry
    pub fn prove(&self, position: u64) -> Result<MerkleProof> {
        self.mmr.prove(position)
    }

    /// Verify a proof
    pub fn verify(
        &self,
        proof: &MerkleProof,
        entry: &T,
        position: u64,
    ) -> bool {
        let hash = Sha256::hash(&entry.encode());
        let root = self.mmr.root();
        self.mmr.verify_proof(proof, hash, position, root)
    }

    /// Get current root
    pub fn root(&self) -> Hash {
        self.mmr.root()
    }
}
```

**특징**:
- MMR로 모든 항목에 대한 증명 가능
- O(log n) proof 크기
- 순차 쓰기로 높은 성능
- 파일 기반으로 영속성 보장

### 2.2 Contiguous Journal

**핵심 자료구조**:

```rust
pub struct ContiguousJournal<T: Persistable> {
    /// Memory-mapped file
    mmap: Mmap,

    /// Write position
    write_pos: AtomicU64,

    /// Entry offsets
    offsets: Vec<u64>,

    _phantom: PhantomData<T>,
}
```

**주요 메서드**:

```rust
impl<T: Persistable> ContiguousJournal<T> {
    /// Append an entry (fast path)
    pub fn append(&mut self, entry: &T) -> Result<u64> {
        let bytes = entry.encode();
        let size = bytes.len();

        // Atomic write position update
        let offset = self.write_pos.fetch_add(size as u64 + 4, Ordering::SeqCst);

        // Write size prefix
        unsafe {
            let ptr = self.mmap.as_ptr().add(offset as usize) as *mut u32;
            *ptr = size as u32;
        }

        // Write data
        unsafe {
            let ptr = self.mmap.as_ptr().add(offset as usize + 4);
            std::ptr::copy_nonoverlapping(bytes.as_ptr(), ptr as *mut u8, size);
        }

        let position = self.offsets.len() as u64;
        self.offsets.push(offset);

        Ok(position)
    }

    /// Read entry (zero-copy when possible)
    pub fn read(&self, position: u64) -> Result<T> {
        let offset = *self.offsets.get(position as usize)
            .ok_or(Error::EntryNotFound)?;

        let size = unsafe {
            let ptr = self.mmap.as_ptr().add(offset as usize) as *const u32;
            *ptr as usize
        };

        let bytes = unsafe {
            std::slice::from_raw_parts(
                self.mmap.as_ptr().add(offset as usize + 4),
                size,
            )
        };

        T::decode(bytes)
    }
}
```

**특징**:
- Memory-mapped I/O로 최고 성능
- Zero-copy 읽기
- Atomic append
- Proof 기능 없음 (트레이드오프)

### 2.3 Segmented Journal

**핵심 자료구조**:

```rust
pub struct SegmentedJournal<T: Persistable> {
    /// Directory containing segments
    dir: PathBuf,

    /// Segment size (bytes)
    segment_size: usize,

    /// Active segment
    active_segment: Segment<T>,

    /// Segment index: segment_id -> metadata
    segments: BTreeMap<u64, SegmentMetadata>,

    _phantom: PhantomData<T>,
}

struct Segment<T: Persistable> {
    id: u64,
    file: File,
    size: usize,
    entry_count: u64,
    _phantom: PhantomData<T>,
}

struct SegmentMetadata {
    id: u64,
    start_position: u64,
    end_position: u64,
    size_bytes: usize,
}
```

**주요 메서드**:

```rust
impl<T: Persistable> SegmentedJournal<T> {
    /// Append with automatic segment rotation
    pub fn append(&mut self, entry: &T) -> Result<u64> {
        let bytes = entry.encode();

        // Check if rotation needed
        if self.active_segment.size + bytes.len() > self.segment_size {
            self.rotate_segment()?;
        }

        // Append to active segment
        let position = self.active_segment.append(&bytes)?;

        Ok(position)
    }

    /// Rotate to new segment
    fn rotate_segment(&mut self) -> Result<()> {
        // Close current segment
        self.active_segment.close()?;

        // Record metadata
        let metadata = SegmentMetadata {
            id: self.active_segment.id,
            start_position: self.active_segment.id * self.segment_size as u64,
            end_position: self.active_segment.entry_count,
            size_bytes: self.active_segment.size,
        };
        self.segments.insert(metadata.id, metadata);

        // Create new segment
        let new_id = self.active_segment.id + 1;
        let segment_path = self.dir.join(format!("segment_{:010}.dat", new_id));
        self.active_segment = Segment::new(new_id, segment_path)?;

        Ok(())
    }

    /// Prune old segments
    pub fn prune(&mut self, before_position: u64) -> Result<usize> {
        let mut pruned = 0;

        let segments_to_remove: Vec<u64> = self.segments
            .iter()
            .filter(|(_, meta)| meta.end_position < before_position)
            .map(|(id, _)| *id)
            .collect();

        for segment_id in segments_to_remove {
            let segment_path = self.dir.join(format!("segment_{:010}.dat", segment_id));
            std::fs::remove_file(segment_path)?;
            self.segments.remove(&segment_id);
            pruned += 1;
        }

        Ok(pruned)
    }

    /// Read from appropriate segment
    pub fn read(&self, position: u64) -> Result<T> {
        // Find segment containing position
        let segment_id = position / self.segment_size as u64;

        if segment_id == self.active_segment.id {
            // Read from active segment
            self.active_segment.read(position)
        } else {
            // Read from closed segment
            let metadata = self.segments.get(&segment_id)
                .ok_or(Error::SegmentNotFound)?;
            self.read_from_segment(metadata, position)
        }
    }
}
```

**특징**:
- 자동 세그먼트 로테이션
- 효율적인 pruning (세그먼트 단위 삭제)
- 병렬 읽기 가능 (다른 세그먼트)
- 대용량 데이터에 적합

## 3. Archive 구현 분석

### 3.1 Immutable Archive

**핵심 자료구조**:

```rust
pub struct ImmutableArchive<T: Persistable> {
    /// Root directory
    root: PathBuf,

    /// Content-addressed storage: hash -> data
    /// Uses 2-level directory structure for scalability
    /// e.g., hash abc123... -> root/ab/c1/abc123...
    _phantom: PhantomData<T>,
}
```

**주요 메서드**:

```rust
impl<T: Persistable> ImmutableArchive<T> {
    /// Store an entry (content-addressed)
    pub fn store(&self, entry: &T) -> Result<Hash> {
        let bytes = entry.encode();
        let hash = Sha256::hash(&bytes);

        // Create directory structure
        let hash_hex = hex::encode(&hash);
        let dir = self.root
            .join(&hash_hex[0..2])
            .join(&hash_hex[2..4]);
        std::fs::create_dir_all(&dir)?;

        // Write file
        let path = dir.join(&hash_hex);
        if !path.exists() {
            let mut file = File::create(&path)?;
            file.write_all(&bytes)?;
            file.sync_all()?;
        }

        Ok(hash)
    }

    /// Retrieve an entry by hash
    pub fn retrieve(&self, hash: &Hash) -> Result<T> {
        let hash_hex = hex::encode(hash);
        let path = self.root
            .join(&hash_hex[0..2])
            .join(&hash_hex[2..4])
            .join(&hash_hex);

        let bytes = std::fs::read(&path)?;

        // Verify integrity
        let computed_hash = Sha256::hash(&bytes);
        if computed_hash != *hash {
            return Err(Error::CorruptedData);
        }

        T::decode(&bytes)
    }

    /// Check if entry exists
    pub fn exists(&self, hash: &Hash) -> bool {
        let hash_hex = hex::encode(hash);
        let path = self.root
            .join(&hash_hex[0..2])
            .join(&hash_hex[2..4])
            .join(&hash_hex);
        path.exists()
    }
}
```

**특징**:
- Content-addressed (해시 = 주소)
- 자동 중복 제거
- 강력한 무결성 보장
- 삭제 불가 (명시적으로)

### 3.2 Prunable Archive

**핵심 자료구조**:

```rust
pub struct PrunableArchive<T: Persistable> {
    /// Immutable storage backend
    backend: ImmutableArchive<T>,

    /// Reference counting: hash -> ref_count
    ref_counts: Arc<RwLock<HashMap<Hash, u64>>>,

    /// LRU for pruning decisions
    lru: Arc<Mutex<LruCache<Hash, ()>>>,
}
```

**주요 메서드**:

```rust
impl<T: Persistable> PrunableArchive<T> {
    /// Store with reference counting
    pub fn store(&self, entry: &T) -> Result<Hash> {
        let hash = self.backend.store(entry)?;

        // Increment reference count
        let mut ref_counts = self.ref_counts.write();
        *ref_counts.entry(hash).or_insert(0) += 1;

        // Update LRU
        self.lru.lock().put(hash, ());

        Ok(hash)
    }

    /// Release a reference
    pub fn release(&self, hash: &Hash) -> Result<()> {
        let mut ref_counts = self.ref_counts.write();

        if let Some(count) = ref_counts.get_mut(hash) {
            *count -= 1;
            if *count == 0 {
                ref_counts.remove(hash);
                // Eligible for pruning
            }
        }

        Ok(())
    }

    /// Prune based on policy
    pub fn prune(&self, target_size: usize) -> Result<usize> {
        let ref_counts = self.ref_counts.read();
        let mut lru = self.lru.lock();

        let mut pruned = 0;
        let mut current_size = self.backend.total_size()?;

        // Remove least recently used entries with ref_count == 0
        while current_size > target_size {
            if let Some((hash, _)) = lru.pop_lru() {
                // Only prune if no references
                if ref_counts.get(&hash).map_or(true, |&c| c == 0) {
                    let size = self.backend.entry_size(&hash)?;
                    self.backend.delete(&hash)?;
                    current_size -= size;
                    pruned += 1;
                } else {
                    // Still referenced, keep it
                    lru.put(hash, ());
                }
            } else {
                break;
            }
        }

        Ok(pruned)
    }
}
```

**특징**:
- Reference counting으로 안전한 삭제
- LRU 기반 pruning 정책
- 공간 효율적
- 선택적 히스토리 유지

## 4. MMR (Merkle Mountain Range) 구현

**핵심 자료구조**:

```rust
pub struct MMR<H: Hasher> {
    /// All nodes (leaves and internal)
    /// Index by position in MMR
    nodes: Vec<Hash>,

    /// Peaks: roots of perfect binary trees
    peaks: Vec<usize>,

    /// Total leaf count
    leaf_count: u64,

    _hasher: PhantomData<H>,
}
```

**MMR 위치 계산**:

```rust
impl<H: Hasher> MMR<H> {
    /// Convert leaf index to MMR position
    fn leaf_index_to_pos(leaf_index: u64) -> usize {
        // MMR position = 2 * leaf_index - popcount(leaf_index)
        2 * leaf_index as usize - leaf_index.count_ones() as usize
    }

    /// Get height of a position
    fn pos_height(pos: usize) -> u32 {
        let pos = pos as u64;
        let mut h = 0;
        let mut p = pos + 1;

        // Find highest power of 2 in binary representation
        while p & (1 << (h + 1)) != 0 {
            h += 1;
        }

        h
    }

    /// Get left child position
    fn left_child(pos: usize) -> usize {
        let height = Self::pos_height(pos);
        pos - (1 << height)
    }

    /// Get right child position
    fn right_child(pos: usize) -> usize {
        let height = Self::pos_height(pos);
        pos - 1
    }

    /// Get sibling position
    fn sibling(pos: usize) -> usize {
        let height = Self::pos_height(pos);
        if Self::is_left_sibling(pos) {
            pos + (1 << (height + 1)) - 1
        } else {
            pos - (1 << (height + 1)) + 1
        }
    }

    fn is_left_sibling(pos: usize) -> bool {
        let height = Self::pos_height(pos);
        let pos = pos as u64;
        (pos + 1) & (1 << (height + 1)) == 0
    }
}
```

**주요 메서드**:

```rust
impl<H: Hasher> MMR<H> {
    /// Append a leaf
    pub fn append(&mut self, leaf_hash: Hash) -> Result<()> {
        let mut pos = self.nodes.len();
        let mut hash = leaf_hash;

        // Add leaf
        self.nodes.push(hash);
        self.leaf_count += 1;

        // Bag peaks (merge complete trees)
        while self.can_merge(pos) {
            let sibling_pos = Self::sibling(pos);
            let sibling_hash = self.nodes[sibling_pos];

            // Create parent
            pos = self.nodes.len();
            let left = if Self::is_left_sibling(sibling_pos) {
                sibling_hash
            } else {
                hash
            };
            let right = if Self::is_left_sibling(sibling_pos) {
                hash
            } else {
                sibling_hash
            };

            hash = H::hash_pair(&left, &right);
            self.nodes.push(hash);
        }

        // Update peaks
        self.update_peaks();

        Ok(())
    }

    /// Generate proof for a leaf
    pub fn prove(&self, leaf_index: u64) -> Result<MerkleProof> {
        let mut pos = Self::leaf_index_to_pos(leaf_index);
        let mut proof = Vec::new();

        // Climb up to peak
        while Self::pos_height(pos) < self.max_height() {
            let sibling_pos = Self::sibling(pos);
            if sibling_pos < self.nodes.len() {
                let sibling_hash = self.nodes[sibling_pos];
                proof.push(ProofNode {
                    hash: sibling_hash,
                    is_left: Self::is_left_sibling(sibling_pos),
                });

                // Move to parent
                pos = if Self::is_left_sibling(pos) {
                    pos + (1 << (Self::pos_height(pos) + 1))
                } else {
                    sibling_pos + 1
                };
            } else {
                break;
            }
        }

        // Add bagging proof (peaks)
        let peak_index = self.find_peak_index(pos)?;
        for (i, &peak_pos) in self.peaks.iter().enumerate() {
            if i != peak_index {
                proof.push(ProofNode {
                    hash: self.nodes[peak_pos],
                    is_left: i < peak_index,
                });
            }
        }

        Ok(MerkleProof { nodes: proof })
    }

    /// Verify proof
    pub fn verify_proof(
        &self,
        proof: &MerkleProof,
        leaf_hash: Hash,
        leaf_index: u64,
        expected_root: Hash,
    ) -> bool {
        let mut current_hash = leaf_hash;

        for node in &proof.nodes {
            current_hash = if node.is_left {
                H::hash_pair(&node.hash, &current_hash)
            } else {
                H::hash_pair(&current_hash, &node.hash)
            };
        }

        current_hash == expected_root
    }

    /// Get root by bagging peaks
    pub fn root(&self) -> Hash {
        if self.peaks.is_empty() {
            return H::hash(&[]);
        }

        let mut hashes: Vec<Hash> = self.peaks.iter()
            .map(|&pos| self.nodes[pos])
            .collect();

        // Bag from right to left
        while hashes.len() > 1 {
            let right = hashes.pop().unwrap();
            let left = hashes.pop().unwrap();
            hashes.push(H::hash_pair(&left, &right));
        }

        hashes[0]
    }
}
```

**특징**:
- Append-only (재계산 최소)
- O(log n) proof 크기
- 재균형 불필요
- 효율적인 peak 관리

## 5. BMT (Binary Merkle Tree) 구현

**핵심 자료구조**:

```rust
pub struct BMT<H: Hasher> {
    /// Complete binary tree of hashes
    /// Index 0 = root, 1 = left child, 2 = right child, etc.
    nodes: Vec<Hash>,

    /// Number of leaves
    leaf_count: usize,

    _hasher: PhantomData<H>,
}
```

**주요 메서드**:

```rust
impl<H: Hasher> BMT<H> {
    /// Build tree from leaves
    pub fn build(leaves: &[Hash]) -> Self {
        let leaf_count = leaves.len();
        let next_pow2 = leaf_count.next_power_of_two();

        // Total nodes = 2 * next_pow2 - 1
        let mut nodes = vec![Hash::default(); 2 * next_pow2 - 1];

        // Copy leaves (right-aligned)
        let leaf_start = next_pow2 - 1;
        for (i, &leaf) in leaves.iter().enumerate() {
            nodes[leaf_start + i] = leaf;
        }

        // Pad with zero hash if needed
        for i in leaves.len()..next_pow2 {
            nodes[leaf_start + i] = H::hash(&[]);
        }

        // Build internal nodes bottom-up
        for i in (0..leaf_start).rev() {
            let left_child = 2 * i + 1;
            let right_child = 2 * i + 2;
            nodes[i] = H::hash_pair(&nodes[left_child], &nodes[right_child]);
        }

        Self {
            nodes,
            leaf_count,
            _hasher: PhantomData,
        }
    }

    /// Generate proof for a leaf
    pub fn prove(&self, leaf_index: usize) -> Result<MerkleProof> {
        if leaf_index >= self.leaf_count {
            return Err(Error::LeafNotFound);
        }

        let next_pow2 = self.leaf_count.next_power_of_two();
        let mut pos = next_pow2 - 1 + leaf_index;
        let mut proof = Vec::new();

        // Climb up to root
        while pos > 0 {
            let sibling_pos = if pos % 2 == 1 {
                pos + 1  // Left child, sibling is right
            } else {
                pos - 1  // Right child, sibling is left
            };

            proof.push(ProofNode {
                hash: self.nodes[sibling_pos],
                is_left: sibling_pos < pos,
            });

            // Move to parent
            pos = (pos - 1) / 2;
        }

        Ok(MerkleProof { nodes: proof })
    }

    /// Verify proof
    pub fn verify_proof(
        proof: &MerkleProof,
        leaf_hash: Hash,
        leaf_index: usize,
        expected_root: Hash,
    ) -> bool {
        let mut current_hash = leaf_hash;

        for node in &proof.nodes {
            current_hash = if node.is_left {
                H::hash_pair(&node.hash, &current_hash)
            } else {
                H::hash_pair(&current_hash, &node.hash)
            };
        }

        current_hash == expected_root
    }

    /// Get root
    pub fn root(&self) -> Hash {
        self.nodes[0]
    }
}
```

**특징**:
- 완전 이진 트리
- 표준 Merkle proof
- 배치 구축 효율적
- 수정 시 O(n) 재구축 필요

## 6. QMDB (Query-able Merkle Database) 구현

**핵심 자료구조**:

```rust
pub struct QMDB<K, V>
where
    K: Ord + Persistable,
    V: Persistable,
{
    /// Authenticated AVL tree
    tree: AVLTree<K, V>,

    /// Backend storage
    backend: Box<dyn KVStore>,

    /// Cache for recent queries
    cache: LruCache<K, V>,
}

struct AVLNode<K, V> {
    key: K,
    value: V,
    left: Option<Box<AVLNode<K, V>>>,
    right: Option<Box<AVLNode<K, V>>>,
    height: u32,
    hash: Hash,
}
```

**주요 메서드**:

```rust
impl<K, V> QMDB<K, V>
where
    K: Ord + Persistable,
    V: Persistable,
{
    /// Insert or update a key-value pair
    pub fn set(&mut self, key: K, value: V) -> Result<()> {
        self.tree.insert(key.clone(), value.clone())?;

        // Update cache
        self.cache.put(key.clone(), value.clone());

        // Persist to backend
        let key_bytes = key.encode();
        let value_bytes = value.encode();
        self.backend.put(&key_bytes, &value_bytes)?;

        Ok(())
    }

    /// Get a value with proof
    pub fn get_with_proof(&self, key: &K) -> Result<(Option<V>, MerkleProof)> {
        // Check cache first
        if let Some(value) = self.cache.get(key) {
            let proof = self.tree.prove_membership(key)?;
            return Ok((Some(value.clone()), proof));
        }

        // Query tree
        let (value, proof) = self.tree.get_with_proof(key)?;

        // Update cache
        if let Some(ref v) = value {
            self.cache.put(key.clone(), v.clone());
        }

        Ok((value, proof))
    }

    /// Verify a proof
    pub fn verify_proof(
        proof: &MerkleProof,
        key: &K,
        value: &V,
        expected_root: &Hash,
    ) -> bool {
        // Recompute path hash
        let leaf_hash = Self::hash_leaf(key, value);
        let mut current_hash = leaf_hash;

        for node in &proof.nodes {
            current_hash = if node.is_left {
                Sha256::hash_pair(&node.hash, &current_hash)
            } else {
                Sha256::hash_pair(&current_hash, &node.hash)
            };
        }

        current_hash == *expected_root
    }

    /// Range query with proof
    pub fn range_with_proof(
        &self,
        start: &K,
        end: &K,
    ) -> Result<(Vec<(K, V)>, RangeProof)> {
        self.tree.range_query_with_proof(start, end)
    }

    /// Get current root
    pub fn root(&self) -> Hash {
        self.tree.root()
    }

    fn hash_leaf(key: &K, value: &V) -> Hash {
        let key_bytes = key.encode();
        let value_bytes = value.encode();

        let mut data = Vec::with_capacity(key_bytes.len() + value_bytes.len());
        data.extend_from_slice(&key_bytes);
        data.extend_from_slice(&value_bytes);

        Sha256::hash(&data)
    }
}
```

**AVL Tree 회전**:

```rust
impl<K, V> AVLTree<K, V> {
    /// Left rotation
    fn rotate_left(&mut self, node: &mut AVLNode<K, V>) {
        let mut right = node.right.take().unwrap();
        node.right = right.left.take();

        // Update heights
        node.update_height();
        right.update_height();

        // Update hashes
        node.update_hash();
        right.update_hash();

        // Swap
        std::mem::swap(node, &mut right);
        node.left = Some(right);
    }

    /// Right rotation
    fn rotate_right(&mut self, node: &mut AVLNode<K, V>) {
        let mut left = node.left.take().unwrap();
        node.left = left.right.take();

        // Update heights
        node.update_height();
        left.update_height();

        // Update hashes
        node.update_hash();
        left.update_hash();

        // Swap
        std::mem::swap(node, &mut left);
        node.right = Some(left);
    }

    /// Rebalance after insertion
    fn rebalance(&mut self, node: &mut AVLNode<K, V>) {
        let balance = node.balance_factor();

        if balance > 1 {
            // Left-heavy
            if node.left.as_ref().unwrap().balance_factor() < 0 {
                // Left-Right case
                self.rotate_left(node.left.as_mut().unwrap());
            }
            // Left-Left case
            self.rotate_right(node);
        } else if balance < -1 {
            // Right-heavy
            if node.right.as_ref().unwrap().balance_factor() > 0 {
                // Right-Left case
                self.rotate_right(node.right.as_mut().unwrap());
            }
            // Right-Right case
            self.rotate_left(node);
        }

        // Update hash after rebalancing
        node.update_hash();
    }
}

impl<K, V> AVLNode<K, V> {
    fn update_height(&mut self) {
        let left_height = self.left.as_ref().map_or(0, |n| n.height);
        let right_height = self.right.as_ref().map_or(0, |n| n.height);
        self.height = 1 + left_height.max(right_height);
    }

    fn balance_factor(&self) -> i32 {
        let left_height = self.left.as_ref().map_or(0, |n| n.height) as i32;
        let right_height = self.right.as_ref().map_or(0, |n| n.height) as i32;
        left_height - right_height
    }

    fn update_hash(&mut self) {
        let key_bytes = self.key.encode();
        let value_bytes = self.value.encode();
        let left_hash = self.left.as_ref().map_or(Hash::default(), |n| n.hash);
        let right_hash = self.right.as_ref().map_or(Hash::default(), |n| n.hash);

        let mut data = Vec::new();
        data.extend_from_slice(&key_bytes);
        data.extend_from_slice(&value_bytes);
        data.extend_from_slice(&left_hash);
        data.extend_from_slice(&right_hash);

        self.hash = Sha256::hash(&data);
    }
}
```

**특징**:
- AVL tree로 균형 유지
- 모든 쿼리에 proof 생성
- Range query 지원
- LRU 캐시로 성능 향상

## 7. AuthenticatedBitMap 구현

**핵심 자료구조**:

```rust
pub struct AuthenticatedBitMap {
    /// Bitmap data divided into chunks
    chunks: Vec<u64>,

    /// Merkle tree over chunks
    tree: BMT<Sha256>,

    /// Total bit count
    bit_count: usize,
}

const CHUNK_SIZE: usize = 64; // bits per chunk
```

**주요 메서드**:

```rust
impl AuthenticatedBitMap {
    /// Set a bit
    pub fn set(&mut self, index: usize, value: bool) -> Result<()> {
        if index >= self.bit_count {
            return Err(Error::IndexOutOfBounds);
        }

        let chunk_index = index / CHUNK_SIZE;
        let bit_index = index % CHUNK_SIZE;

        if value {
            self.chunks[chunk_index] |= 1 << bit_index;
        } else {
            self.chunks[chunk_index] &= !(1 << bit_index);
        }

        // Rebuild tree for affected chunk
        self.rebuild_tree()?;

        Ok(())
    }

    /// Get a bit with proof
    pub fn get_with_proof(&self, index: usize) -> Result<(bool, BitProof)> {
        let chunk_index = index / CHUNK_SIZE;
        let bit_index = index % CHUNK_SIZE;

        let chunk = self.chunks[chunk_index];
        let value = (chunk & (1 << bit_index)) != 0;

        // Generate Merkle proof for the chunk
        let merkle_proof = self.tree.prove(chunk_index)?;

        Ok((value, BitProof {
            chunk,
            chunk_index,
            merkle_proof,
        }))
    }

    /// Verify bit proof
    pub fn verify_proof(
        proof: &BitProof,
        index: usize,
        value: bool,
        root: &Hash,
    ) -> bool {
        let bit_index = index % CHUNK_SIZE;
        let actual_value = (proof.chunk & (1 << bit_index)) != 0;

        if actual_value != value {
            return false;
        }

        // Verify Merkle proof
        let chunk_hash = Sha256::hash(&proof.chunk.to_le_bytes());
        BMT::<Sha256>::verify_proof(
            &proof.merkle_proof,
            chunk_hash,
            proof.chunk_index,
            *root,
        )
    }

    /// Get range with proof
    pub fn range_with_proof(
        &self,
        start: usize,
        end: usize,
    ) -> Result<(Vec<bool>, RangeBitProof)> {
        let start_chunk = start / CHUNK_SIZE;
        let end_chunk = (end - 1) / CHUNK_SIZE;

        let mut bits = Vec::new();
        let mut chunk_proofs = Vec::new();

        for chunk_idx in start_chunk..=end_chunk {
            let chunk = self.chunks[chunk_idx];
            let proof = self.tree.prove(chunk_idx)?;

            // Extract relevant bits from chunk
            let chunk_start = if chunk_idx == start_chunk {
                start % CHUNK_SIZE
            } else {
                0
            };
            let chunk_end = if chunk_idx == end_chunk {
                end % CHUNK_SIZE
            } else {
                CHUNK_SIZE
            };

            for i in chunk_start..chunk_end {
                bits.push((chunk & (1 << i)) != 0);
            }

            chunk_proofs.push((chunk, proof));
        }

        Ok((bits, RangeBitProof { chunk_proofs }))
    }
}
```

**특징**:
- Bit 단위 증명
- 청크 기반 효율성
- Range proof 지원
- Validator 참여 추적 최적화

## 의존성 그래프

```
Storage Primitive
├─→ codec (Persistable 직렬화)
├─→ cryptography (해싱, Merkle)
│   ├─→ Sha256
│   └─→ Blake3 (선택)
├─→ parallel (동시성)
│   ├─→ RwLock
│   └─→ AtomicU64
└─→ runtime (비동기 I/O)
    └─→ async file operations
```

## 성능 최적화 기법

### 1. Memory-Mapped I/O
- Contiguous Journal에서 사용
- Zero-copy 읽기
- OS page cache 활용

### 2. Write-Ahead Logging
- 일관성 보장
- 빠른 복구
- Atomic 쓰기

### 3. Batch Operations
- 여러 업데이트를 한 번에 처리
- Merkle tree 재계산 최소화
- 디스크 I/O 감소

### 4. Lazy Proof Generation
- 필요할 때만 proof 생성
- 캐싱 활용
- 미리 계산 가능한 부분은 저장

### 5. Concurrent Reads
- 읽기 작업은 lock-free
- 쓰기만 직렬화
- Copy-on-write 기법

## 다음 단계

- **[이론 배경](./theory.md)**: Merkle 구조 이론 심화
- **[실전 가이드](./practical-guide.md)**: 실제 사용 패턴
- **[Consensus Primitive](../../05-consensus/consensus/README.md)**: 저장소 활용 예제

---

**복잡도**: ⭐⭐⭐⭐☆ (고급)
**분량**: ~1500 lines 분석
