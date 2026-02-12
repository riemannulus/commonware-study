# Codec Primitive 코드 분석

이 문서는 Commonware Codec의 내부 구조와 구현을 상세히 분석합니다.

## 목차

1. [핵심 Trait 정의](#핵심-trait-정의)
2. [원시 타입 구현](#원시-타입-구현)
3. [컬렉션 구현](#컬렉션-구현)
4. [Extension Trait 패턴](#extension-trait-패턴)
5. [Cfg 타입 활용](#cfg-타입-활용)
6. [의존성 그래프](#의존성-그래프)

## 핵심 Trait 정의

### Write Trait

```rust
pub trait Write {
    /// 타입을 버퍼에 직렬화합니다.
    fn write(&self, buf: &mut impl BufMut);
}
```

**설계 포인트**:
- `&self`: 불변 참조 (읽기 전용)
- `impl BufMut`: bytes 크레이트의 버퍼 추상화
- 반환값 없음: 쓰기 실패는 패닉 (버퍼 공간 부족)

**BufMut 인터페이스**:
```rust
pub trait BufMut {
    fn put_u8(&mut self, n: u8);
    fn put_u16(&mut self, n: u16);
    fn put_u32(&mut self, n: u32);
    fn put_u64(&mut self, n: u64);
    fn put_slice(&mut self, src: &[u8]);
    // ...
}
```

### Read Trait

```rust
pub trait Read: Sized {
    /// 역직렬화 시 적용할 제약 조건 타입
    type Cfg;

    /// 버퍼에서 타입을 역직렬화합니다.
    fn read_cfg(buf: &mut impl Buf, cfg: &Self::Cfg) -> Result<Self>;
}
```

**설계 포인트**:
- `Sized`: 컴파일 타임에 크기를 알아야 함
- `type Cfg`: 유연한 제약 조건 (제네릭 대신)
- `Result<Self>`: 실패 가능한 연산 (악의적 입력)

**Buf 인터페이스**:
```rust
pub trait Buf {
    fn remaining(&self) -> usize;
    fn get_u8(&mut self) -> u8;
    fn get_u16(&mut self) -> u16;
    fn get_u32(&mut self) -> u32;
    fn get_u64(&mut self) -> u64;
    fn copy_to_slice(&mut self, dst: &mut [u8]);
    // ...
}
```

### EncodeSize Trait

```rust
pub trait EncodeSize {
    /// 직렬화된 바이트 크기를 반환합니다 (할당 없이).
    fn encode_size(&self) -> usize;
}
```

**왜 별도 Trait인가?**:
1. **사전 할당**: 버퍼를 정확한 크기로 할당
2. **프레이밍**: 네트워크 헤더에 길이 포함
3. **최적화**: 크기 계산을 별도로 캐싱 가능

### FixedSize Trait

```rust
pub trait FixedSize {
    /// 컴파일 타임 크기 상수
    const SIZE: usize;
}

// 자동 구현
impl<T: FixedSize> EncodeSize for T {
    fn encode_size(&self) -> usize {
        T::SIZE
    }
}
```

**장점**:
- **제로 비용**: 런타임 계산 없음
- **컴파일 타임 검증**: 크기 불일치 조기 발견
- **최적화**: 상수 폴딩

### 복합 Trait

#### Encode Trait

```rust
pub trait Encode: Write + EncodeSize {
    /// 타입을 바이트로 인코딩합니다.
    fn encode(&self) -> BytesMut {
        let size = self.encode_size();
        let mut buf = BytesMut::with_capacity(size);
        self.write(&mut buf);
        buf
    }
}

// Blanket implementation
impl<T: Write + EncodeSize> Encode for T {}
```

**패턴**: Blanket implementation으로 자동 구현.

#### Decode Trait

```rust
pub trait Decode: Read {
    /// 버퍼 전체를 소비하며 디코딩합니다.
    fn decode_cfg(buf: &mut impl Buf, cfg: &Self::Cfg) -> Result<Self> {
        let value = Self::read_cfg(buf, cfg)?;

        // 남은 바이트 검증 (보안)
        if buf.remaining() > 0 {
            return Err(Error::TrailingBytes);
        }

        Ok(value)
    }
}

// Blanket implementation
impl<T: Read> Decode for T {}
```

**보안 검증**: 버퍼를 완전히 소비했는지 확인.

#### Codec Trait

```rust
pub trait Codec: Encode + Decode {}

// Blanket implementation
impl<T: Encode + Decode> Codec for T {}
```

**마커 Trait**: 양방향 직렬화 능력을 표시.

## 원시 타입 구현

### 정수 타입 (u32 예시)

```rust
impl Write for u32 {
    fn write(&self, buf: &mut impl BufMut) {
        buf.put_u32(*self); // Big-endian (네트워크 바이트 순서)
    }
}

impl EncodeSize for u32 {
    fn encode_size(&self) -> usize {
        4 // 항상 4바이트
    }
}

impl FixedSize for u32 {
    const SIZE: usize = 4;
}

impl Read for u32 {
    type Cfg = (); // 제약 없음

    fn read_cfg(buf: &mut impl Buf, _cfg: &()) -> Result<Self> {
        if buf.remaining() < 4 {
            return Err(Error::UnexpectedEof);
        }
        Ok(buf.get_u32())
    }
}
```

**바이트 순서**: Big-endian (네트워크 표준).

### 가변 길이 정수 (VarInt)

실제로는 고정 길이를 사용하지만, 가변 길이 인코딩을 원한다면:

```rust
pub struct VarU64(pub u64);

impl Write for VarU64 {
    fn write(&self, buf: &mut impl BufMut) {
        let mut n = self.0;
        loop {
            let mut byte = (n & 0x7F) as u8;
            n >>= 7;
            if n != 0 {
                byte |= 0x80; // 연속 비트
            }
            buf.put_u8(byte);
            if n == 0 {
                break;
            }
        }
    }
}

impl EncodeSize for VarU64 {
    fn encode_size(&self) -> usize {
        let mut n = self.0;
        let mut size = 0;
        loop {
            size += 1;
            n >>= 7;
            if n == 0 {
                break;
            }
        }
        size
    }
}

impl Read for VarU64 {
    type Cfg = ();

    fn read_cfg(buf: &mut impl Buf, _cfg: &()) -> Result<Self> {
        let mut result = 0u64;
        let mut shift = 0;

        loop {
            if shift >= 64 {
                return Err(Error::VarIntOverflow);
            }
            if buf.remaining() == 0 {
                return Err(Error::UnexpectedEof);
            }

            let byte = buf.get_u8();
            result |= ((byte & 0x7F) as u64) << shift;

            if byte & 0x80 == 0 {
                break;
            }

            shift += 7;
        }

        Ok(VarU64(result))
    }
}
```

### Boolean

```rust
impl Write for bool {
    fn write(&self, buf: &mut impl BufMut) {
        buf.put_u8(if *self { 1 } else { 0 });
    }
}

impl FixedSize for bool {
    const SIZE: usize = 1;
}

impl Read for bool {
    type Cfg = ();

    fn read_cfg(buf: &mut impl Buf, _cfg: &()) -> Result<Self> {
        match buf.get_u8() {
            0 => Ok(false),
            1 => Ok(true),
            _ => Err(Error::InvalidBool), // 2+ 거부 (보안)
        }
    }
}
```

**보안**: 0과 1만 허용 (다른 값 거부).

### 바이트 배열

```rust
impl<const N: usize> Write for [u8; N] {
    fn write(&self, buf: &mut impl BufMut) {
        buf.put_slice(self);
    }
}

impl<const N: usize> FixedSize for [u8; N] {
    const SIZE: usize = N;
}

impl<const N: usize> Read for [u8; N] {
    type Cfg = ();

    fn read_cfg(buf: &mut impl Buf, _cfg: &()) -> Result<Self> {
        if buf.remaining() < N {
            return Err(Error::UnexpectedEof);
        }
        let mut arr = [0u8; N];
        buf.copy_to_slice(&mut arr);
        Ok(arr)
    }
}
```

**제로 카피**: `copy_to_slice`로 직접 복사.

## 컬렉션 구현

### Vec\<T\>

```rust
impl<T: Write> Write for Vec<T> {
    fn write(&self, buf: &mut impl BufMut) {
        // 길이를 u64로 인코딩
        (self.len() as u64).write(buf);

        // 각 요소 직렬화
        for item in self {
            item.write(buf);
        }
    }
}

impl<T: EncodeSize> EncodeSize for Vec<T> {
    fn encode_size(&self) -> usize {
        let len_size = 8; // u64 길이
        let items_size: usize = self.iter()
            .map(|item| item.encode_size())
            .sum();
        len_size + items_size
    }
}

impl<T: Read> Read for Vec<T> {
    type Cfg = usize; // 최대 요소 개수

    fn read_cfg(buf: &mut impl Buf, max_len: &usize) -> Result<Self> {
        let len = u64::read(buf)?;

        // DoS 방어: 길이 제한
        if len > *max_len as u64 {
            return Err(Error::ExceedsMaxLength);
        }

        let mut vec = Vec::with_capacity(len as usize);
        for _ in 0..len {
            let item = T::read_cfg(buf, &T::Cfg::default())?;
            vec.push(item);
        }

        Ok(vec)
    }
}
```

**Wire Format**:
```
[u64 length][item1][item2][item3]...
```

### Option\<T\>

```rust
impl<T: Write> Write for Option<T> {
    fn write(&self, buf: &mut impl BufMut) {
        match self {
            None => 0u8.write(buf),
            Some(value) => {
                1u8.write(buf);
                value.write(buf);
            }
        }
    }
}

impl<T: EncodeSize> EncodeSize for Option<T> {
    fn encode_size(&self) -> usize {
        1 + match self { // 1바이트 태그
            None => 0,
            Some(value) => value.encode_size(),
        }
    }
}

impl<T: Read> Read for Option<T> {
    type Cfg = T::Cfg;

    fn read_cfg(buf: &mut impl Buf, cfg: &Self::Cfg) -> Result<Self> {
        match u8::read(buf)? {
            0 => Ok(None),
            1 => Ok(Some(T::read_cfg(buf, cfg)?)),
            _ => Err(Error::InvalidOptionTag),
        }
    }
}
```

**Wire Format**:
```
None:      [0]
Some(val): [1][value bytes]
```

### BTreeMap\<K, V\>

```rust
impl<K: Write + Ord, V: Write> Write for BTreeMap<K, V> {
    fn write(&self, buf: &mut impl BufMut) {
        (self.len() as u64).write(buf);

        // BTreeMap은 이미 정렬되어 있음 (결정론적)
        for (key, value) in self {
            key.write(buf);
            value.write(buf);
        }
    }
}

impl<K: EncodeSize, V: EncodeSize> EncodeSize for BTreeMap<K, V> {
    fn encode_size(&self) -> usize {
        let len_size = 8;
        let pairs_size: usize = self.iter()
            .map(|(k, v)| k.encode_size() + v.encode_size())
            .sum();
        len_size + pairs_size
    }
}

impl<K: Read + Ord, V: Read> Read for BTreeMap<K, V> {
    type Cfg = (usize, K::Cfg, V::Cfg); // (max_len, key_cfg, value_cfg)

    fn read_cfg(buf: &mut impl Buf, cfg: &Self::Cfg) -> Result<Self> {
        let (max_len, key_cfg, value_cfg) = cfg;
        let len = u64::read(buf)?;

        if len > *max_len as u64 {
            return Err(Error::ExceedsMaxLength);
        }

        let mut map = BTreeMap::new();
        for _ in 0..len {
            let key = K::read_cfg(buf, key_cfg)?;
            let value = V::read_cfg(buf, value_cfg)?;

            // 중복 키 검증
            if map.insert(key, value).is_some() {
                return Err(Error::DuplicateKey);
            }
        }

        Ok(map)
    }
}
```

**결정론성**: BTreeMap의 정렬된 순회 순서 보장.

### 튜플

```rust
// 2-튜플 예시
impl<T1: Write, T2: Write> Write for (T1, T2) {
    fn write(&self, buf: &mut impl BufMut) {
        self.0.write(buf);
        self.1.write(buf);
    }
}

impl<T1: EncodeSize, T2: EncodeSize> EncodeSize for (T1, T2) {
    fn encode_size(&self) -> usize {
        self.0.encode_size() + self.1.encode_size()
    }
}

impl<T1: Read, T2: Read> Read for (T1, T2) {
    type Cfg = (T1::Cfg, T2::Cfg);

    fn read_cfg(buf: &mut impl Buf, cfg: &Self::Cfg) -> Result<Self> {
        let v1 = T1::read_cfg(buf, &cfg.0)?;
        let v2 = T2::read_cfg(buf, &cfg.1)?;
        Ok((v1, v2))
    }
}

// 12-튜플까지 동일 패턴으로 구현됨
```

## Extension Trait 패턴

### ReadExt

```rust
pub trait ReadExt: Read<Cfg = ()> {
    /// Cfg = ()일 때 간편한 읽기
    fn read(buf: &mut impl Buf) -> Result<Self> {
        Self::read_cfg(buf, &())
    }
}

// Blanket implementation
impl<T: Read<Cfg = ()>> ReadExt for T {}
```

**사용 예**:
```rust
// 기존 방식
let value = u32::read_cfg(buf, &())?;

// Extension trait 사용
let value = u32::read(buf)?;
```

### DecodeExt

```rust
pub trait DecodeExt: Decode<Cfg = ()> {
    /// Cfg = ()일 때 간편한 디코딩
    fn decode(buf: &mut impl Buf) -> Result<Self> {
        Self::decode_cfg(buf, &())
    }
}

// Blanket implementation
impl<T: Decode<Cfg = ()>> DecodeExt for T {}
```

### ReadRangeExt

```rust
pub trait ReadRangeExt: Read {
    /// 범위 제약이 있는 읽기
    fn read_range(
        buf: &mut impl Buf,
        min: usize,
        max: usize,
        cfg: &Self::Cfg,
    ) -> Result<Self> {
        let value = Self::read_cfg(buf, cfg)?;
        // 범위 검증 로직
        Ok(value)
    }
}
```

## Cfg 타입 활용

### 단순 제약 (최대 길이)

```rust
impl Read for Vec<u8> {
    type Cfg = usize; // 최대 바이트 수

    fn read_cfg(buf: &mut impl Buf, max_len: &usize) -> Result<Self> {
        let len = u64::read(buf)?;

        if len > *max_len as u64 {
            return Err(Error::ExceedsMaxLength);
        }

        let mut vec = vec![0u8; len as usize];
        buf.copy_to_slice(&mut vec);
        Ok(vec)
    }
}
```

### 복합 제약

```rust
pub struct MessageCfg {
    pub max_payload_len: usize,
    pub max_headers: usize,
    pub allowed_versions: Vec<u8>,
}

impl Read for Message {
    type Cfg = MessageCfg;

    fn read_cfg(buf: &mut impl Buf, cfg: &MessageCfg) -> Result<Self> {
        let version = u8::read(buf)?;

        // 버전 검증
        if !cfg.allowed_versions.contains(&version) {
            return Err(Error::UnsupportedVersion);
        }

        // 헤더 개수 검증
        let headers = Vec::read_cfg(buf, &cfg.max_headers)?;

        // 페이로드 길이 검증
        let payload = Vec::read_cfg(buf, &cfg.max_payload_len)?;

        Ok(Message { version, headers, payload })
    }
}
```

### 제약 없음 (Unit Type)

```rust
impl Read for SimpleStruct {
    type Cfg = (); // 제약 없음

    fn read_cfg(buf: &mut impl Buf, _cfg: &()) -> Result<Self> {
        // 제약 검증 없이 읽기
        Ok(SimpleStruct {
            field1: u32::read(buf)?,
            field2: u64::read(buf)?,
        })
    }
}
```

## 의존성 그래프

```
commonware-codec
    ├─→ bytes (버퍼 관리)
    │   ├─→ Buf trait
    │   └─→ BufMut trait
    │
    └─→ commonware-macros (매크로)
        └─→ derive 매크로 (미래 확장)
```

### bytes 크레이트

```rust
// BufMut 예시 구현
impl BufMut for Vec<u8> {
    fn put_u8(&mut self, n: u8) {
        self.push(n);
    }

    fn put_slice(&mut self, src: &[u8]) {
        self.extend_from_slice(src);
    }
}

// Buf 예시 구현
impl Buf for &[u8] {
    fn remaining(&self) -> usize {
        self.len()
    }

    fn get_u8(&mut self) -> u8 {
        let byte = self[0];
        *self = &self[1..];
        byte
    }
}
```

## 실제 사용 예제

### 네트워크 메시지

```rust
#[derive(Debug, PartialEq)]
pub enum NetworkMessage {
    Ping { nonce: u64 },
    Pong { nonce: u64 },
    Block { height: u64, data: Vec<u8> },
}

impl Write for NetworkMessage {
    fn write(&self, buf: &mut impl BufMut) {
        match self {
            NetworkMessage::Ping { nonce } => {
                0u8.write(buf); // 타입 태그
                nonce.write(buf);
            }
            NetworkMessage::Pong { nonce } => {
                1u8.write(buf);
                nonce.write(buf);
            }
            NetworkMessage::Block { height, data } => {
                2u8.write(buf);
                height.write(buf);
                data.write(buf);
            }
        }
    }
}

impl EncodeSize for NetworkMessage {
    fn encode_size(&self) -> usize {
        1 + match self { // 1바이트 태그
            NetworkMessage::Ping { nonce } |
            NetworkMessage::Pong { nonce } => nonce.encode_size(),
            NetworkMessage::Block { height, data } => {
                height.encode_size() + data.encode_size()
            }
        }
    }
}

impl Read for NetworkMessage {
    type Cfg = usize; // 최대 블록 크기

    fn read_cfg(buf: &mut impl Buf, max_block_size: &usize) -> Result<Self> {
        let tag = u8::read(buf)?;
        match tag {
            0 => Ok(NetworkMessage::Ping {
                nonce: u64::read(buf)?,
            }),
            1 => Ok(NetworkMessage::Pong {
                nonce: u64::read(buf)?,
            }),
            2 => Ok(NetworkMessage::Block {
                height: u64::read(buf)?,
                data: Vec::read_cfg(buf, max_block_size)?,
            }),
            _ => Err(Error::InvalidMessageType),
        }
    }
}
```

### 블록체인 블록

```rust
#[derive(Debug, Clone)]
pub struct Block {
    pub header: BlockHeader,
    pub transactions: Vec<Transaction>,
}

#[derive(Debug, Clone)]
pub struct BlockHeader {
    pub version: u32,
    pub height: u64,
    pub prev_hash: [u8; 32],
    pub merkle_root: [u8; 32],
    pub timestamp: u64,
}

impl Write for BlockHeader {
    fn write(&self, buf: &mut impl BufMut) {
        self.version.write(buf);
        self.height.write(buf);
        self.prev_hash.write(buf);
        self.merkle_root.write(buf);
        self.timestamp.write(buf);
    }
}

impl FixedSize for BlockHeader {
    const SIZE: usize = 4 + 8 + 32 + 32 + 8; // 84 바이트
}

impl Read for BlockHeader {
    type Cfg = ();

    fn read_cfg(buf: &mut impl Buf, _cfg: &()) -> Result<Self> {
        Ok(BlockHeader {
            version: u32::read(buf)?,
            height: u64::read(buf)?,
            prev_hash: <[u8; 32]>::read(buf)?,
            merkle_root: <[u8; 32]>::read(buf)?,
            timestamp: u64::read(buf)?,
        })
    }
}

pub struct BlockCfg {
    pub max_transactions: usize,
    pub max_tx_size: usize,
}

impl Write for Block {
    fn write(&self, buf: &mut impl BufMut) {
        self.header.write(buf);
        self.transactions.write(buf);
    }
}

impl EncodeSize for Block {
    fn encode_size(&self) -> usize {
        BlockHeader::SIZE + self.transactions.encode_size()
    }
}

impl Read for Block {
    type Cfg = BlockCfg;

    fn read_cfg(buf: &mut impl Buf, cfg: &BlockCfg) -> Result<Self> {
        let header = BlockHeader::read(buf)?;
        let transactions = Vec::read_cfg(buf, &cfg.max_transactions)?;

        Ok(Block { header, transactions })
    }
}
```

## 에러 타입

```rust
#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("unexpected end of buffer")]
    UnexpectedEof,

    #[error("trailing bytes after decode")]
    TrailingBytes,

    #[error("exceeds maximum length")]
    ExceedsMaxLength,

    #[error("invalid boolean value")]
    InvalidBool,

    #[error("invalid option tag")]
    InvalidOptionTag,

    #[error("duplicate key in map")]
    DuplicateKey,

    #[error("invalid message type")]
    InvalidMessageType,

    #[error("unsupported version")]
    UnsupportedVersion,

    #[error("varint overflow")]
    VarIntOverflow,
}
```

## 성능 최적화 패턴

### 1. 크기 캐싱

```rust
pub struct CachedMessage {
    data: Vec<u8>,
    cached_size: Option<usize>,
}

impl EncodeSize for CachedMessage {
    fn encode_size(&self) -> usize {
        if let Some(size) = self.cached_size {
            return size;
        }

        let size = self.data.encode_size();
        // 캐싱은 &mut self가 필요하므로 실제로는 별도 메서드 필요
        size
    }
}
```

### 2. 제로 카피 디코딩

```rust
use bytes::Bytes;

pub struct ZeroCopyMessage {
    payload: Bytes, // 참조 카운팅, 복사 없음
}

impl Read for ZeroCopyMessage {
    type Cfg = usize;

    fn read_cfg(buf: &mut impl Buf, max_len: &usize) -> Result<Self> {
        let len = u64::read(buf)? as usize;

        if len > *max_len {
            return Err(Error::ExceedsMaxLength);
        }

        // Bytes::copy_from_slice 대신 split_to 사용
        let payload = buf.copy_to_bytes(len);

        Ok(ZeroCopyMessage { payload })
    }
}
```

### 3. 배치 직렬화

```rust
pub fn encode_batch<T: Write>(items: &[T]) -> BytesMut {
    let total_size: usize = items.iter()
        .map(|item| item.encode_size())
        .sum();

    let mut buf = BytesMut::with_capacity(total_size);

    for item in items {
        item.write(&mut buf);
    }

    buf
}
```

## 다음 단계

- **[이론 배경](./theory.md)**: 직렬화 이론과 설계 원칙
- **[실전 가이드](./practical-guide.md)**: 커스텀 타입 구현 방법
- **[README](./README.md)**: Codec 개요로 돌아가기

## 참고 자료

- [bytes 크레이트 문서](https://docs.rs/bytes)
- [Commonware Codec API](https://docs.rs/commonware-codec)
- [Rust 성능 최적화](https://nnethercote.github.io/perf-book/)
