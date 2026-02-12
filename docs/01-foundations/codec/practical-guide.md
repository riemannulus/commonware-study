# Codec Primitive 실전 가이드

이 문서는 Commonware Codec을 실제 프로젝트에서 사용하는 방법을 안내합니다.

## 목차

1. [커스텀 타입 구현](#커스텀-타입-구현)
2. [베스트 프랙티스](#베스트-프랙티스)
3. [버전 관리 전략](#버전-관리-전략)
4. [일반적인 패턴](#일반적인-패턴)
5. [성능 최적화](#성능-최적화)
6. [디버깅 팁](#디버깅-팁)

## 커스텀 타입 구현

### 기본 구조체

```rust
use commonware_codec::{Encode, Decode, Write, Read, EncodeSize, Result};
use bytes::{Buf, BufMut};

#[derive(Debug, Clone, PartialEq)]
pub struct Transaction {
    pub nonce: u64,
    pub sender: [u8; 32],
    pub recipient: [u8; 32],
    pub amount: u64,
    pub data: Vec<u8>,
}

impl Write for Transaction {
    fn write(&self, buf: &mut impl BufMut) {
        self.nonce.write(buf);
        self.sender.write(buf);
        self.recipient.write(buf);
        self.amount.write(buf);
        self.data.write(buf);
    }
}

impl EncodeSize for Transaction {
    fn encode_size(&self) -> usize {
        self.nonce.encode_size()      // 8
            + self.sender.encode_size()    // 32
            + self.recipient.encode_size() // 32
            + self.amount.encode_size()    // 8
            + self.data.encode_size()      // 8 + len
    }
}

impl Read for Transaction {
    type Cfg = usize; // 최대 data 크기

    fn read_cfg(buf: &mut impl Buf, max_data_size: &usize) -> Result<Self> {
        Ok(Transaction {
            nonce: u64::read(buf)?,
            sender: <[u8; 32]>::read(buf)?,
            recipient: <[u8; 32]>::read(buf)?,
            amount: u64::read(buf)?,
            data: Vec::read_cfg(buf, max_data_size)?,
        })
    }
}

impl Encode for Transaction {}
impl Decode for Transaction {}
```

### Enum 타입

```rust
#[derive(Debug, Clone, PartialEq)]
pub enum MessageType {
    Request { id: u64, payload: Vec<u8> },
    Response { id: u64, status: u8, data: Vec<u8> },
    Error { id: u64, code: u32, message: String },
}

impl Write for MessageType {
    fn write(&self, buf: &mut impl BufMut) {
        match self {
            MessageType::Request { id, payload } => {
                0u8.write(buf);  // 타입 태그
                id.write(buf);
                payload.write(buf);
            }
            MessageType::Response { id, status, data } => {
                1u8.write(buf);
                id.write(buf);
                status.write(buf);
                data.write(buf);
            }
            MessageType::Error { id, code, message } => {
                2u8.write(buf);
                id.write(buf);
                code.write(buf);
                message.as_bytes().to_vec().write(buf);
            }
        }
    }
}

impl EncodeSize for MessageType {
    fn encode_size(&self) -> usize {
        1 + match self {
            MessageType::Request { id, payload } => {
                id.encode_size() + payload.encode_size()
            }
            MessageType::Response { id, status, data } => {
                id.encode_size() + status.encode_size() + data.encode_size()
            }
            MessageType::Error { id, code, message } => {
                id.encode_size() + code.encode_size()
                    + message.as_bytes().to_vec().encode_size()
            }
        }
    }
}

pub struct MessageCfg {
    pub max_payload: usize,
    pub max_message: usize,
}

impl Read for MessageType {
    type Cfg = MessageCfg;

    fn read_cfg(buf: &mut impl Buf, cfg: &MessageCfg) -> Result<Self> {
        let tag = u8::read(buf)?;
        match tag {
            0 => Ok(MessageType::Request {
                id: u64::read(buf)?,
                payload: Vec::read_cfg(buf, &cfg.max_payload)?,
            }),
            1 => Ok(MessageType::Response {
                id: u64::read(buf)?,
                status: u8::read(buf)?,
                data: Vec::read_cfg(buf, &cfg.max_payload)?,
            }),
            2 => {
                let id = u64::read(buf)?;
                let code = u32::read(buf)?;
                let bytes: Vec<u8> = Vec::read_cfg(buf, &cfg.max_message)?;
                let message = String::from_utf8(bytes)
                    .map_err(|_| commonware_codec::Error::InvalidData)?;
                Ok(MessageType::Error { id, code, message })
            }
            _ => Err(commonware_codec::Error::InvalidVariant),
        }
    }
}
```

### 제네릭 타입

```rust
#[derive(Debug, Clone)]
pub struct Wrapper<T> {
    pub version: u8,
    pub timestamp: u64,
    pub inner: T,
}

impl<T: Write> Write for Wrapper<T> {
    fn write(&self, buf: &mut impl BufMut) {
        self.version.write(buf);
        self.timestamp.write(buf);
        self.inner.write(buf);
    }
}

impl<T: EncodeSize> EncodeSize for Wrapper<T> {
    fn encode_size(&self) -> usize {
        1 + 8 + self.inner.encode_size()
    }
}

impl<T: Read> Read for Wrapper<T> {
    type Cfg = T::Cfg;

    fn read_cfg(buf: &mut impl Buf, cfg: &Self::Cfg) -> Result<Self> {
        Ok(Wrapper {
            version: u8::read(buf)?,
            timestamp: u64::read(buf)?,
            inner: T::read_cfg(buf, cfg)?,
        })
    }
}
```

## 베스트 프랙티스

### 1. 항상 Cfg를 통해 크기 제한

```rust
// ❌ 나쁨: 제한 없음
impl Read for UnsafeMessage {
    type Cfg = ();
    fn read_cfg(buf: &mut impl Buf, _: &()) -> Result<Self> {
        let data: Vec<u8> = Vec::read(buf)?; // DoS 가능
        Ok(UnsafeMessage { data })
    }
}

// ✅ 좋음: 크기 제한
impl Read for SafeMessage {
    type Cfg = usize;
    fn read_cfg(buf: &mut impl Buf, max_size: &usize) -> Result<Self> {
        let data = Vec::read_cfg(buf, max_size)?;
        Ok(SafeMessage { data })
    }
}
```

### 2. FixedSize 적극 활용

```rust
// 고정 크기 타입은 FixedSize 구현
#[derive(Debug, Clone)]
pub struct Header {
    pub version: u32,
    pub flags: u16,
    pub length: u32,
}

impl FixedSize for Header {
    const SIZE: usize = 4 + 2 + 4; // 10바이트
}

// EncodeSize는 자동 구현됨
```

### 3. 결정론적 컬렉션 사용

```rust
use std::collections::BTreeMap;

// ❌ 나쁨: 순서 비결정적
// HashMap<K, V>

// ✅ 좋음: 순서 결정적
BTreeMap<K, V>
BTreeSet<T>
Vec<T>  // 순서 유지
```

### 4. 버퍼 크기 사전 계산

```rust
// ✅ 효율적: 한 번의 할당
fn encode_batch(items: &[Item]) -> BytesMut {
    let size: usize = items.iter().map(|i| i.encode_size()).sum();
    let mut buf = BytesMut::with_capacity(size);
    for item in items {
        item.write(&mut buf);
    }
    buf
}
```

## 버전 관리 전략

### 버전 필드 추가

```rust
pub struct VersionedMessage {
    pub version: u8,
    pub payload: MessagePayload,
}

pub enum MessagePayload {
    V1(MessageV1),
    V2(MessageV2),
}

impl Read for VersionedMessage {
    type Cfg = MessageCfg;

    fn read_cfg(buf: &mut impl Buf, cfg: &MessageCfg) -> Result<Self> {
        let version = u8::read(buf)?;
        let payload = match version {
            1 => MessagePayload::V1(MessageV1::read_cfg(buf, cfg)?),
            2 => MessagePayload::V2(MessageV2::read_cfg(buf, cfg)?),
            _ => return Err(Error::UnsupportedVersion),
        };
        Ok(VersionedMessage { version, payload })
    }
}
```

### 하위 호환성 유지

```rust
// V1 → V2 마이그레이션
impl From<MessageV1> for MessageV2 {
    fn from(v1: MessageV1) -> Self {
        MessageV2 {
            // V1 필드 복사
            id: v1.id,
            data: v1.data,
            // V2 신규 필드에 기본값
            priority: 0,
            metadata: BTreeMap::new(),
        }
    }
}
```

## 일반적인 패턴

### 래퍼 타입으로 검증

```rust
pub struct NonEmptyVec<T>(Vec<T>);

impl<T: Read> Read for NonEmptyVec<T> {
    type Cfg = usize;

    fn read_cfg(buf: &mut impl Buf, max_len: &usize) -> Result<Self> {
        let vec: Vec<T> = Vec::read_cfg(buf, max_len)?;
        if vec.is_empty() {
            return Err(Error::EmptyCollection);
        }
        Ok(NonEmptyVec(vec))
    }
}
```

### 지연 디코딩 (Lazy Decoding)

```rust
use bytes::Bytes;

pub struct LazyBlock {
    pub header: BlockHeader,
    pub transactions_raw: Bytes, // 나중에 필요할 때 디코딩
}

impl LazyBlock {
    pub fn transactions(&self) -> Result<Vec<Transaction>> {
        let mut buf = self.transactions_raw.clone();
        Vec::read_cfg(&mut buf, &1000)
    }
}
```

### 스트리밍 디코딩

```rust
pub struct StreamDecoder {
    buffer: BytesMut,
    max_message_size: usize,
}

impl StreamDecoder {
    pub fn decode_next<T: Decode>(&mut self) -> Result<Option<T>> {
        if self.buffer.len() < 4 {
            return Ok(None); // 길이 헤더 대기
        }

        let len = u32::from_be_bytes(
            self.buffer[..4].try_into().unwrap()
        ) as usize;

        if len > self.max_message_size {
            return Err(Error::MessageTooLarge);
        }

        if self.buffer.len() < 4 + len {
            return Ok(None); // 데이터 대기
        }

        self.buffer.advance(4);
        let data = self.buffer.split_to(len);
        let message = T::decode(&mut data.freeze())?;
        Ok(Some(message))
    }
}
```

## 성능 최적화

### 1. 배치 처리

```rust
pub fn encode_many<T: Encode>(items: &[T]) -> Vec<BytesMut> {
    items.par_iter() // Rayon 병렬 처리
        .map(|item| item.encode())
        .collect()
}
```

### 2. 버퍼 재사용

```rust
pub struct EncoderPool {
    buffers: Vec<BytesMut>,
}

impl EncoderPool {
    pub fn encode<T: Encode>(&mut self, item: &T) -> BytesMut {
        let mut buf = self.buffers.pop()
            .unwrap_or_else(|| BytesMut::with_capacity(4096));

        buf.clear();
        buf.reserve(item.encode_size());
        item.write(&mut buf);
        buf
    }

    pub fn return_buffer(&mut self, buf: BytesMut) {
        self.buffers.push(buf);
    }
}
```

### 3. 제로 카피 활용

```rust
use bytes::Bytes;

impl Read for ZeroCopyData {
    type Cfg = usize;

    fn read_cfg(buf: &mut impl Buf, max_len: &usize) -> Result<Self> {
        let len = u64::read(buf)? as usize;
        if len > *max_len {
            return Err(Error::TooLarge);
        }

        // copy_to_bytes는 가능하면 제로 카피
        let data = buf.copy_to_bytes(len);
        Ok(ZeroCopyData { data })
    }
}
```

## 디버깅 팁

### 1. 헥스 덤프

```rust
fn debug_encode<T: Encode>(item: &T) {
    let bytes = item.encode();
    println!("Encoded {} bytes:", bytes.len());
    for (i, chunk) in bytes.chunks(16).enumerate() {
        print!("{:04x}: ", i * 16);
        for byte in chunk {
            print!("{:02x} ", byte);
        }
        println!();
    }
}
```

### 2. 디코딩 진행 추적

```rust
fn debug_decode<T: Read>(mut buf: &[u8], cfg: &T::Cfg) -> Result<T> {
    let start_len = buf.len();
    let result = T::read_cfg(&mut buf, cfg)?;
    let consumed = start_len - buf.len();
    println!("Decoded {} bytes, {} remaining", consumed, buf.len());
    Ok(result)
}
```

### 3. 라운드트립 테스트

```rust
#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;

    proptest! {
        #[test]
        fn roundtrip(
            nonce in 0u64..u64::MAX,
            amount in 0u64..u64::MAX,
        ) {
            let tx = Transaction {
                nonce,
                sender: [0u8; 32],
                recipient: [1u8; 32],
                amount,
                data: vec![],
            };

            let encoded = tx.encode();
            let decoded = Transaction::decode_cfg(
                &mut encoded.as_ref(),
                &1024
            ).unwrap();

            assert_eq!(tx, decoded);
        }
    }
}
```

## 흔한 실수와 해결책

### 1. 버퍼 크기 부족

```rust
// ❌ 에러: 버퍼 공간 부족
let mut buf = BytesMut::with_capacity(10);
large_struct.write(&mut buf); // panic!

// ✅ 수정: encode_size() 사용
let mut buf = BytesMut::with_capacity(large_struct.encode_size());
large_struct.write(&mut buf);
```

### 2. 남은 바이트 무시

```rust
// ❌ 위험: 남은 바이트 무시
let value = T::read(&mut buf)?;

// ✅ 안전: decode()로 완전 소비 확인
let value = T::decode(&mut buf)?;
```

### 3. 비결정적 직렬화

```rust
// ❌ 비결정적: HashMap 순서
let map: HashMap<String, u64> = ...;

// ✅ 결정적: BTreeMap 사용
let map: BTreeMap<String, u64> = ...;
```

## 다음 단계

- [코드 분석](./code-analysis.md)으로 내부 구현 이해
- [이론 배경](./theory.md)으로 설계 원칙 학습
- [Network Primitive](../../03-networking/p2p/README.md)로 실제 사용 확인

## 참고 자료

- [Commonware Codec API](https://docs.rs/commonware-codec)
- [bytes 크레이트](https://docs.rs/bytes)
- [Rust 성능 가이드](https://nnethercote.github.io/perf-book/)
