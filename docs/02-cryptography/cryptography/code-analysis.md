# 코드 분석 (Code Analysis)

Commonware cryptography 프리미티브의 상세한 구현 분석입니다.

## 핵심 Trait 정의

### 1. Signer Trait

```rust
pub trait Signer {
    type Signature: Signature;

    fn sign(&self, message: &[u8]) -> Self::Signature;
    fn sign_prehashed(&self, digest: &[u8; 32]) -> Self::Signature;
}
```

**설명**:
- `sign`: 원본 메시지에 직접 서명
- `sign_prehashed`: 이미 해시된 다이제스트에 서명 (대용량 메시지 최적화)
- Associated type `Signature`로 서명 타입 지정

**사용 예시**:
```rust
let private_key = Ed25519PrivateKey::generate();
let message = b"Sign this message";
let signature = private_key.sign(message);
```

### 2. Verifier Trait

```rust
pub trait Verifier {
    type Signature: Signature;

    fn verify(&self, message: &[u8], signature: &Self::Signature) -> bool;
    fn verify_prehashed(&self, digest: &[u8; 32], signature: &Self::Signature) -> bool;
}
```

**설명**:
- `verify`: 원본 메시지와 서명 검증
- `verify_prehashed`: 해시된 다이제스트로 검증
- 검증 실패 시 `false` 반환 (패닉하지 않음)

**사용 예시**:
```rust
let public_key = private_key.public_key();
let is_valid = public_key.verify(message, &signature);
assert!(is_valid);
```

### 3. Hasher Trait

```rust
pub trait Hasher {
    fn new() -> Self;
    fn update(&mut self, data: &[u8]);
    fn finalize(self) -> [u8; 32];

    fn hash(data: &[u8]) -> [u8; 32] {
        let mut hasher = Self::new();
        hasher.update(data);
        hasher.finalize()
    }
}
```

**설명**:
- 스트리밍 해시 계산 지원
- SHA-256, Blake2b, Blake3 등 구현
- 32-byte 다이제스트 표준화

**사용 예시**:
```rust
use commonware_cryptography::{Blake3Hasher, Hasher};

let mut hasher = Blake3Hasher::new();
hasher.update(b"Part 1");
hasher.update(b"Part 2");
let digest = hasher.finalize();
```

### 4. Digestible Trait

```rust
pub trait Digestible {
    fn digest<H: Hasher>(&self) -> [u8; 32];
}
```

**설명**:
- 구조체를 해시 가능한 형태로 변환
- 결정론적 직렬화 보장
- 서명 전 구조체 해싱에 사용

**구현 예시**:
```rust
use commonware_codec::Encode;
use commonware_cryptography::Digestible;

#[derive(Encode)]
struct Transaction {
    sender: [u8; 32],
    receiver: [u8; 32],
    amount: u64,
}

impl Digestible for Transaction {
    fn digest<H: Hasher>(&self) -> [u8; 32] {
        let bytes = self.encode();
        H::hash(&bytes)
    }
}
```

### 5. PrivateKey & PublicKey Traits

```rust
pub trait PrivateKey: Signer + Sized {
    type PublicKey: PublicKey;

    fn generate() -> Self;
    fn from_bytes(bytes: &[u8]) -> Result<Self, Error>;
    fn to_bytes(&self) -> Vec<u8>;
    fn public_key(&self) -> Self::PublicKey;
}

pub trait PublicKey: Verifier + Sized {
    fn from_bytes(bytes: &[u8]) -> Result<Self, Error>;
    fn to_bytes(&self) -> Vec<u8>;
}
```

**설명**:
- `PrivateKey`: 개인키 생성, 직렬화, 공개키 추출
- `PublicKey`: 공개키 직렬화/역직렬화
- 타입 안전성을 위한 관련 타입 사용

## Ed25519 구현

### 구조체 정의

```rust
pub struct Ed25519PrivateKey([u8; 32]);
pub struct Ed25519PublicKey([u8; 32]);
pub struct Ed25519Signature([u8; 64]);
```

### 키 생성

```rust
impl Ed25519PrivateKey {
    pub fn generate() -> Self {
        let mut rng = rand::rngs::OsRng;
        let secret = ed25519_dalek::SecretKey::generate(&mut rng);
        Self(secret.to_bytes())
    }
}
```

**특징**:
- `OsRng`: 운영체제 수준의 암호학적 난수 생성기
- 32-byte 무작위 시드 생성
- Zeroize on drop으로 메모리 보안

### 서명 생성

```rust
impl Signer for Ed25519PrivateKey {
    type Signature = Ed25519Signature;

    fn sign(&self, message: &[u8]) -> Self::Signature {
        let secret = ed25519_dalek::SecretKey::from_bytes(&self.0).unwrap();
        let public = ed25519_dalek::PublicKey::from(&secret);
        let keypair = ed25519_dalek::Keypair { secret, public };

        let signature = keypair.sign(message);
        Ed25519Signature(signature.to_bytes())
    }
}
```

**내부 동작**:
1. 개인키에서 공개키 유도
2. Edwards-curve 포인트 연산
3. 64-byte 서명 생성 (R || s 형식)

### 서명 검증

```rust
impl Verifier for Ed25519PublicKey {
    type Signature = Ed25519Signature;

    fn verify(&self, message: &[u8], signature: &Self::Signature) -> bool {
        let public = ed25519_dalek::PublicKey::from_bytes(&self.0);
        let sig = ed25519_dalek::Signature::from_bytes(&signature.0);

        match (public, sig) {
            (Ok(pk), Ok(s)) => pk.verify(message, &s).is_ok(),
            _ => false,
        }
    }
}
```

**검증 과정**:
1. 공개키로부터 Edwards-curve 포인트 복원
2. 서명에서 R, s 추출
3. 등식 검증: `R == s*G - H(R,A,M)*A`

## BLS12-381 구현

### 기본 구조

```rust
pub struct BlsPrivateKey {
    scalar: Fr,  // Scalar field element
}

pub struct BlsPublicKey {
    point: G1Projective,  // G1 curve point
}

pub struct BlsSignature {
    point: G2Projective,  // G2 curve point
}
```

### Pairing 기반 서명

```rust
impl Signer for BlsPrivateKey {
    type Signature = BlsSignature;

    fn sign(&self, message: &[u8]) -> Self::Signature {
        // Hash to G2
        let h = hash_to_g2(message);

        // Signature = H(m)^sk
        let sig_point = h * self.scalar;

        BlsSignature { point: sig_point }
    }
}
```

**수학적 원리**:
- 서명: `σ = H(m)^sk` (G2에서)
- 검증: `e(g1, σ) == e(pk, H(m))`
- Pairing: `e: G1 × G2 → GT`

### 서명 검증

```rust
impl Verifier for BlsPublicKey {
    type Signature = BlsSignature;

    fn verify(&self, message: &[u8], signature: &Self::Signature) -> bool {
        let g1 = G1Projective::generator();
        let h = hash_to_g2(message);

        // e(g1, σ) == e(pk, H(m))
        let lhs = pairing(&g1, &signature.point);
        let rhs = pairing(&self.point, &h);

        lhs == rhs
    }
}
```

### Multisig (서명 집계)

```rust
pub fn aggregate_signatures(signatures: &[BlsSignature]) -> BlsSignature {
    let mut aggregated = G2Projective::identity();

    for sig in signatures {
        aggregated += sig.point;
    }

    BlsSignature { point: aggregated }
}

pub fn aggregate_verify(
    public_keys: &[BlsPublicKey],
    messages: &[&[u8]],
    signature: &BlsSignature,
) -> bool {
    assert_eq!(public_keys.len(), messages.len());

    let g1 = G1Projective::generator();
    let mut lhs = pairing(&g1, &signature.point);

    let mut rhs = Gt::identity();
    for (pk, msg) in public_keys.iter().zip(messages) {
        let h = hash_to_g2(msg);
        rhs *= pairing(&pk.point, &h);
    }

    lhs == rhs
}
```

**집계 검증 수식**:
```
e(g1, Σσi) == Πe(pki, H(mi))
```

### Threshold Signatures (임계값 서명)

```rust
pub struct ThresholdSignature {
    threshold: usize,
    participants: Vec<usize>,
    shares: Vec<BlsSignature>,
}

impl ThresholdSignature {
    pub fn combine(
        threshold: usize,
        partial_sigs: &[(usize, BlsSignature)],
    ) -> Result<BlsSignature, Error> {
        if partial_sigs.len() < threshold {
            return Err(Error::InsufficientShares);
        }

        let mut combined = G2Projective::identity();

        for (i, sig) in partial_sigs {
            let lambda = lagrange_coefficient(*i, partial_sigs);
            combined += sig.point * lambda;
        }

        Ok(BlsSignature { point: combined })
    }
}

fn lagrange_coefficient(i: usize, shares: &[(usize, BlsSignature)]) -> Fr {
    let mut num = Fr::one();
    let mut den = Fr::one();

    let i_fr = Fr::from(i as u64);

    for (j, _) in shares {
        if *j != i {
            let j_fr = Fr::from(*j as u64);
            num *= j_fr;
            den *= j_fr - i_fr;
        }
    }

    num * den.invert().unwrap()
}
```

**Lagrange 보간 공식**:
```
λi = Πj≠i (j / (j - i))
σ = Πi σi^λi
```

### Distributed Key Generation (DKG)

```rust
pub struct DkgParticipant {
    id: usize,
    threshold: usize,
    num_participants: usize,
    secret_poly: Vec<Fr>,  // Secret polynomial coefficients
    public_poly: Vec<G1Projective>,  // Public commitments
}

impl DkgParticipant {
    pub fn new(id: usize, threshold: usize, num_participants: usize) -> Self {
        let mut rng = rand::thread_rng();

        // Generate random polynomial of degree (threshold - 1)
        let secret_poly: Vec<Fr> = (0..threshold)
            .map(|_| Fr::random(&mut rng))
            .collect();

        // Commit to polynomial in G1
        let g1 = G1Projective::generator();
        let public_poly: Vec<G1Projective> = secret_poly
            .iter()
            .map(|coeff| g1 * coeff)
            .collect();

        Self {
            id,
            threshold,
            num_participants,
            secret_poly,
            public_poly,
        }
    }

    pub fn generate_shares(&self) -> Vec<(usize, Fr)> {
        (1..=self.num_participants)
            .map(|j| {
                let share = self.evaluate_polynomial(j);
                (j, share)
            })
            .collect()
    }

    fn evaluate_polynomial(&self, x: usize) -> Fr {
        let x_fr = Fr::from(x as u64);
        let mut result = Fr::zero();
        let mut x_pow = Fr::one();

        for coeff in &self.secret_poly {
            result += *coeff * x_pow;
            x_pow *= x_fr;
        }

        result
    }

    pub fn verify_share(&self, participant_id: usize, share: Fr) -> bool {
        let x = Fr::from(participant_id as u64);
        let g1 = G1Projective::generator();

        // Compute g1^share
        let lhs = g1 * share;

        // Compute Πi (Ci)^(x^i)
        let mut rhs = G1Projective::identity();
        let mut x_pow = Fr::one();

        for commitment in &self.public_poly {
            rhs += *commitment * x_pow;
            x_pow *= x;
        }

        lhs == rhs
    }
}

pub struct DkgProtocol {
    participants: Vec<DkgParticipant>,
    shares_received: HashMap<usize, Vec<(usize, Fr)>>,
}

impl DkgProtocol {
    pub fn run(threshold: usize, num_participants: usize) -> Result<Vec<BlsPrivateKey>, Error> {
        // Phase 1: Generate and broadcast commitments
        let mut participants = Vec::new();
        for i in 1..=num_participants {
            let participant = DkgParticipant::new(i, threshold, num_participants);
            participants.push(participant);
        }

        // Phase 2: Distribute shares
        let mut all_shares: HashMap<usize, Vec<Fr>> = HashMap::new();
        for participant in &participants {
            let shares = participant.generate_shares();
            for (recipient_id, share) in shares {
                all_shares.entry(recipient_id).or_insert_with(Vec::new).push(share);
            }
        }

        // Phase 3: Verify and combine shares
        let mut private_keys = Vec::new();
        for i in 1..=num_participants {
            let shares = &all_shares[&i];

            // Verify each share
            for (j, participant) in participants.iter().enumerate() {
                if !participant.verify_share(i, shares[j]) {
                    return Err(Error::InvalidShare);
                }
            }

            // Combine shares to get private key share
            let mut sk_share = Fr::zero();
            for share in shares {
                sk_share += share;
            }

            private_keys.push(BlsPrivateKey { scalar: sk_share });
        }

        Ok(private_keys)
    }
}
```

**DKG 프로토콜 단계**:
1. **Setup**: 각 참여자가 무작위 다항식 생성
2. **Share Distribution**: 다항식 평가 결과를 다른 참여자에게 전송
3. **Verification**: Feldman VSS로 공유 검증
4. **Combination**: 모든 공유를 합산하여 개인키 조각 생성

### Resharing (키 재분배)

```rust
pub fn reshare(
    old_threshold: usize,
    new_threshold: usize,
    old_shares: &[(usize, BlsPrivateKey)],
    new_participants: usize,
) -> Result<Vec<BlsPrivateKey>, Error> {
    // Recover the secret using old shares
    let secret = recover_secret(old_threshold, old_shares)?;

    // Generate new polynomial with same constant term (secret)
    let mut rng = rand::thread_rng();
    let mut new_poly = vec![secret];
    for _ in 1..new_threshold {
        new_poly.push(Fr::random(&mut rng));
    }

    // Generate new shares
    let new_shares: Vec<BlsPrivateKey> = (1..=new_participants)
        .map(|i| {
            let x = Fr::from(i as u64);
            let mut share = Fr::zero();
            let mut x_pow = Fr::one();

            for coeff in &new_poly {
                share += *coeff * x_pow;
                x_pow *= x;
            }

            BlsPrivateKey { scalar: share }
        })
        .collect();

    Ok(new_shares)
}
```

## Secp256r1 구현

### 구조체 정의

```rust
pub struct Secp256r1PrivateKey {
    scalar: p256::Scalar,
}

pub struct Secp256r1PublicKey {
    point: p256::AffinePoint,
}

pub struct Secp256r1Signature {
    r: p256::Scalar,
    s: p256::Scalar,
}
```

### ECDSA 서명

```rust
impl Signer for Secp256r1PrivateKey {
    type Signature = Secp256r1Signature;

    fn sign(&self, message: &[u8]) -> Self::Signature {
        use p256::ecdsa::{SigningKey, Signature};
        use p256::elliptic_curve::rand_core::OsRng;

        let signing_key = SigningKey::from_bytes(&self.scalar.to_bytes()).unwrap();
        let signature: Signature = signing_key.sign(message);

        Self::Signature::from_bytes(&signature.to_bytes())
    }
}
```

**ECDSA 알고리즘**:
1. 난수 k 생성
2. R = k·G, r = R.x mod n
3. s = k^(-1)·(H(m) + r·sk) mod n
4. 서명 = (r, s)

### ECDSA 검증

```rust
impl Verifier for Secp256r1PublicKey {
    type Signature = Secp256r1Signature;

    fn verify(&self, message: &[u8], signature: &Self::Signature) -> bool {
        use p256::ecdsa::{VerifyingKey, Signature};

        let verifying_key = VerifyingKey::from_affine(self.point).unwrap();
        let sig = Signature::from_bytes(&signature.to_bytes()).unwrap();

        verifying_key.verify(message, &sig).is_ok()
    }
}
```

**검증 과정**:
1. w = s^(-1) mod n
2. u1 = H(m)·w mod n
3. u2 = r·w mod n
4. (x, y) = u1·G + u2·Q
5. 검증: x mod n == r

## Handshake Protocol

### 프로토콜 구조

```rust
pub struct HandshakeInitiator<S: Signer> {
    static_private: S,
    ephemeral_private: S,
}

pub struct HandshakeResponder<S: Signer> {
    static_private: S,
    ephemeral_private: S,
}

pub struct HandshakeState {
    chain_key: [u8; 32],
    handshake_hash: [u8; 32],
}
```

### Noise Protocol Pattern

```rust
impl<S: Signer> HandshakeInitiator<S> {
    pub fn initiate(&mut self) -> Vec<u8> {
        // -> e
        let ephemeral_public = self.ephemeral_private.public_key();

        let mut state = HandshakeState::new();
        state.mix_hash(&ephemeral_public.to_bytes());

        ephemeral_public.to_bytes()
    }

    pub fn process_response(&mut self, response: &[u8]) -> Result<[u8; 32], Error> {
        // <- e, ee, se
        let responder_ephemeral = S::PublicKey::from_bytes(response)?;

        // ECDH: ee
        let ee = self.ephemeral_private.diffie_hellman(&responder_ephemeral);

        // ECDH: se
        let se = self.static_private.diffie_hellman(&responder_ephemeral);

        // Derive shared secret
        let shared_secret = derive_key(&ee, &se);

        Ok(shared_secret)
    }
}
```

**프로토콜 흐름**:
```
Initiator                           Responder
---------                           ---------
e (ephemeral public) ───────────────>
                      <─────────────── e, ee, se

Final keys derived from: ee, es, se, ss
```

### 키 유도 함수

```rust
fn derive_key(inputs: &[&[u8]]) -> [u8; 32] {
    use hkdf::Hkdf;
    use sha2::Sha256;

    let mut combined = Vec::new();
    for input in inputs {
        combined.extend_from_slice(input);
    }

    let hk = Hkdf::<Sha256>::new(None, &combined);
    let mut okm = [0u8; 32];
    hk.expand(b"commonware-handshake", &mut okm).unwrap();

    okm
}
```

## 성능 최적화

### Parallel Processing

```rust
use commonware_parallel::rayon::prelude::*;

pub fn batch_verify(
    public_keys: &[BlsPublicKey],
    messages: &[&[u8]],
    signatures: &[BlsSignature],
) -> Vec<bool> {
    public_keys
        .par_iter()
        .zip(messages.par_iter())
        .zip(signatures.par_iter())
        .map(|((pk, msg), sig)| pk.verify(msg, sig))
        .collect()
}
```

### Caching

```rust
use std::sync::Arc;
use lru::LruCache;

pub struct VerificationCache {
    cache: Arc<Mutex<LruCache<[u8; 64], bool>>>,
}

impl VerificationCache {
    pub fn verify_cached(
        &self,
        pk: &BlsPublicKey,
        msg: &[u8],
        sig: &BlsSignature,
    ) -> bool {
        let key = compute_cache_key(pk, msg, sig);

        if let Some(&result) = self.cache.lock().unwrap().get(&key) {
            return result;
        }

        let result = pk.verify(msg, sig);
        self.cache.lock().unwrap().put(key, result);
        result
    }
}
```

## 에러 처리

```rust
#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("Invalid key format")]
    InvalidKey,

    #[error("Invalid signature format")]
    InvalidSignature,

    #[error("Verification failed")]
    VerificationFailed,

    #[error("Insufficient shares for threshold: need {threshold}, got {actual}")]
    InsufficientShares { threshold: usize, actual: usize },

    #[error("Invalid DKG share")]
    InvalidShare,

    #[error("Codec error: {0}")]
    Codec(#[from] commonware_codec::Error),
}
```

## 테스트

```rust
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_ed25519_sign_verify() {
        let (sk, pk) = Ed25519::generate();
        let msg = b"test message";
        let sig = sk.sign(msg);
        assert!(pk.verify(msg, &sig));
    }

    #[test]
    fn test_bls_aggregate() {
        let keys: Vec<_> = (0..10).map(|_| BlsPrivateKey::generate()).collect();
        let msg = b"aggregate this";

        let signatures: Vec<_> = keys.iter().map(|sk| sk.sign(msg)).collect();
        let aggregated = aggregate_signatures(&signatures);

        let public_keys: Vec<_> = keys.iter().map(|sk| sk.public_key()).collect();
        let messages = vec![msg.as_ref(); 10];

        assert!(aggregate_verify(&public_keys, &messages, &aggregated));
    }

    #[test]
    fn test_threshold_signature() {
        let threshold = 3;
        let num_participants = 5;

        let shares = DkgProtocol::run(threshold, num_participants).unwrap();
        let msg = b"threshold message";

        let partial_sigs: Vec<_> = shares[0..3]
            .iter()
            .enumerate()
            .map(|(i, sk)| (i + 1, sk.sign(msg)))
            .collect();

        let combined = ThresholdSignature::combine(threshold, &partial_sigs).unwrap();

        // Derive group public key
        let group_pk = derive_group_public_key(&shares);
        assert!(group_pk.verify(msg, &combined));
    }
}
```

## 다음 단계

- [이론적 배경](./theory.md): 암호학 이론 및 수학
- [실용 가이드](./practical-guide.md): 실제 사용 예시
