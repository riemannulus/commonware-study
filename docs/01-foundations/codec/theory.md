# Codec Primitive 이론

이 문서는 직렬화(serialization) 이론과 Commonware Codec의 설계 철학을 다룹니다.

## 목차

1. [직렬화란 무엇인가](#직렬화란-무엇인가)
2. [Wire Format 설계 원칙](#wire-format-설계-원칙)
3. [결정론적 직렬화](#결정론적-직렬화)
4. [다른 직렬화 방식과의 비교](#다른-직렬화-방식과의-비교)
5. [제로 카피 최적화](#제로-카피-최적화)
6. [보안 고려사항](#보안-고려사항)

## 직렬화란 무엇인가

### 정의

**직렬화(Serialization)**는 메모리 내 데이터 구조를 바이트 시퀀스로 변환하는 과정입니다. **역직렬화(Deserialization)**는 그 반대입니다.

```
메모리 구조     직렬화      바이트 스트림     역직렬화     메모리 구조
┌─────────┐   ───────→   ┌──┬──┬──┬──┐   ───────→   ┌─────────┐
│ struct  │              │01│02│03│04│              │ struct  │
│ Point { │              └──┴──┴──┴──┘              │ Point { │
│  x: 10, │                                          │  x: 10, │
│  y: 20  │                                          │  y: 20  │
│ }       │                                          │ }       │
└─────────┘                                          └─────────┘
```

### 왜 필요한가?

메모리 구조는 프로세스 내부에서만 의미가 있습니다. 다음 상황에서는 바이트 표현이 필요합니다:

1. **네트워크 전송**: 다른 머신으로 데이터 전송
2. **디스크 저장**: 프로그램 종료 후에도 데이터 보존
3. **프로세스 간 통신**: 공유 메모리나 파이프
4. **암호화 서명**: 바이트 시퀀스에 대한 해시/서명

### 직렬화의 속성

좋은 직렬화 시스템은 다음을 만족해야 합니다:

| 속성 | 설명 |
|------|------|
| **정확성** | 역직렬화 후 원본과 동일한 값 |
| **효율성** | 최소 바이트, 빠른 변환 |
| **호환성** | 다른 플랫폼/언어 간 상호운용 |
| **안전성** | 악의적 입력에 대한 방어 |
| **결정론성** | 동일 값 → 동일 바이트 (선택적) |

## Wire Format 설계 원칙

**Wire format**은 직렬화된 데이터의 바이트 레이아웃입니다.

### 1. 자기 기술적(Self-Describing) vs 스키마 기반

#### 자기 기술적 포맷 (JSON, MessagePack)

각 값에 타입 정보 포함:

```json
{"x": 10, "y": 20}
```

**장점**:
- 스키마 없이 파싱 가능
- 유연한 버전 관리
- 사람이 읽을 수 있음 (JSON)

**단점**:
- 크기가 큼 (타입 태그, 필드 이름)
- 파싱 비용 높음

#### 스키마 기반 포맷 (Protobuf, Codec)

사전 정의된 구조:

```
[00 00 00 0A] [00 00 00 14]
   x = 10        y = 20
```

**장점**:
- 컴팩트 (타입 정보 생략)
- 빠른 파싱 (구조 미리 알려짐)

**단점**:
- 스키마 필요
- 버전 관리 복잡

**Commonware 선택**: 스키마 기반 (성능과 크기 중시)

### 2. 바이트 순서 (Endianness)

정수를 바이트로 변환하는 방식:

```rust
let x: u32 = 0x01020304;

// Big-endian (네트워크 바이트 순서)
[01, 02, 03, 04]  // 가장 큰 바이트 먼저

// Little-endian (x86 아키텍처)
[04, 03, 02, 01]  // 가장 작은 바이트 먼저
```

**Commonware 선택**: Big-endian (네트워크 표준, RFC 1700)

**이유**:
- 플랫폼 간 호환성
- 네트워크 프로토콜 관례
- 해시 입력의 일관성

### 3. 가변 길이 vs 고정 길이

#### 고정 길이 인코딩

```rust
// u32: 항상 4바이트
10u32    → [00, 00, 00, 0A]
1000u32  → [00, 00, 03, E8]
```

**장점**:
- 단순하고 빠름
- 랜덤 액세스 가능
- 크기 예측 가능

**단점**:
- 작은 값도 전체 바이트 사용

#### 가변 길이 인코딩 (VarInt)

```rust
// 작은 값은 적은 바이트 사용
10u32    → [0A]         (1바이트)
1000u32  → [E8, 07]     (2바이트)
```

**장점**:
- 평균적으로 작은 크기
- 작은 값에 최적화

**단점**:
- 디코딩 복잡
- 랜덤 액세스 불가
- CPU 비용 높음

**Commonware 선택**: 고정 길이 (단순성과 성능)

### 4. 컬렉션 인코딩

#### 길이 접두사 (Length Prefix)

```
Vec<u32>: [3, 10, 20, 30]

Wire format:
[00 00 00 00 00 00 00 03]  ← 길이 (u64)
[00 00 00 0A]              ← 요소 1: 10
[00 00 00 14]              ← 요소 2: 20
[00 00 00 1E]              ← 요소 3: 30
```

**장점**:
- 사전 할당 가능
- 바운더리 명확

**단점**:
- 8바이트 오버헤드

**Commonware 선택**: 길이 접두사

#### 종료 마커 (Delimiter)

```
[00 00 00 0A] [00 00 00 14] [00 00 00 1E] [FF FF FF FF]
  요소 1        요소 2        요소 3         종료
```

**단점**:
- 길이를 미리 알 수 없음
- 마커와 데이터 구분 필요

### 5. Enum 인코딩

```rust
enum Message {
    Ping,              // 변형 0
    Pong,              // 변형 1
    Data(Vec<u8>),     // 변형 2
}
```

**태그 기반 인코딩**:

```
Ping:
[00]  ← 태그

Pong:
[01]  ← 태그

Data([1, 2, 3]):
[02]                      ← 태그
[00 00 00 00 00 00 00 03] ← Vec 길이
[01] [02] [03]            ← Vec 데이터
```

**Commonware 패턴**: u8 태그 + 페이로드

## 결정론적 직렬화

### 정의

**결정론적 직렬화**: 동일한 값이 항상 동일한 바이트 시퀀스를 생성.

```rust
let msg1 = Message { id: 42, data: vec![1, 2] };
let msg2 = Message { id: 42, data: vec![1, 2] };

assert_eq!(msg1.encode(), msg2.encode()); // 항상 참
```

### 왜 중요한가?

블록체인과 분산 시스템에서는 필수:

#### 1. 해시 기반 무결성

```rust
// 블록 해시는 내용의 결정론적 직렬화에 대한 해시
let block_hash = hash(&block.encode());

// 모든 노드가 동일한 해시를 계산해야 함
assert_eq!(node1_hash, node2_hash);
```

비결정론적이면:
```rust
// 동일한 블록인데 다른 해시!
node1: hash(block) = 0xABCD...
node2: hash(block) = 0x1234... // 합의 실패!
```

#### 2. 서명 검증

```rust
// Alice가 메시지에 서명
let signature = alice.sign(&message.encode());

// Bob이 동일한 바이트로 검증
assert!(alice_pubkey.verify(&message.encode(), &signature));
```

비결정론적이면 서명이 무효화됩니다.

#### 3. 합의 프로토콜

```rust
// 모든 검증자가 동일한 블록 표현에 투표
for validator in validators {
    let vote = validator.vote(&block.encode());
    // 동일한 바이트 → 동일한 투표 대상
}
```

### 결정론성을 깨는 요인

#### 1. HashMap 순회 순서

```rust
// 비결정론적!
let mut map = HashMap::new();
map.insert("a", 1);
map.insert("b", 2);

// 순회 순서가 랜덤
for (k, v) in &map {
    println!("{}: {}", k, v); // "a: 1, b: 2" 또는 "b: 2, a: 1"
}
```

**해결책**: BTreeMap 사용 (정렬된 순서)

```rust
let map = BTreeMap::from([("a", 1), ("b", 2)]);
// 항상 "a: 1, b: 2" 순서
```

#### 2. 부동소수점 연산

```rust
let x = 0.1 + 0.2;
let y = 0.3;
assert_ne!(x, y); // IEEE 754 반올림
```

**해결책**: 정수 또는 고정소수점 사용

```rust
// 센트 단위로 저장
let price_cents: u64 = 299; // $2.99
```

#### 3. 포인터 주소

```rust
// 비결정론적!
let data = vec![1, 2, 3];
let addr = &data as *const _ as usize;
// 매 실행마다 다른 주소
```

**해결책**: 주소가 아닌 값만 직렬화

#### 4. 타임스탬프

```rust
// 비결정론적!
let now = SystemTime::now();
```

**해결책**: 명시적으로 전달된 시간 사용

```rust
struct Block {
    timestamp: u64, // 외부에서 제공
}
```

### Commonware의 결정론성 보장

1. **BTreeMap/BTreeSet 사용**: 정렬된 순서
2. **고정 바이트 순서**: Big-endian
3. **구조체 필드 순서**: 선언 순서대로 직렬화
4. **명시적 타입**: 암묵적 변환 금지

## 다른 직렬화 방식과의 비교

### JSON

```json
{"x": 10, "y": 20}
```

| 측면 | JSON | Commonware Codec |
|------|------|------------------|
| 크기 | 17 바이트 | 8 바이트 |
| 파싱 속도 | 느림 (~100ns) | 빠름 (~10ns) |
| 사람 가독성 | ✓ | ✗ |
| 결정론성 | ✗ (객체 키 순서) | ✓ |
| 타입 안전성 | ✗ (런타임) | ✓ (컴파일 타임) |
| 스키마 필요 | ✗ | ✓ |

**사용 시기**:
- JSON: API, 설정 파일, 디버깅
- Codec: 합의, 네트워크, 저장소

### Protobuf

```protobuf
message Point {
  uint32 x = 1;
  uint32 y = 2;
}
```

| 측면 | Protobuf | Commonware Codec |
|------|----------|------------------|
| 크기 | ~10 바이트 | 8 바이트 |
| 파싱 속도 | 보통 (~50ns) | 빠름 (~10ns) |
| 버전 호환성 | ✓✓ (필드 추가) | ✗ (스키마 변경) |
| 코드 생성 | 필요 (protoc) | 불필요 (Rust trait) |
| 결정론성 | ✗ (맵 순서) | ✓ |
| 복잡도 | 높음 | 낮음 |

**사용 시기**:
- Protobuf: 마이크로서비스, gRPC, 버전 진화
- Codec: 블록체인, 합의, 성능 중요

### Bincode

```rust
bincode::serialize(&point)?
```

| 측면 | Bincode | Commonware Codec |
|------|---------|------------------|
| 크기 | 8 바이트 | 8 바이트 |
| 파싱 속도 | 빠름 (~15ns) | 빠름 (~10ns) |
| 결정론성 | ✗ (기본) | ✓ |
| 보안 | 제한적 | ✓ (Cfg 타입) |
| no_std | ✗ | ✓ |
| 커스터마이징 | 제한적 | 완전 제어 |

**사용 시기**:
- Bincode: 일반 Rust 앱, 캐싱
- Codec: 블록체인, 임베디드

### Serde (범용)

```rust
#[derive(Serialize, Deserialize)]
struct Point { x: u32, y: u32 }
```

| 측면 | Serde | Commonware Codec |
|------|-------|------------------|
| 생태계 | 거대 | 작음 |
| 유연성 | 매우 높음 | 제한적 |
| 학습 곡선 | 가파름 | 완만 |
| 컴파일 시간 | 느림 | 빠름 |
| 결정론성 | 포맷 의존 | ✓ |
| 바이너리 크기 | 큼 | 작음 |

**사용 시기**:
- Serde: 일반 앱, 여러 포맷 지원
- Codec: 블록체인, 단순성, 성능

## 제로 카피 최적화

### 문제: 불필요한 복사

```rust
// 비효율적
fn parse_message(data: &[u8]) -> Message {
    let mut buf = Vec::new();
    buf.extend_from_slice(data); // 복사 1

    let msg = Message::decode(&buf)?; // 복사 2 (내부)
    msg
}
```

총 2번의 메모리 복사.

### 해결책 1: 직접 슬라이스 사용

```rust
// 효율적
fn parse_message(data: &[u8]) -> Message {
    let mut buf = data; // 참조만 복사
    Message::decode(&mut buf)? // 제자리 파싱
}
```

복사 없음.

### 해결책 2: Bytes 크레이트

```rust
use bytes::Bytes;

// 참조 카운팅 기반 제로 카피
let original = Bytes::from(vec![1, 2, 3, 4]);
let slice1 = original.slice(0..2); // 복사 없음, RC만 증가
let slice2 = original.slice(2..4); // 복사 없음
```

**Bytes의 장점**:
- 얕은 복사 (참조 카운팅)
- 슬라이싱 시 메모리 복사 없음
- 스레드 안전

### Codec에서의 적용

```rust
pub struct Message {
    payload: Bytes, // Vec<u8> 대신
}

impl Read for Message {
    type Cfg = usize;

    fn read_cfg(buf: &mut impl Buf, max_len: &usize) -> Result<Self> {
        let len = u64::read(buf)? as usize;

        if len > *max_len {
            return Err(Error::TooLarge);
        }

        // 제로 카피: buf에서 직접 Bytes로
        let payload = buf.copy_to_bytes(len);

        Ok(Message { payload })
    }
}
```

### 성능 비교

```
메시지 크기: 1KB

Vec<u8> 복사:    ~250ns
Bytes 슬라이싱:  ~15ns (16배 빠름)

메시지 크기: 1MB

Vec<u8> 복사:    ~250μs
Bytes 슬라이싱:  ~15ns (16,000배 빠름)
```

## 보안 고려사항

### 1. 길이 폭탄 (Length Bomb)

공격자가 거대한 길이를 전송:

```rust
// 취약한 코드
fn read_vec(buf: &mut impl Buf) -> Vec<u8> {
    let len = u64::read(buf)?;
    let mut vec = Vec::with_capacity(len as usize); // OOM!
    // ...
}
```

**공격**:
```
[FF FF FF FF FF FF FF FF] ← len = u64::MAX
// 할당 시도 → 메모리 부족
```

**방어**:
```rust
impl Read for Vec<u8> {
    type Cfg = usize; // 최대 길이

    fn read_cfg(buf: &mut impl Buf, max_len: &usize) -> Result<Self> {
        let len = u64::read(buf)?;

        if len > *max_len as u64 {
            return Err(Error::ExceedsMaxLength);
        }

        // 안전한 할당
        let mut vec = Vec::with_capacity(len as usize);
        // ...
    }
}
```

### 2. 재귀 폭탄 (Recursion Bomb)

공격자가 깊게 중첩된 구조 전송:

```rust
enum Node {
    Leaf,
    Branch(Box<Node>),
}

// 취약: 무한 재귀
impl Read for Node {
    fn read_cfg(buf: &mut impl Buf, _cfg: &()) -> Result<Self> {
        match u8::read(buf)? {
            0 => Ok(Node::Leaf),
            1 => Ok(Node::Branch(Box::new(Node::read(buf)?))), // 재귀
            _ => Err(Error::InvalidTag),
        }
    }
}
```

**공격**:
```
[1, 1, 1, 1, ... (수천 개) ..., 1, 0]
// 스택 오버플로우
```

**방어**:
```rust
pub struct NodeCfg {
    max_depth: usize,
}

impl Read for Node {
    type Cfg = NodeCfg;

    fn read_cfg(buf: &mut impl Buf, cfg: &NodeCfg) -> Result<Self> {
        if cfg.max_depth == 0 {
            return Err(Error::MaxDepthExceeded);
        }

        match u8::read(buf)? {
            0 => Ok(Node::Leaf),
            1 => {
                let child_cfg = NodeCfg {
                    max_depth: cfg.max_depth - 1,
                };
                Ok(Node::Branch(Box::new(Node::read_cfg(buf, &child_cfg)?)))
            }
            _ => Err(Error::InvalidTag),
        }
    }
}
```

### 3. 정수 오버플로우

```rust
// 취약
let total_size = count * item_size; // 오버플로우 가능
let vec = Vec::with_capacity(total_size);
```

**공격**:
```
count = u64::MAX / 2 + 1
item_size = 2
total_size = 오버플로우 → 작은 값
// 할당은 성공하지만 나중에 버퍼 오버런
```

**방어**:
```rust
let total_size = count.checked_mul(item_size)
    .ok_or(Error::IntegerOverflow)?;
```

### 4. 중복 키 (맵)

```rust
// 취약
impl Read for BTreeMap<K, V> {
    fn read_cfg(buf: &mut impl Buf, cfg: &Cfg) -> Result<Self> {
        let len = u64::read(buf)?;
        let mut map = BTreeMap::new();

        for _ in 0..len {
            let key = K::read_cfg(buf, &cfg.0)?;
            let value = V::read_cfg(buf, &cfg.1)?;
            map.insert(key, value); // 중복 키 무시
        }

        Ok(map)
    }
}
```

**공격**:
```
// 동일한 키를 반복 전송 → CPU 소모 (재삽입)
[key1, val1, key1, val2, key1, val3, ...]
```

**방어**:
```rust
if map.insert(key, value).is_some() {
    return Err(Error::DuplicateKey); // 명시적 거부
}
```

### 5. Cfg 타입의 중요성

Cfg 타입은 **신뢰할 수 없는 입력에 대한 1차 방어선**입니다:

```rust
pub struct NetworkMessageCfg {
    pub max_payload_len: usize,     // 1MB
    pub max_peers: usize,           // 1000
    pub max_block_size: usize,      // 10MB
    pub max_tx_per_block: usize,    // 10000
}

// 모든 네트워크 입력에 제약 적용
let msg = NetworkMessage::read_cfg(buf, &cfg)?;
```

## 이론적 한계

### 1. 크기 효율성

**정보 이론적 하한**:

n비트 정보를 표현하려면 최소 n비트 필요.

```rust
// 32비트 정수
let x: u32 = ...;
// 최소 4바이트 필요 (압축 불가능한 경우)
```

**실제 오버헤드**:
- 타입 태그: enum의 경우 1-2바이트
- 길이 접두사: 컬렉션의 경우 8바이트
- 정렬 패딩: 구조체의 경우 가변

### 2. 속도 효율성

**이론적 최소 비용**:
- 메모리 읽기: ~1ns per byte (L1 캐시)
- 메모리 쓰기: ~1ns per byte

**실제 Codec 비용**:
- 단순 타입 (u32): ~10ns (10배)
- 복잡 구조: ~100ns (100배)

**추가 비용**:
- 함수 호출 오버헤드
- 바이트 순서 변환
- 경계 검사
- 에러 처리

### 3. 표현력 제약

일부 개념은 직렬화 불가능:

```rust
// 직렬화 불가능
let func: fn(u32) -> u32 = |x| x + 1;
let pointer: *const u32 = &x;
let thread: JoinHandle = spawn(...);

// 직렬화 가능하지만 의미 손실
let arc: Arc<Mutex<T>> = ...; // 뮤텍스 상태는?
```

## 모범 사례

### 1. 명시적 버전 관리

```rust
pub struct MessageV1 {
    version: u8, // 항상 1
    data: Vec<u8>,
}

pub struct MessageV2 {
    version: u8, // 항상 2
    data: Vec<u8>,
    metadata: BTreeMap<String, String>, // 새 필드
}

pub enum Message {
    V1(MessageV1),
    V2(MessageV2),
}

impl Read for Message {
    type Cfg = usize;

    fn read_cfg(buf: &mut impl Buf, cfg: &usize) -> Result<Self> {
        let version = u8::read(buf)?;
        match version {
            1 => Ok(Message::V1(MessageV1::read_cfg(buf, cfg)?)),
            2 => Ok(Message::V2(MessageV2::read_cfg(buf, cfg)?)),
            _ => Err(Error::UnsupportedVersion),
        }
    }
}
```

### 2. 작은 타입 사용

```rust
// 나쁨: 과도한 크기
struct SmallData {
    count: u64,    // 실제로는 0-100 범위
    flag: u64,     // 실제로는 bool
}

// 좋음: 적절한 크기
struct SmallData {
    count: u8,     // 0-255 (충분)
    flag: bool,    // 1비트 (1바이트로 인코딩)
}
```

### 3. 벤치마크 기반 최적화

```rust
#[bench]
fn bench_encode(b: &mut Bencher) {
    let data = generate_test_data();
    b.iter(|| {
        black_box(data.encode())
    });
}

#[bench]
fn bench_decode(b: &mut Bencher) {
    let bytes = generate_test_bytes();
    b.iter(|| {
        black_box(Message::decode(&mut bytes.clone()))
    });
}
```

## 다음 단계

- **[실전 가이드](./practical-guide.md)**: 커스텀 타입 구현
- **[코드 분석](./code-analysis.md)**: 구현 상세
- **[README](./README.md)**: Codec 개요

## 참고 문헌

- [Protocol Buffers Encoding](https://developers.google.com/protocol-buffers/docs/encoding)
- [MessagePack Specification](https://msgpack.org/index.html)
- [CBOR RFC 8949](https://www.rfc-editor.org/rfc/rfc8949.html)
- [Rust Performance Book](https://nnethercote.github.io/perf-book/)
- [Canonical Encoding](https://en.wikipedia.org/wiki/Canonical_form)
