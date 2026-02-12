# Math Primitive 실전 가이드

이 문서는 `commonware-math`를 실제 프로젝트에서 사용하는 방법을 다룹니다.

## 목차

1. [설치 및 설정](#설치-및-설정)
2. [Field Arithmetic 사용하기](#field-arithmetic-사용하기)
3. [Polynomial Operations](#polynomial-operations)
4. [NTT for Fast Multiplication](#ntt-for-fast-multiplication)
5. [암호학 프로토콜 구현](#암호학-프로토콜-구현)
6. [성능 최적화](#성능-최적화)
7. [일반적인 문제 해결](#일반적인-문제-해결)

---

## 설치 및 설정

### Cargo.toml 설정

```toml
[dependencies]
commonware-math = "0.0.65"

# 선택적 의존성
commonware-codec = "0.0.65"  # 직렬화가 필요한 경우
commonware-parallel = "0.0.65"  # 병렬화가 필요한 경우

[features]
default = ["std"]
std = ["commonware-math/std"]
```

### Feature Flags

```toml
# No-std 환경 (embedded, WASM)
commonware-math = { version = "0.0.65", default-features = false }

# 병렬 처리 활성화
commonware-math = { version = "0.0.65", features = ["parallel"] }

# 테스트용 proptest 지원
commonware-math = { version = "0.0.65", features = ["proptest"] }
```

### 기본 Import

```rust
use commonware_math::{
    algebra::{Field, Ring, Additive, Space},
    fields::goldilocks::F,
    poly::Poly,
    ntt,
};
```

---

## Field Arithmetic 사용하기

### 1. 기본 연산

```rust
use commonware_math::fields::goldilocks::F;

fn basic_arithmetic() {
    // 생성
    let a = F::from(42u64);
    let b = F::from(17u64);

    // 덧셈/뺄셈
    let sum = a + b;
    let diff = a - b;

    // 곱셈
    let product = a * b;

    // 나눗셈 (역원 사용)
    let quotient = a * b.inv();

    println!("42 + 17 = {:?}", sum);
    println!("42 * 17 = {:?}", product);
    println!("42 / 17 = {:?}", quotient);
}
```

### 2. 항등원과 특수 값

```rust
use commonware_math::algebra::{Ring, Additive};

fn identities() {
    // 덧셈 항등원 (0)
    let zero = F::zero();
    assert_eq!(F::from(5) + zero, F::from(5));

    // 곱셈 항등원 (1)
    let one = F::one();
    assert_eq!(F::from(5) * one, F::from(5));

    // 부정 (negation)
    let a = F::from(10);
    let neg_a = -a;
    assert_eq!(a + neg_a, F::zero());
}
```

### 3. 지수 연산

```rust
use commonware_math::algebra::Ring;

fn exponentiation() {
    let base = F::from(2);

    // 2^10 = 1024
    let exp_bits = 10u64.to_le_bytes();
    let result = base.exp(&exp_bits);

    println!("2^10 = {:?}", result);

    // Fermat's Little Theorem으로 역원
    // a^(-1) = a^(p-2) mod p
    let a = F::from(7);
    let a_inv = a.inv();
    assert_eq!(a * a_inv, F::one());
}
```

### 4. Root of Unity

```rust
use commonware_math::fields::goldilocks::F;

fn roots_of_unity() {
    // 8th root of unity
    let omega_8 = F::root_of_unity(3);  // 2^3 = 8

    // 검증: ω^8 = 1
    let omega_8_to_8 = omega_8.exp(&[8u64]);
    assert_eq!(omega_8_to_8, F::one());

    // 모든 8th roots 생성
    let mut roots = Vec::new();
    let mut current = F::one();
    for _ in 0..8 {
        roots.push(current);
        current = current * omega_8;
    }

    println!("8th roots of unity: {:?}", roots);
}
```

### 5. 난수 생성

```rust
use rand_core::OsRng;
use commonware_math::algebra::Random;

fn random_field_elements() {
    let mut rng = OsRng;

    // Random field element
    let r = F::random(&mut rng);

    // Multiple random elements
    let random_vec: Vec<F> = (0..10)
        .map(|_| F::random(&mut rng))
        .collect();

    println!("Random element: {:?}", r);
}
```

---

## Polynomial Operations

### 1. Polynomial 생성 및 평가

```rust
use commonware_math::poly::Poly;
use commonware_math::fields::goldilocks::F;

fn polynomial_basics() {
    // P(x) = 1 + 2x + 3x²
    let poly = Poly::new(vec![
        F::from(1),
        F::from(2),
        F::from(3),
    ]);

    // P(5) = 1 + 2*5 + 3*25 = 1 + 10 + 75 = 86
    let x = F::from(5);
    let result = poly.eval(x);

    assert_eq!(result, F::from(86));
    println!("P(5) = {:?}", result);
}
```

### 2. Polynomial 연산

```rust
fn polynomial_arithmetic() {
    // P(x) = 1 + 2x
    let p = Poly::new(vec![F::from(1), F::from(2)]);

    // Q(x) = 3 + 4x
    let q = Poly::new(vec![F::from(3), F::from(4)]);

    // P(x) + Q(x) = 4 + 6x
    let sum = p.clone() + q.clone();

    // P(x) - Q(x) = -2 - 2x
    let diff = p.clone() - q.clone();

    // 2 * P(x) = 2 + 4x
    let scaled = p.clone() * F::from(2);

    println!("P + Q = {:?}", sum);
    println!("P - Q = {:?}", diff);
    println!("2P = {:?}", scaled);
}
```

### 3. Lagrange Interpolation

```rust
use commonware_math::poly::Interpolator;

fn lagrange_interpolation() {
    // 점들: (1, 2), (2, 5), (3, 10)
    let points = vec![
        (F::from(1), F::from(2)),
        (F::from(2), F::from(5)),
        (F::from(3), F::from(10)),
    ];

    let interpolator = Interpolator::new(points);

    // P(0) 계산 (constant term)
    let constant = interpolator.constant();

    println!("Polynomial constant: {:?}", constant);
}
```

### 4. Batch Interpolation

```rust
fn batch_interpolation() {
    // 여러 점에서 polynomial 복구
    let indices: Vec<F> = (0..10).map(|i| F::from(i)).collect();
    let values: Vec<F> = indices.iter()
        .map(|&x| x * x + F::from(1))  // y = x² + 1
        .collect();

    let points: Vec<(F, F)> = indices.into_iter()
        .zip(values.into_iter())
        .collect();

    let interpolator = Interpolator::new(points);
    let constant = interpolator.constant();

    // P(0) = 0² + 1 = 1
    assert_eq!(constant, F::from(1));
}
```

---

## NTT for Fast Multiplication

### 1. Precompute Roots

```rust
use commonware_math::fields::goldilocks::F;

fn precompute_ntt_roots(lg_n: usize) -> Vec<F> {
    let mut roots = Vec::new();

    for k in 0..lg_n {
        let root = F::root_of_unity(k + 1);
        roots.push(root);
    }

    roots
}
```

### 2. Forward NTT

```rust
use commonware_math::ntt::ntt;

fn forward_ntt_example() {
    let lg_n = 8;  // n = 256
    let n = 1 << lg_n;

    // Polynomial coefficients
    let mut coeffs: Vec<F> = (0..n)
        .map(|i| F::from(i as u64))
        .collect();

    // Precompute roots
    let roots = precompute_ntt_roots(lg_n);

    // Forward NTT
    ntt::<true, F>(&mut coeffs, &roots, lg_n);

    println!("NTT result: {:?}", &coeffs[..10]);
}
```

### 3. Inverse NTT

```rust
fn inverse_ntt_example() {
    let lg_n = 8;
    let n = 1 << lg_n;

    let mut data: Vec<F> = (0..n)
        .map(|i| F::from(i as u64))
        .collect();

    let roots = precompute_ntt_roots(lg_n);

    // Forward
    ntt::<true, F>(&mut data, &roots, lg_n);

    // Inverse
    ntt::<false, F>(&mut data, &roots, lg_n);

    // Normalize by n^(-1)
    let n_inv = F::from(n as u64).inv();
    for x in &mut data {
        *x = *x * n_inv;
    }

    // Should recover original
    for (i, &val) in data.iter().enumerate() {
        assert_eq!(val, F::from(i as u64));
    }
}
```

### 4. Fast Polynomial Multiplication

```rust
fn fast_poly_multiplication() {
    // P(x) = 1 + 2x + 3x²
    let p_coeffs = vec![F::from(1), F::from(2), F::from(3)];

    // Q(x) = 4 + 5x
    let q_coeffs = vec![F::from(4), F::from(5)];

    // Degree of result: deg(P) + deg(Q) = 2 + 1 = 3
    // Need n >= 4, use n = 4
    let lg_n = 2;
    let n = 1 << lg_n;

    // Pad to size n
    let mut p_padded = p_coeffs.clone();
    p_padded.resize(n, F::zero());

    let mut q_padded = q_coeffs.clone();
    q_padded.resize(n, F::zero());

    // Precompute roots
    let roots = precompute_ntt_roots(lg_n);

    // Forward NTT
    ntt::<true, F>(&mut p_padded, &roots, lg_n);
    ntt::<true, F>(&mut q_padded, &roots, lg_n);

    // Pointwise multiplication
    let mut result: Vec<F> = p_padded.iter()
        .zip(q_padded.iter())
        .map(|(&p, &q)| p * q)
        .collect();

    // Inverse NTT
    ntt::<false, F>(&mut result, &roots, lg_n);
    let n_inv = F::from(n as u64).inv();
    for x in &mut result {
        *x = *x * n_inv;
    }

    // R(x) = P(x) * Q(x) = 4 + 13x + 22x² + 15x³
    assert_eq!(result[0], F::from(4));
    assert_eq!(result[1], F::from(13));
    assert_eq!(result[2], F::from(22));
    assert_eq!(result[3], F::from(15));

    println!("P*Q coefficients: {:?}", result);
}
```

### 5. NTT Matrix Operations

```rust
use commonware_math::ntt::Matrix;

fn ntt_matrix_example() {
    // 3x4 matrix
    let rows = 3;
    let cols = 4;

    let data: Vec<F> = (0..rows*cols)
        .map(|i| F::from(i as u64))
        .collect();

    let matrix = Matrix::new(rows, cols, data);

    // Access element
    let elem = matrix.get(1, 2);  // row 1, col 2
    println!("Matrix[1,2] = {:?}", elem);

    // Encode using matrix (for Reed-Solomon)
    // This would typically be a generator matrix
}
```

---

## 암호학 프로토콜 구현

### 1. Shamir's Secret Sharing

```rust
use rand_core::OsRng;

fn shamirs_secret_sharing(
    secret: F,
    threshold: usize,
    num_shares: usize,
) -> Vec<(F, F)> {
    let mut rng = OsRng;

    // Create random polynomial of degree threshold-1
    // P(x) = secret + a₁x + a₂x² + ... + a_{t-1}x^(t-1)
    let mut coeffs = vec![secret];
    for _ in 1..threshold {
        coeffs.push(F::random(&mut rng));
    }

    let poly = Poly::new(coeffs);

    // Generate shares: (i, P(i)) for i = 1..n
    let shares: Vec<(F, F)> = (1..=num_shares)
        .map(|i| {
            let x = F::from(i as u64);
            let y = poly.eval(x);
            (x, y)
        })
        .collect();

    shares
}

fn recover_secret(shares: Vec<(F, F)>) -> F {
    // Use Lagrange interpolation to recover P(0)
    let interpolator = Interpolator::new(shares);
    interpolator.constant()
}

#[test]
fn test_secret_sharing() {
    let secret = F::from(12345);
    let threshold = 3;
    let num_shares = 5;

    // Create shares
    let shares = shamirs_secret_sharing(secret, threshold, num_shares);

    // Recover from any 3 shares
    let subset = shares[..3].to_vec();
    let recovered = recover_secret(subset);

    assert_eq!(recovered, secret);
    println!("Secret sharing successful!");
}
```

### 2. Reed-Solomon Encoding

```rust
fn reed_solomon_encode(
    data: Vec<F>,
    redundancy: usize,
) -> Vec<F> {
    let k = data.len();  // data symbols
    let n = k + redundancy;  // total symbols

    // Find next power of 2 >= n
    let lg_n = (n as f64).log2().ceil() as usize;
    let n_padded = 1 << lg_n;

    // Create polynomial from data
    let mut coeffs = data.clone();
    coeffs.resize(n_padded, F::zero());

    // Evaluate at n points (using NTT)
    let roots = precompute_ntt_roots(lg_n);
    ntt::<true, F>(&mut coeffs, &roots, lg_n);

    // Return first n evaluations
    coeffs.truncate(n);
    coeffs
}

fn reed_solomon_decode(
    received: Vec<Option<F>>,
    k: usize,
) -> Result<Vec<F>, &'static str> {
    // Collect available symbols
    let points: Vec<(F, F)> = received.iter()
        .enumerate()
        .filter_map(|(i, &val)| {
            val.map(|v| (F::from(i as u64), v))
        })
        .collect();

    if points.len() < k {
        return Err("Not enough symbols to decode");
    }

    // Interpolate to recover polynomial
    let interpolator = Interpolator::new(points[..k].to_vec());

    // Extract data (first k coefficients)
    // In practice, you'd need to recover all coefficients
    // This is simplified
    Ok(vec![interpolator.constant()])
}

#[test]
fn test_reed_solomon() {
    let data = vec![F::from(1), F::from(2), F::from(3), F::from(4)];
    let redundancy = 2;

    let encoded = reed_solomon_encode(data.clone(), redundancy);
    assert_eq!(encoded.len(), 6);

    // Simulate erasures
    let mut received = encoded.iter().map(|&x| Some(x)).collect::<Vec<_>>();
    received[2] = None;  // Erase symbol 2
    received[4] = None;  // Erase symbol 4

    // Decode (simplified)
    // In reality, you'd implement full interpolation
    println!("Reed-Solomon encoding successful!");
}
```

### 3. Polynomial Commitment (KZG-style)

```rust
use commonware_math::algebra::Space;

// Note: This requires elliptic curve groups
// For demonstration, we'll use a simplified version

trait CryptoGroup: Space<F> {
    fn generator() -> Self;
}

fn polynomial_commitment<G: CryptoGroup>(
    poly: &Poly<F>,
    setup: &[G],
) -> G {
    // Commit: C = [P(s)]₁ = ∑ cᵢ [s^i]₁
    let coeffs: Vec<F> = poly.coeffs().to_vec();
    G::msm(&coeffs, setup, None)
}

fn create_opening_proof<G: CryptoGroup>(
    poly: &Poly<F>,
    point: F,
    value: F,
    setup: &[G],
) -> G {
    // Compute quotient: Q(x) = (P(x) - v) / (x - z)
    // where v = P(z)

    // P(x) - v
    let mut shifted_coeffs = poly.coeffs().to_vec();
    shifted_coeffs[0] = shifted_coeffs[0] - value;

    // Divide by (x - point)
    // Simplified: in practice use polynomial division
    let quotient_poly = Poly::new(shifted_coeffs);

    polynomial_commitment(&quotient_poly, setup)
}
```

### 4. Verifiable Random Function (VRF)

```rust
use commonware_math::algebra::HashToGroup;

// Simplified VRF using hash-to-group
fn vrf_prove<G: HashToGroup>(
    secret_key: F,
    message: &[u8],
) -> (G, G) {
    // Hash message to group element
    let h = G::hash_to_group(message);

    // Compute [sk]H(m)
    let gamma = h * secret_key;

    // Generate proof (simplified)
    let proof = G::generator() * secret_key;

    (gamma, proof)
}

fn vrf_verify<G: HashToGroup>(
    public_key: G,
    message: &[u8],
    gamma: G,
    proof: G,
) -> bool {
    // Verify proof (simplified)
    // In practice, use proper NIZK proof

    let h = G::hash_to_group(message);

    // Check pairing equation (conceptual)
    // e(gamma, G) = e(H(m), pk)

    true  // Simplified
}
```

---

## 성능 최적화

### 1. Batch Operations

```rust
fn batch_field_operations() {
    let n = 1000;
    let values: Vec<F> = (0..n).map(|i| F::from(i)).collect();

    // Batch inversion (Montgomery's trick)
    let inverses = batch_inverse(&values);

    // Verify
    for (val, inv) in values.iter().zip(inverses.iter()) {
        if *val != F::zero() {
            assert_eq!(*val * *inv, F::one());
        }
    }
}

fn batch_inverse(values: &[F]) -> Vec<F> {
    let n = values.len();
    let mut products = vec![F::one(); n];

    // Forward pass
    for i in 1..n {
        products[i] = products[i-1] * values[i];
    }

    // Invert product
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

### 2. Parallel NTT

```rust
use commonware_parallel::scope;

fn parallel_ntt(
    data: &mut [F],
    roots: &[F],
    lg_n: usize,
) {
    // NTT의 외부 루프를 병렬화
    let chunk_size = 1 << (lg_n - 3);  // 8-way parallelism

    scope(|s| {
        for chunk in data.chunks_mut(chunk_size) {
            s.spawn(move |_| {
                ntt::<true, F>(chunk, roots, lg_n - 3);
            });
        }
    });
}
```

### 3. Precomputation

```rust
struct NTTContext {
    lg_n: usize,
    roots: Vec<F>,
    inv_roots: Vec<F>,
    n_inv: F,
}

impl NTTContext {
    fn new(lg_n: usize) -> Self {
        let n = 1 << lg_n;

        // Precompute forward roots
        let roots = precompute_ntt_roots(lg_n);

        // Precompute inverse roots
        let inv_roots: Vec<F> = roots.iter()
            .map(|r| r.inv())
            .collect();

        // Precompute n^(-1)
        let n_inv = F::from(n as u64).inv();

        Self { lg_n, roots, inv_roots, n_inv }
    }

    fn forward(&self, data: &mut [F]) {
        ntt::<true, F>(data, &self.roots, self.lg_n);
    }

    fn inverse(&self, data: &mut [F]) {
        ntt::<false, F>(data, &self.inv_roots, self.lg_n);
        for x in data {
            *x = *x * self.n_inv;
        }
    }
}

fn use_ntt_context() {
    let ctx = NTTContext::new(8);

    let mut data: Vec<F> = (0..256).map(|i| F::from(i)).collect();

    // Fast forward/inverse with precomputed values
    ctx.forward(&mut data);
    ctx.inverse(&mut data);

    // Verify
    for (i, &val) in data.iter().enumerate() {
        assert_eq!(val, F::from(i as u64));
    }
}
```

### 4. Cache-Friendly Layout

```rust
// Structure of Arrays (SoA) vs Array of Structures (AoS)

// AoS (less cache-friendly)
struct PointAoS {
    x: F,
    y: F,
}

// SoA (more cache-friendly)
struct PointsSoA {
    xs: Vec<F>,
    ys: Vec<F>,
}

fn process_points_soa(points: &PointsSoA) {
    // Process xs together (better cache locality)
    for x in &points.xs {
        // Process x
    }

    // Then process ys
    for y in &points.ys {
        // Process y
    }
}
```

### 5. SIMD Opportunities

```rust
// Goldilocks addition은 SIMD-friendly
#[cfg(target_arch = "x86_64")]
fn simd_add(a: &[F], b: &[F], c: &mut [F]) {
    use std::arch::x86_64::*;

    unsafe {
        // Process 4 elements at once with AVX2
        for i in (0..a.len()).step_by(4) {
            let a_vec = _mm256_loadu_si256(
                a[i..].as_ptr() as *const __m256i
            );
            let b_vec = _mm256_loadu_si256(
                b[i..].as_ptr() as *const __m256i
            );

            let sum = _mm256_add_epi64(a_vec, b_vec);

            _mm256_storeu_si256(
                c[i..].as_mut_ptr() as *mut __m256i,
                sum
            );
        }
    }
}
```

---

## 일반적인 문제 해결

### 1. Overflow 처리

```rust
fn safe_addition() {
    let a = F::from(u64::MAX - 100);
    let b = F::from(200);

    // add_inner handles overflow correctly
    let sum = a + b;

    println!("Large sum: {:?}", sum);
}
```

### 2. 올바른 Root of Unity 선택

```rust
fn choose_root_of_unity() {
    let data_size = 1000;

    // Find smallest power of 2 >= data_size
    let lg_n = (data_size as f64).log2().ceil() as usize;
    let n = 1 << lg_n;  // 1024

    // Check if lg_n is valid (must be <= 32 for Goldilocks)
    assert!(lg_n <= 32, "Data too large for Goldilocks NTT");

    let omega = F::root_of_unity(lg_n);

    println!("Using {}-th root of unity", n);
}
```

### 3. Polynomial Degree 관리

```rust
fn handle_polynomial_degree() {
    let coeffs = vec![
        F::from(1),
        F::from(2),
        F::zero(),
        F::zero(),
    ];

    let poly = Poly::new(coeffs);

    // Get exact degree (ignoring trailing zeros)
    let degree = poly.degree_exact();

    println!("Exact degree: {}", degree);  // 1, not 3
}
```

### 4. 직렬화 검증

```rust
use commonware_codec::{Encode, Decode};

fn serialize_field_element() {
    let element = F::from(42);

    // Encode
    let bytes = element.encode();

    // Decode
    let decoded = F::decode(&mut bytes.as_slice())
        .expect("Decode failed");

    assert_eq!(element, decoded);

    // Invalid value (>= P) is rejected
    let invalid_bytes = F::P.to_le_bytes();
    let result = F::decode(&mut invalid_bytes.as_slice());
    assert!(result.is_err());
}
```

### 5. Zero Polynomial 처리

```rust
fn handle_zero_polynomial() {
    // Zero polynomial
    let zero_poly = Poly::new(vec![F::zero()]);

    // Evaluation
    let result = zero_poly.eval(F::from(123));
    assert_eq!(result, F::zero());

    // Degree
    let degree = zero_poly.degree_exact();
    assert_eq!(degree, 0);
}
```

### 6. NTT 크기 제약

```rust
fn ntt_size_constraints() {
    // Maximum NTT size for Goldilocks: 2^32
    let max_lg_n = 32;

    // For practical purposes, 2^20 is already huge
    let practical_lg_n = 20;
    let n = 1 << practical_lg_n;  // 1,048,576

    println!("Practical NTT size: {}", n);

    // Memory required: n * 8 bytes = 8 MB
    println!("Memory: {} MB", n * 8 / 1024 / 1024);
}
```

---

## 통합 예제: Polynomial Commitment Scheme

```rust
use commonware_math::{
    algebra::{Field, Ring, Space},
    fields::goldilocks::F,
    poly::Poly,
};
use rand_core::OsRng;

struct KZGSetup<G> {
    powers_of_tau: Vec<G>,  // [1]₁, [τ]₁, [τ²]₁, ..., [τⁿ]₁
    degree: usize,
}

impl<G: Space<F>> KZGSetup<G> {
    fn new(degree: usize, tau: F) -> Self {
        let mut powers_of_tau = Vec::with_capacity(degree + 1);
        let generator = G::generator();

        let mut tau_power = F::one();
        for _ in 0..=degree {
            powers_of_tau.push(generator * tau_power);
            tau_power = tau_power * tau;
        }

        Self { powers_of_tau, degree }
    }

    fn commit(&self, poly: &Poly<F>) -> G {
        assert!(poly.coeffs().len() <= self.degree + 1);
        G::msm(poly.coeffs(), &self.powers_of_tau, None)
    }

    fn create_witness(
        &self,
        poly: &Poly<F>,
        point: F,
    ) -> (F, G) {
        // Evaluation
        let value = poly.eval(point);

        // Quotient: Q(x) = (P(x) - v) / (x - z)
        let mut quotient_coeffs = poly.coeffs().to_vec();
        quotient_coeffs[0] = quotient_coeffs[0] - value;

        // Simplified division by (x - point)
        // In practice, use proper polynomial division
        let quotient = Poly::new(quotient_coeffs);
        let witness = self.commit(&quotient);

        (value, witness)
    }
}

#[test]
fn test_polynomial_commitment() {
    // Setup (trusted setup in production)
    let mut rng = OsRng;
    let tau = F::random(&mut rng);
    let setup = KZGSetup::new(10, tau);

    // Commit to polynomial
    let poly = Poly::new(vec![
        F::from(1),
        F::from(2),
        F::from(3),
    ]);

    let commitment = setup.commit(&poly);

    // Create opening proof
    let point = F::from(5);
    let (value, witness) = setup.create_witness(&poly, point);

    // Verify evaluation
    let expected_value = poly.eval(point);
    assert_eq!(value, expected_value);

    println!("Polynomial commitment successful!");
}
```

---

## 디버깅 팁

### 1. Field Element 출력

```rust
fn debug_field_element() {
    let a = F::from(42);

    // Debug output
    println!("Debug: {:?}", a);

    // Raw value
    println!("Raw: {}", a.0);

    // As hex
    println!("Hex: 0x{:016x}", a.0);
}
```

### 2. Polynomial 검증

```rust
fn verify_polynomial() {
    let poly = Poly::new(vec![F::from(1), F::from(2), F::from(3)]);

    // Check degree
    println!("Degree: {}", poly.degree_exact());

    // Check evaluations at multiple points
    for i in 0..5 {
        let x = F::from(i);
        let y = poly.eval(x);
        println!("P({}) = {}", i, y.0);
    }
}
```

### 3. NTT Round-Trip Test

```rust
fn test_ntt_roundtrip(lg_n: usize) {
    let n = 1 << lg_n;
    let original: Vec<F> = (0..n).map(|i| F::from(i)).collect();

    let mut data = original.clone();
    let roots = precompute_ntt_roots(lg_n);

    // Forward
    ntt::<true, F>(&mut data, &roots, lg_n);

    // Inverse
    ntt::<false, F>(&mut data, &roots, lg_n);
    let n_inv = F::from(n as u64).inv();
    for x in &mut data {
        *x = *x * n_inv;
    }

    // Verify
    for (i, (&orig, &recovered)) in original.iter().zip(data.iter()).enumerate() {
        assert_eq!(orig, recovered, "Mismatch at index {}", i);
    }

    println!("NTT round-trip successful for n={}", n);
}
```

---

## 다음 단계

- [Code Analysis](./code-analysis.md) - 구현 세부사항
- [Theory](./theory.md) - 수학적 배경
- [README](./README.md) - 개요로 돌아가기
- [Cryptography Docs](../cryptography/README.md) - 상위 레이어 암호학

## 추가 자료

- [Commonware Examples](https://github.com/commonwarexyz/monorepo/tree/main/examples)
- [PLONKY2 Tutorial](https://github.com/mir-protocol/plonky2)
- [Reed-Solomon Codes Explained](https://en.wikiversity.org/wiki/Reed%E2%80%93Solomon_codes_for_coders)

---

**마지막 업데이트**: 2025-02-05
