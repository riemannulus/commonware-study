# Coding Primitive

Commonware의 **coding primitive**는 데이터 가용성(Data Availability)을 보장하기 위한 erasure coding 시스템입니다. SIMD 가속 Reed-Solomon 알고리즘을 사용하여 **10.2 GiB/s**의 인코딩 성능을 달성합니다.

## 핵심 개념

### Erasure Coding이란?

Erasure coding은 데이터를 여러 조각으로 나누고 추가 중복(redundancy) 조각을 생성하여, 일부 조각이 손실되어도 원본 데이터를 복구할 수 있게 하는 기법입니다.

```
원본 데이터 (k개 조각):  [D1] [D2] [D3] [D4]
중복 조각 (m개):         [P1] [P2]

전체 n = k + m = 6개 조각 중 k = 4개만 있으면 복구 가능
```

### Reed-Solomon Erasure Coding

Reed-Solomon은 가장 널리 사용되는 erasure coding 방식으로:

- **최적의 복구 능력**: k개 데이터 조각에서 정확히 k개만 있으면 복구
- **유연한 중복률**: 원하는 만큼의 중복 조각 생성 가능
- **수학적 보장**: 갈루아 필드(Galois Field) 연산 기반

## 성능 하이라이트

### 10.2 GiB/s 인코딩 속도

Commonware의 coding primitive는 SIMD(Single Instruction Multiple Data) 최적화를 통해:

```
벤치마크 환경:
- CPU: Intel Xeon (AVX2 지원)
- 데이터 크기: 1 MB 블록
- 설정: k=10, m=4 (40% 중복)

결과:
- 인코딩: 10.2 GiB/s
- 디코딩: 8.7 GiB/s
```

이는 블록체인에서 다음을 가능하게 합니다:

- **100 MB 블록**: ~10ms 인코딩
- **1 GB 블록**: ~100ms 인코딩
- **실시간 스트리밍**: 10 GB/s 네트워크 포화

### Tendermint/CometBFT 대비

| 항목 | Commonware Coding | 기존 구현 |
|------|------------------|----------|
| 인코딩 속도 | 10.2 GiB/s | ~1-2 GiB/s |
| SIMD 가속 | ✅ AVX2/AVX-512 | ❌ 미지원 |
| 메모리 할당 | 최소화 | 빈번한 할당 |
| 배치 처리 | ✅ 지원 | 제한적 |

## 주요 Traits

### Scheme Trait

기본 erasure coding 인터페이스:

```rust
pub trait Scheme {
    /// 데이터를 k개 샤드 + m개 패리티 샤드로 인코딩
    fn encode(&self, data: &[u8]) -> Result<Vec<Shard>>;

    /// 최소 k개 샤드에서 원본 데이터 복구
    fn decode(&self, shards: &[Shard]) -> Result<Vec<u8>>;

    /// 설정 정보
    fn config(&self) -> Config;
}
```

### ValidatingScheme Trait

Merkle tree 기반 검증을 포함한 확장 인터페이스:

```rust
pub trait ValidatingScheme: Scheme {
    /// 각 샤드에 대한 Merkle proof 생성
    fn encode_with_proofs(&self, data: &[u8]) -> Result<EncodedWithProofs>;

    /// 개별 샤드의 유효성 검증
    fn verify_shard(&self, shard: &Shard, proof: &Proof, root: &Hash) -> bool;

    /// 부분 샤드로부터 복구 및 검증
    fn decode_and_verify(&self, shards: &[Shard], proofs: &[Proof]) -> Result<Vec<u8>>;
}
```

## 데이터 가용성에서의 역할

### 블록체인 문제점

전통적인 블록체인에서는:

- **모든 노드**가 **모든 데이터**를 저장해야 함
- 블록 크기 증가 = 노드 운영 비용 증가
- 확장성 제한

### Erasure Coding 해결책

Coding primitive를 사용하면:

1. **샤드 분산**: 각 노드는 전체 데이터의 일부만 저장
2. **복구 보장**: 충분한 샤드가 네트워크에 있으면 복구 가능
3. **검증 가능**: Merkle proof로 개별 샤드 검증

```
시나리오:
- 블록 크기: 10 MB
- 설정: k=10, m=10 (100% 중복)
- 각 노드: 1 MB 샤드만 저장 (10% of full data)

결과:
- 10개 노드 중 아무 10개만 있으면 복구
- 50% 노드 장애 허용
- 저장 공간 10배 절감 (per node)
```

## 아키텍처 통합

Coding primitive는 다른 Commonware primitives와 통합됩니다:

### 의존성

```
coding
├── storage      (샤드 저장)
├── math         (갈루아 필드 연산)
├── cryptography (해싱, Merkle tree)
└── parallel     (병렬 인코딩/디코딩)
```

### 사용하는 Primitives

- **Consensus**: 블록 데이터 인코딩 및 샤드 분산
- **Conformance**: Data Availability Sampling (DAS) 검증
- **P2P**: 샤드 전파 및 교환

## 사용 예시

### 기본 인코딩/디코딩

```rust
use commonware_coding::{Scheme, ReedSolomon};

// Reed-Solomon 인코더 생성 (k=10 데이터, m=4 패리티)
let rs = ReedSolomon::new(10, 4)?;

// 데이터 인코딩
let data = vec![0u8; 1_000_000]; // 1 MB
let shards = rs.encode(&data)?;  // 14개 샤드 (10 + 4)

// 일부 샤드 손실 시뮬레이션
let mut available_shards = shards;
available_shards.remove(2);  // 샤드 #2 손실
available_shards.remove(5);  // 샤드 #5 손실
available_shards.remove(8);  // 샤드 #8 손실
available_shards.remove(11); // 샤드 #11 손실

// 복구 (최소 k=10개 필요, 현재 10개 남음)
let recovered = rs.decode(&available_shards)?;
assert_eq!(data, recovered);
```

### Merkle Proof 검증

```rust
use commonware_coding::{ValidatingScheme, ReedSolomonValidating};

let rs = ReedSolomonValidating::new(10, 4)?;

// 인코딩 + Merkle proof 생성
let encoded = rs.encode_with_proofs(&data)?;

// 네트워크에서 개별 샤드 수신
let shard_3 = receive_shard_from_peer(3)?;
let proof_3 = encoded.proofs[3];

// 샤드 검증 (전체 데이터 없이)
let is_valid = rs.verify_shard(
    &shard_3,
    &proof_3,
    &encoded.merkle_root
);

if is_valid {
    println!("샤드 #3 검증 성공");
}
```

## 설정 최적화

### k와 m 선택

중복률(redundancy ratio) = m / k

| 중복률 | k:m | 복구 능력 | 오버헤드 | 사용 사례 |
|--------|-----|----------|----------|----------|
| 25% | 4:1 | 25% 손실 허용 | 낮음 | 안정적 네트워크 |
| 50% | 2:1 | 50% 손실 허용 | 중간 | 일반적 블록체인 |
| 100% | 1:1 | 50% 손실 허용 | 높음 | 불안정 네트워크 |
| 200% | 1:2 | 66% 손실 허용 | 매우 높음 | 극도 불안정 |

### 샤드 크기 조정

```rust
// 작은 샤드 (빠른 전파, 많은 조각)
let rs_small = ReedSolomon::with_shard_size(10, 4, 64 * 1024)?; // 64 KB

// 큰 샤드 (적은 조각, 높은 처리량)
let rs_large = ReedSolomon::with_shard_size(10, 4, 1024 * 1024)?; // 1 MB
```

## 성능 고려사항

### SIMD 최적화

Coding primitive는 CPU의 SIMD 명령어를 자동으로 활용합니다:

- **AVX2**: 256-bit 연산 (Intel Haswell 이후)
- **AVX-512**: 512-bit 연산 (Intel Skylake-X 이후)
- **NEON**: ARM SIMD (Apple Silicon, AWS Graviton)

런타임에 자동 감지 및 활성화됩니다.

### 병렬 처리

Parallel primitive 통합:

```rust
use commonware_parallel::{Strategy, Rayon};

let rs = ReedSolomon::new(10, 4)?;
let strategy = Rayon::new();

// 여러 블록 병렬 인코딩
let blocks = vec![block1, block2, block3, block4];
let encoded = strategy.parallelize(blocks, |block| {
    rs.encode(&block)
});
```

## 다음 단계

- [code-analysis.md](./code-analysis.md) - Scheme/ValidatingScheme trait 및 구현 상세 분석
- [theory.md](./theory.md) - Reed-Solomon 수학 및 erasure coding 이론
- [practical-guide.md](./practical-guide.md) - 실전 통합 및 최적화 가이드

## 관련 문서

- [Conformance Primitive](../conformance/) - Data Availability Sampling
- [Storage Primitive](../../04-storage/storage/README.md) - 샤드 저장 및 관리
- [Consensus Primitive](../../05-consensus/consensus/README.md) - 블록 생성 및 검증
- [Math Primitive](../../02-cryptography/math/README.md) - 갈루아 필드 수학
