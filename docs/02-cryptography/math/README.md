# Commonware Math Primitive

**상태**: ALPHA (일부 모듈은 BETA)
**버전**: 0.0.65
**저장소**: [commonwarexyz/monorepo/math](https://github.com/commonwarexyz/monorepo/tree/main/math)

## 개요

`commonware-math`는 블록체인 암호학에 필요한 수학적 primitive를 제공하는 Rust 크레이트입니다. Finite field(유한체) 연산, Number Theoretic Transform(수론적 변환), 그리고 polynomial(다항식) 조작을 위한 고성능 구현을 제공합니다.

이 primitive는 Commonware의 cryptography 레이어에서 BLS12-381 서명, threshold cryptography, 그리고 erasure coding과 같은 고급 암호학 프로토콜의 기반이 됩니다.

## 왜 수학 Primitive가 중요한가?

블록체인 시스템은 다음과 같은 수학적 연산에 크게 의존합니다:

### 1. **암호학적 연산의 기초**
- **타원곡선 암호학**: BLS12-381 pairing 연산은 finite field arithmetic에 의존
- **Threshold signatures**: Polynomial interpolation을 통해 분산 키 생성
- **Zero-knowledge proofs**: NTT를 통한 효율적인 다항식 연산

### 2. **성능 최적화**
- **Fast Fourier Transform**: $O(n \log n)$ 복잡도로 polynomial multiplication 수행
- **Batch operations**: 병렬화 가능한 algebraic structure
- **Hardware acceleration**: SIMD 명령어와 호환되는 field operations

### 3. **데이터 가용성**
- **Erasure coding**: Polynomial evaluation으로 데이터 복구
- **Reed-Solomon codes**: NTT 기반 인코딩/디코딩
- **KZG commitments**: Polynomial commitment schemes

## 핵심 모듈

### 1. **Algebra** (BETA)

대수적 구조를 위한 trait 정의:

```rust
pub trait Field: Ring {
    fn inv(&self) -> Self;  // 곱셈 역원
}

pub trait CryptoGroup: Space<Self::Scalar> {
    type Scalar: Field;
    fn generator() -> Self;  // 생성원
}
```

**주요 trait들**:
- `Additive`: 덧셈, 뺄셈, 부정 연산
- `Multiplicative`: 곱셈 연산
- `Ring`: 가환환 (commutative ring)
- `Field`: 유한체 (finite field)
- `CryptoGroup`: 암호학적 군 (cyclic group of prime order)
- `Space<R>`: Scalar multiplication 지원
- `HashToGroup`: Deterministic group element 생성

**사용 예시**:
```rust
use commonware_math::algebra::{Field, Ring};

fn compute_lagrange_basis<F: Field>(x: F, points: &[F]) -> F {
    let mut result = F::one();
    for &xi in points {
        result = result * ((x - xi) * (F::one() - xi).inv());
    }
    result
}
```

### 2. **Fields** (ALPHA)

구체적인 finite field 구현:

#### Goldilocks Field

- **Modulus**: $p = 2^{64} - 2^{32} + 1$
- **특징**:
  - 64-bit native arithmetic
  - $2^{32}$ order의 root of unity 보유
  - 효율적인 NTT 연산 지원

```rust
pub struct F(u64);  // Goldilocks field element

impl F {
    pub const P: u64 = u64::wrapping_neg(1 << 32) + 1;
    pub const GENERATOR: F = F(7);
    pub const ROOT_OF_UNITY: F = F(1753635133440165772);
}
```

**왜 Goldilocks인가?**:
- "Just right" 크기: 64-bit에 딱 맞는 modulus
- 빠른 modular reduction: $2^{64} \equiv 2^{32} - 1 \pmod{p}$
- 큰 multiplicative subgroup: $2^{32}$ 크기의 smooth order

### 3. **NTT** (Number Theoretic Transform) (ALPHA)

Fast Fourier Transform의 finite field 버전:

```rust
pub fn ntt<const FORWARD: bool, F: Field>(
    data: &mut [F],
    roots: &[F],
    lg_n: usize
)
```

**핵심 기능**:
- **In-place transform**: 메모리 효율적
- **Forward/inverse**: 양방향 변환 지원
- **Bit-reversal ordering**: Cache-friendly access pattern

**주요 데이터 구조**:
- `Matrix<F>`: Row-major field element matrix
- `PolynomialVector<F>`: Multiple polynomials in bit-reversed order
- `EvaluationVector<F>`: Evaluation results over interpolation domain
- `NTTPolynomial<F>`: Vanishing polynomials for error recovery

**사용 사례**:
```rust
// Polynomial multiplication via NTT
// P(x) * Q(x) = INTT(NTT(P) ⊙ NTT(Q))

let mut p_eval = p_coeffs.clone();
ntt::<true, F>(&mut p_eval, &roots, lg_n);

let mut q_eval = q_coeffs.clone();
ntt::<true, F>(&mut q_eval, &roots, lg_n);

// Pointwise multiplication
for (pe, qe) in p_eval.iter_mut().zip(q_eval.iter()) {
    *pe = *pe * *qe;
}

// Inverse NTT
ntt::<false, F>(&mut p_eval, &roots, lg_n);
```

### 4. **Poly** (Polynomial Operations) (BETA)

다항식 연산 구현:

```rust
pub struct Poly<K> {
    coeffs: Vec<K>,  // 계수 벡터 (non-empty)
}

impl<K: Field> Poly<K> {
    pub fn eval(&self, x: K) -> K;  // Horner's method
    pub fn eval_msm<G>(&self, g: G) -> G  // Multi-scalar multiplication
    where
        G: Space<K>;
}
```

**주요 기능**:
- **Evaluation**: Horner's method로 효율적인 평가
- **Interpolation**: Lagrange interpolation with batch inversion
- **Arithmetic**: 덧셈, 뺄셈, 스칼라 곱셈
- **Commitment**: Cryptographic group에서의 polynomial commitment

**Interpolator**:
```rust
pub struct Interpolator<I, F> {
    points: Vec<(I, F)>,  // (index, value) pairs
}

impl<I, F: Field> Interpolator<I, F> {
    pub fn constant(&self) -> F;  // Recover polynomial constant term
}
```

Montgomery's trick을 사용한 batch inversion으로 성능 최적화.

## 모듈 간 관계

```
algebra (traits)
    ↓
fields (implementations)
    ↓
ntt (transforms) ← poly (polynomials)
    ↓
cryptography primitive (BLS12-381, threshold signatures)
    ↓
consensus, data availability
```

## 성능 특성

### Goldilocks Field 연산

| 연산 | 시간 복잡도 | 사이클 수 (추정) |
|------|-----------|---------------|
| Addition | O(1) | ~1 cycle |
| Multiplication | O(1) | ~3-5 cycles |
| Inversion | O(log p) | ~200 cycles |
| Root of unity | O(1) | ~2 cycles |

### NTT 성능

| 크기 (n) | Forward NTT | Inverse NTT | 메모리 |
|---------|------------|------------|--------|
| 2^16 | ~0.5 ms | ~0.5 ms | 512 KB |
| 2^20 | ~8 ms | ~8 ms | 8 MB |
| 2^24 | ~130 ms | ~130 ms | 128 MB |

**병렬화**: `commonware-parallel`을 통한 자동 병렬 실행

## 의존성

```toml
[dependencies]
commonware-codec = "0.0.65"   # 직렬화/역직렬화
commonware-parallel = "0.0.65" # 병렬 실행
bytes = "1.9"                  # 효율적인 버퍼 관리
rand_core = "0.6"              # 난수 생성
```

## 사용 시작하기

### Cargo.toml 추가

```toml
[dependencies]
commonware-math = "0.0.65"
```

### 기본 사용 예제

```rust
use commonware_math::{
    algebra::{Field, Ring},
    fields::goldilocks::F,
    poly::Poly,
};

fn main() {
    // Field arithmetic
    let a = F::from(42);
    let b = F::from(17);
    let c = a + b * F::from(2);
    println!("Result: {:?}", c);

    // Polynomial evaluation
    let poly = Poly::new(vec![F::one(), F::from(2), F::from(3)]);
    let x = F::from(5);
    let result = poly.eval(x);  // 1 + 2*5 + 3*5^2 = 86
    println!("P(5) = {:?}", result);
}
```

## 주의사항

### ALPHA 상태 경고

이 크레이트는 **프로덕션 사용을 권장하지 않습니다**:

- **Breaking changes** 예상
- **API 불안정성** 가능
- **보안 감사** 미완료

프로덕션 사용 전 철저한 테스트와 검증이 필요합니다.

### 제약사항

1. **No-std 지원**: `std` feature flag로 제어
2. **Root of unity 제한**: Goldilocks는 최대 $2^{32}$ 크기의 NTT 지원
3. **Field 선택**: 현재 Goldilocks만 구현됨 (BLS12-381 scalar field 예정)

## 다음 단계

- [Code Analysis](./code-analysis.md) - 각 모듈의 상세 구현 분석
- [Theory](./theory.md) - 수학적 이론 배경
- [Practical Guide](./practical-guide.md) - 실전 사용 가이드
- [Cryptography README](../cryptography/README.md) - 상위 레이어 암호학 primitive

## 참고 자료

- [Commonware Monorepo](https://github.com/commonwarexyz/monorepo)
- [docs.rs Documentation](https://docs.rs/commonware-math)
- [Goldilocks Field Paper](https://eprint.iacr.org/2022/1193) - PLONKY2 사용
- [NTT Tutorial](https://www.nayuki.io/page/number-theoretic-transform-integer-dft)

---

**마지막 업데이트**: 2025-02-05
**문서 버전**: 1.0
