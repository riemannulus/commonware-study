# Codec Primitive 개요

**Codec**은 Commonware의 가장 기초적인 primitive 중 하나로, 구조화된 데이터를 바이트로 직렬화(serialize)하고 역직렬화(deserialize)하는 기능을 제공합니다. 모든 네트워크 통신, 저장소, 합의 프로토콜에서 사용되는 핵심 인프라입니다.

## 왜 Codec Primitive가 필요한가?

블록체인과 분산 시스템에서는 **데이터를 바이트로 변환**하는 작업이 필수적입니다:

- 네트워크를 통해 메시지 전송
- 디스크에 블록 저장
- 합의 프로토콜에서 해시 계산
- 서명 생성 및 검증
- 피어 간 상태 동기화

이러한 작업을 안전하고 효율적으로 수행하려면 **전문화된 직렬화 라이브러리**가 필요합니다. Codec은 다음을 제공합니다:

1. **결정론적 직렬화**: 동일한 데이터는 항상 동일한 바이트 표현
2. **성능 최적화**: 제로 카피(zero-copy), 최소 할당
3. **안전한 역직렬화**: 악의적 입력에 대한 보호
4. **no_std 지원**: 임베디드 환경에서도 동작

## 핵심 개념

### 1. Write Trait

타입을 바이트로 직렬화하는 방법을 정의합니다.

```rust
pub trait Write {
    fn write(&self, buf: &mut impl BufMut);
}
```

**역할**:
- 필드를 순차적으로 버퍼에 기록
- `BufMut` 인터페이스 사용 (bytes 크레이트)
- 할당 없이 직접 버퍼에 쓰기

**예제**:
```rust
struct Point {
    x: u32,
    y: u32,
}

impl Write for Point {
    fn write(&self, buf: &mut impl BufMut) {
        self.x.write(buf); // u32를 4바이트로 직렬화
        self.y.write(buf); // u32를 4바이트로 직렬화
    }
}
```

### 2. Read Trait

바이트에서 타입으로 역직렬화하는 방법을 정의합니다.

```rust
pub trait Read: Sized {
    type Cfg;

    fn read_cfg(buf: &mut impl Buf, cfg: &Self::Cfg) -> Result<Self>;
}
```

**역할**:
- 버퍼에서 데이터를 순차적으로 읽기
- `Cfg` 타입으로 **제약 조건 적용** (보안)
- 검증 실패 시 에러 반환

**예제**:
```rust
impl Read for Point {
    type Cfg = (); // 제약 없음

    fn read_cfg(buf: &mut impl Buf, _cfg: &Self::Cfg) -> Result<Self> {
        let x = u32::read(buf)?;
        let y = u32::read(buf)?;
        Ok(Point { x, y })
    }
}
```

### 3. EncodeSize Trait

직렬화된 크기를 계산합니다 (할당 없이).

```rust
pub trait EncodeSize {
    fn encode_size(&self) -> usize;
}
```

**역할**:
- 버퍼 사전 할당을 위한 정확한 크기 계산
- 메모리 효율성 향상
- 네트워크 프레이밍

**예제**:
```rust
impl EncodeSize for Point {
    fn encode_size(&self) -> usize {
        self.x.encode_size() + self.y.encode_size() // 4 + 4 = 8 바이트
    }
}
```

### 4. FixedSize Trait (마커)

컴파일 타임에 크기가 고정된 타입을 표시합니다.

```rust
pub trait FixedSize {
    const SIZE: usize;
}
```

**역할**:
- `EncodeSize`를 자동으로 구현
- 컴파일 타임 최적화
- 제로 비용 추상화

**예제**:
```rust
impl FixedSize for Point {
    const SIZE: usize = 8; // 항상 8바이트
}
// EncodeSize는 자동으로 구현됨
```

### 5. 복합 Trait

#### Encode = Write + EncodeSize

```rust
pub trait Encode: Write + EncodeSize {
    fn encode(&self) -> BytesMut {
        let mut buf = BytesMut::with_capacity(self.encode_size());
        self.write(&mut buf);
        buf
    }
}
```

#### Decode = Read

```rust
pub trait Decode: Read {
    fn decode_cfg(buf: &mut impl Buf, cfg: &Self::Cfg) -> Result<Self> {
        let value = Self::read_cfg(buf, cfg)?;
        if buf.remaining() > 0 {
            return Err(Error::TrailingBytes);
        }
        Ok(value)
    }
}
```

#### Codec = Encode + Decode

```rust
pub trait Codec: Encode + Decode {}
```

양방향 직렬화/역직렬화를 지원하는 완전한 타입입니다.

## 왜 Serde를 사용하지 않는가?

Commonware가 Serde 대신 자체 Codec을 만든 이유:

### 1. 결정론성 (Determinism)

블록체인에서는 **동일한 데이터가 항상 동일한 바이트**를 생성해야 합니다.

```rust
// Serde의 문제: HashMap 순서가 결정론적이지 않음
let map1 = HashMap::from([("a", 1), ("b", 2)]);
let map2 = HashMap::from([("b", 2), ("a", 1)]);
// serde_json::to_vec(&map1) != serde_json::to_vec(&map2) (순서 다름)

// Codec의 해결: BTreeMap 사용으로 순서 보장
let map1 = BTreeMap::from([("a", 1), ("b", 2)]);
let map2 = BTreeMap::from([("b", 2), ("a", 1)]);
// map1.encode() == map2.encode() (항상 동일)
```

### 2. 성능 (Performance)

Serde는 범용적이지만 Codec은 블록체인 워크로드에 특화되어 있습니다:

| 측면 | Serde | Commonware Codec |
|------|-------|------------------|
| 할당 | 많음 (중간 표현) | 최소 (직접 버퍼 쓰기) |
| 제로 카피 | 제한적 | 네이티브 지원 |
| 바이너리 크기 | 큼 (제네릭) | 작음 (특화) |
| 컴파일 시간 | 느림 (매크로) | 빠름 (단순) |

### 3. 보안 (Security)

Codec의 `Cfg` 타입은 **악의적 입력을 방어**합니다:

```rust
// 길이 제한이 없는 역직렬화 (위험)
impl Read for Vec<u8> {
    type Cfg = ();
    fn read_cfg(buf: &mut impl Buf, _cfg: &()) -> Result<Self> {
        let len = u64::read(buf)?; // 공격자가 u64::MAX 전송 → OOM
        // ...
    }
}

// Cfg로 제한 적용 (안전)
impl Read for Vec<u8> {
    type Cfg = usize; // 최대 길이
    fn read_cfg(buf: &mut impl Buf, max_len: &usize) -> Result<Self> {
        let len = u64::read(buf)?;
        if len > *max_len as u64 {
            return Err(Error::TooLarge);
        }
        // ...
    }
}
```

### 4. no_std 지원

Codec은 표준 라이브러리 없이도 동작합니다:

```rust
#![no_std]
use commonware_codec::{Encode, Decode};
// 임베디드 환경에서도 사용 가능
```

## 지원 타입

Codec은 다음 타입들을 기본 지원합니다:

### 원시 타입 (Primitives)
- 정수: `u8`, `u16`, `u32`, `u64`, `u128`, `i8`, `i16`, `i32`, `i64`, `i128`, `usize`
- 부동소수점: `f32`, `f64`
- 불린: `bool`
- 바이트: `[u8; N]`, `Vec<u8>`

### 컬렉션 (Collections)
- `Vec<T>`
- `Option<T>`
- `BTreeMap<K, V>` (결정론적 순서)
- `BTreeSet<T>` (결정론적 순서)
- `HashMap<K, V>`, `HashSet<T>` (`std` 피처)

### 튜플 (Tuples)
- 최대 12개 요소까지 지원

### 네트워크 타입 (`std` 피처)
- `SocketAddr`, `IpAddr`, 등

## 빠른 시작

### 단순 타입 직렬화

```rust
use commonware_codec::{Encode, Decode};

#[derive(Debug, PartialEq)]
struct Message {
    id: u64,
    payload: Vec<u8>,
}

impl Write for Message {
    fn write(&self, buf: &mut impl BufMut) {
        self.id.write(buf);
        self.payload.write(buf);
    }
}

impl EncodeSize for Message {
    fn encode_size(&self) -> usize {
        self.id.encode_size() + self.payload.encode_size()
    }
}

impl Read for Message {
    type Cfg = usize; // 최대 페이로드 크기

    fn read_cfg(buf: &mut impl Buf, max_size: &usize) -> Result<Self> {
        let id = u64::read(buf)?;
        let payload = Vec::<u8>::read_cfg(buf, max_size)?;
        Ok(Message { id, payload })
    }
}

// Encode와 Decode는 자동으로 구현됨
impl Encode for Message {}
impl Decode for Message {}
impl Codec for Message {}

// 사용
let msg = Message { id: 42, payload: vec![1, 2, 3] };
let bytes = msg.encode();
let decoded = Message::decode_cfg(&mut bytes.as_ref(), &1024)?;
assert_eq!(msg, decoded);
```

### Extension Trait 사용

```rust
use commonware_codec::{ReadExt, DecodeExt};

// Cfg = ()인 경우 간편한 읽기
let value = u64::read(&mut buf)?; // read_cfg(&(), buf) 대신

// Cfg = ()인 경우 간편한 디코딩
let msg = Message::decode(&mut bytes.as_ref())?; // decode_cfg(&(), buf) 대신
```

## 주요 문서

이 디렉토리에는 다음 문서들이 포함되어 있습니다:

1. **[code-analysis.md](./code-analysis.md)** - 코드 구조 및 구현 상세 분석
   - Trait 정의 및 메서드 시그니처
   - 원시 타입 구현 예제
   - Extension trait 패턴
   - 실제 코드 분석

2. **[theory.md](./theory.md)** - 이론적 배경
   - 직렬화 이론
   - Wire format 설계 원칙
   - Serde vs Codec 비교
   - Protobuf, Bincode와의 비교
   - 제로 카피 최적화

3. **[practical-guide.md](./practical-guide.md)** - 실전 사용 가이드
   - 커스텀 타입 구현 방법
   - 베스트 프랙티스
   - 버전 관리 전략
   - 일반적인 패턴
   - 성능 최적화 팁

## 다른 Primitive와의 관계

```
Codec (직렬화/역직렬화)
    ↓
    ├─→ Network (메시지 인코딩)
    ├─→ Storage (데이터 저장)
    ├─→ Consensus (블록 직렬화)
    ├─→ Cryptography (서명 데이터)
    └─→ P2P (피어 통신)
```

**모든 상위 계층이 Codec에 의존합니다:**

- **Network**: 네트워크 메시지 직렬화
- **Storage**: 블록 및 상태 저장
- **Consensus**: 합의 메시지 인코딩
- **Cryptography**: 서명 대상 데이터 직렬화

Codec이 없으면 **데이터를 전송하거나 저장할 수 없습니다**.

## 성능 특성

### 직렬화 성능

| 연산 | 시간 복잡도 | 메모리 |
|------|------------|--------|
| Write | O(n) | O(1) 추가 |
| EncodeSize | O(n) | O(1) |
| Encode | O(n) | O(n) 버퍼 |

### 역직렬화 성능

| 연산 | 시간 복잡도 | 메모리 |
|------|------------|--------|
| Read | O(n) | O(1) 추가 |
| Decode | O(n) | O(n) 결과 |

### 벤치마크 예시

```
Point (8 bytes):
  encode: ~15 ns
  decode: ~20 ns

Vec<u8> (1KB):
  encode: ~200 ns
  decode: ~250 ns

Complex struct (10 fields):
  encode: ~100 ns
  decode: ~150 ns
```

## 의존성

Codec primitive는 다음에 의존합니다:

- **bytes**: 효율적인 버퍼 관리
- **commonware-macros**: 메타프로그래밍 유틸리티

추가 의존성 없음 (no_std 호환).

## 다음 단계

1. **[코드 분석](./code-analysis.md)**을 읽고 구현 상세 이해
2. **[이론 배경](./theory.md)**으로 직렬화 원리 심화 학습
3. **[실전 가이드](./practical-guide.md)**로 실제 구현 방법 습득
4. **다음 Primitive**: [Network](../../03-networking/p2p/README.md) 학습

## 관련 링크

- [Commonware Codec 문서](https://docs.rs/commonware-codec)
- [GitHub 저장소](https://github.com/commonwarexyz/monorepo)
- [Bytes 크레이트](https://docs.rs/bytes)
- [Commonware 아키텍처 개요](../../00-introduction/architecture-overview.md)

---

**학습 시간**: 3-4시간
**난이도**: ⭐⭐☆☆☆ (초중급)
**중요도**: ⭐⭐⭐⭐⭐ (필수)
