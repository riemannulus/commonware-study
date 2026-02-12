# Storage Primitive 실전 가이드 (Practical Guide)

이 문서는 Commonware storage primitive의 실제 사용 방법과 모범 사례를 다룹니다.

## 1. 올바른 저장소 추상화 선택

### 1.1 의사결정 플로우차트

```
데이터 특성 분석
    ↓
┌─────────────────────┐
│ 수정이 필요한가?    │
└─────────────────────┘
         │
    ┌────┴────┐
   Yes       No (Append-only)
    │          │
    │     ┌────────────────────┐
    │     │ Proof가 필요한가?  │
    │     └────────────────────┘
    │          │
    │     ┌────┴────┐
    │    Yes       No
    │     │          │
    │   MMR or      Contiguous
    │   Authenticated  Journal
    │   Journal
    │
┌──────────────────────┐
│ 삭제가 필요한가?     │
└──────────────────────┘
         │
    ┌────┴────┐
   Yes       No
    │          │
 Prunable   Immutable
 Archive    Archive
    │
    │
┌──────────────────────┐
│ 쿼리 패턴?           │
└──────────────────────┘
         │
    ┌────┴────┐
   Key-Value  Range
    │          │
   QMDB      QMDB
            (AVL Tree)
```

### 1.2 사용 사례별 권장사항

#### 블록 체인 저장

```rust
use commonware_storage::{AuthenticatedJournal, MMR};

struct BlockchainStorage {
    // 블록 헤더 (lightweight, proof 필요)
    headers: AuthenticatedJournal<BlockHeader>,

    // 블록 헤더 commitment
    mmr: MMR<Sha256>,

    // 전체 블록 (heavy, immutable)
    blocks: ImmutableArchive<Block>,

    // 애플리케이션 상태
    state: QMDB<AccountId, AccountState>,
}

impl BlockchainStorage {
    pub fn store_block(&mut self, block: Block) -> Result<()> {
        // 1. 헤더를 journal에 저장
        let header_pos = self.headers.append(&block.header)?;

        // 2. MMR에 추가 (light client proof용)
        let header_hash = hash(&block.header);
        self.mmr.append(header_hash)?;

        // 3. 전체 블록을 archive에 저장
        let block_hash = self.blocks.store(&block)?;

        // 4. 상태 업데이트 (트랜잭션 실행)
        for tx in &block.transactions {
            self.apply_transaction(tx)?;
        }

        Ok(())
    }

    pub fn get_block_with_proof(
        &self,
        height: u64,
    ) -> Result<(Block, MerkleProof)> {
        // MMR proof 생성
        let proof = self.mmr.prove(height)?;

        // 헤더에서 블록 해시 얻기
        let header = self.headers.read(height)?;
        let block_hash = header.block_hash;

        // Archive에서 블록 조회
        let block = self.blocks.retrieve(&block_hash)?;

        Ok((block, proof))
    }
}
```

#### 트랜잭션 메모리풀

```rust
use commonware_storage::ContiguousJournal;

struct Mempool {
    // 빠른 append가 중요 (proof 불필요)
    pending: ContiguousJournal<Transaction>,

    // 빠른 조회를 위한 인덱스
    by_hash: HashMap<TxHash, u64>,  // hash -> position
    by_sender: HashMap<Address, Vec<u64>>,  // sender -> positions
}

impl Mempool {
    pub fn add_transaction(&mut self, tx: Transaction) -> Result<()> {
        let hash = tx.hash();

        // 중복 체크
        if self.by_hash.contains_key(&hash) {
            return Err(Error::DuplicateTransaction);
        }

        // Journal에 추가
        let pos = self.pending.append(&tx)?;

        // 인덱스 업데이트
        self.by_hash.insert(hash, pos);
        self.by_sender.entry(tx.sender).or_default().push(pos);

        Ok(())
    }

    pub fn get_transactions(&self, count: usize) -> Result<Vec<Transaction>> {
        // Priority queue로 정렬 후 반환
        // (실제로는 더 복잡한 로직 필요)
        (0..count.min(self.by_hash.len()))
            .map(|i| self.pending.read(i as u64))
            .collect()
    }
}
```

#### 로그 및 이벤트

```rust
use commonware_storage::SegmentedJournal;

struct EventLog {
    // Pruning이 필요한 대용량 로그
    events: SegmentedJournal<Event>,
}

impl EventLog {
    pub fn new(dir: impl AsRef<Path>) -> Result<Self> {
        Ok(Self {
            events: SegmentedJournal::new(
                dir,
                1_000_000_000,  // 1GB per segment
            )?,
        })
    }

    pub fn log_event(&mut self, event: Event) -> Result<()> {
        self.events.append(&event)?;
        Ok(())
    }

    pub fn prune_old_events(&mut self, before: Timestamp) -> Result<()> {
        // 타임스탬프 이전의 세그먼트 삭제
        let position = self.find_position_by_timestamp(before)?;
        let pruned = self.events.prune(position)?;

        println!("Pruned {} segments", pruned);
        Ok(())
    }
}
```

## 2. Persistable 구현

### 2.1 기본 타입

```rust
use commonware_codec::{Encoder, Decoder};
use commonware_storage::Persistable;

#[derive(Debug, Clone)]
pub struct Transaction {
    pub from: Address,
    pub to: Address,
    pub value: u64,
    pub nonce: u64,
    pub signature: Signature,
}

impl Persistable for Transaction {
    fn encode(&self) -> Vec<u8> {
        let mut encoder = Encoder::new();

        // 고정 크기 필드
        encoder.write_bytes(&self.from.0);
        encoder.write_bytes(&self.to.0);
        encoder.write_u64(self.value);
        encoder.write_u64(self.nonce);

        // 가변 크기 필드
        let sig_bytes = self.signature.to_bytes();
        encoder.write_u32(sig_bytes.len() as u32);
        encoder.write_bytes(&sig_bytes);

        encoder.finish()
    }

    fn decode(bytes: &[u8]) -> Result<Self, CodecError> {
        let mut decoder = Decoder::new(bytes);

        let from = Address(decoder.read_bytes_fixed::<20>()?);
        let to = Address(decoder.read_bytes_fixed::<20>()?);
        let value = decoder.read_u64()?;
        let nonce = decoder.read_u64()?;

        let sig_len = decoder.read_u32()? as usize;
        let sig_bytes = decoder.read_bytes_len(sig_len)?;
        let signature = Signature::from_bytes(&sig_bytes)?;

        Ok(Transaction {
            from,
            to,
            value,
            nonce,
            signature,
        })
    }

    fn encoded_size(&self) -> usize {
        20 + 20 + 8 + 8 + 4 + self.signature.len()
    }
}
```

### 2.2 중첩 구조

```rust
#[derive(Debug, Clone)]
pub struct Block {
    pub header: BlockHeader,
    pub transactions: Vec<Transaction>,
}

impl Persistable for Block {
    fn encode(&self) -> Vec<u8> {
        let mut encoder = Encoder::new();

        // 헤더 인코딩
        let header_bytes = self.header.encode();
        encoder.write_u32(header_bytes.len() as u32);
        encoder.write_bytes(&header_bytes);

        // 트랜잭션 개수
        encoder.write_u32(self.transactions.len() as u32);

        // 각 트랜잭션 인코딩
        for tx in &self.transactions {
            let tx_bytes = tx.encode();
            encoder.write_u32(tx_bytes.len() as u32);
            encoder.write_bytes(&tx_bytes);
        }

        encoder.finish()
    }

    fn decode(bytes: &[u8]) -> Result<Self, CodecError> {
        let mut decoder = Decoder::new(bytes);

        // 헤더 디코딩
        let header_len = decoder.read_u32()? as usize;
        let header_bytes = decoder.read_bytes_len(header_len)?;
        let header = BlockHeader::decode(&header_bytes)?;

        // 트랜잭션 디코딩
        let tx_count = decoder.read_u32()? as usize;
        let mut transactions = Vec::with_capacity(tx_count);

        for _ in 0..tx_count {
            let tx_len = decoder.read_u32()? as usize;
            let tx_bytes = decoder.read_bytes_len(tx_len)?;
            transactions.push(Transaction::decode(&tx_bytes)?);
        }

        Ok(Block {
            header,
            transactions,
        })
    }
}
```

### 2.3 최적화 기법

#### Zero-Copy Deserialization

```rust
use bytes::Bytes;

#[derive(Clone)]
pub struct ZeroCopyBlock {
    // 원본 바이트 참조
    data: Bytes,

    // 오프셋 인덱스
    header_offset: usize,
    header_len: usize,
    tx_offsets: Vec<(usize, usize)>,
}

impl ZeroCopyBlock {
    pub fn parse(data: Bytes) -> Result<Self> {
        let mut decoder = Decoder::new(&data);

        let header_len = decoder.read_u32()? as usize;
        let header_offset = decoder.position();
        decoder.skip(header_len)?;

        let tx_count = decoder.read_u32()? as usize;
        let mut tx_offsets = Vec::with_capacity(tx_count);

        for _ in 0..tx_count {
            let tx_len = decoder.read_u32()? as usize;
            let tx_offset = decoder.position();
            decoder.skip(tx_len)?;
            tx_offsets.push((tx_offset, tx_len));
        }

        Ok(Self {
            data,
            header_offset,
            header_len,
            tx_offsets,
        })
    }

    pub fn header(&self) -> &[u8] {
        &self.data[self.header_offset..self.header_offset + self.header_len]
    }

    pub fn transaction(&self, index: usize) -> &[u8] {
        let (offset, len) = self.tx_offsets[index];
        &self.data[offset..offset + len]
    }
}
```

## 3. Journal 사용 패턴

### 3.1 Authenticated Journal로 Light Client 지원

```rust
pub struct LightClient {
    headers: AuthenticatedJournal<BlockHeader>,
    trusted_height: u64,
    trusted_root: Hash,
}

impl LightClient {
    pub fn sync_to(&mut self, target_height: u64) -> Result<()> {
        // 1. 원격 노드에서 헤더 요청
        let headers = self.fetch_headers(
            self.trusted_height + 1,
            target_height,
        )?;

        // 2. Proof 요청
        let proof = self.fetch_proof(
            self.trusted_height + 1,
            target_height,
        )?;

        // 3. 검증
        for (i, header) in headers.iter().enumerate() {
            let height = self.trusted_height + 1 + i as u64;

            if !self.headers.verify(&proof, header, height) {
                return Err(Error::InvalidProof);
            }

            // 로컬에 저장
            self.headers.append(header)?;
        }

        // 4. Trusted state 업데이트
        self.trusted_height = target_height;
        self.trusted_root = self.headers.root();

        Ok(())
    }
}
```

### 3.2 Segmented Journal로 효율적 Pruning

```rust
pub struct PruningPolicy {
    // 최소 보관 기간
    min_retention: Duration,

    // 최대 디스크 사용량
    max_disk_usage: usize,
}

impl PruningPolicy {
    pub fn apply<T: Persistable>(
        &self,
        journal: &mut SegmentedJournal<T>,
    ) -> Result<()> {
        let now = SystemTime::now();

        // 1. 시간 기반 pruning
        let cutoff_time = now - self.min_retention;
        let cutoff_position = journal.find_position_by_time(cutoff_time)?;

        // 2. 공간 기반 pruning
        let current_size = journal.total_size()?;
        if current_size > self.max_disk_usage {
            let target_position = journal.calculate_prune_target(
                current_size - self.max_disk_usage,
            )?;

            // 더 작은 쪽 선택 (더 많이 prune)
            let prune_position = cutoff_position.min(target_position);

            journal.prune(prune_position)?;
        }

        Ok(())
    }
}

// 백그라운드 pruning
pub async fn pruning_loop(
    journal: Arc<Mutex<SegmentedJournal<Event>>>,
    policy: PruningPolicy,
) {
    let mut interval = tokio::time::interval(Duration::from_secs(3600));

    loop {
        interval.tick().await;

        let mut journal = journal.lock().await;
        if let Err(e) = policy.apply(&mut journal) {
            eprintln!("Pruning failed: {}", e);
        }
    }
}
```

## 4. MMR 활용

### 4.1 블록 헤더 Commitment

```rust
pub struct BlockCommitment {
    mmr: MMR<Sha256>,
}

impl BlockCommitment {
    pub fn add_block(&mut self, header: &BlockHeader) -> Result<()> {
        let header_hash = Sha256::hash(&header.encode());
        self.mmr.append(header_hash)?;
        Ok(())
    }

    pub fn generate_inclusion_proof(
        &self,
        block_height: u64,
    ) -> Result<MerkleProof> {
        self.mmr.prove(block_height)
    }

    pub fn verify_block_inclusion(
        &self,
        header: &BlockHeader,
        height: u64,
        proof: &MerkleProof,
    ) -> bool {
        let header_hash = Sha256::hash(&header.encode());
        let root = self.mmr.root();
        self.mmr.verify_proof(proof, header_hash, height, root)
    }
}
```

### 4.2 배치 Proof 생성

```rust
impl BlockCommitment {
    pub fn generate_batch_proof(
        &self,
        heights: &[u64],
    ) -> Result<BatchProof> {
        let mut individual_proofs = Vec::new();

        for &height in heights {
            let proof = self.mmr.prove(height)?;
            individual_proofs.push(proof);
        }

        // Proof 최적화: 공통 노드 제거
        let optimized = self.optimize_proofs(individual_proofs)?;

        Ok(BatchProof {
            heights: heights.to_vec(),
            proof: optimized,
        })
    }

    fn optimize_proofs(
        &self,
        proofs: Vec<MerkleProof>,
    ) -> Result<OptimizedProof> {
        // 모든 proof에서 필요한 노드 수집
        let mut needed_nodes = HashSet::new();

        for proof in &proofs {
            for node in &proof.nodes {
                needed_nodes.insert(node.hash);
            }
        }

        // 중복 제거된 노드 목록
        let unique_nodes: Vec<Hash> = needed_nodes.into_iter().collect();

        // 각 proof가 어떤 노드를 참조하는지 인덱스로 표현
        let mut proof_indices = Vec::new();

        for proof in &proofs {
            let indices: Vec<usize> = proof.nodes.iter()
                .map(|node| {
                    unique_nodes.iter()
                        .position(|&h| h == node.hash)
                        .unwrap()
                })
                .collect();

            proof_indices.push(indices);
        }

        Ok(OptimizedProof {
            nodes: unique_nodes,
            proof_indices,
        })
    }
}
```

## 5. QMDB 사용 패턴

### 5.1 애플리케이션 상태 관리

```rust
pub struct StateManager {
    db: QMDB<AccountId, Account>,
}

impl StateManager {
    pub fn apply_transaction(&mut self, tx: &Transaction) -> Result<()> {
        // 1. Sender 계정 조회
        let mut sender = self.db.get(&tx.from)?
            .ok_or(Error::AccountNotFound)?;

        // 2. 잔액 확인
        if sender.balance < tx.value {
            return Err(Error::InsufficientBalance);
        }

        // 3. Receiver 계정 조회 (없으면 생성)
        let mut receiver = self.db.get(&tx.to)?
            .unwrap_or_default();

        // 4. 상태 업데이트
        sender.balance -= tx.value;
        sender.nonce += 1;
        receiver.balance += tx.value;

        // 5. 데이터베이스 업데이트
        self.db.set(tx.from.clone(), sender)?;
        self.db.set(tx.to.clone(), receiver)?;

        Ok(())
    }

    pub fn get_state_proof(
        &self,
        account: &AccountId,
    ) -> Result<(Account, MerkleProof)> {
        self.db.get_with_proof(account)
    }

    pub fn get_state_root(&self) -> Hash {
        self.db.root()
    }
}
```

### 5.2 Snapshot 및 복구

```rust
impl StateManager {
    pub fn create_snapshot(&self, path: impl AsRef<Path>) -> Result<()> {
        let snapshot = Snapshot {
            root: self.db.root(),
            accounts: self.db.export_all()?,
        };

        let bytes = snapshot.encode();
        std::fs::write(path, bytes)?;

        Ok(())
    }

    pub fn restore_snapshot(
        path: impl AsRef<Path>,
    ) -> Result<Self> {
        let bytes = std::fs::read(path)?;
        let snapshot = Snapshot::decode(&bytes)?;

        let mut db = QMDB::new("state.db")?;

        for (account_id, account) in snapshot.accounts {
            db.set(account_id, account)?;
        }

        // Root 검증
        if db.root() != snapshot.root {
            return Err(Error::CorruptedSnapshot);
        }

        Ok(Self { db })
    }
}
```

### 5.3 Verified Query API

```rust
pub struct VerifiedQueryClient {
    trusted_root: Hash,
}

impl VerifiedQueryClient {
    pub fn query_account(
        &self,
        server: &str,
        account: &AccountId,
    ) -> Result<Account> {
        // 1. 서버에 쿼리 (account + proof 요청)
        let response: QueryResponse = self.request_with_proof(
            server,
            account,
        )?;

        // 2. Proof 검증
        if !QMDB::verify_proof(
            &response.proof,
            account,
            &response.account,
            &self.trusted_root,
        ) {
            return Err(Error::InvalidProof);
        }

        // 3. 검증된 데이터 반환
        Ok(response.account)
    }

    pub fn query_range(
        &self,
        server: &str,
        start: &AccountId,
        end: &AccountId,
    ) -> Result<Vec<(AccountId, Account)>> {
        let response: RangeQueryResponse = self.request_range_with_proof(
            server,
            start,
            end,
        )?;

        // Range proof 검증
        if !self.verify_range_proof(&response.range_proof, start, end) {
            return Err(Error::InvalidProof);
        }

        Ok(response.results)
    }
}
```

## 6. Archive 사용 패턴

### 6.1 Content-Addressed Storage

```rust
pub struct ContentStore {
    archive: ImmutableArchive<Block>,

    // Hash -> metadata 인덱스
    metadata: HashMap<Hash, BlockMetadata>,
}

impl ContentStore {
    pub fn store_block(&mut self, block: Block) -> Result<Hash> {
        // 1. Content-addressed 저장
        let hash = self.archive.store(&block)?;

        // 2. 메타데이터 저장
        let metadata = BlockMetadata {
            hash,
            height: block.header.height,
            timestamp: block.header.timestamp,
            size: block.encoded_size(),
        };
        self.metadata.insert(hash, metadata);

        Ok(hash)
    }

    pub fn retrieve_by_hash(&self, hash: &Hash) -> Result<Block> {
        self.archive.retrieve(hash)
    }

    pub fn retrieve_by_height(&self, height: u64) -> Result<Block> {
        // 메타데이터에서 해시 찾기
        let hash = self.metadata.iter()
            .find(|(_, meta)| meta.height == height)
            .map(|(hash, _)| hash)
            .ok_or(Error::BlockNotFound)?;

        self.archive.retrieve(hash)
    }
}
```

### 6.2 Prunable Archive로 히스토리 관리

```rust
pub struct BlockHistory {
    archive: PrunableArchive<Block>,

    // Height tracking
    finalized_height: u64,
    pruned_height: u64,
}

impl BlockHistory {
    pub fn add_finalized_block(&mut self, block: Block) -> Result<()> {
        let height = block.header.height;
        let hash = self.archive.store(&block)?;

        self.finalized_height = height;

        Ok(())
    }

    pub fn prune_before(&mut self, height: u64) -> Result<usize> {
        let mut pruned = 0;

        // Height 이전의 모든 블록 해시 찾기
        let hashes_to_prune: Vec<Hash> = self.find_blocks_before(height)?;

        for hash in hashes_to_prune {
            // Reference 해제
            self.archive.release(&hash)?;
            pruned += 1;
        }

        // 실제 pruning 실행
        self.archive.prune(0)?;  // Ref count 0인 것들 삭제

        self.pruned_height = height;

        Ok(pruned)
    }

    pub fn get_block(&self, height: u64) -> Result<Block> {
        if height < self.pruned_height {
            return Err(Error::BlockPruned);
        }

        // 해시 찾기 후 조회
        let hash = self.find_hash_by_height(height)?;
        self.archive.retrieve(&hash)
    }
}
```

## 7. 성능 최적화

### 7.1 배치 처리

```rust
pub struct BatchWriter<T: Persistable> {
    journal: AuthenticatedJournal<T>,
    buffer: Vec<T>,
    batch_size: usize,
}

impl<T: Persistable> BatchWriter<T> {
    pub fn write(&mut self, item: T) -> Result<()> {
        self.buffer.push(item);

        if self.buffer.len() >= self.batch_size {
            self.flush()?;
        }

        Ok(())
    }

    pub fn flush(&mut self) -> Result<()> {
        if self.buffer.is_empty() {
            return Ok(());
        }

        // 배치로 한 번에 처리
        for item in self.buffer.drain(..) {
            self.journal.append(&item)?;
        }

        // 한 번만 sync
        self.journal.sync()?;

        Ok(())
    }
}
```

### 7.2 캐싱

```rust
use lru::LruCache;

pub struct CachedStorage<T: Persistable> {
    journal: AuthenticatedJournal<T>,
    cache: LruCache<u64, T>,
}

impl<T: Persistable + Clone> CachedStorage<T> {
    pub fn read(&mut self, position: u64) -> Result<T> {
        // 캐시 확인
        if let Some(item) = self.cache.get(&position) {
            return Ok(item.clone());
        }

        // 디스크에서 읽기
        let item = self.journal.read(position)?;

        // 캐시에 저장
        self.cache.put(position, item.clone());

        Ok(item)
    }
}
```

### 7.3 비동기 I/O

```rust
use tokio::fs::File;
use tokio::io::{AsyncReadExt, AsyncWriteExt};

pub struct AsyncJournal<T: Persistable> {
    path: PathBuf,
    _phantom: PhantomData<T>,
}

impl<T: Persistable> AsyncJournal<T> {
    pub async fn append(&self, item: &T) -> Result<u64> {
        let bytes = item.encode();

        let mut file = File::options()
            .append(true)
            .open(&self.path)
            .await?;

        let offset = file.metadata().await?.len();

        // 비동기 쓰기
        file.write_u32(bytes.len() as u32).await?;
        file.write_all(&bytes).await?;
        file.sync_all().await?;

        Ok(offset)
    }

    pub async fn read(&self, offset: u64) -> Result<T> {
        let mut file = File::open(&self.path).await?;

        file.seek(SeekFrom::Start(offset)).await?;

        let size = file.read_u32().await? as usize;
        let mut bytes = vec![0u8; size];
        file.read_exact(&mut bytes).await?;

        T::decode(&bytes)
    }
}
```

### 7.4 병렬 검증

```rust
use rayon::prelude::*;

pub fn verify_proofs_parallel(
    proofs: &[(MerkleProof, Hash, u64)],
    root: Hash,
) -> bool {
    proofs.par_iter()
        .all(|(proof, leaf_hash, index)| {
            MMR::<Sha256>::verify_proof(proof, *leaf_hash, *index, root)
        })
}
```

## 8. 에러 처리 및 복구

### 8.1 Write-Ahead Log

```rust
pub struct WALJournal<T: Persistable> {
    journal: AuthenticatedJournal<T>,
    wal: File,
}

impl<T: Persistable> WALJournal<T> {
    pub fn append(&mut self, item: &T) -> Result<u64> {
        let bytes = item.encode();

        // 1. WAL에 먼저 기록
        let wal_entry = WALEntry {
            operation: Operation::Append,
            data: bytes.clone(),
        };
        self.wal.write_all(&wal_entry.encode())?;
        self.wal.sync_all()?;

        // 2. 실제 journal에 추가
        let position = self.journal.append(item)?;

        // 3. WAL에 완료 마킹
        let commit_entry = WALEntry {
            operation: Operation::Commit,
            data: position.to_le_bytes().to_vec(),
        };
        self.wal.write_all(&commit_entry.encode())?;
        self.wal.sync_all()?;

        Ok(position)
    }

    pub fn recover(&mut self) -> Result<()> {
        let wal_entries = self.read_wal()?;

        for entry in wal_entries {
            match entry.operation {
                Operation::Append => {
                    // 다음 entry 확인
                    if !self.is_committed(&entry)? {
                        // Uncommitted: 재실행
                        let item = T::decode(&entry.data)?;
                        self.journal.append(&item)?;
                    }
                }
                Operation::Commit => {
                    // 이미 완료됨
                }
            }
        }

        // WAL 초기화
        self.wal = File::create(&self.wal_path())?;

        Ok(())
    }
}
```

### 8.2 체크섬 검증

```rust
use crc32fast::Hasher;

impl<T: Persistable> AuthenticatedJournal<T> {
    pub fn append_with_checksum(&mut self, item: &T) -> Result<u64> {
        let bytes = item.encode();

        // 체크섬 계산
        let mut hasher = Hasher::new();
        hasher.update(&bytes);
        let checksum = hasher.finalize();

        // 체크섬과 함께 저장
        self.file.write_u32(bytes.len() as u32)?;
        self.file.write_u32(checksum)?;
        self.file.write_all(&bytes)?;

        // ... rest of append logic
    }

    pub fn read_with_checksum(&self, position: u64) -> Result<T> {
        let (offset, _) = self.index.get(&position)
            .ok_or(Error::EntryNotFound)?;

        let mut file = File::open(&self.path)?;
        file.seek(SeekFrom::Start(offset))?;

        let size = file.read_u32()? as usize;
        let expected_checksum = file.read_u32()?;

        let mut bytes = vec![0u8; size];
        file.read_exact(&mut bytes)?;

        // 체크섬 검증
        let mut hasher = Hasher::new();
        hasher.update(&bytes);
        let actual_checksum = hasher.finalize();

        if actual_checksum != expected_checksum {
            return Err(Error::CorruptedData);
        }

        T::decode(&bytes)
    }
}
```

## 9. 모니터링 및 디버깅

### 9.1 메트릭 수집

```rust
pub struct StorageMetrics {
    pub total_writes: AtomicU64,
    pub total_reads: AtomicU64,
    pub bytes_written: AtomicU64,
    pub bytes_read: AtomicU64,
    pub proof_generations: AtomicU64,
    pub proof_verifications: AtomicU64,
}

impl StorageMetrics {
    pub fn record_write(&self, bytes: usize) {
        self.total_writes.fetch_add(1, Ordering::Relaxed);
        self.bytes_written.fetch_add(bytes as u64, Ordering::Relaxed);
    }

    pub fn report(&self) -> MetricsReport {
        MetricsReport {
            writes: self.total_writes.load(Ordering::Relaxed),
            reads: self.total_reads.load(Ordering::Relaxed),
            bytes_written: self.bytes_written.load(Ordering::Relaxed),
            bytes_read: self.bytes_read.load(Ordering::Relaxed),
            proofs_generated: self.proof_generations.load(Ordering::Relaxed),
            proofs_verified: self.proof_verifications.load(Ordering::Relaxed),
        }
    }
}
```

### 9.2 디버그 도구

```rust
pub struct StorageDebugger<T: Persistable> {
    journal: AuthenticatedJournal<T>,
}

impl<T: Persistable> StorageDebugger<T> {
    pub fn verify_integrity(&self) -> Result<IntegrityReport> {
        let mut report = IntegrityReport::default();

        // 1. 모든 항목 읽기 시도
        for i in 0..self.journal.count() {
            match self.journal.read(i) {
                Ok(_) => report.readable_entries += 1,
                Err(e) => {
                    report.corrupted_entries.push((i, e));
                }
            }
        }

        // 2. MMR 일관성 확인
        let root = self.journal.root();
        for i in 0..self.journal.count() {
            if let Ok(item) = self.journal.read(i) {
                if let Ok(proof) = self.journal.prove(i) {
                    if !self.journal.verify(&proof, &item, i) {
                        report.invalid_proofs.push(i);
                    }
                }
            }
        }

        // 3. 파일 크기 vs 예상 크기
        let actual_size = std::fs::metadata(&self.journal.path())?.len();
        report.file_size = actual_size;
        report.expected_size = self.calculate_expected_size();

        Ok(report)
    }

    pub fn dump_metadata(&self) -> String {
        format!(
            "Journal Metadata:\n\
             - Path: {:?}\n\
             - Entry Count: {}\n\
             - Root Hash: {:?}\n\
             - File Size: {} bytes\n\
             - Peak Count: {}",
            self.journal.path(),
            self.journal.count(),
            self.journal.root(),
            self.journal.file_size(),
            self.journal.peak_count(),
        )
    }
}
```

## 10. 통합 예제

### 10.1 완전한 블록체인 저장소

```rust
pub struct BlockchainStorageSystem {
    // 블록 헤더 체인
    headers: AuthenticatedJournal<BlockHeader>,

    // MMR for light clients
    mmr: MMR<Sha256>,

    // 전체 블록 저장
    blocks: ImmutableArchive<Block>,

    // 애플리케이션 상태
    state: QMDB<AccountId, Account>,

    // 트랜잭션 인덱스
    tx_index: HashMap<TxHash, (u64, usize)>,  // block_height, tx_index

    // 메트릭
    metrics: Arc<StorageMetrics>,
}

impl BlockchainStorageSystem {
    pub fn finalize_block(&mut self, block: Block) -> Result<()> {
        let height = block.header.height;

        // 1. 헤더 저장 및 MMR 업데이트
        let header_hash = Sha256::hash(&block.header.encode());
        self.headers.append(&block.header)?;
        self.mmr.append(header_hash)?;

        // 2. 전체 블록 저장
        let block_hash = self.blocks.store(&block)?;

        // 3. 트랜잭션 인덱스 업데이트
        for (i, tx) in block.transactions.iter().enumerate() {
            let tx_hash = tx.hash();
            self.tx_index.insert(tx_hash, (height, i));
        }

        // 4. 상태 업데이트
        for tx in &block.transactions {
            self.apply_transaction(tx)?;
        }

        // 5. 메트릭 업데이트
        self.metrics.record_write(block.encoded_size());

        Ok(())
    }

    pub fn get_transaction(
        &self,
        tx_hash: &TxHash,
    ) -> Result<Transaction> {
        // 1. 인덱스에서 위치 찾기
        let (height, tx_index) = self.tx_index.get(tx_hash)
            .ok_or(Error::TransactionNotFound)?;

        // 2. 블록 헤더에서 블록 해시 얻기
        let header = self.headers.read(*height)?;
        let block_hash = header.block_hash;

        // 3. 블록 조회
        let block = self.blocks.retrieve(&block_hash)?;

        // 4. 트랜잭션 반환
        Ok(block.transactions[*tx_index].clone())
    }

    pub fn get_account_with_proof(
        &self,
        account_id: &AccountId,
    ) -> Result<(Account, MerkleProof)> {
        self.state.get_with_proof(account_id)
    }

    pub fn get_light_client_proof(
        &self,
        height: u64,
    ) -> Result<LightClientProof> {
        let header = self.headers.read(height)?;
        let mmr_proof = self.mmr.prove(height)?;

        Ok(LightClientProof {
            header,
            mmr_proof,
            state_root: self.state.root(),
        })
    }
}
```

## 다음 단계

- **[코드 분석](./code-analysis.md)**: 구현 상세 확인
- **[이론 배경](./theory.md)**: 이론적 기반 학습
- **[Consensus Primitive](../../05-consensus/consensus/README.md)**: 합의와 저장소 통합

---

**난이도**: ⭐⭐⭐☆☆ (중상급)
**실전 활용도**: ⭐⭐⭐⭐⭐ (매우 높음)
