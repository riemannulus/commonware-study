# 실용 가이드 (Practical Guide)

Commonware cryptography 프리미티브의 실제 사용 가이드입니다.

## 목차
1. [올바른 암호화 스킴 선택](#올바른-암호화-스킴-선택)
2. [기본 사용법](#기본-사용법)
3. [고급 사용 사례](#고급-사용-사례)
4. [키 관리 모범 사례](#키-관리-모범-사례)
5. [성능 최적화](#성능-최적화)
6. [일반적인 함정 및 해결책](#일반적인-함정-및-해결책)
7. [통합 예시](#통합-예시)

---

## 올바른 암호화 스킴 선택

### 의사결정 플로우차트

```
서명이 필요한가?
│
├─ 예 → 여러 서명자?
│       │
│       ├─ 아니오 → Ed25519 (빠르고 간단)
│       │
│       └─ 예 → 서명 집계 필요?
│               │
│               ├─ 예 → BLS12-381 Multisig
│               │
│               └─ 아니오 → 임계값 서명 필요?
│                          │
│                          ├─ 예 → BLS12-381 Threshold
│                          │
│                          └─ 아니오 → 하드웨어 요구사항?
│                                     │
│                                     ├─ NIST/HSM → Secp256r1
│                                     │
│                                     └─ 그 외 → Ed25519
│
└─ 아니오 → 해싱/검증 전용 → Hasher trait 사용
```

### 스킴 비교표

| 요구사항 | 추천 스킴 | 이유 |
|----------|-----------|------|
| 단일 서명, 최고 성능 | **Ed25519** | 가장 빠른 서명/검증 |
| 다중 서명자, 공간 효율 | **BLS12-381 Multisig** | 서명 집계로 크기 절약 |
| 분산 합의, t-of-n 서명 | **BLS12-381 Threshold** | 견고한 임계값 서명 |
| NIST 표준 준수 | **Secp256r1** | 규제 요구사항 충족 |
| 하드웨어 보안 모듈 | **Secp256r1** | 광범위한 HSM 지원 |
| DKG 필요 | **BLS12-381 DKG** | 신뢰할 수 있는 딜러 불필요 |

### 성능 특성

| 작업 | Ed25519 | BLS12-381 | Secp256r1 |
|------|---------|-----------|-----------|
| 키 생성 | ~50 μs | ~200 μs | ~80 μs |
| 서명 생성 | ~60 μs | ~500 μs | ~200 μs |
| 서명 검증 | ~180 μs | ~1.5 ms | ~400 μs |
| 배치 검증 (100개) | ~50 μs/sig | ~800 μs/sig | ~250 μs/sig |
| 서명 크기 | 64 bytes | 48 bytes | 64 bytes |
| 공개키 크기 | 32 bytes | 96 bytes | 33 bytes |

---

## 기본 사용법

### 1. Ed25519 - 단일 서명자

```rust
use commonware_cryptography::{Ed25519, Signer, Verifier, PrivateKey, PublicKey};

fn basic_signing_example() {
    // 키 생성
    let private_key = Ed25519::generate();
    let public_key = private_key.public_key();

    // 메시지 서명
    let message = b"Hello, Commonware!";
    let signature = private_key.sign(message);

    // 서명 검증
    assert!(public_key.verify(message, &signature));
    println!("서명 검증 성공!");

    // 직렬화
    let pk_bytes = public_key.to_bytes();
    let sig_bytes = signature.to_bytes();

    // 역직렬화
    let public_key_loaded = Ed25519PublicKey::from_bytes(&pk_bytes).unwrap();
    let signature_loaded = Ed25519Signature::from_bytes(&sig_bytes).unwrap();

    // 검증 재시도
    assert!(public_key_loaded.verify(message, &signature_loaded));
}
```

### 2. 구조체 서명 (Digestible)

```rust
use commonware_cryptography::{Digestible, Hasher, Blake3Hasher};
use commonware_codec::{Encode, Decode};

#[derive(Encode, Decode)]
struct Transaction {
    from: [u8; 32],
    to: [u8; 32],
    amount: u64,
    nonce: u64,
}

impl Digestible for Transaction {
    fn digest<H: Hasher>(&self) -> [u8; 32] {
        let bytes = self.encode();
        H::hash(&bytes)
    }
}

fn sign_transaction(tx: &Transaction, private_key: &Ed25519PrivateKey) -> Ed25519Signature {
    let digest = tx.digest::<Blake3Hasher>();
    private_key.sign_prehashed(&digest)
}

fn verify_transaction(
    tx: &Transaction,
    signature: &Ed25519Signature,
    public_key: &Ed25519PublicKey,
) -> bool {
    let digest = tx.digest::<Blake3Hasher>();
    public_key.verify_prehashed(&digest, signature)
}
```

### 3. BLS12-381 Multisig

```rust
use commonware_cryptography::bls::{BlsPrivateKey, BlsPublicKey, aggregate_signatures};

fn multisig_example() {
    // 3명의 서명자
    let signers: Vec<BlsPrivateKey> = (0..3)
        .map(|_| BlsPrivateKey::generate())
        .collect();

    let message = b"Multisig message";

    // 각자 서명 생성
    let signatures: Vec<_> = signers
        .iter()
        .map(|sk| sk.sign(message))
        .collect();

    // 서명 집계
    let aggregated_sig = aggregate_signatures(&signatures);

    // 공개키도 집계
    let public_keys: Vec<_> = signers
        .iter()
        .map(|sk| sk.public_key())
        .collect();

    // 집계된 서명 검증
    let aggregated_pk = aggregate_public_keys(&public_keys);
    assert!(aggregated_pk.verify(message, &aggregated_sig));

    println!("Multisig 검증 성공!");
    println!("3개 서명 → 1개 집계 서명 (48 bytes)");
}
```

### 4. 해싱

```rust
use commonware_cryptography::{Hasher, Blake3Hasher, Sha256Hasher};

fn hashing_examples() {
    // 단일 해시
    let data = b"Hash this data";
    let digest = Blake3Hasher::hash(data);
    println!("Blake3 digest: {:?}", digest);

    // 스트리밍 해시 (대용량 데이터)
    let mut hasher = Blake3Hasher::new();
    hasher.update(b"Part 1");
    hasher.update(b"Part 2");
    hasher.update(b"Part 3");
    let final_digest = hasher.finalize();

    // SHA-256 사용
    let sha_digest = Sha256Hasher::hash(data);

    // 해시 체인
    let h1 = Blake3Hasher::hash(b"first");
    let h2 = Blake3Hasher::hash(&h1);
    let h3 = Blake3Hasher::hash(&h2);
    println!("체인 해시: {:?}", h3);
}
```

---

## 고급 사용 사례

### 1. Threshold Signatures (3-of-5)

```rust
use commonware_cryptography::bls::{DkgProtocol, ThresholdSignature};

fn threshold_signature_example() -> Result<(), Error> {
    let threshold = 3;
    let num_participants = 5;

    // DKG로 키 분산 생성
    println!("DKG 프로토콜 실행 중...");
    let private_key_shares = DkgProtocol::run(threshold, num_participants)?;

    // 그룹 공개키 유도
    let group_public_key = derive_group_public_key(&private_key_shares);

    // 메시지 서명 (참여자 1, 2, 3만 참여)
    let message = b"Threshold message";
    let participants = vec![0, 1, 2]; // 인덱스

    let partial_signatures: Vec<_> = participants
        .iter()
        .map(|&i| {
            let sig = private_key_shares[i].sign(message);
            (i + 1, sig) // ID는 1부터 시작
        })
        .collect();

    // 부분 서명 결합
    let combined_signature = ThresholdSignature::combine(
        threshold,
        &partial_signatures,
    )?;

    // 그룹 공개키로 검증
    assert!(group_public_key.verify(message, &combined_signature));

    println!("Threshold signature 검증 성공!");
    println!("3명의 참여자가 5명 중 서명 생성");

    Ok(())
}

// 참여자가 변경되어도 다시 서명 가능
fn different_participants_sign() -> Result<(), Error> {
    let threshold = 3;
    let num_participants = 5;

    let private_key_shares = DkgProtocol::run(threshold, num_participants)?;
    let group_public_key = derive_group_public_key(&private_key_shares);

    let message = b"Another message";

    // 이번에는 참여자 2, 3, 4가 서명
    let participants = vec![1, 2, 3]; // 인덱스

    let partial_signatures: Vec<_> = participants
        .iter()
        .map(|&i| (i + 1, private_key_shares[i].sign(message)))
        .collect();

    let combined_signature = ThresholdSignature::combine(
        threshold,
        &partial_signatures,
    )?;

    // 같은 그룹 공개키로 검증
    assert!(group_public_key.verify(message, &combined_signature));

    println!("다른 참여자 조합으로도 검증 성공!");

    Ok(())
}
```

### 2. Distributed Key Generation (DKG)

```rust
use commonware_cryptography::bls::{DkgParticipant, DkgProtocol};
use std::collections::HashMap;

fn dkg_detailed_example() -> Result<(), Error> {
    let threshold = 3;
    let num_participants = 5;

    // Phase 1: 각 참여자가 setup
    let mut participants = Vec::new();
    for id in 1..=num_participants {
        let participant = DkgParticipant::new(id, threshold, num_participants);
        participants.push(participant);
    }

    println!("Phase 1: {} 참여자 초기화 완료", num_participants);

    // Phase 2: 공유 생성 및 분배
    let mut received_shares: HashMap<usize, Vec<(usize, Fr)>> = HashMap::new();

    for participant in &participants {
        let shares = participant.generate_shares();

        for (recipient_id, share) in shares {
            received_shares
                .entry(recipient_id)
                .or_insert_with(Vec::new)
                .push((participant.id, share));
        }
    }

    println!("Phase 2: 공유 분배 완료");

    // Phase 3: 공유 검증
    let mut verified_shares: HashMap<usize, Vec<Fr>> = HashMap::new();

    for (recipient_id, shares) in received_shares {
        let mut valid_shares = Vec::new();

        for (sender_id, share) in shares {
            let sender = &participants[sender_id - 1];

            if sender.verify_share(recipient_id, share) {
                valid_shares.push(share);
            } else {
                eprintln!("경고: 참여자 {}로부터의 공유 검증 실패", sender_id);
                return Err(Error::InvalidShare);
            }
        }

        verified_shares.insert(recipient_id, valid_shares);
    }

    println!("Phase 3: 모든 공유 검증 완료");

    // Phase 4: 개인키 공유 계산
    let mut private_key_shares = Vec::new();

    for id in 1..=num_participants {
        let shares = &verified_shares[&id];

        let mut combined_share = Fr::zero();
        for share in shares {
            combined_share += share;
        }

        private_key_shares.push(BlsPrivateKey {
            scalar: combined_share,
        });
    }

    println!("Phase 4: 개인키 공유 생성 완료");

    // 검증: threshold 서명 테스트
    let message = b"DKG test message";
    let partial_sigs: Vec<_> = (0..threshold)
        .map(|i| (i + 1, private_key_shares[i].sign(message)))
        .collect();

    let combined = ThresholdSignature::combine(threshold, &partial_sigs)?;
    let group_pk = derive_group_public_key(&private_key_shares);

    assert!(group_pk.verify(message, &combined));
    println!("DKG 성공! Threshold 서명 검증 완료");

    Ok(())
}
```

### 3. Resharing (키 재분배)

```rust
use commonware_cryptography::bls::reshare;

fn resharing_example() -> Result<(), Error> {
    // 초기 설정: 3-of-5 스킴
    let old_threshold = 3;
    let old_num_participants = 5;

    let old_shares = DkgProtocol::run(old_threshold, old_num_participants)?;
    let original_group_pk = derive_group_public_key(&old_shares);

    println!("초기 설정: {}-of-{}", old_threshold, old_num_participants);

    // 메시지 서명 (재분배 전)
    let message = b"Message before resharing";
    let old_partial_sigs: Vec<_> = (0..old_threshold)
        .map(|i| (i + 1, old_shares[i].sign(message)))
        .collect();

    let old_sig = ThresholdSignature::combine(old_threshold, &old_partial_sigs)?;
    assert!(original_group_pk.verify(message, &old_sig));

    // 재분배: 4-of-7로 변경
    let new_threshold = 4;
    let new_num_participants = 7;

    println!("재분배 시작: {}-of-{}로 변경", new_threshold, new_num_participants);

    let old_shares_for_resharing: Vec<_> = (0..old_threshold)
        .map(|i| (i + 1, old_shares[i].clone()))
        .collect();

    let new_shares = reshare(
        old_threshold,
        new_threshold,
        &old_shares_for_resharing,
        new_num_participants,
    )?;

    println!("재분배 완료!");

    // 새 공유로 서명 (같은 그룹 키)
    let new_message = b"Message after resharing";
    let new_partial_sigs: Vec<_> = (0..new_threshold)
        .map(|i| (i + 1, new_shares[i].sign(new_message)))
        .collect();

    let new_sig = ThresholdSignature::combine(new_threshold, &new_partial_sigs)?;

    // 중요: 그룹 공개키는 동일해야 함
    let new_group_pk = derive_group_public_key(&new_shares);
    assert_eq!(
        original_group_pk.to_bytes(),
        new_group_pk.to_bytes(),
        "그룹 공개키는 재분배 후에도 동일해야 함"
    );

    assert!(new_group_pk.verify(new_message, &new_sig));

    println!("재분배 검증 완료!");
    println!("- 그룹 공개키 유지됨");
    println!("- 새로운 threshold/참여자로 서명 가능");

    Ok(())
}
```

### 4. Aggregate Verification (다중 메시지)

```rust
use commonware_cryptography::bls::aggregate_verify;

fn aggregate_verify_example() {
    // 여러 서명자가 각자 다른 메시지 서명
    let signers: Vec<_> = (0..5)
        .map(|_| BlsPrivateKey::generate())
        .collect();

    let messages = vec![
        b"Message 1".as_ref(),
        b"Message 2".as_ref(),
        b"Message 3".as_ref(),
        b"Message 4".as_ref(),
        b"Message 5".as_ref(),
    ];

    // 각 서명자가 자신의 메시지 서명
    let signatures: Vec<_> = signers
        .iter()
        .zip(messages.iter())
        .map(|(sk, msg)| sk.sign(msg))
        .collect();

    let public_keys: Vec<_> = signers
        .iter()
        .map(|sk| sk.public_key())
        .collect();

    // 서명 집계
    let aggregated_sig = aggregate_signatures(&signatures);

    // 집계 검증 (한 번의 pairing으로 모두 검증)
    assert!(aggregate_verify(&public_keys, &messages, &aggregated_sig));

    println!("5개 서명 집계 검증 성공!");
    println!("공간 절약: {} bytes → 48 bytes", 48 * 5);
}
```

### 5. Handshake Protocol

```rust
use commonware_cryptography::handshake::{HandshakeInitiator, HandshakeResponder};

fn handshake_example() -> Result<[u8; 32], Error> {
    // Initiator setup
    let initiator_static_key = Ed25519::generate();
    let initiator_ephemeral_key = Ed25519::generate();

    let mut initiator = HandshakeInitiator::new(
        initiator_static_key,
        initiator_ephemeral_key,
    );

    // Responder setup
    let responder_static_key = Ed25519::generate();
    let responder_ephemeral_key = Ed25519::generate();

    let mut responder = HandshakeResponder::new(
        responder_static_key,
        responder_ephemeral_key,
    );

    // Message 1: Initiator → Responder (ephemeral public key)
    let msg1 = initiator.initiate();
    println!("→ Initiator가 ephemeral key 전송");

    // Message 2: Responder → Initiator (ephemeral + DH)
    let msg2 = responder.respond(&msg1)?;
    println!("← Responder가 ephemeral key 및 DH 전송");

    // Finalize: 양측이 공유 비밀 유도
    let initiator_shared = initiator.finalize(&msg2)?;
    let responder_shared = responder.finalize()?;

    // 검증: 공유 비밀 일치
    assert_eq!(initiator_shared, responder_shared);
    println!("✓ Handshake 완료! 공유 비밀 설정됨");

    Ok(initiator_shared)
}

// 세션 키 유도
fn derive_session_keys(shared_secret: &[u8; 32]) -> ([u8; 32], [u8; 32]) {
    use hkdf::Hkdf;
    use sha2::Sha256;

    let hk = Hkdf::<Sha256>::new(None, shared_secret);

    let mut tx_key = [0u8; 32];
    let mut rx_key = [0u8; 32];

    hk.expand(b"tx-key", &mut tx_key).unwrap();
    hk.expand(b"rx-key", &mut rx_key).unwrap();

    (tx_key, rx_key)
}
```

---

## 키 관리 모범 사례

### 1. 키 생성

```rust
use zeroize::Zeroize;

// ✅ 올바른 방법
fn generate_key_securely() -> Ed25519PrivateKey {
    // 암호학적으로 안전한 난수 생성기 사용
    let private_key = Ed25519PrivateKey::generate();
    private_key
}

// ❌ 잘못된 방법
fn generate_key_insecurely() -> Ed25519PrivateKey {
    use rand::Rng;

    // 일반 난수 생성기 사용 (암호학적으로 안전하지 않음)
    let mut rng = rand::thread_rng();
    let seed: [u8; 32] = rng.gen();

    // 직접 생성하지 말 것!
    Ed25519PrivateKey::from_bytes(&seed).unwrap()
}
```

### 2. 키 저장

```rust
use std::fs::File;
use std::io::{Write, Read};
use std::os::unix::fs::PermissionsExt;

fn save_private_key(key: &Ed25519PrivateKey, path: &str) -> Result<(), Error> {
    let key_bytes = key.to_bytes();

    // 1. 암호화 (실제 환경에서는 필수!)
    let encrypted = encrypt_key(&key_bytes, get_password()?);

    // 2. 파일 권한 제한 (Unix)
    let mut file = File::create(path)?;
    let metadata = file.metadata()?;
    let mut permissions = metadata.permissions();
    permissions.set_mode(0o600); // rw------- (소유자만 읽기/쓰기)
    std::fs::set_permissions(path, permissions)?;

    // 3. 저장
    file.write_all(&encrypted)?;

    println!("개인키 저장됨: {}", path);
    Ok(())
}

fn load_private_key(path: &str) -> Result<Ed25519PrivateKey, Error> {
    let mut file = File::open(path)?;
    let mut encrypted = Vec::new();
    file.read_to_end(&mut encrypted)?;

    // 복호화
    let key_bytes = decrypt_key(&encrypted, get_password()?)?;

    let key = Ed25519PrivateKey::from_bytes(&key_bytes)?;

    // 메모리에서 평문 삭제
    key_bytes.zeroize();

    Ok(key)
}

// 키 암호화 (예시: ChaCha20-Poly1305)
fn encrypt_key(key: &[u8], password: &str) -> Vec<u8> {
    use chacha20poly1305::{ChaCha20Poly1305, KeyInit};
    use chacha20poly1305::aead::{Aead, OsRng};

    // 비밀번호로부터 키 유도 (Argon2 등 사용)
    let encryption_key = derive_key_from_password(password);

    let cipher = ChaCha20Poly1305::new(&encryption_key.into());
    let nonce = generate_nonce();

    let ciphertext = cipher.encrypt(&nonce, key).unwrap();

    // nonce + ciphertext 저장
    [nonce.as_slice(), &ciphertext].concat()
}
```

### 3. 키 회전

```rust
fn key_rotation_example() -> Result<(), Error> {
    // 현재 키
    let current_key = Ed25519PrivateKey::generate();
    let current_pk = current_key.public_key();

    // 새 키 생성
    let new_key = Ed25519PrivateKey::generate();
    let new_pk = new_key.public_key();

    // 전환 메시지 생성 및 서명
    let transition_msg = format!(
        "Key rotation: {} -> {}",
        hex::encode(current_pk.to_bytes()),
        hex::encode(new_pk.to_bytes())
    );

    let transition_sig = current_key.sign(transition_msg.as_bytes());

    // 새 키로 전환 확인 서명
    let confirmation_sig = new_key.sign(transition_msg.as_bytes());

    println!("키 회전 프로토콜:");
    println!("1. 전환 메시지: {}", transition_msg);
    println!("2. 현재 키 서명: {:?}", transition_sig);
    println!("3. 새 키 확인 서명: {:?}", confirmation_sig);

    // 이제 새 키 사용
    println!("✓ 키 회전 완료");

    // 이전 키 안전하게 삭제
    // current_key는 drop 시 자동으로 zeroize됨

    Ok(())
}
```

### 4. 키 백업 및 복구

```rust
use commonware_cryptography::bls::ThresholdSignature;

fn key_backup_with_threshold() -> Result<(), Error> {
    // 마스터 키를 threshold 스킴으로 백업
    let master_key = Ed25519PrivateKey::generate();
    let master_key_bytes = master_key.to_bytes();

    // 3-of-5 Shamir secret sharing
    let threshold = 3;
    let num_shares = 5;

    let shares = split_secret(&master_key_bytes, threshold, num_shares);

    println!("마스터 키를 {} 공유로 분할 ({}개로 복구 가능)", num_shares, threshold);

    // 각 공유를 다른 위치에 저장
    for (i, share) in shares.iter().enumerate() {
        save_share_securely(share, i)?;
    }

    // 복구 시뮬레이션 (공유 1, 2, 3 사용)
    let recovered_shares = vec![shares[0].clone(), shares[1].clone(), shares[2].clone()];
    let recovered_key_bytes = recover_secret(&recovered_shares, threshold)?;

    let recovered_key = Ed25519PrivateKey::from_bytes(&recovered_key_bytes)?;

    // 검증
    assert_eq!(
        master_key.public_key().to_bytes(),
        recovered_key.public_key().to_bytes()
    );

    println!("✓ 키 복구 성공!");

    Ok(())
}
```

---

## 성능 최적화

### 1. 배치 검증

```rust
use commonware_parallel::rayon::prelude::*;

fn batch_verification_ed25519(
    public_keys: &[Ed25519PublicKey],
    messages: &[&[u8]],
    signatures: &[Ed25519Signature],
) -> Vec<bool> {
    // 병렬 검증
    public_keys
        .par_iter()
        .zip(messages.par_iter())
        .zip(signatures.par_iter())
        .map(|((pk, msg), sig)| pk.verify(msg, sig))
        .collect()
}

// BLS 배치 검증은 더욱 효율적 (집계 후 한 번만 검증)
fn batch_verification_bls_optimized(
    public_keys: &[BlsPublicKey],
    messages: &[&[u8]],
    signatures: &[BlsSignature],
) -> bool {
    // 모든 서명 집계
    let aggregated_sig = aggregate_signatures(signatures);

    // 한 번의 pairing으로 전체 검증
    aggregate_verify(public_keys, messages, &aggregated_sig)
}

fn benchmark_batch_verification() {
    use std::time::Instant;

    let num_signatures = 1000;

    // Setup
    let keys: Vec<_> = (0..num_signatures)
        .map(|_| Ed25519PrivateKey::generate())
        .collect();

    let messages: Vec<Vec<u8>> = (0..num_signatures)
        .map(|i| format!("Message {}", i).into_bytes())
        .collect();

    let signatures: Vec<_> = keys
        .iter()
        .zip(messages.iter())
        .map(|(sk, msg)| sk.sign(msg))
        .collect();

    let public_keys: Vec<_> = keys.iter().map(|sk| sk.public_key()).collect();

    // 개별 검증
    let start = Instant::now();
    for i in 0..num_signatures {
        assert!(public_keys[i].verify(&messages[i], &signatures[i]));
    }
    let individual_time = start.elapsed();

    // 배치 검증
    let start = Instant::now();
    let msg_refs: Vec<_> = messages.iter().map(|m| m.as_slice()).collect();
    let results = batch_verification_ed25519(&public_keys, &msg_refs, &signatures);
    assert!(results.iter().all(|&r| r));
    let batch_time = start.elapsed();

    println!("개별 검증: {:?}", individual_time);
    println!("배치 검증: {:?}", batch_time);
    println!("속도 향상: {:.2}x", individual_time.as_secs_f64() / batch_time.as_secs_f64());
}
```

### 2. 사전 계산 및 캐싱

```rust
use lru::LruCache;
use std::sync::{Arc, Mutex};

struct VerificationCache {
    cache: Arc<Mutex<LruCache<[u8; 96], bool>>>, // hash(pk + msg + sig) -> result
}

impl VerificationCache {
    fn new(capacity: usize) -> Self {
        Self {
            cache: Arc::new(Mutex::new(LruCache::new(capacity))),
        }
    }

    fn verify_cached(
        &self,
        pk: &Ed25519PublicKey,
        msg: &[u8],
        sig: &Ed25519Signature,
    ) -> bool {
        // 캐시 키 생성
        let cache_key = self.compute_cache_key(pk, msg, sig);

        // 캐시 조회
        if let Some(&result) = self.cache.lock().unwrap().get(&cache_key) {
            return result;
        }

        // 검증 수행
        let result = pk.verify(msg, sig);

        // 캐시 저장
        self.cache.lock().unwrap().put(cache_key, result);

        result
    }

    fn compute_cache_key(
        &self,
        pk: &Ed25519PublicKey,
        msg: &[u8],
        sig: &Ed25519Signature,
    ) -> [u8; 96] {
        use commonware_cryptography::{Blake3Hasher, Hasher};

        let mut hasher = Blake3Hasher::new();
        hasher.update(&pk.to_bytes());
        hasher.update(msg);
        hasher.update(&sig.to_bytes());

        let digest = hasher.finalize();

        // 96-byte 키 생성 (단순히 반복)
        let mut key = [0u8; 96];
        key[0..32].copy_from_slice(&digest);
        key[32..64].copy_from_slice(&digest);
        key[64..96].copy_from_slice(&digest);
        key
    }
}

fn caching_benchmark() {
    let cache = VerificationCache::new(10000);

    let key = Ed25519PrivateKey::generate();
    let pk = key.public_key();
    let msg = b"Repeated message";
    let sig = key.sign(msg);

    // 첫 검증 (캐시 미스)
    let start = std::time::Instant::now();
    assert!(cache.verify_cached(&pk, msg, &sig));
    let first_time = start.elapsed();

    // 반복 검증 (캐시 히트)
    let start = std::time::Instant::now();
    for _ in 0..10000 {
        assert!(cache.verify_cached(&pk, msg, &sig));
    }
    let cached_time = start.elapsed();

    println!("첫 검증: {:?}", first_time);
    println!("10000번 캐시 검증: {:?}", cached_time);
    println!("평균 캐시 검증: {:?}", cached_time / 10000);
}
```

### 3. 병렬 서명 생성

```rust
use rayon::prelude::*;

fn parallel_signing(
    private_keys: &[Ed25519PrivateKey],
    messages: &[Vec<u8>],
) -> Vec<Ed25519Signature> {
    private_keys
        .par_iter()
        .zip(messages.par_iter())
        .map(|(sk, msg)| sk.sign(msg))
        .collect()
}

fn parallel_signing_benchmark() {
    let num_signatures = 1000;

    let keys: Vec<_> = (0..num_signatures)
        .map(|_| Ed25519PrivateKey::generate())
        .collect();

    let messages: Vec<_> = (0..num_signatures)
        .map(|i| format!("Message {}", i).into_bytes())
        .collect();

    // 순차 서명
    let start = std::time::Instant::now();
    let _signatures: Vec<_> = keys
        .iter()
        .zip(messages.iter())
        .map(|(sk, msg)| sk.sign(msg))
        .collect();
    let sequential_time = start.elapsed();

    // 병렬 서명
    let start = std::time::Instant::now();
    let _signatures = parallel_signing(&keys, &messages);
    let parallel_time = start.elapsed();

    println!("순차 서명 ({} 개): {:?}", num_signatures, sequential_time);
    println!("병렬 서명 ({} 개): {:?}", num_signatures, parallel_time);
    println!("속도 향상: {:.2}x", sequential_time.as_secs_f64() / parallel_time.as_secs_f64());
}
```

---

## 일반적인 함정 및 해결책

### 1. ❌ Nonce 재사용 (ECDSA)

```rust
// ❌ 위험한 코드
fn dangerous_ecdsa_signing() {
    let private_key = Secp256r1PrivateKey::generate();

    let msg1 = b"Message 1";
    let msg2 = b"Message 2";

    // 같은 nonce로 두 번 서명 (절대 하지 말 것!)
    let k = generate_deterministic_nonce(); // 고정된 nonce
    let sig1 = sign_with_nonce(&private_key, msg1, k);
    let sig2 = sign_with_nonce(&private_key, msg2, k); // 개인키 유출 위험!
}

// ✅ 안전한 방법
fn safe_ecdsa_signing() {
    let private_key = Secp256r1PrivateKey::generate();

    let msg1 = b"Message 1";
    let msg2 = b"Message 2";

    // 매번 새로운 무작위 nonce (라이브러리가 자동 처리)
    let sig1 = private_key.sign(msg1);
    let sig2 = private_key.sign(msg2);

    // 또는 RFC 6979 deterministic nonce 사용
    let sig1_det = private_key.sign_deterministic(msg1);
    let sig2_det = private_key.sign_deterministic(msg2);
}
```

### 2. ❌ 검증 없이 서명 신뢰

```rust
// ❌ 위험한 코드
fn process_transaction_unsafe(tx: &Transaction, sig: &Ed25519Signature) {
    // 서명 검증 없이 트랜잭션 처리
    execute_transaction(tx); // 위험!
}

// ✅ 안전한 방법
fn process_transaction_safe(
    tx: &Transaction,
    sig: &Ed25519Signature,
    sender_pk: &Ed25519PublicKey,
) -> Result<(), Error> {
    // 항상 서명 검증
    if !sender_pk.verify(&tx.to_bytes(), sig) {
        return Err(Error::InvalidSignature);
    }

    execute_transaction(tx);
    Ok(())
}
```

### 3. ❌ 평문 개인키 저장

```rust
// ❌ 위험한 코드
fn save_key_insecure(key: &Ed25519PrivateKey, path: &str) {
    let bytes = key.to_bytes();
    std::fs::write(path, bytes).unwrap(); // 평문으로 저장!
}

// ✅ 안전한 방법
fn save_key_secure(key: &Ed25519PrivateKey, path: &str, password: &str) -> Result<(), Error> {
    let key_bytes = key.to_bytes();

    // 1. 비밀번호 기반 암호화
    let salt = generate_salt();
    let encryption_key = derive_key_argon2(password, &salt)?;

    let cipher = ChaCha20Poly1305::new(&encryption_key.into());
    let nonce = generate_nonce();

    let encrypted = cipher.encrypt(&nonce, key_bytes.as_ref())?;

    // 2. 저장 (salt + nonce + ciphertext)
    let mut output = Vec::new();
    output.extend_from_slice(&salt);
    output.extend_from_slice(&nonce);
    output.extend_from_slice(&encrypted);

    // 3. 파일 권한 제한
    std::fs::write(path, output)?;
    set_secure_permissions(path)?;

    // 4. 메모리에서 평문 삭제
    key_bytes.zeroize();

    Ok(())
}
```

### 4. ❌ 해시 함수 혼용

```rust
// ❌ 일관성 없는 코드
fn inconsistent_hashing(data: &[u8]) -> [u8; 32] {
    if data.len() < 100 {
        Blake3Hasher::hash(data) // 작은 데이터
    } else {
        Sha256Hasher::hash(data) // 큰 데이터
    }
}

// ✅ 일관된 방법
fn consistent_hashing<H: Hasher>(data: &[u8]) -> [u8; 32] {
    H::hash(data) // 항상 같은 해시 함수
}

// 사용 시 타입 지정
let digest = consistent_hashing::<Blake3Hasher>(data);
```

### 5. ❌ Threshold 서명 참여자 검증 누락

```rust
// ❌ 위험한 코드
fn combine_threshold_sigs_unsafe(
    partial_sigs: &[(usize, BlsSignature)],
    threshold: usize,
) -> BlsSignature {
    // 부분 서명 검증 없이 결합
    ThresholdSignature::combine(threshold, partial_sigs).unwrap()
}

// ✅ 안전한 방법
fn combine_threshold_sigs_safe(
    partial_sigs: &[(usize, BlsSignature)],
    public_key_shares: &[BlsPublicKey],
    message: &[u8],
    threshold: usize,
) -> Result<BlsSignature, Error> {
    // 1. 각 부분 서명 검증
    for (id, sig) in partial_sigs {
        let pk = &public_key_shares[*id - 1];
        if !pk.verify(message, sig) {
            return Err(Error::InvalidPartialSignature(*id));
        }
    }

    // 2. 충분한 서명 확인
    if partial_sigs.len() < threshold {
        return Err(Error::InsufficientShares {
            threshold,
            actual: partial_sigs.len(),
        });
    }

    // 3. 결합
    ThresholdSignature::combine(threshold, partial_sigs)
}
```

---

## 통합 예시

### 완전한 블록체인 서명 시스템

```rust
use commonware_cryptography::*;
use commonware_codec::{Encode, Decode};

#[derive(Encode, Decode, Clone)]
struct Block {
    height: u64,
    prev_hash: [u8; 32],
    transactions: Vec<Transaction>,
    timestamp: u64,
}

impl Digestible for Block {
    fn digest<H: Hasher>(&self) -> [u8; 32] {
        let bytes = self.encode();
        H::hash(&bytes)
    }
}

#[derive(Encode, Decode, Clone)]
struct Transaction {
    from: [u8; 32],
    to: [u8; 32],
    amount: u64,
    nonce: u64,
}

impl Digestible for Transaction {
    fn digest<H: Hasher>(&self) -> [u8; 32] {
        let bytes = self.encode();
        H::hash(&bytes)
    }
}

struct Validator {
    private_key: BlsPrivateKey,
    public_key: BlsPublicKey,
    id: usize,
}

impl Validator {
    fn new(id: usize, private_key: BlsPrivateKey) -> Self {
        let public_key = private_key.public_key();
        Self {
            private_key,
            public_key,
            id,
        }
    }

    fn sign_block(&self, block: &Block) -> BlsSignature {
        let digest = block.digest::<Blake3Hasher>();
        self.private_key.sign_prehashed(&digest)
    }

    fn verify_block(&self, block: &Block, signature: &BlsSignature) -> bool {
        let digest = block.digest::<Blake3Hasher>();
        self.public_key.verify_prehashed(&digest, signature)
    }
}

struct Blockchain {
    validators: Vec<Validator>,
    threshold: usize,
    group_public_key: BlsPublicKey,
    blocks: Vec<(Block, BlsSignature)>,
}

impl Blockchain {
    fn new(threshold: usize, num_validators: usize) -> Result<Self, Error> {
        // DKG로 검증자 키 생성
        let private_key_shares = DkgProtocol::run(threshold, num_validators)?;
        let group_public_key = derive_group_public_key(&private_key_shares);

        let validators = private_key_shares
            .into_iter()
            .enumerate()
            .map(|(id, sk)| Validator::new(id + 1, sk))
            .collect();

        Ok(Self {
            validators,
            threshold,
            group_public_key,
            blocks: Vec::new(),
        })
    }

    fn propose_block(&mut self, block: Block) -> Result<(), Error> {
        println!("새 블록 제안: height {}", block.height);

        // 검증자들이 서명 수집
        let partial_signatures: Vec<_> = self.validators[0..self.threshold]
            .iter()
            .map(|validator| {
                let sig = validator.sign_block(&block);
                (validator.id, sig)
            })
            .collect();

        // Threshold 서명 생성
        let combined_signature = ThresholdSignature::combine(
            self.threshold,
            &partial_signatures,
        )?;

        // 그룹 공개키로 검증
        let digest = block.digest::<Blake3Hasher>();
        if !self.group_public_key.verify_prehashed(&digest, &combined_signature) {
            return Err(Error::InvalidBlockSignature);
        }

        println!("✓ 블록 서명 검증 완료");

        // 블록 추가
        self.blocks.push((block, combined_signature));

        Ok(())
    }

    fn verify_chain(&self) -> Result<(), Error> {
        println!("블록체인 검증 시작...");

        for (block, signature) in &self.blocks {
            let digest = block.digest::<Blake3Hasher>();

            if !self.group_public_key.verify_prehashed(&digest, signature) {
                return Err(Error::InvalidBlockSignature);
            }

            println!("✓ 블록 {} 검증 완료", block.height);
        }

        println!("✓ 전체 체인 검증 완료");
        Ok(())
    }
}

fn main() -> Result<(), Error> {
    // 블록체인 초기화 (3-of-5 threshold)
    let mut blockchain = Blockchain::new(3, 5)?;

    // 제네시스 블록
    let genesis = Block {
        height: 0,
        prev_hash: [0; 32],
        transactions: vec![],
        timestamp: 0,
    };

    blockchain.propose_block(genesis)?;

    // 블록 추가
    for height in 1..=10 {
        let prev_hash = blockchain.blocks.last()
            .map(|(b, _)| b.digest::<Blake3Hasher>())
            .unwrap();

        let block = Block {
            height,
            prev_hash,
            transactions: vec![],
            timestamp: height * 1000,
        };

        blockchain.propose_block(block)?;
    }

    // 전체 체인 검증
    blockchain.verify_chain()?;

    println!("\n🎉 블록체인 시스템 완료!");
    println!("- {} 블록 생성", blockchain.blocks.len());
    println!("- {}-of-{} threshold 서명", blockchain.threshold, blockchain.validators.len());

    Ok(())
}
```

---

## 추가 리소스

### 공식 문서
- [Ed25519 논문](https://ed25519.cr.yp.to/)
- [BLS12-381 스펙](https://github.com/zkcrypto/pairing)
- [NIST Secp256r1 표준](https://csrc.nist.gov/publications/detail/fips/186/4/final)

### 관련 문서
- [코드 분석](./code-analysis.md): 구현 세부사항
- [이론적 배경](./theory.md): 수학적 기초

### 도구
- Commonware CLI: 커맨드라인 도구 (문서 작성 예정)
- 테스트 벡터: 표준 테스트 케이스 (문서 작성 예정)

---

## 질문과 답변 (FAQ)

**Q: Ed25519와 Secp256r1 중 어떤 것을 선택해야 하나요?**
A: 규제 요구사항이 없다면 Ed25519를 추천합니다. 더 빠르고 안전하며 구현이 간단합니다.

**Q: BLS 서명 집계의 최대 크기는?**
A: 이론적으로 제한 없지만, 검증 시 pairing 연산 수가 증가합니다. 실용적으로는 1000개 이하 권장.

**Q: Threshold 서명에서 threshold 값을 어떻게 정하나요?**
A: 일반적으로 $t = \lfloor 2n/3 \rfloor + 1$을 사용합니다. 이는 Byzantine fault tolerance를 제공합니다.

**Q: DKG 프로토콜은 얼마나 안전한가요?**
A: Feldman VSS는 정보 이론적으로 안전하지만, 동기 네트워크를 가정합니다. 비동기 환경에서는 추가 프로토콜 필요.

**Q: 키 회전은 얼마나 자주 해야 하나요?**
A: 애플리케이션에 따라 다르지만, 고보안 환경에서는 3-6개월마다 권장.

---

이 가이드가 Commonware cryptography 프리미티브 사용에 도움이 되길 바랍니다. 질문이나 제안사항이 있다면 이슈를 열어주세요!
