# Coding Primitive 실전 가이드

이 문서는 Commonware의 coding primitive를 실제 애플리케이션에 통합하는 방법을 설명합니다.

## 기본 사용법

### 설치 및 의존성

```toml
[dependencies]
commonware-coding = "0.1"
commonware-cryptography = "0.1"  # Merkle tree 검증용
commonware-parallel = "0.1"      # 병렬 처리용 (선택)
```

### 간단한 인코딩/디코딩

```rust
use commonware_coding::{ReedSolomon, Scheme};

fn basic_example() -> Result<()> {
    // 1. Reed-Solomon 인코더 생성 (k=10, m=4)
    let rs = ReedSolomon::new(10, 4)?;

    // 2. 데이터 인코딩
    let data = vec![0u8; 1_000_000]; // 1 MB
    let shards = rs.encode(&data)?;

    println!("생성된 샤드: {} 개", shards.len()); // 14개

    // 3. 샤드 손실 시뮬레이션
    let mut available = shards.clone();
    available.remove(3);  // 4번째 샤드 손실
    available.remove(7);  // 8번째 샤드 손실
    available.remove(10); // 11번째 샤드 손실

    // 4. 데이터 복구 (11개 샤드 남음, k=10 필요)
    let recovered = rs.decode(&available)?;

    // 5. 검증
    assert_eq!(data, recovered);
    println!("복구 성공!");

    Ok(())
}
```

### Merkle Proof 검증

```rust
use commonware_coding::{ReedSolomonValidating, ValidatingScheme};

fn validating_example() -> Result<()> {
    let rs = ReedSolomonValidating::new(10, 4)?;

    // 1. 인코딩 + Merkle proof 생성
    let data = vec![0u8; 1_000_000];
    let encoded = rs.encode_with_proofs(&data)?;

    // 2. Merkle root 저장 (블록 헤더에)
    let merkle_root = encoded.merkle_root;
    println!("Merkle root: {:?}", merkle_root);

    // 3. 네트워크에서 샤드 수신 (시뮬레이션)
    for i in 0..5 {
        let (shard, proof) = encoded.get(i).unwrap();

        // 4. 샤드 검증 (전체 데이터 없이)
        let is_valid = rs.verify_shard(shard, proof, &merkle_root);
        println!("샤드 #{}: {}", i, if is_valid { "유효" } else { "무효" });
    }

    // 5. 복구 + 검증
    let shards: Vec<_> = encoded.shards.iter().take(10).cloned().collect();
    let proofs: Vec<_> = encoded.proofs.iter().take(10).cloned().collect();

    let recovered = rs.decode_and_verify(&shards, &proofs)?;
    assert_eq!(data, recovered);

    Ok(())
}
```

## 블록체인 통합

### 블록 생성자 (Block Producer)

```rust
use commonware_coding::{ReedSolomonValidating, ValidatingScheme};
use commonware_storage::{Storage, Shard as StorageShard};

pub struct BlockProducer {
    rs: ReedSolomonValidating,
    storage: Storage,
}

impl BlockProducer {
    pub fn new(k: usize, m: usize) -> Result<Self> {
        Ok(BlockProducer {
            rs: ReedSolomonValidating::new(k, m)?,
            storage: Storage::new()?,
        })
    }

    /// 블록 생성 및 erasure coding
    pub async fn produce_block(&self, transactions: Vec<Transaction>) -> Result<Block> {
        // 1. 트랜잭션 직렬화
        let block_data = self.serialize_transactions(&transactions)?;

        // 2. Erasure coding + Merkle proof 생성
        let encoded = self.rs.encode_with_proofs(&block_data)?;

        // 3. 로컬 스토리지에 샤드 저장
        for (i, shard) in encoded.shards.iter().enumerate() {
            self.storage.store_shard(i, shard)?;
        }

        // 4. 블록 헤더 생성
        let header = BlockHeader {
            height: self.get_current_height() + 1,
            timestamp: current_timestamp(),
            merkle_root: encoded.merkle_root,
            shard_count: encoded.shards.len(),
            config: self.rs.config(),
        };

        // 5. 네트워크에 샤드 분산
        self.distribute_shards(&encoded).await?;

        Ok(Block {
            header,
            transactions, // 풀 데이터 (생성자만 보유)
        })
    }

    /// P2P 네트워크에 샤드 분산
    async fn distribute_shards(&self, encoded: &EncodedWithProofs) -> Result<()> {
        // 각 피어에게 샤드 일부 전송
        let peers = self.get_connected_peers().await?;

        for (peer_id, peer) in peers.iter().enumerate() {
            // 각 피어에게 2-3개 샤드 할당
            let shard_indices = self.assign_shards(peer_id, encoded.shards.len());

            for idx in shard_indices {
                let (shard, proof) = encoded.get(idx).unwrap();

                peer.send_shard(ShardMessage {
                    block_height: self.get_current_height() + 1,
                    shard: shard.clone(),
                    proof: proof.clone(),
                    merkle_root: encoded.merkle_root,
                }).await?;
            }
        }

        Ok(())
    }

    fn assign_shards(&self, peer_id: usize, total_shards: usize) -> Vec<usize> {
        // 간단한 라운드로빈 할당
        (0..total_shards)
            .filter(|&i| i % 100 == peer_id % 100)
            .take(3) // 피어당 3개 샤드
            .collect()
    }
}
```

### 검증자 노드 (Validator Node)

```rust
pub struct Validator {
    rs: ReedSolomonValidating,
    storage: Storage,
}

impl Validator {
    /// 블록 헤더 수신 및 샤드 샘플링
    pub async fn validate_block(&self, header: &BlockHeader) -> Result<bool> {
        // 1. 샤드 샘플링 (15-20개 무작위)
        let sample_count = 15;
        let sampled_shards = self.sample_shards(header, sample_count).await?;

        // 2. 각 샤드 Merkle proof 검증
        for (shard, proof) in sampled_shards {
            if !self.rs.verify_shard(&shard, &proof, &header.merkle_root) {
                return Ok(false); // 무효한 샤드 발견
            }
        }

        // 3. 모든 샘플 통과 → 데이터 가용성 확신
        println!("블록 #{} 검증 성공 ({}개 샤드 샘플링)", header.height, sample_count);
        Ok(true)
    }

    /// 무작위 샤드 샘플링
    async fn sample_shards(
        &self,
        header: &BlockHeader,
        count: usize,
    ) -> Result<Vec<(Shard, Proof)>> {
        use rand::seq::SliceRandom;

        // 샘플링할 인덱스 무작위 선택
        let mut indices: Vec<usize> = (0..header.shard_count).collect();
        indices.shuffle(&mut rand::thread_rng());
        let sample_indices = &indices[..count];

        // P2P 네트워크에서 샤드 요청
        let mut sampled = Vec::new();
        for &idx in sample_indices {
            match self.request_shard_from_peers(header.height, idx).await {
                Ok((shard, proof)) => sampled.push((shard, proof)),
                Err(e) => {
                    eprintln!("샤드 #{} 요청 실패: {}", idx, e);
                    return Err(e);
                }
            }
        }

        Ok(sampled)
    }

    /// 피어로부터 샤드 요청
    async fn request_shard_from_peers(
        &self,
        height: u64,
        shard_index: usize,
    ) -> Result<(Shard, Proof)> {
        // 여러 피어에게 요청 (병렬)
        let peers = self.get_peers_with_shard(shard_index).await?;

        for peer in peers {
            if let Ok(response) = peer.request_shard(height, shard_index).await {
                return Ok((response.shard, response.proof));
            }
        }

        Err(Error::ShardUnavailable { index: shard_index })
    }
}
```

### 라이트 클라이언트

```rust
pub struct LightClient {
    rs: ReedSolomonValidating,
}

impl LightClient {
    /// 최소한의 데이터로 블록 검증
    pub async fn quick_validate(&self, header: &BlockHeader) -> Result<bool> {
        // 매우 적은 샘플링 (3-5개)
        let samples = self.sample_shards(header, 3).await?;

        // Merkle proof 검증만
        for (shard, proof) in samples {
            if !self.rs.verify_shard(&shard, &proof, &header.merkle_root) {
                return Ok(false);
            }
        }

        Ok(true)
    }

    /// 특정 트랜잭션 조회 (필요시 전체 블록 복구)
    pub async fn get_transaction(&self, block_height: u64, tx_index: usize) -> Result<Transaction> {
        let header = self.get_block_header(block_height).await?;

        // 1. k개 샤드 수집
        let k = header.config.data_shards;
        let shards = self.collect_shards(block_height, k).await?;

        // 2. 블록 데이터 복구
        let block_data = self.rs.decode(&shards)?;

        // 3. 트랜잭션 역직렬화
        let transactions = self.deserialize_transactions(&block_data)?;

        Ok(transactions[tx_index].clone())
    }

    async fn collect_shards(&self, height: u64, k: usize) -> Result<Vec<Shard>> {
        // 다양한 피어에서 샤드 수집
        let mut shards = Vec::new();

        for i in 0..k {
            match self.request_shard_from_peers(height, i).await {
                Ok((shard, _proof)) => shards.push(shard),
                Err(_) => continue, // 다음 샤드 시도
            }

            if shards.len() >= k {
                break;
            }
        }

        if shards.len() < k {
            return Err(Error::InsufficientShards {
                required: k,
                available: shards.len(),
            });
        }

        Ok(shards)
    }
}
```

## 성능 최적화

### 1. 병렬 인코딩

```rust
use commonware_parallel::{Strategy, Rayon};

pub struct ParallelEncoder {
    rs: ReedSolomon,
    strategy: Rayon,
}

impl ParallelEncoder {
    /// 여러 블록 동시 인코딩
    pub fn encode_batch(&self, blocks: &[Vec<u8>]) -> Result<Vec<Vec<Shard>>> {
        self.strategy.parallelize(
            blocks.to_vec(),
            |block| self.rs.encode(&block)
        ).into_iter().collect()
    }

    /// 대용량 블록 분할 인코딩
    pub fn encode_large(&self, data: &[u8]) -> Result<Vec<Shard>> {
        const CHUNK_SIZE: usize = 10 * 1024 * 1024; // 10 MB

        if data.len() <= CHUNK_SIZE {
            return self.rs.encode(data);
        }

        // 데이터를 청크로 분할
        let chunks: Vec<&[u8]> = data.chunks(CHUNK_SIZE).collect();

        // 병렬 인코딩
        let shard_chunks: Vec<Vec<Shard>> = self.strategy.parallelize(
            chunks,
            |chunk| self.rs.encode(chunk)
        ).into_iter().collect::<Result<_>>()?;

        // 샤드 병합
        Ok(self.merge_shard_chunks(shard_chunks))
    }
}
```

### 2. 메모리 풀링

```rust
use std::sync::{Arc, Mutex};

pub struct ShardPool {
    pool: Arc<Mutex<Vec<Vec<u8>>>>,
    shard_size: usize,
}

impl ShardPool {
    pub fn new(capacity: usize, shard_size: usize) -> Self {
        let pool = (0..capacity)
            .map(|_| vec![0u8; shard_size])
            .collect();

        ShardPool {
            pool: Arc::new(Mutex::new(pool)),
            shard_size,
        }
    }

    /// 샤드 버퍼 획득
    pub fn acquire(&self) -> Option<Vec<u8>> {
        self.pool.lock().unwrap().pop()
    }

    /// 샤드 버퍼 반환
    pub fn release(&self, mut buffer: Vec<u8>) {
        if buffer.capacity() >= self.shard_size {
            buffer.clear();
            buffer.resize(self.shard_size, 0);
            self.pool.lock().unwrap().push(buffer);
        }
    }
}

pub struct PooledEncoder {
    rs: ReedSolomon,
    pool: ShardPool,
}

impl PooledEncoder {
    pub fn encode(&self, data: &[u8]) -> Result<Vec<Shard>> {
        let config = self.rs.config();
        let n = config.total_shards();

        // 풀에서 버퍼 획득
        let mut buffers: Vec<_> = (0..n)
            .filter_map(|_| self.pool.acquire())
            .collect();

        // 부족하면 새로 할당
        while buffers.len() < n {
            buffers.push(vec![0u8; config.shard_size]);
        }

        // 인코딩 (버퍼 재사용)
        let shards = self.rs.encode_into_buffers(data, &mut buffers)?;

        // 사용하지 않은 버퍼 반환
        for buffer in buffers.into_iter().skip(shards.len()) {
            self.pool.release(buffer);
        }

        Ok(shards)
    }
}
```

### 3. 스트리밍 인코딩

```rust
use tokio::io::{AsyncRead, AsyncReadExt};

pub struct StreamingEncoder {
    rs: ReedSolomon,
}

impl StreamingEncoder {
    /// 대용량 파일 스트리밍 인코딩
    pub async fn encode_stream<R: AsyncRead + Unpin>(
        &self,
        reader: &mut R,
    ) -> Result<Vec<Shard>> {
        let config = self.rs.config();
        let k = config.data_shards;
        let shard_size = 1024 * 1024; // 1 MB 청크

        // 데이터 샤드 버퍼
        let mut data_shards = vec![vec![0u8; shard_size]; k];

        // 스트림에서 읽기
        for shard in &mut data_shards {
            let bytes_read = reader.read_exact(shard).await?;
            if bytes_read < shard_size {
                shard.resize(bytes_read, 0); // 마지막 샤드 패딩
            }
        }

        // 패리티 샤드 생성
        self.rs.encode_from_data_shards(&data_shards)
    }
}
```

### 4. SIMD 최적화 확인

```rust
pub fn check_simd_support() {
    use commonware_coding::simd::SimdBackend;

    let backend = SimdBackend::detect();

    match backend {
        SimdBackend::AVX512 => {
            println!("✓ AVX-512 지원 (최대 성능)");
            println!("  예상 처리량: ~10 GiB/s");
        }
        SimdBackend::AVX2 => {
            println!("✓ AVX2 지원 (고성능)");
            println!("  예상 처리량: ~8 GiB/s");
        }
        SimdBackend::NEON => {
            println!("✓ NEON 지원 (ARM 최적화)");
            println!("  예상 처리량: ~5 GiB/s");
        }
        SimdBackend::Scalar => {
            println!("⚠ SIMD 미지원 (폴백 모드)");
            println!("  예상 처리량: ~500 MiB/s");
        }
    }
}
```

## 설정 최적화

### 네트워크 조건별 설정

```rust
pub enum NetworkProfile {
    DataCenter,    // 안정적, 저지연
    PublicChain,   // 중간 안정성
    UnstableP2P,   // 불안정
}

impl NetworkProfile {
    pub fn recommended_config(&self) -> (usize, usize) {
        match self {
            NetworkProfile::DataCenter => (100, 10),    // 10% 오버헤드
            NetworkProfile::PublicChain => (10, 5),     // 50% 오버헤드
            NetworkProfile::UnstableP2P => (10, 10),    // 100% 오버헤드
        }
    }

    pub fn sample_count(&self) -> usize {
        match self {
            NetworkProfile::DataCenter => 10,      // 빠른 검증
            NetworkProfile::PublicChain => 15,     // 표준
            NetworkProfile::UnstableP2P => 20,     // 안전 우선
        }
    }
}
```

### 동적 설정 조정

```rust
pub struct AdaptiveEncoder {
    base_config: (usize, usize),
    rs: ReedSolomon,
    metrics: NetworkMetrics,
}

impl AdaptiveEncoder {
    /// 네트워크 상태에 따라 설정 조정
    pub fn adjust_config(&mut self) -> Result<()> {
        let (k, m) = self.base_config;

        // 최근 블록의 샤드 가용률 확인
        let availability = self.metrics.shard_availability();

        let new_m = if availability < 0.9 {
            // 가용성 낮음 → 중복 증가
            (m as f64 * 1.5) as usize
        } else if availability > 0.99 {
            // 가용성 매우 높음 → 중복 감소
            (m as f64 * 0.8) as usize
        } else {
            m
        };

        if new_m != m {
            println!("설정 조정: ({}, {}) → ({}, {})", k, m, k, new_m);
            self.rs = ReedSolomon::new(k, new_m)?;
            self.base_config = (k, new_m);
        }

        Ok(())
    }
}
```

## 에러 처리 패턴

### 복구 재시도

```rust
pub async fn robust_decode(
    rs: &ReedSolomon,
    initial_shards: Vec<Shard>,
    block_height: u64,
) -> Result<Vec<u8>> {
    let k = rs.config().data_shards;

    // 첫 시도
    if initial_shards.len() >= k {
        if let Ok(data) = rs.decode(&initial_shards) {
            return Ok(data);
        }
    }

    // 부족하거나 손상된 샤드 → 추가 수집
    let mut all_shards = initial_shards;
    let max_attempts = 3;

    for attempt in 0..max_attempts {
        // 부족한 샤드 수 계산
        let needed = k.saturating_sub(all_shards.len());

        if needed > 0 {
            println!("시도 {}: {}개 샤드 추가 요청", attempt + 1, needed);

            // 새 샤드 요청
            let new_shards = request_additional_shards(block_height, needed).await?;
            all_shards.extend(new_shards);
        }

        // 디코딩 재시도
        match rs.decode(&all_shards) {
            Ok(data) => return Ok(data),
            Err(e) => {
                eprintln!("디코딩 실패 (시도 {}): {}", attempt + 1, e);

                // 손상된 샤드 제거
                all_shards.retain(|shard| verify_shard_integrity(shard));
            }
        }
    }

    Err(Error::DecodingFailed {
        attempts: max_attempts,
    })
}
```

### 타임아웃 처리

```rust
use tokio::time::{timeout, Duration};

pub async fn timed_encode(rs: &ReedSolomon, data: &[u8]) -> Result<Vec<Shard>> {
    let timeout_duration = Duration::from_secs(5);

    match timeout(timeout_duration, async {
        // 비동기 인코딩 (백그라운드 스레드에서)
        tokio::task::spawn_blocking({
            let rs = rs.clone();
            let data = data.to_vec();
            move || rs.encode(&data)
        }).await?
    }).await {
        Ok(Ok(shards)) => Ok(shards),
        Ok(Err(e)) => Err(e),
        Err(_) => Err(Error::Timeout {
            operation: "encode",
            duration_secs: 5,
        }),
    }
}
```

## 모니터링 및 디버깅

### 성능 메트릭

```rust
use std::time::Instant;

pub struct EncodingMetrics {
    pub encode_time: Duration,
    pub decode_time: Duration,
    pub data_size: usize,
    pub shard_count: usize,
    pub throughput_mbps: f64,
}

impl EncodingMetrics {
    pub fn measure_encode(rs: &ReedSolomon, data: &[u8]) -> Result<(Vec<Shard>, Self)> {
        let start = Instant::now();
        let shards = rs.encode(data)?;
        let encode_time = start.elapsed();

        let throughput = (data.len() as f64 / 1024.0 / 1024.0) / encode_time.as_secs_f64();

        let metrics = EncodingMetrics {
            encode_time,
            decode_time: Duration::default(),
            data_size: data.len(),
            shard_count: shards.len(),
            throughput_mbps: throughput,
        };

        Ok((shards, metrics))
    }

    pub fn measure_decode(rs: &ReedSolomon, shards: &[Shard]) -> Result<(Vec<u8>, Self)> {
        let start = Instant::now();
        let data = rs.decode(shards)?;
        let decode_time = start.elapsed();

        let throughput = (data.len() as f64 / 1024.0 / 1024.0) / decode_time.as_secs_f64();

        let metrics = EncodingMetrics {
            encode_time: Duration::default(),
            decode_time,
            data_size: data.len(),
            shard_count: shards.len(),
            throughput_mbps: throughput,
        };

        Ok((data, metrics))
    }

    pub fn print_summary(&self) {
        println!("=== Encoding Metrics ===");
        println!("데이터 크기: {} KB", self.data_size / 1024);
        println!("샤드 개수: {}", self.shard_count);
        if !self.encode_time.is_zero() {
            println!("인코딩 시간: {:?}", self.encode_time);
        }
        if !self.decode_time.is_zero() {
            println!("디코딩 시간: {:?}", self.decode_time);
        }
        println!("처리량: {:.2} MB/s", self.throughput_mbps);
    }
}
```

### 디버그 로깅

```rust
pub struct DebugEncoder {
    rs: ReedSolomon,
    enable_logging: bool,
}

impl DebugEncoder {
    pub fn encode(&self, data: &[u8]) -> Result<Vec<Shard>> {
        if self.enable_logging {
            log::debug!("인코딩 시작: {} 바이트", data.len());
        }

        let start = Instant::now();
        let shards = self.rs.encode(data)?;
        let elapsed = start.elapsed();

        if self.enable_logging {
            log::debug!("인코딩 완료: {:?}", elapsed);
            log::debug!("샤드 정보:");
            for (i, shard) in shards.iter().enumerate() {
                log::debug!(
                    "  샤드 #{}: {} 바이트, 타입={:?}",
                    i,
                    shard.data.len(),
                    shard.shard_type
                );
            }
        }

        Ok(shards)
    }

    pub fn decode(&self, shards: &[Shard]) -> Result<Vec<u8>> {
        if self.enable_logging {
            log::debug!("디코딩 시작: {} 샤드", shards.len());

            let data_count = shards.iter().filter(|s| s.is_data()).count();
            let parity_count = shards.len() - data_count;

            log::debug!("  데이터 샤드: {}", data_count);
            log::debug!("  패리티 샤드: {}", parity_count);
        }

        let start = Instant::now();
        let data = self.rs.decode(shards)?;
        let elapsed = start.elapsed();

        if self.enable_logging {
            log::debug!("디코딩 완료: {:?}", elapsed);
            log::debug!("복구된 데이터: {} 바이트", data.len());
        }

        Ok(data)
    }
}
```

## 테스트 전략

### 단위 테스트

```rust
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_encode_decode_roundtrip() {
        let rs = ReedSolomon::new(10, 4).unwrap();
        let data = vec![42u8; 100_000];

        let shards = rs.encode(&data).unwrap();
        assert_eq!(shards.len(), 14);

        let decoded = rs.decode(&shards).unwrap();
        assert_eq!(data, decoded);
    }

    #[test]
    fn test_max_loss_recovery() {
        let rs = ReedSolomon::new(10, 4).unwrap();
        let data = vec![42u8; 100_000];

        let mut shards = rs.encode(&data).unwrap();

        // 최대 4개 샤드 제거
        shards.remove(0);
        shards.remove(3);
        shards.remove(6);
        shards.remove(9);

        assert_eq!(shards.len(), 10); // 정확히 k개 남음

        let decoded = rs.decode(&shards).unwrap();
        assert_eq!(data, decoded);
    }

    #[test]
    fn test_insufficient_shards() {
        let rs = ReedSolomon::new(10, 4).unwrap();
        let data = vec![42u8; 100_000];

        let mut shards = rs.encode(&data).unwrap();

        // k개 미만으로 제거
        shards.truncate(9);

        let result = rs.decode(&shards);
        assert!(result.is_err());
    }
}
```

### 통합 테스트

```rust
#[tokio::test]
async fn test_distributed_encoding() {
    let producer = BlockProducer::new(10, 4).unwrap();
    let validators: Vec<_> = (0..5)
        .map(|_| Validator::new(10, 4).unwrap())
        .collect();

    // 블록 생성
    let transactions = generate_test_transactions(1000);
    let block = producer.produce_block(transactions).await.unwrap();

    // 각 검증자가 독립적으로 검증
    for validator in &validators {
        let is_valid = validator.validate_block(&block.header).await.unwrap();
        assert!(is_valid);
    }
}
```

### 벤치마크

```rust
use criterion::{black_box, criterion_group, criterion_main, Criterion, BenchmarkId};

fn benchmark_encoding(c: &mut Criterion) {
    let mut group = c.benchmark_group("encoding");

    for size in [1024, 10_240, 102_400, 1_024_000].iter() {
        group.bench_with_input(
            BenchmarkId::from_parameter(size),
            size,
            |b, &size| {
                let rs = ReedSolomon::new(10, 4).unwrap();
                let data = vec![0u8; size];

                b.iter(|| {
                    let shards = rs.encode(black_box(&data)).unwrap();
                    black_box(shards);
                });
            },
        );
    }

    group.finish();
}

criterion_group!(benches, benchmark_encoding);
criterion_main!(benches);
```

## 프로덕션 체크리스트

### 배포 전 확인사항

- [ ] **SIMD 지원 확인**: 프로덕션 서버가 AVX2 이상 지원
- [ ] **설정 검증**: k, m 값이 네트워크 조건에 적합
- [ ] **메모리 제한**: 최대 블록 크기 × (k+m) < 사용 가능 메모리
- [ ] **타임아웃 설정**: 인코딩/디코딩 타임아웃 적절히 설정
- [ ] **에러 처리**: 모든 에러 케이스 처리 구현
- [ ] **모니터링**: 처리량, 레이턴시 메트릭 수집
- [ ] **백업**: 샤드 손실 시 복구 메커니즘 구현
- [ ] **테스트**: 프로덕션 데이터로 통합 테스트 완료

### 모니터링 지표

```rust
pub struct CodingMetrics {
    /// 초당 인코딩된 블록 수
    pub blocks_encoded_per_sec: f64,

    /// 평균 인코딩 레이턴시 (ms)
    pub avg_encode_latency_ms: f64,

    /// 샤드 가용률 (0.0 ~ 1.0)
    pub shard_availability: f64,

    /// 디코딩 성공률
    pub decode_success_rate: f64,

    /// 평균 샤드 크기 (KB)
    pub avg_shard_size_kb: f64,
}
```

## 다음 단계

- [README.md](./README.md) - 개요로 돌아가기
- [code-analysis.md](./code-analysis.md) - 구현 상세 분석
- [theory.md](./theory.md) - 수학적 기초 학습
- [../conformance/](../conformance/) - Data Availability Sampling 통합

## 참고 자료

### 공식 문서
- Commonware Coding API 문서
- Reed-Solomon 구현 가이드

### 예제 프로젝트
- Alto Consensus (Commonware 참조 구현)
- Celestia (DAS 구현 사례)

### 성능 최적화
- Intel ISA-L 라이브러리
- SIMD 최적화 가이드
