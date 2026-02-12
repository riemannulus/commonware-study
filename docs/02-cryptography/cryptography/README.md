# Cryptography Primitive (암호화 프리미티브)

Commonware의 cryptography 프리미티브는 블록체인 및 분산 시스템을 위한 고성능 암호화 기능을 제공합니다.

## 개요 (Overview)

이 라이브러리는 서명(signature), 검증(verification), 해싱(hashing) 등 핵심 암호화 작업을 위한 통합 인터페이스를 제공합니다. 여러 암호화 스킴을 지원하며, 각 스킴은 특정 사용 사례에 최적화되어 있습니다.

## 지원하는 암호화 스킴 (Supported Schemes)

### 1. Ed25519
- **타입**: Edwards-curve Digital Signature Algorithm
- **특징**: 빠른 서명 및 검증, 작은 키 크기
- **사용 사례**: 일반적인 서명, 단일 서명자 시나리오
- **키 크기**: 32 bytes (공개키), 32 bytes (개인키)
- **서명 크기**: 64 bytes

### 2. BLS12-381
- **타입**: Boneh-Lynn-Shacham signatures on BLS12-381 curve
- **특징**: 서명 집계, 임계값 서명, 분산 키 생성(DKG)
- **사용 사례**:
  - **Multisig**: 여러 서명을 하나로 집계
  - **Threshold Signatures**: t-of-n 서명 스킴
  - **DKG**: 분산 환경에서 안전한 키 생성
  - **Resharing**: 키 공유를 동적으로 재분배
- **키 크기**: 96 bytes (공개키), 32 bytes (개인키)
- **서명 크기**: 48 bytes (단일), 집계 시 동일

### 3. Secp256r1 (P-256)
- **타입**: NIST P-256 elliptic curve
- **특징**: 표준 준수, 하드웨어 지원
- **사용 사례**: NIST 표준 필요 시, 하드웨어 보안 모듈(HSM) 통합
- **키 크기**: 33 bytes (압축 공개키), 32 bytes (개인키)
- **서명 크기**: 64 bytes (ECDSA)

## 핵심 개념 (Key Concepts)

### Trait 기반 설계
라이브러리는 Rust trait을 통해 다형성(polymorphism)을 제공합니다:
- `Signer`: 메시지 서명 기능
- `Verifier`: 서명 검증 기능
- `Hasher`: 해시 계산 기능
- `Digestible`: 구조체의 해시 가능 표현
- `PrivateKey`: 개인키 작업
- `PublicKey`: 공개키 작업
- `Signature`: 서명 표현

### Handshake Protocol
인증된 키 교환(authenticated key exchange)을 위한 프로토콜:
- 양방향 인증
- 전방향 비밀성(forward secrecy)
- 중간자 공격(MITM) 방지

### 의존성 (Dependencies)
- **codec**: 직렬화/역직렬화
- **math**: BLS12-381 pairing 연산
- **parallel**: 병렬 처리 최적화

## 빠른 시작 (Quick Start)

```rust
use commonware_cryptography::{Ed25519, Signer, Verifier};

// 키 생성
let (private_key, public_key) = Ed25519::generate();

// 메시지 서명
let message = b"Hello, Commonware!";
let signature = private_key.sign(message);

// 서명 검증
assert!(public_key.verify(message, &signature));
```

## 다음 단계 (Next Steps)

- [코드 분석](./code-analysis.md): 구현 세부사항 및 내부 구조
- [이론적 배경](./theory.md): 암호학 이론 및 수학적 기초
- [실용 가이드](./practical-guide.md): 사용 사례 및 모범 사례

## 보안 고려사항 (Security Considerations)

1. **키 관리**: 개인키는 메모리에서 안전하게 소거(zeroize)
2. **난수 생성**: 암호학적으로 안전한 난수 생성기(CSPRNG) 사용
3. **사이드 채널**: 상수 시간(constant-time) 연산 보장
4. **검증**: 모든 서명은 반드시 검증 필요
5. **업데이트**: 최신 보안 패치 적용

## 라이선스 (License)

Commonware 프로젝트 라이선스를 따릅니다.
