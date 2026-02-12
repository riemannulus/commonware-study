# Coding Primitive 코드 분석

이 문서는 coding primitive의 핵심 구성 요소를 상세히 분석합니다.

## Scheme Trait

### 정의

```rust
pub trait Scheme {
    /// 데이터를 k개 데이터 샤드와 m개 패리티 샤드로 인코딩합니다.
    ///
    /// # Arguments
    /// * `data` - 인코딩할 원본 데이터
    ///
    /// # Returns
    /// * `Ok(Vec<Shard>)` - k + m개의 샤드 (처음 k개는 데이터, 나머지 m개는 패리티)
    /// * `Err` - 인코딩 실패 (데이터 크기 불일치 등)
    fn encode(&self, data: &[u8]) -> Result<Vec<Shard>>;

    /// 최소 k개의 샤드로부터 원본 데이터를 복구합니다.
    ///
    /// # Arguments
    /// * `shards` - 사용 가능한 샤드들 (최소 k개 필요)
    ///
    /// # Returns
    /// * `Ok(Vec<u8>)` - 복구된 원본 데이터
    /// * `Err` - 복구 실패 (샤드 부족, 손상된 샤드 등)
    fn decode(&self, shards: &[Shard]) -> Result<Vec<u8>>;

    /// 인코더 설정 정보를 반환합니다.
    fn config(&self) -> Config;
}
```

### Trait 설계 철학

1. **단순성**: 최소한의 메서드로 모든 기능 제공
2. **유연성**: 다양한 erasure coding 알고리즘 구현 가능
3. **안전성**: Result 타입으로 에러 처리 강제

### Config 구조체

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Config {
    /// 데이터 샤드 개수 (k)
    pub data_shards: usize,

    /// 패리티 샤드 개수 (m)
    pub parity_shards: usize,

    /// 각 샤드의 크기 (바이트)
    pub shard_size: usize,
}

impl Config {
    /// 전체 샤드 개수 (n = k + m)
    pub fn total_shards(&self) -> usize {
        self.data_shards + self.parity_shards
    }

    /// 중복률 (redundancy ratio)
    pub fn redundancy_ratio(&self) -> f64 {
        self.parity_shards as f64 / self.data_shards as f64
    }

    /// 최대 허용 손실률
    pub fn max_loss_rate(&self) -> f64 {
        self.parity_shards as f64 / self.total_shards() as f64
    }
}
```

### Shard 구조체

```rust
#[derive(Debug, Clone)]
pub struct Shard {
    /// 샤드 인덱스 (0부터 n-1까지)
    pub index: usize,

    /// 샤드 타입 (Data 또는 Parity)
    pub shard_type: ShardType,

    /// 샤드 데이터
    pub data: Vec<u8>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ShardType {
    Data,    // 원본 데이터 샤드 (인덱스 0..k)
    Parity,  // 패리티 샤드 (인덱스 k..n)
}

impl Shard {
    /// 데이터 샤드 생성
    pub fn new_data(index: usize, data: Vec<u8>) -> Self {
        Shard {
            index,
            shard_type: ShardType::Data,
            data,
        }
    }

    /// 패리티 샤드 생성
    pub fn new_parity(index: usize, data: Vec<u8>) -> Self {
        Shard {
            index,
            shard_type: ShardType::Parity,
            data,
        }
    }

    /// 샤드가 데이터 샤드인지 확인
    pub fn is_data(&self) -> bool {
        matches!(self.shard_type, ShardType::Data)
    }
}
```

## ValidatingScheme Trait

### 정의

```rust
pub trait ValidatingScheme: Scheme {
    /// 데이터를 인코딩하고 각 샤드에 대한 Merkle proof를 생성합니다.
    ///
    /// # Returns
    /// * `EncodedWithProofs` - 샤드, Merkle root, 각 샤드의 proof
    fn encode_with_proofs(&self, data: &[u8]) -> Result<EncodedWithProofs>;

    /// 개별 샤드가 Merkle root에 속하는지 검증합니다.
    ///
    /// # Arguments
    /// * `shard` - 검증할 샤드
    /// * `proof` - 샤드에 대한 Merkle proof
    /// * `root` - 예상되는 Merkle root
    ///
    /// # Returns
    /// * `true` - 샤드가 유효함
    /// * `false` - 샤드가 손상되었거나 root와 일치하지 않음
    fn verify_shard(&self, shard: &Shard, proof: &Proof, root: &Hash) -> bool;

    /// 샤드를 복구하고 Merkle proof로 검증합니다.
    ///
    /// # Arguments
    /// * `shards` - 사용 가능한 샤드들
    /// * `proofs` - 각 샤드에 대한 Merkle proof
    ///
    /// # Returns
    /// * `Ok(Vec<u8>)` - 복구 및 검증된 원본 데이터
    /// * `Err` - 복구 실패 또는 검증 실패
    fn decode_and_verify(&self, shards: &[Shard], proofs: &[Proof]) -> Result<Vec<u8>>;

    /// Merkle tree의 루트를 계산합니다 (샤드 리스트로부터)
    fn compute_merkle_root(&self, shards: &[Shard]) -> Hash;
}
```

### EncodedWithProofs 구조체

```rust
#[derive(Debug, Clone)]
pub struct EncodedWithProofs {
    /// 인코딩된 샤드들
    pub shards: Vec<Shard>,

    /// Merkle tree의 루트 해시
    pub merkle_root: Hash,

    /// 각 샤드에 대한 Merkle proof
    pub proofs: Vec<Proof>,
}

impl EncodedWithProofs {
    /// 특정 인덱스의 샤드와 proof 가져오기
    pub fn get(&self, index: usize) -> Option<(&Shard, &Proof)> {
        if index < self.shards.len() {
            Some((&self.shards[index], &self.proofs[index]))
        } else {
            None
        }
    }

    /// 데이터 샤드만 필터링
    pub fn data_shards(&self) -> Vec<&Shard> {
        self.shards.iter().filter(|s| s.is_data()).collect()
    }

    /// 패리티 샤드만 필터링
    pub fn parity_shards(&self) -> Vec<&Shard> {
        self.shards.iter().filter(|s| !s.is_data()).collect()
    }
}
```

### Merkle Proof 구조체

```rust
#[derive(Debug, Clone)]
pub struct Proof {
    /// 리프에서 루트까지의 경로에 있는 형제 해시들
    pub siblings: Vec<Hash>,

    /// 각 레벨에서의 방향 (false = 왼쪽, true = 오른쪽)
    pub directions: Vec<bool>,
}

impl Proof {
    /// Merkle proof 검증
    pub fn verify(&self, leaf: &Hash, root: &Hash) -> bool {
        let mut current = *leaf;

        for (sibling, &direction) in self.siblings.iter().zip(&self.directions) {
            current = if direction {
                // 현재 노드가 오른쪽
                hash_pair(sibling, &current)
            } else {
                // 현재 노드가 왼쪽
                hash_pair(&current, sibling)
            };
        }

        current == *root
    }

    /// Proof의 깊이 (트리 높이)
    pub fn depth(&self) -> usize {
        self.siblings.len()
    }
}

/// 두 해시를 결합하여 부모 해시 생성
fn hash_pair(left: &Hash, right: &Hash) -> Hash {
    use commonware_cryptography::Hasher;
    let mut hasher = Hasher::new();
    hasher.update(left);
    hasher.update(right);
    hasher.finalize()
}
```

## ReedSolomon 구현

### 구조체 정의

```rust
pub struct ReedSolomon {
    /// 설정
    config: Config,

    /// 인코딩 행렬 (캐시됨)
    encoding_matrix: Matrix,

    /// SIMD 백엔드
    simd: SimdBackend,
}

impl ReedSolomon {
    /// 새 Reed-Solomon 인코더 생성
    ///
    /// # Arguments
    /// * `data_shards` - 데이터 샤드 개수 (k)
    /// * `parity_shards` - 패리티 샤드 개수 (m)
    ///
    /// # Constraints
    /// * k >= 1
    /// * m >= 1
    /// * k + m <= 256 (GF(2^8) 제약)
    pub fn new(data_shards: usize, parity_shards: usize) -> Result<Self> {
        if data_shards == 0 || parity_shards == 0 {
            return Err(Error::InvalidConfig("k and m must be >= 1"));
        }

        if data_shards + parity_shards > 256 {
            return Err(Error::InvalidConfig("k + m must be <= 256"));
        }

        let config = Config {
            data_shards,
            parity_shards,
            shard_size: 0, // 동적으로 결정
        };

        let encoding_matrix = Self::build_encoding_matrix(data_shards, parity_shards)?;
        let simd = SimdBackend::detect();

        Ok(ReedSolomon {
            config,
            encoding_matrix,
            simd,
        })
    }

    /// 인코딩 행렬 구축 (Vandermonde 행렬 기반)
    fn build_encoding_matrix(k: usize, m: usize) -> Result<Matrix> {
        use commonware_math::galois::GF256;

        // 단위 행렬 (k x k) - 데이터 샤드를 그대로 유지
        let mut matrix = Matrix::identity(k);

        // Vandermonde 행렬 (m x k) - 패리티 샤드 생성
        for i in 0..m {
            let mut row = Vec::with_capacity(k);
            for j in 0..k {
                // matrix[k+i][j] = (i+1)^j in GF(2^8)
                let val = GF256::pow(GF256::from(i as u8 + 1), j);
                row.push(val);
            }
            matrix.add_row(row);
        }

        Ok(matrix)
    }
}
```

### Scheme 구현

```rust
impl Scheme for ReedSolomon {
    fn encode(&self, data: &[u8]) -> Result<Vec<Shard>> {
        let k = self.config.data_shards;
        let m = self.config.parity_shards;
        let n = k + m;

        // 데이터를 k개 샤드로 분할
        let shard_size = (data.len() + k - 1) / k; // 올림
        let mut shards = Vec::with_capacity(n);

        // 데이터 샤드 생성
        for i in 0..k {
            let start = i * shard_size;
            let end = std::cmp::min(start + shard_size, data.len());
            let mut shard_data = data[start..end].to_vec();

            // 마지막 샤드 패딩
            if shard_data.len() < shard_size {
                shard_data.resize(shard_size, 0);
            }

            shards.push(Shard::new_data(i, shard_data));
        }

        // 패리티 샤드 생성 (SIMD 가속)
        let data_matrix = self.shards_to_matrix(&shards);
        let parity_matrix = self.simd.matrix_multiply(
            &self.encoding_matrix.parity_rows(),
            &data_matrix
        )?;

        // 패리티 샤드 추가
        for i in 0..m {
            let parity_data = parity_matrix.get_row(i).to_vec();
            shards.push(Shard::new_parity(k + i, parity_data));
        }

        Ok(shards)
    }

    fn decode(&self, shards: &[Shard]) -> Result<Vec<u8>> {
        let k = self.config.data_shards;

        if shards.len() < k {
            return Err(Error::InsufficientShards {
                required: k,
                available: shards.len(),
            });
        }

        // 사용 가능한 샤드 중 k개 선택
        let mut selected_shards: Vec<_> = shards.iter().take(k).collect();
        selected_shards.sort_by_key(|s| s.index);

        // 모두 데이터 샤드라면 직접 결합
        if selected_shards.iter().all(|s| s.is_data()) {
            return Ok(self.combine_data_shards(&selected_shards));
        }

        // 일부 데이터 샤드가 손실된 경우 - 디코딩 행렬 계산
        let decode_matrix = self.build_decode_matrix(&selected_shards)?;
        let shard_matrix = self.shards_to_matrix(&selected_shards);

        // 디코딩 (SIMD 가속)
        let decoded_matrix = self.simd.matrix_multiply(&decode_matrix, &shard_matrix)?;

        // 복구된 데이터 샤드 결합
        let mut recovered = Vec::new();
        for i in 0..k {
            recovered.extend_from_slice(decoded_matrix.get_row(i));
        }

        Ok(recovered)
    }

    fn config(&self) -> Config {
        self.config
    }
}
```

### SIMD 가속 구현

```rust
/// SIMD 백엔드 (런타임 감지)
pub enum SimdBackend {
    AVX512,
    AVX2,
    NEON,
    Scalar,  // 폴백
}

impl SimdBackend {
    /// 현재 CPU에서 사용 가능한 최고 성능 백엔드 선택
    pub fn detect() -> Self {
        #[cfg(target_arch = "x86_64")]
        {
            if is_x86_feature_detected!("avx512f") {
                return SimdBackend::AVX512;
            }
            if is_x86_feature_detected!("avx2") {
                return SimdBackend::AVX2;
            }
        }

        #[cfg(target_arch = "aarch64")]
        {
            if std::arch::is_aarch64_feature_detected!("neon") {
                return SimdBackend::NEON;
            }
        }

        SimdBackend::Scalar
    }

    /// 갈루아 필드 행렬 곱셈 (SIMD 최적화)
    pub fn matrix_multiply(&self, a: &Matrix, b: &Matrix) -> Result<Matrix> {
        match self {
            SimdBackend::AVX512 => self.multiply_avx512(a, b),
            SimdBackend::AVX2 => self.multiply_avx2(a, b),
            SimdBackend::NEON => self.multiply_neon(a, b),
            SimdBackend::Scalar => self.multiply_scalar(a, b),
        }
    }

    /// AVX2 구현 (256-bit 레지스터)
    #[cfg(target_arch = "x86_64")]
    fn multiply_avx2(&self, a: &Matrix, b: &Matrix) -> Result<Matrix> {
        use std::arch::x86_64::*;

        unsafe {
            let rows = a.rows();
            let cols = b.cols();
            let inner = a.cols();

            let mut result = Matrix::zeros(rows, cols);

            // 32바이트씩 처리 (256-bit)
            for i in 0..rows {
                for j in (0..cols).step_by(32) {
                    let mut acc = _mm256_setzero_si256();

                    for k in 0..inner {
                        let a_val = _mm256_set1_epi8(a.get(i, k) as i8);
                        let b_vec = _mm256_loadu_si256(b.row_ptr(k, j) as *const __m256i);

                        // 갈루아 필드 곱셈 및 누적
                        let prod = gf256_mul_avx2(a_val, b_vec);
                        acc = gf256_add_avx2(acc, prod);
                    }

                    _mm256_storeu_si256(result.row_ptr_mut(i, j) as *mut __m256i, acc);
                }
            }

            Ok(result)
        }
    }
}

/// GF(2^8) 갈루아 필드 곱셈 (AVX2)
#[cfg(target_arch = "x86_64")]
#[inline]
unsafe fn gf256_mul_avx2(a: __m256i, b: __m256i) -> __m256i {
    use std::arch::x86_64::*;

    // 로그 테이블 기반 곱셈 (빠른 구현)
    let log_a = _mm256_shuffle_epi8(LOG_TABLE, a);
    let log_b = _mm256_shuffle_epi8(LOG_TABLE, b);
    let log_sum = _mm256_add_epi8(log_a, log_b);

    // 안티로그 테이블 조회
    _mm256_shuffle_epi8(EXP_TABLE, log_sum)
}
```

## ReedSolomonValidating 구현

### 구조체 정의

```rust
pub struct ReedSolomonValidating {
    /// 기본 Reed-Solomon 인코더
    inner: ReedSolomon,

    /// Merkle tree 깊이 캐시
    tree_depth: usize,
}

impl ReedSolomonValidating {
    pub fn new(data_shards: usize, parity_shards: usize) -> Result<Self> {
        let inner = ReedSolomon::new(data_shards, parity_shards)?;
        let n = data_shards + parity_shards;
        let tree_depth = (n as f64).log2().ceil() as usize;

        Ok(ReedSolomonValidating {
            inner,
            tree_depth,
        })
    }
}
```

### ValidatingScheme 구현

```rust
impl ValidatingScheme for ReedSolomonValidating {
    fn encode_with_proofs(&self, data: &[u8]) -> Result<EncodedWithProofs> {
        // 1. 기본 인코딩
        let shards = self.inner.encode(data)?;

        // 2. 각 샤드의 해시 계산
        let leaf_hashes: Vec<Hash> = shards
            .iter()
            .map(|shard| hash_shard(shard))
            .collect();

        // 3. Merkle tree 구축
        let merkle_tree = MerkleTree::from_leaves(&leaf_hashes);
        let merkle_root = merkle_tree.root();

        // 4. 각 샤드에 대한 proof 생성
        let proofs: Vec<Proof> = (0..shards.len())
            .map(|i| merkle_tree.generate_proof(i))
            .collect();

        Ok(EncodedWithProofs {
            shards,
            merkle_root,
            proofs,
        })
    }

    fn verify_shard(&self, shard: &Shard, proof: &Proof, root: &Hash) -> bool {
        let leaf_hash = hash_shard(shard);
        proof.verify(&leaf_hash, root)
    }

    fn decode_and_verify(&self, shards: &[Shard], proofs: &[Proof]) -> Result<Vec<u8>> {
        if shards.len() != proofs.len() {
            return Err(Error::MismatchedProofs);
        }

        // 1. 먼저 Merkle root 계산 (첫 번째 샤드의 proof 사용)
        let expected_root = self.reconstruct_root_from_proof(&shards[0], &proofs[0])?;

        // 2. 모든 샤드 검증
        for (shard, proof) in shards.iter().zip(proofs) {
            if !self.verify_shard(shard, proof, &expected_root) {
                return Err(Error::InvalidShard {
                    index: shard.index,
                });
            }
        }

        // 3. 검증 통과 후 디코딩
        self.inner.decode(shards)
    }

    fn compute_merkle_root(&self, shards: &[Shard]) -> Hash {
        let leaf_hashes: Vec<Hash> = shards
            .iter()
            .map(|shard| hash_shard(shard))
            .collect();

        let merkle_tree = MerkleTree::from_leaves(&leaf_hashes);
        merkle_tree.root()
    }
}

/// 샤드의 해시 계산
fn hash_shard(shard: &Shard) -> Hash {
    use commonware_cryptography::Hasher;

    let mut hasher = Hasher::new();
    hasher.update(&shard.index.to_le_bytes());
    hasher.update(&[shard.shard_type as u8]);
    hasher.update(&shard.data);
    hasher.finalize()
}
```

### MerkleTree 구현

```rust
struct MerkleTree {
    /// 트리의 모든 노드 (레벨별 저장)
    nodes: Vec<Vec<Hash>>,
}

impl MerkleTree {
    /// 리프 해시로부터 Merkle tree 구축
    fn from_leaves(leaves: &[Hash]) -> Self {
        let mut nodes = vec![leaves.to_vec()];

        // 상향식으로 트리 구축
        while nodes.last().unwrap().len() > 1 {
            let current_level = nodes.last().unwrap();
            let mut next_level = Vec::new();

            for chunk in current_level.chunks(2) {
                let parent = if chunk.len() == 2 {
                    hash_pair(&chunk[0], &chunk[1])
                } else {
                    // 홀수 개인 경우 마지막 노드 복제
                    hash_pair(&chunk[0], &chunk[0])
                };
                next_level.push(parent);
            }

            nodes.push(next_level);
        }

        MerkleTree { nodes }
    }

    /// 루트 해시 반환
    fn root(&self) -> Hash {
        self.nodes.last().unwrap()[0]
    }

    /// 특정 리프에 대한 Merkle proof 생성
    fn generate_proof(&self, leaf_index: usize) -> Proof {
        let mut siblings = Vec::new();
        let mut directions = Vec::new();
        let mut current_index = leaf_index;

        // 각 레벨에서 형제 노드 수집
        for level in 0..self.nodes.len() - 1 {
            let is_right = current_index % 2 == 1;
            let sibling_index = if is_right {
                current_index - 1
            } else {
                current_index + 1
            };

            let sibling = if sibling_index < self.nodes[level].len() {
                self.nodes[level][sibling_index]
            } else {
                // 형제가 없으면 자신 복제
                self.nodes[level][current_index]
            };

            siblings.push(sibling);
            directions.push(is_right);
            current_index /= 2;
        }

        Proof {
            siblings,
            directions,
        }
    }
}
```

## 성능 최적화 기법

### 1. 메모리 풀링

```rust
pub struct ShardPool {
    pool: Vec<Vec<u8>>,
    shard_size: usize,
}

impl ShardPool {
    pub fn new(capacity: usize, shard_size: usize) -> Self {
        let pool = (0..capacity)
            .map(|_| vec![0u8; shard_size])
            .collect();

        ShardPool { pool, shard_size }
    }

    pub fn acquire(&mut self) -> Option<Vec<u8>> {
        self.pool.pop()
    }

    pub fn release(&mut self, mut buffer: Vec<u8>) {
        buffer.clear();
        buffer.resize(self.shard_size, 0);
        self.pool.push(buffer);
    }
}
```

### 2. 배치 인코딩

```rust
impl ReedSolomon {
    /// 여러 블록을 한 번에 인코딩 (캐시 효율성 향상)
    pub fn encode_batch(&self, blocks: &[&[u8]]) -> Result<Vec<Vec<Shard>>> {
        use commonware_parallel::{Strategy, Rayon};

        let strategy = Rayon::new();

        strategy.parallelize(
            blocks.to_vec(),
            |block| self.encode(block)
        ).into_iter().collect()
    }
}
```

### 3. 인라인 최적화

```rust
/// 갈루아 필드 덧셈 (XOR)
#[inline(always)]
fn gf_add(a: u8, b: u8) -> u8 {
    a ^ b
}

/// 갈루아 필드 곱셈 (테이블 조회)
#[inline(always)]
fn gf_mul(a: u8, b: u8) -> u8 {
    if a == 0 || b == 0 {
        0
    } else {
        EXP_TABLE[(LOG_TABLE[a as usize] + LOG_TABLE[b as usize]) as usize]
    }
}
```

## 에러 처리

```rust
#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("Invalid configuration: {0}")]
    InvalidConfig(&'static str),

    #[error("Insufficient shards: required {required}, available {available}")]
    InsufficientShards { required: usize, available: usize },

    #[error("Invalid shard at index {index}")]
    InvalidShard { index: usize },

    #[error("Mismatched proof count")]
    MismatchedProofs,

    #[error("Matrix operation failed: {0}")]
    MatrixError(String),

    #[error("SIMD operation failed: {0}")]
    SimdError(String),
}

pub type Result<T> = std::result::Result<T, Error>;
```

## 다음 단계

- [theory.md](./theory.md) - Reed-Solomon 수학 및 갈루아 필드 이론
- [practical-guide.md](./practical-guide.md) - 실전 통합 및 튜닝 가이드
- [README.md](./README.md) - 개요로 돌아가기
