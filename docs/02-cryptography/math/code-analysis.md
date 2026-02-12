# Math Primitive 코드 분석

이 문서는 `commonware-math` 크레이트의 각 모듈에 대한 심층 코드 분석을 제공합니다.

## 목차

1. [라이브러리 구조 (lib.rs)](#라이브러리-구조-librs)
2. [Algebra 모듈](#algebra-모듈)
3. [Fields 모듈 - Goldilocks](#fields-모듈---goldilocks)
4. [NTT 모듈](#ntt-모듈)
5. [Polynomial 모듈](#polynomial-모듈)

---

## 라이브러리 구조 (lib.rs)

### 전체 구조

```rust
#![doc = include_str!("../README.md")]
#![doc(
    html_logo_url = "https://commonware.xyz/imgs/rustdoc_logo.svg",
    html_favicon_url = "https://commonware.xyz/favicon.ico"
)]
#![cfg_attr(not(any(feature = "std", test)), no_std)]

#[cfg(not(feature = "std"))]
extern crate alloc;

commonware_macros::stability_scope!(ALPHA {
    pub mod fields {
        pub mod goldilocks;
    }
    pub mod ntt;
});

commonware_macros::stability_scope!(BETA {
    pub mod algebra;
    pub mod poly;
});

#[cfg(test)]
pub(crate) mod test;
```

### 핵심 설계 결정

1. **No-std 호환성**:
   ```rust
   #![cfg_attr(not(any(feature = "std", test)), no_std)]
   ```
   - Embedded 환경 지원
   - WASM 타겟 호환
   - `alloc` crate로 dynamic allocation 사용

2. **Stability Scopes**:
   - **ALPHA**: `fields`, `ntt` - 아직 불안정, breaking changes 예상
   - **BETA**: `algebra`, `poly` - 상대적으로 안정적

3. **Documentation**:
   - README를 문서로 직접 포함
   - Rustdoc에 로고와 파비콘 추가

---

## Algebra 모듈

### Trait 계층 구조

```
Object (기본 trait)
    ↓
Additive ← Space<R>
    ↓         ↓
Multiplicative  (scalar multiplication)
    ↓
Ring
    ↓
Field ← CryptoGroup
    ↓         ↓
Random    HashToGroup
```

### 1. Object Trait

```rust
pub trait Object: Clone + Debug + PartialEq + Eq + Send + Sync {}
```

**목적**: 모든 대수적 객체가 만족해야 할 기본 요구사항.

**자동 구현**:
```rust
impl<T: Clone + Debug + PartialEq + Eq + Send + Sync> Object for T {}
```

### 2. Additive Trait

```rust
pub trait Additive:
    Object
    + Add<Output = Self>
    + AddAssign
    + Sub<Output = Self>
    + SubAssign
    + Neg<Output = Self>
{
    fn zero() -> Self;
    fn double(&mut self);
    fn scale(&self, bits_le: &[u64]) -> Self;
}
```

#### 핵심 메서드 분석

**zero()**: 덧셈 항등원
```rust
// 사용 예
let z = F::zero();
assert_eq!(a + z, a);  // 항등원 성질
```

**double()**: 효율적인 자기 자신 덧셈
```rust
fn double(&mut self) {
    *self = *self + *self;  // 기본 구현
}

// 최적화된 구현 (예: Goldilocks)
fn double(&mut self) {
    self.0 = add_inner(self.0, self.0);  // 단일 modular reduction
}
```

**scale()**: 정수 배수 계산
```rust
fn scale(&self, bits_le: &[u64]) -> Self {
    monoid_exp(self, bits_le, Self::zero, Self::double)
}
```

**Double-and-add 알고리즘**:
```rust
pub fn monoid_exp<T>(
    base: &T,
    exp_bits_le: &[u64],
    identity: fn() -> T,
    op: fn(&mut T),
) -> T
where
    T: Clone,
{
    let mut result = identity();
    let mut power = base.clone();

    for &word in exp_bits_le {
        for i in 0..64 {
            if (word >> i) & 1 == 1 {
                result = result + power.clone();
            }
            op(&mut power);  // double
        }
    }
    result
}
```

**시간 복잡도**: O(log n) where n = scalar value

### 3. Multiplicative Trait

```rust
pub trait Multiplicative:
    Object + Mul<Output = Self> + MulAssign
{
    fn square(&mut self);
}
```

**square() 최적화**:
```rust
// 일반 곱셈
let result = a * a;  // 2번의 메모리 읽기

// square 사용
let mut result = a;
result.square();  // 1번의 메모리 읽기, 최적화 가능
```

### 4. Space Trait

```rust
pub trait Space<R>:
    Additive + Mul<R, Output = Self> + MulAssign<R>
{
    fn msm(
        scalars: &[R],
        points: &[Self],
        strategy: Option<MsmStrategy>,
    ) -> Self;
}
```

#### Multi-Scalar Multiplication (MSM)

**Naive 구현**:
```rust
pub fn msm_naive<R, S: Space<R>>(
    scalars: &[R],
    points: &[S],
) -> S {
    let mut result = S::zero();
    for (scalar, point) in scalars.iter().zip(points.iter()) {
        result += point.clone() * scalar.clone();
    }
    result
}
```

**시간 복잡도**: O(n · m) where n = 개수, m = scalar 비트 길이

**최적화된 전략**:
```rust
pub enum MsmStrategy {
    Naive,           // 직접 계산
    Pippenger,       // Bucket method
    ParallelPippenger(usize), // 병렬 Pippenger
}
```

**Pippenger 알고리즘**:
1. Scalars를 window로 분할
2. 각 window에서 bucket 생성
3. Bucket 합산
4. 결과 조합

시간 복잡도: O(n / log n · m)

### 5. Ring Trait

```rust
pub trait Ring: Additive + Multiplicative {
    fn one() -> Self;
    fn exp(&self, exp_bits_le: &[u64]) -> Self;
}
```

**exp() 구현**:
```rust
fn exp(&self, exp_bits_le: &[u64]) -> Self {
    monoid_exp(self, exp_bits_le, Self::one, Self::square)
}
```

**Square-and-multiply 알고리즘**:
```
result = 1
for each bit b in exponent (LSB to MSB):
    if b == 1:
        result = result * base
    base = base * base
```

**예시**: $a^{13}$ 계산 ($13 = 1101_2$)
```
bit=1: result = a,    base = a²
bit=0: result = a,    base = a⁴
bit=1: result = a⁵,   base = a⁸
bit=1: result = a¹³,  base = a¹⁶
```

### 6. Field Trait

```rust
pub trait Field: Ring {
    fn inv(&self) -> Self;
}
```

**역원 계산 방법**:

1. **Fermat's Little Theorem** (소수 modulus):
   ```rust
   fn inv(&self) -> Self {
       // a^(-1) = a^(p-2) mod p (for prime p)
       self.exp(&(P - 2).to_le_bytes())
   }
   ```

2. **Extended Euclidean Algorithm**:
   ```
   더 일반적이지만 상수 시간 보장 어려움
   ```

### 7. CryptoGroup Trait

```rust
pub trait CryptoGroup: Space<Self::Scalar> {
    type Scalar: Field;

    fn generator() -> Self;
}
```

**요구사항**:
- Cyclic group of prime order
- Discrete logarithm 문제가 어려워야 함
- Efficient scalar multiplication

**예시**: BLS12-381 G1 group
```rust
impl CryptoGroup for G1Projective {
    type Scalar = Fr;

    fn generator() -> Self {
        G1_GENERATOR
    }
}
```

### 8. HashToGroup Trait

```rust
pub trait HashToGroup: CryptoGroup {
    fn hash_to_group(bytes: &[u8]) -> Self;
    fn rand_to_group(rng: &mut impl RngCore) -> Self;
}
```

**hash_to_group 목적**:
- 임의의 바이트를 group element로 변환
- Discrete logarithm을 알 수 없도록 보장
- Deterministic mapping

**사용 사례**:
- VRF (Verifiable Random Functions)
- Threshold signatures with unknown discrete logs
- Hash-based commitments

---

## Fields 모듈 - Goldilocks

### Goldilocks Field 개요

```rust
pub struct F(u64);

impl F {
    pub const P: u64 = u64::wrapping_neg(1 << 32) + 1;
    // P = 2^64 - 2^32 + 1
    // P = 18446744069414584321
}
```

### 왜 이 Modulus인가?

1. **64-bit 최적화**:
   ```
   2^64 ≡ 2^32 - 1 (mod P)
   ```
   이는 효율적인 modular reduction을 가능하게 함.

2. **큰 Root of Unity**:
   ```rust
   // 2^32 order의 root of unity 보유
   ROOT_OF_UNITY^(2^32) = 1
   ```
   NTT를 최대 $2^{32}$ 크기까지 지원.

3. **소수 특성**:
   ```
   P는 소수이므로 모든 0이 아닌 원소가 역원을 가짐
   ```

### 핵심 상수

```rust
// Generator: 작은 primitive element
pub const GENERATOR: F = F(7);

// Root of unity (order 2^32)
pub const ROOT_OF_UNITY: F = F(1753635133440165772);

// Non-root elements (보조 계산용)
pub const NOT_ROOT_OF_UNITY: F = F(1753635133440165773);
pub const NOT_ROOT_OF_UNITY_INV: F = F(18169936404635407597);
```

### Modular Arithmetic 구현

#### 1. Addition

```rust
fn add_inner(lhs: u64, rhs: u64) -> u64 {
    let (sum, overflow) = lhs.overflowing_add(rhs);
    if overflow {
        // 오버플로우 발생 시 P를 빼줌
        sum.wrapping_add((1u64 << 32).wrapping_sub(1))
    } else if sum >= P {
        sum - P
    } else {
        sum
    }
}
```

**분석**:
- 최대 1번의 비교/감소
- Branch prediction friendly
- 상수 시간 (overflow 제외)

#### 2. Subtraction

```rust
fn sub_inner(lhs: u64, rhs: u64) -> u64 {
    let (diff, underflow) = lhs.overflowing_sub(rhs);
    if underflow {
        // 언더플로우 발생 시 P를 더함
        diff.wrapping_sub((1u64 << 32).wrapping_sub(1))
    } else {
        diff
    }
}
```

#### 3. Multiplication

```rust
fn mul_inner(lhs: u64, rhs: u64) -> u64 {
    let product = (lhs as u128) * (rhs as u128);
    reduce_128(product)
}

fn reduce_128(x: u128) -> u64 {
    // x = x_hi * 2^64 + x_lo
    // x mod P = x_hi * (2^32 - 1) + x_lo
    let x_lo = (x & 0xFFFFFFFFFFFFFFFF) as u64;
    let x_hi = (x >> 64) as u64;

    let t = (x_hi << 32).wrapping_sub(x_hi);
    reduce_64(x_lo.wrapping_add(t))
}

fn reduce_64(x: u64) -> u64 {
    let (result, overflow) = x.overflowing_sub(P);
    if overflow {
        x
    } else {
        result
    }
}
```

**핵심 최적화**:
```
2^64 ≡ 2^32 - 1 (mod P)

따라서:
x_hi * 2^64 + x_lo ≡ x_hi * (2^32 - 1) + x_lo (mod P)
```

#### 4. Inversion

```rust
impl Field for F {
    fn inv(&self) -> Self {
        // a^(-1) = a^(P-2) mod P (Fermat's Little Theorem)
        let exp_bits = (Self::P - 2).to_le_bytes();
        self.exp(&exp_bits)
    }
}
```

**성능**:
- ~256 squarings (P ≈ 2^64)
- ~128 multiplications (평균)
- 총 ~200 cycles @ 4GHz

### Root of Unity 생성

```rust
pub fn root_of_unity(lg_k: usize) -> F {
    assert!(lg_k <= 32, "lg_k must be at most 32");

    let mut root = ROOT_OF_UNITY;
    for _ in lg_k..32 {
        root = root * root;  // square
    }
    root
}
```

**동작 원리**:
```
ROOT_OF_UNITY는 2^32 order를 가짐
ROOT_OF_UNITY^(2^(32-k)) = 2^k order의 root of unity
```

**예시**:
```rust
let omega_8 = root_of_unity(3);  // 8th root of unity
assert_eq!(omega_8.exp(&[8]), F::one());
```

### 직렬화

```rust
impl Read for F {
    fn read(mut bytes: impl Iterator<Item = u8>) -> Result<Self, DecodeError> {
        let value = u64::read(&mut bytes)?;
        if value >= Self::P {
            return Err(DecodeError::InvalidValue);
        }
        Ok(F(value))
    }
}

impl Write for F {
    fn write(&self, writer: &mut impl BufMut) {
        self.0.write(writer);
    }
}
```

**검증**:
- 읽을 때 `value < P` 확인
- 무효한 값 거부

---

## NTT 모듈

### Number Theoretic Transform 개요

NTT는 FFT의 finite field 버전입니다:

**FFT**: $\hat{f}_k = \sum_{j=0}^{n-1} f_j \cdot \omega^{jk}$ where $\omega = e^{2\pi i / n}$

**NTT**: $\hat{f}_k = \sum_{j=0}^{n-1} f_j \cdot \omega^{jk}$ where $\omega^n = 1$ in field $F$

### 핵심 NTT 함수

```rust
pub fn ntt<const FORWARD: bool, F: Field>(
    data: &mut [F],
    roots: &[F],
    lg_n: usize,
)
```

**파라미터**:
- `FORWARD`: true = forward transform, false = inverse transform
- `data`: 변환할 데이터 (in-place 수정)
- `roots`: Precomputed roots of unity
- `lg_n`: log2(n), n = data.len()

### 알고리즘: Iterative Cooley-Tukey

**Recursive 형태** (이해하기 쉬움):
```rust
fn ntt_recursive(data: &mut [F], omega: F) {
    let n = data.len();
    if n == 1 {
        return;
    }

    // Split into even and odd indices
    let (even, odd) = split_even_odd(data);

    ntt_recursive(even, omega * omega);
    ntt_recursive(odd, omega * omega);

    // Combine
    let omega_k = F::one();
    for k in 0..n/2 {
        let t = omega_k * odd[k];
        odd[k] = even[k] - t;
        even[k] = even[k] + t;
        omega_k *= omega;
    }
}
```

**Iterative 형태** (실제 구현):
```rust
pub fn ntt<const FORWARD: bool, F: Field>(
    data: &mut [F],
    roots: &[F],
    lg_n: usize,
) {
    // Bit-reversal permutation
    bit_reverse_permute(data, lg_n);

    // Bottom-up butterfly operations
    let mut m = 1;
    for s in 0..lg_n {
        let m2 = m << 1;

        for k in (0..data.len()).step_by(m2) {
            let omega = if FORWARD {
                roots[s]
            } else {
                roots[lg_n - 1 - s]
            };

            let mut omega_k = F::one();
            for j in 0..m {
                let t = omega_k * data[k + j + m];
                data[k + j + m] = data[k + j] - t;
                data[k + j] = data[k + j] + t;
                omega_k *= omega;
            }
        }
        m = m2;
    }
}
```

### Bit-Reversal Permutation

```rust
fn bit_reverse_permute<F>(data: &mut [F], lg_n: usize) {
    for i in 0..data.len() {
        let j = reverse_bits(i, lg_n);
        if i < j {
            data.swap(i, j);
        }
    }
}

fn reverse_bits(mut x: usize, lg_n: usize) -> usize {
    let mut result = 0;
    for _ in 0..lg_n {
        result = (result << 1) | (x & 1);
        x >>= 1;
    }
    result
}
```

**왜 필요한가?**:
- Iterative FFT는 bit-reversed 순서로 입력을 받음
- Bottom-up 방식의 자연스러운 결과

### Inverse NTT

```rust
ntt::<false, F>(data, roots, lg_n);

// Normalize by n^(-1)
let n_inv = F::from(data.len() as u64).inv();
for x in data.iter_mut() {
    *x *= n_inv;
}
```

**수학적 배경**:
```
INTT(NTT(f)) = n · f

따라서 n^(-1)을 곱해야 원래 값 복원
```

### Matrix 구조

```rust
pub struct Matrix<F> {
    rows: usize,
    cols: usize,
    data: Vec<F>,  // row-major order
}

impl<F: Field> Matrix<F> {
    pub fn get(&self, row: usize, col: usize) -> &F {
        &self.data[row * self.cols + col]
    }

    pub fn get_mut(&mut self, row: usize, col: usize) -> &mut F {
        &mut self.data[row * self.cols + col]
    }
}
```

**사용 사례**: Reed-Solomon encoding matrix

### PolynomialVector

```rust
pub struct PolynomialVector<F> {
    lg_n: usize,           // log2(degree)
    coefficients: Vec<F>,  // bit-reversed order
}
```

**Bit-reversed 저장**:
```
Normal order:    [c0, c1, c2, c3, c4, c5, c6, c7]
Bit-reversed:    [c0, c4, c2, c6, c1, c5, c3, c7]
```

**이점**: NTT 수행 시 추가 permutation 불필요

### Vanishing Polynomial

```rust
pub struct NTTPolynomial<F> {
    evaluations: Vec<F>,  // NTT 형태로 저장
}

pub fn vanishing<F: Field>(
    indices: &[usize],
    lg_domain: usize,
) -> NTTPolynomial<F>
```

**목적**: 특정 indices에서 0이 되는 다항식 생성

**구성 방법**:
```
V(x) = ∏(x - ω^i) for i in indices
```

**Tree-based 구성**:
```rust
// Divide and conquer
fn build_tree(indices: &[usize]) -> Vec<Poly> {
    if indices.len() == 1 {
        // (x - ω^i)
        return vec![Poly::linear(indices[0])];
    }

    let mid = indices.len() / 2;
    let left = build_tree(&indices[..mid]);
    let right = build_tree(&indices[mid..]);

    multiply_trees(left, right)
}
```

**시간 복잡도**: O(n log² n)

### Polynomial Division

```rust
impl<F: Field> NTTPolynomial<F> {
    pub fn divide(&self, divisor: &Self) -> Self {
        // P(x) / Q(x) in NTT form
        let mut result = self.evaluations.clone();
        for (r, &q) in result.iter_mut().zip(&divisor.evaluations) {
            *r = *r * q.inv();  // pointwise division
        }
        NTTPolynomial { evaluations: result }
    }
}
```

**원리**:
```
NTT(P/Q) = NTT(P) / NTT(Q)  (pointwise)
```

---

## Polynomial 모듈

### Poly 구조

```rust
pub struct Poly<K> {
    coeffs: Vec<K>,  // [c0, c1, ..., cn]
}

// Invariant: coeffs.len() >= 1
```

**표현**: $P(x) = c_0 + c_1 x + c_2 x^2 + \cdots + c_n x^n$

### Evaluation: Horner's Method

```rust
impl<K: Ring> Poly<K> {
    pub fn eval(&self, x: K) -> K {
        let mut result = self.coeffs[self.coeffs.len() - 1].clone();
        for i in (0..self.coeffs.len() - 1).rev() {
            result = result * x.clone() + self.coeffs[i].clone();
        }
        result
    }
}
```

**알고리즘**:
```
P(x) = c0 + x(c1 + x(c2 + x(c3 + ...)))
```

**예시**: $P(x) = 2 + 3x + 5x^2$, $x = 4$
```
result = 5
result = 5*4 + 3 = 23
result = 23*4 + 2 = 94
```

**시간 복잡도**: O(n)
**곱셈 횟수**: n
**덧셈 횟수**: n

### Multi-Scalar Multiplication Evaluation

```rust
impl<K: Field> Poly<K> {
    pub fn eval_msm<G>(&self, g: G) -> G
    where
        G: Space<K>,
    {
        // Compute c0*G + c1*g + c2*g² + ... + cn*g^n
        let powers = self.compute_powers(g);
        G::msm(&self.coeffs, &powers, None)
    }
}
```

**사용 사례**: Polynomial commitment
```rust
// KZG commitment: C = [P(s)]₁ = ∑ cᵢ * [s^i]₁
let commitment = poly.eval_msm(g1_generator);
```

### Interpolation

```rust
pub struct Interpolator<I, F> {
    points: Vec<(I, F)>,  // (index, value) pairs
}

impl<I, F: Field> Interpolator<I, F> {
    pub fn constant(&self) -> F {
        // Compute P(0) where P interpolates the points
        lagrange_interpolation_at_zero(&self.points)
    }
}
```

**Lagrange Interpolation**:
```
P(x) = ∑ yᵢ * Lᵢ(x)

where Lᵢ(x) = ∏(x - xⱼ) / ∏(xᵢ - xⱼ)  for j ≠ i
```

**x = 0에서의 최적화**:
```
P(0) = ∑ yᵢ * ∏(-xⱼ) / ∏(xᵢ - xⱼ)  for j ≠ i
```

### Batch Inversion (Montgomery's Trick)

```rust
fn batch_inversion<F: Field>(values: &[F]) -> Vec<F> {
    let n = values.len();
    let mut products = vec![F::one(); n];

    // Forward pass: products[i] = values[0] * ... * values[i]
    for i in 1..n {
        products[i] = products[i-1] * values[i];
    }

    // Invert the product of all values
    let mut inv = products[n-1].inv();

    // Backward pass
    let mut result = vec![F::one(); n];
    for i in (1..n).rev() {
        result[i] = inv * products[i-1];
        inv = inv * values[i];
    }
    result[0] = inv;

    result
}
```

**시간 복잡도**:
- n-1 곱셈 (forward)
- 1 inversion
- 2(n-1) 곱셈 (backward)
- **총**: 3n - 1 곱셈 + 1 역원

**vs Naive**:
- Naive: n inversions
- Batch: 3n 곱셈 + 1 역원
- **Speedup**: ~100x (inversion이 곱셈보다 훨씬 비쌈)

### Polynomial Arithmetic

```rust
impl<K: Ring> Add for Poly<K> {
    type Output = Self;

    fn add(self, rhs: Self) -> Self {
        let max_len = self.coeffs.len().max(rhs.coeffs.len());
        let mut result = vec![K::zero(); max_len];

        for (i, c) in self.coeffs.iter().enumerate() {
            result[i] = result[i] + c.clone();
        }
        for (i, c) in rhs.coeffs.iter().enumerate() {
            result[i] = result[i] + c.clone();
        }

        Poly { coeffs: result }
    }
}
```

**Scalar Multiplication**:
```rust
impl<K: Ring> Mul<K> for Poly<K> {
    type Output = Self;

    fn mul(self, scalar: K) -> Self {
        let coeffs = self.coeffs.iter()
            .map(|c| c.clone() * scalar.clone())
            .collect();
        Poly { coeffs }
    }
}
```

### Degree 계산

```rust
impl<K: Field> Poly<K> {
    pub fn degree_exact(&self) -> usize {
        // Find the highest non-zero coefficient
        for i in (0..self.coeffs.len()).rev() {
            if self.coeffs[i] != K::zero() {
                return i;
            }
        }
        0
    }
}
```

---

## 성능 분석 및 최적화

### 1. Field Operations

**Goldilocks Addition**:
```rust
// 최적화 전
fn add_slow(a: u64, b: u64) -> u64 {
    (a + b) % P
}

// 최적화 후
fn add_inner(lhs: u64, rhs: u64) -> u64 {
    let (sum, overflow) = lhs.overflowing_add(rhs);
    if overflow {
        sum.wrapping_add((1u64 << 32).wrapping_sub(1))
    } else if sum >= P {
        sum - P
    } else {
        sum
    }
}
```

**성능 향상**: ~3x (% 연산 회피)

### 2. NTT Parallelization

```rust
// 병렬화 가능 지점
for k in (0..data.len()).step_by(m2) {
    // 각 k는 독립적
    parallel::scope(|scope| {
        for chunk in data.chunks_mut(m2) {
            scope.spawn(move || {
                butterfly_operation(chunk, omega);
            });
        }
    });
}
```

**Speedup**: ~4x on 8-core CPU

### 3. Cache Optimization

**Bit-reversal 최적화**:
```rust
// Cache-friendly: 블록 단위로 처리
fn bit_reverse_permute_blocked<F>(data: &mut [F], lg_n: usize) {
    const BLOCK_SIZE: usize = 64;

    for block_i in (0..data.len()).step_by(BLOCK_SIZE) {
        for i in block_i..min(block_i + BLOCK_SIZE, data.len()) {
            let j = reverse_bits(i, lg_n);
            if i < j {
                data.swap(i, j);
            }
        }
    }
}
```

### 4. SIMD Opportunities

**Goldilocks는 SIMD-friendly**:
```rust
// AVX2: 4개의 u64를 동시에 처리
#[cfg(target_feature = "avx2")]
fn add_simd(a: [u64; 4], b: [u64; 4]) -> [u64; 4] {
    use std::arch::x86_64::*;
    unsafe {
        let a_vec = _mm256_loadu_si256(a.as_ptr() as *const __m256i);
        let b_vec = _mm256_loadu_si256(b.as_ptr() as *const __m256i);
        let sum = _mm256_add_epi64(a_vec, b_vec);
        // ... reduction logic
    }
}
```

**예상 Speedup**: ~4x for addition/subtraction

---

## 테스트 전략

### 1. Property-Based Testing

```rust
#[cfg(test)]
proptest! {
    #[test]
    fn test_field_axioms(a: F, b: F, c: F) {
        // 교환법칙
        assert_eq!(a + b, b + a);
        assert_eq!(a * b, b * a);

        // 결합법칙
        assert_eq!((a + b) + c, a + (b + c));
        assert_eq!((a * b) * c, a * (b * c));

        // 분배법칙
        assert_eq!(a * (b + c), a * b + a * c);

        // 항등원
        assert_eq!(a + F::zero(), a);
        assert_eq!(a * F::one(), a);

        // 역원
        if a != F::zero() {
            assert_eq!(a * a.inv(), F::one());
        }
    }
}
```

### 2. NTT Correctness

```rust
#[test]
fn test_ntt_correctness() {
    let n = 256;
    let lg_n = 8;

    // Random polynomial
    let poly: Vec<F> = (0..n).map(|_| F::random(&mut rng)).collect();

    // Forward NTT
    let mut ntt_result = poly.clone();
    ntt::<true, F>(&mut ntt_result, &roots, lg_n);

    // Check: NTT[k] should equal poly evaluated at ω^k
    let omega = root_of_unity(lg_n);
    for k in 0..n {
        let omega_k = omega.exp(&[k as u64]);
        let expected = evaluate_poly(&poly, omega_k);
        assert_eq!(ntt_result[k], expected);
    }

    // Inverse NTT
    ntt::<false, F>(&mut ntt_result, &roots, lg_n);
    let n_inv = F::from(n as u64).inv();
    for x in &mut ntt_result {
        *x *= n_inv;
    }

    // Should recover original
    assert_eq!(ntt_result, poly);
}
```

### 3. Benchmark Suite

```rust
#[bench]
fn bench_goldilocks_mul(b: &mut Bencher) {
    let a = F::random(&mut rng);
    let b_val = F::random(&mut rng);

    b.iter(|| {
        black_box(a * b_val)
    });
}

#[bench]
fn bench_ntt_256(b: &mut Bencher) {
    let mut data = vec![F::random(&mut rng); 256];
    let roots = precompute_roots(8);

    b.iter(|| {
        ntt::<true, F>(&mut data, &roots, 8);
    });
}
```

---

## 다음 단계

- [Theory](./theory.md) - 수학적 배경 이론
- [Practical Guide](./practical-guide.md) - 실전 사용법
- [README](./README.md) - 개요로 돌아가기

---

**마지막 업데이트**: 2025-02-05
