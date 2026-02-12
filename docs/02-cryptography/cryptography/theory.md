# 암호학 이론 (Cryptographic Theory)

Commonware cryptography 프리미티브의 수학적 기초와 이론적 배경입니다.

## 목차
1. [타원곡선 암호학 기초](#타원곡선-암호학-기초)
2. [Ed25519 이론](#ed25519-이론)
3. [BLS12-381 및 Pairing 기반 암호학](#bls12-381-및-pairing-기반-암호학)
4. [임계값 암호학](#임계값-암호학)
5. [Secp256r1 (ECDSA)](#secp256r1-ecdsa)
6. [보안 증명](#보안-증명)

---

## 타원곡선 암호학 기초

### 타원곡선 정의

타원곡선은 다음 방정식으로 정의됩니다:

$$y^2 = x^3 + ax + b$$

유한체 $\mathbb{F}_p$ 위에서 이 방정식을 만족하는 점들의 집합이 타원곡선 그룹을 형성합니다.

### 그룹 연산

**점 덧셈**: 두 점 $P$, $Q$를 더하면 세 번째 점 $R = P + Q$를 얻습니다.

**스칼라 곱셈**:
$$[k]P = \underbrace{P + P + \cdots + P}_{k \text{ times}}$$

### 이산 로그 문제 (DLP)

**문제**: $Q = [k]P$가 주어졌을 때, $k$를 찾는 것

**난이도**: $p$가 충분히 크면 계산적으로 불가능 (약 $O(\sqrt{p})$ 시간)

이것이 타원곡선 암호학의 안전성 기반입니다.

### 주요 곡선 파라미터

| 곡선 | 체 크기 | 보안 수준 | 특징 |
|------|---------|-----------|------|
| Ed25519 | $2^{255} - 19$ | ~128-bit | Twisted Edwards |
| Secp256r1 | $2^{256} - 2^{224} + 2^{192} + 2^{96} - 1$ | ~128-bit | NIST 표준 |
| BLS12-381 | 381-bit | ~128-bit | Pairing-friendly |

---

## Ed25519 이론

### Edwards Curve

Ed25519는 다음 형태의 twisted Edwards curve를 사용합니다:

$$-x^2 + y^2 = 1 + dx^2y^2$$

여기서 $d = -121665/121666$ (mod $2^{255} - 19$)

### 서명 스킴

**키 생성**:
1. 무작위 32-byte 시드 $s$ 생성
2. $h = \text{SHA-512}(s)$
3. 개인키: $a = h[0..32]$ (클램핑 적용)
4. 공개키: $A = [a]B$ (여기서 $B$는 기저점)

**서명**:
입력: 메시지 $m$, 개인키 $(a, s)$

1. $r = \text{SHA-512}(h[32..64] \| m)$ (deterministic nonce)
2. $R = [r]B$
3. $k = \text{SHA-512}(R \| A \| m)$
4. $S = (r + k \cdot a) \bmod \ell$ (여기서 $\ell$은 부분군 차수)
5. 서명: $(R, S)$

**검증**:
입력: 메시지 $m$, 서명 $(R, S)$, 공개키 $A$

1. $k = \text{SHA-512}(R \| A \| m)$
2. 확인: $[S]B = R + [k]A$

**정확성 증명**:
$$[S]B = [r + k \cdot a]B = [r]B + [k \cdot a]B = R + [k]A$$

### 보안 특징

1. **Deterministic nonce**: $r$이 결정론적이므로 RNG 실패 위험 없음
2. **완전성**: 올바른 서명은 항상 검증 통과
3. **불가위조성**: 개인키 없이 유효한 서명 생성 불가능 (DLP 가정 하에)
4. **비가단성**: 서명으로부터 개인키 복구 불가능

### 성능 특성

- **서명 생성**: ~15,000 서명/초 (단일 코어)
- **검증**: ~5,000 검증/초 (단일 코어)
- **배치 검증**: 최대 4배 빠름 (Strauss/Pippenger 알고리즘 사용)

---

## BLS12-381 및 Pairing 기반 암호학

### Pairing 정의

**Bilinear pairing**은 다음을 만족하는 함수입니다:

$$e: \mathbb{G}_1 \times \mathbb{G}_2 \rightarrow \mathbb{G}_T$$

**쌍선형성 (Bilinearity)**:
$$e([a]P, [b]Q) = e(P, Q)^{ab}$$

**비퇴화성 (Non-degeneracy)**:
$$e(G_1, G_2) \neq 1_T$$

여기서 $G_1, G_2$는 각각 $\mathbb{G}_1, \mathbb{G}_2$의 생성원입니다.

### BLS12-381 Curve

BLS12-381은 다음 특성을 가진 pairing-friendly 곡선입니다:

- **Embedding degree**: 12
- **$\mathbb{G}_1$**: $E(\mathbb{F}_q)$의 부분군 (381-bit)
- **$\mathbb{G}_2$**: $E'(\mathbb{F}_{q^2})$의 부분군 (381-bit × 2)
- **$\mathbb{G}_T$**: $\mathbb{F}_{q^{12}}^*$의 부분군

**곡선 방정식**:
$$y^2 = x^3 + 4$$

### BLS 서명 스킴

**Setup**:
- $G_1 \in \mathbb{G}_1$: 생성원
- $G_2 \in \mathbb{G}_2$: 생성원
- $H: \{0,1\}^* \rightarrow \mathbb{G}_2$: 해시 함수 (hash-to-curve)

**키 생성**:
1. 무작위 $\text{sk} \in \mathbb{F}_r$ 선택
2. $\text{pk} = [\text{sk}]G_1 \in \mathbb{G}_1$

**서명**:
$$\sigma = [\text{sk}]H(m) \in \mathbb{G}_2$$

**검증**:
$$e(G_1, \sigma) \stackrel{?}{=} e(\text{pk}, H(m))$$

**정확성 증명**:
$$e(G_1, \sigma) = e(G_1, [\text{sk}]H(m)) = e(G_1, H(m))^{\text{sk}} = e([\text{sk}]G_1, H(m)) = e(\text{pk}, H(m))$$

### 서명 집계 (Signature Aggregation)

**집계**:
$$\sigma_{\text{agg}} = \sum_{i=1}^n \sigma_i = \sum_{i=1}^n [\text{sk}_i]H(m_i)$$

**집계 검증**:
$$e(G_1, \sigma_{\text{agg}}) \stackrel{?}{=} \prod_{i=1}^n e(\text{pk}_i, H(m_i))$$

**정확성**:
$$
\begin{align}
e(G_1, \sigma_{\text{agg}}) &= e(G_1, \sum_i \sigma_i) \\
&= \prod_i e(G_1, \sigma_i) \quad \text{(pairing의 쌍선형성)} \\
&= \prod_i e(\text{pk}_i, H(m_i))
\end{align}
$$

### Hash-to-Curve

메시지를 곡선 점으로 안전하게 매핑:

$$H(m) = \phi(\text{hash}(m)) \in \mathbb{G}_2$$

여기서 $\phi$는 표준 인코딩 함수 (예: Simplified SWU)

---

## 임계값 암호학

### Shamir Secret Sharing

**목표**: 비밀 $s$를 $n$개 공유로 나누어, $t$개 공유만으로 복원 가능하게 함

**공유 생성**:
1. 무작위 다항식 선택:
   $$f(x) = s + a_1x + a_2x^2 + \cdots + a_{t-1}x^{t-1}$$
   여기서 $a_i$는 무작위

2. 각 참여자 $i$에게 공유 전달:
   $$s_i = f(i)$$

**비밀 복원**:
Lagrange 보간을 사용하여 $f(0) = s$ 계산:

$$s = \sum_{i \in S} s_i \cdot \lambda_i$$

여기서 $S$는 $t$개 참여자 집합이고:

$$\lambda_i = \prod_{j \in S, j \neq i} \frac{j}{j - i}$$

**수식 증명**:
$$
f(0) = \sum_{i \in S} f(i) \cdot \prod_{j \in S, j \neq i} \frac{0 - j}{i - j} = \sum_{i \in S} f(i) \cdot \prod_{j \in S, j \neq i} \frac{j}{j - i}
$$

### Threshold BLS Signatures

**Setup**:
- Threshold $t$, 참여자 수 $n$
- 각 참여자 $i$는 개인키 공유 $\text{sk}_i$ 보유
- 그룹 공개키: $\text{pk} = \sum_i [\text{sk}_i]G_1$

**부분 서명**:
참여자 $i$가 생성:
$$\sigma_i = [\text{sk}_i]H(m)$$

**서명 결합**:
$t$개 이상의 부분 서명 $\{\sigma_i\}_{i \in S}$로부터:

$$\sigma = \sum_{i \in S} [\lambda_i]\sigma_i$$

여기서 $\lambda_i$는 Lagrange 계수

**정확성**:
$$
\begin{align}
\sigma &= \sum_{i \in S} [\lambda_i \cdot \text{sk}_i]H(m) \\
&= \left[\sum_{i \in S} \lambda_i \cdot \text{sk}_i\right]H(m) \\
&= [\text{sk}]H(m) \quad \text{(Lagrange 보간)}
\end{align}
$$

따라서 일반 BLS 서명처럼 검증 가능:
$$e(G_1, \sigma) = e(\text{pk}, H(m))$$

### Distributed Key Generation (DKG)

**목표**: 신뢰할 수 있는 딜러 없이 공유 생성

**Feldman VSS (Verifiable Secret Sharing)**:

각 참여자 $i$:
1. 무작위 다항식 선택:
   $$f_i(x) = s_i + a_{i,1}x + \cdots + a_{i,t-1}x^{t-1}$$

2. 공개 commitment 생성:
   $$C_{i,k} = [a_{i,k}]G_1 \quad \text{for } k = 0, 1, \ldots, t-1$$

3. 각 참여자 $j$에게 공유 전송:
   $$s_{ij} = f_i(j)$$

4. 참여자 $j$가 공유 검증:
   $$[s_{ij}]G_1 \stackrel{?}{=} \sum_{k=0}^{t-1} [j^k]C_{i,k}$$

5. 최종 공유:
   $$\text{sk}_j = \sum_{i=1}^n s_{ij}$$

6. 그룹 공개키:
   $$\text{pk} = \sum_{i=1}^n C_{i,0}$$

**보안성**:
- **비밀성**: $t-1$개 이하의 공유로는 비밀 복원 불가
- **검증 가능성**: 잘못된 공유는 검증 단계에서 탐지
- **견고성**: 악의적 참여자가 $t$ 미만이면 프로토콜 성공

### Proactive Secret Sharing (Resharing)

**목표**: 공유를 주기적으로 갱신하여 장기적 보안 강화

**프로토콜**:
1. 현재 공유 $\text{sk}_i$로 임시 비밀 $s$ 복원
2. 새로운 무작위 다항식 $g(x)$ 생성 ($g(0) = s$)
3. 새 공유 $\text{sk}'_i = g(i)$ 분배
4. 이전 공유 $\text{sk}_i$ 삭제

**보안 이점**:
- **이동 표적**: 공격자가 $t$개 공유를 수집하기 전에 공유 변경
- **전방향 비밀성**: 이전 공유 유출이 현재 비밀에 영향 없음
- **복구 가능성**: 참여자 변경 시 공유 재분배

---

## Secp256r1 (ECDSA)

### ECDSA 서명 스킴

**Setup**:
- 타원곡선 $E$ (secp256r1)
- 기저점 $G$, 차수 $n$

**키 생성**:
1. 무작위 $d \in [1, n-1]$ 선택 (개인키)
2. $Q = [d]G$ 계산 (공개키)

**서명**:
입력: 메시지 $m$, 개인키 $d$

1. $e = \text{HASH}(m)$ (예: SHA-256)
2. $z = e$의 왼쪽 $\log_2(n)$ 비트
3. 무작위 $k \in [1, n-1]$ 선택
4. $(x_1, y_1) = [k]G$
5. $r = x_1 \bmod n$. 만약 $r = 0$이면 3단계로
6. $s = k^{-1}(z + rd) \bmod n$. 만약 $s = 0$이면 3단계로
7. 서명: $(r, s)$

**검증**:
입력: 메시지 $m$, 서명 $(r, s)$, 공개키 $Q$

1. $r, s \in [1, n-1]$ 확인
2. $e = \text{HASH}(m)$
3. $z = e$의 왼쪽 $\log_2(n)$ 비트
4. $w = s^{-1} \bmod n$
5. $u_1 = zw \bmod n$, $u_2 = rw \bmod n$
6. $(x_1, y_1) = [u_1]G + [u_2]Q$
7. 검증: $r \equiv x_1 \pmod{n}$

**정확성 증명**:
$$
\begin{align}
[u_1]G + [u_2]Q &= [zw]G + [rw \cdot d]G \\
&= [w(z + rd)]G \\
&= [s^{-1} \cdot k \cdot s]G \quad \text{(} s = k^{-1}(z + rd) \text{이므로)} \\
&= [k]G \\
&= (x_1, y_1)
\end{align}
$$

따라서 $x_1 \equiv r \pmod{n}$

### Nonce 보안

**중요**: ECDSA에서 $k$의 무작위성은 필수적입니다.

**공격 시나리오**:
- **Nonce 재사용**: 같은 $k$로 두 메시지 서명 시 개인키 복원 가능
  $$d = (s_1 z_2 - s_2 z_1)(r(s_1 - s_2))^{-1} \bmod n$$

- **편향된 nonce**: $k$의 일부 비트만 유출되어도 격자 공격으로 개인키 복원 가능

**대응책**:
- **RFC 6979**: Deterministic ECDSA (메시지로부터 $k$ 유도)
  $$k = \text{HMAC-DRBG}(\text{sk}, m)$$

---

## 보안 증명

### 계산 복잡도 가정

**1. 이산 로그 문제 (DLP)**:
$$\text{주어진 } G, Q = [k]G \text{, } k \text{를 찾는 문제}$$
- **난이도**: $O(\sqrt{n})$ (Pollard's rho)
- **안전한 크기**: $n \geq 2^{256}$

**2. Computational Diffie-Hellman (CDH)**:
$$\text{주어진 } G, [a]G, [b]G \text{, } [ab]G \text{를 계산하는 문제}$$

**3. Decisional Diffie-Hellman (DDH)**:
$$\text{주어진 } G, [a]G, [b]G, [c]G \text{, } c = ab \text{인지 판별하는 문제}$$

**4. Co-CDH (Pairing에서)**:
$$\text{주어진 } P \in \mathbb{G}_1, Q, [a]Q \in \mathbb{G}_2 \text{, } [a]P \text{를 계산}$$

### Ed25519 보안 증명

**정리**: Ed25519는 Random Oracle Model에서 DLP 가정 하에 EUF-CMA 안전합니다.

**EUF-CMA (Existential Unforgeability under Chosen Message Attack)**:
공격자가 임의의 메시지에 대한 서명을 요청할 수 있어도, 새로운 메시지에 대한 유효한 서명을 위조할 수 없음

**증명 스케치**:
1. 공격자가 $q$개 서명 쿼리 수행
2. 위조 서명 $(R^*, S^*, m^*)$ 생성 시도
3. $S^* = r^* + k^*a$ 형태로 표현 (DLP 인스턴스)
4. Forking Lemma로 $a$ 추출 가능 → DLP 해결
5. 따라서 EUF-CMA 보안은 DLP 난이도로 환원

### BLS 서명 보안

**정리**: BLS 서명은 Random Oracle Model에서 Co-CDH 가정 하에 EUF-CMA 안전합니다.

**증명 스케치**:
1. Co-CDH 챌린지: $(P, Q, [a]Q)$ 주어짐, $[a]P$ 계산 목표
2. 시뮬레이터가 $\text{pk} = [a]P$ 설정 (비밀 $a$ 모름)
3. 해시 쿼리 $H(m_i)$에 대해 무작위 $r_i$ 사용:
   $$H(m_i) = [r_i]Q$$
   서명 응답: $\sigma_i = [r_i][a]Q$ (계산 가능)
4. 공격자가 위조 $(m^*, \sigma^*)$ 생성 시:
   $$\sigma^* = [a]H(m^*) = [a \cdot r^*]Q$$
   따라서 $[a]P = [1/r^*]\sigma^* \cdot P/Q$ 계산 가능
5. Co-CDH 해결 → BLS 보안

### Threshold 서명 보안

**정리**: $(t,n)$ threshold BLS 서명은 최대 $t-1$명의 악의적 참여자에 대해 안전합니다.

**보안 속성**:
1. **비밀성**: $t-1$개 이하 공유로는 개인키 정보 유출 없음
   - 다항식의 정보 이론적 보안
   - $t$개 점 필요 (Lagrange 보간)

2. **견고성**: $t$명의 정직한 참여자가 있으면 서명 생성 가능
   - 악의적 부분 서명은 검증 단계에서 제거

3. **불가위조성**: 공격자가 $t-1$개 공유만 가지면 유효한 서명 생성 불가
   - BLS 보안으로 환원

### Side-Channel 공격 대응

**1. Timing Attack**:
- **위험**: 분기문이 비밀에 의존하면 실행 시간으로 정보 유출
- **대응**: 상수 시간 알고리즘 사용
  ```rust
  // 취약한 코드
  if secret_bit == 1 {
      expensive_operation();
  }

  // 안전한 코드
  let mask = -(secret_bit as i32);
  conditional_operation(mask);
  ```

**2. Power Analysis**:
- **위험**: 전력 소비 패턴으로 비밀 추론
- **대응**: 균형잡힌 연산, 노이즈 추가

**3. Cache Timing**:
- **위험**: 캐시 접근 패턴으로 정보 유출
- **대응**: 캐시 중립적 구현, 테이블 조회 회피

**4. Fault Attack**:
- **위험**: 오류 주입으로 비밀 추출
- **대응**: 오류 검출, 중복 계산

### 양자 컴퓨터 저항성

| 알고리즘 | 양자 공격 | 안전성 |
|----------|-----------|--------|
| Ed25519 | Shor's algorithm | ❌ 취약 |
| BLS12-381 | Shor's algorithm | ❌ 취약 |
| Secp256r1 | Shor's algorithm | ❌ 취약 |

**양자 후(Post-quantum) 대안**:
- Lattice-based: CRYSTALS-Dilithium
- Hash-based: SPHINCS+
- Code-based: Classic McEliece

**전환 전략**:
1. 하이브리드 서명 (고전 + 양자 후)
2. 점진적 마이그레이션
3. 양자 키 분배(QKD) 통합

---

## 수학적 부록

### Lagrange 보간 공식

$n$개 점 $(x_1, y_1), \ldots, (x_n, y_n)$이 주어지면:

$$f(x) = \sum_{i=1}^n y_i \prod_{j \neq i} \frac{x - x_j}{x_i - x_j}$$

특별히 $x = 0$일 때:

$$f(0) = \sum_{i=1}^n y_i \prod_{j \neq i} \frac{x_j}{x_j - x_i}$$

### Pairing 계산 (Miller's Algorithm)

Ate pairing 계산:

$$e(P, Q) = f_{r,P}(Q)^{(p^{12} - 1)/r}$$

여기서 $f_{r,P}$는 Miller 함수:
1. $T \leftarrow P$, $f \leftarrow 1$
2. For $i$ from $\log_2(r) - 2$ down to 0:
   - $f \leftarrow f^2 \cdot l_{T,T}(Q)$
   - $T \leftarrow 2T$
   - If $r_i = 1$:
     - $f \leftarrow f \cdot l_{T,P}(Q)$
     - $T \leftarrow T + P$
3. Return $f^{(p^{12} - 1)/r}$

### Montgomery Ladder (상수 시간 스칼라 곱셈)

```
Input: k, P
R0 ← O (identity)
R1 ← P
for i from log2(k) down to 0:
    if ki = 0:
        R1 ← R0 + R1
        R0 ← 2·R0
    else:
        R0 ← R0 + R1
        R1 ← 2·R1
return R0
```

**특징**: 비밀 비트와 무관하게 항상 같은 연산 수행

---

## 참고 문헌

1. **Ed25519**:
   - Bernstein et al. (2012), "High-speed high-security signatures"

2. **BLS Signatures**:
   - Boneh, Lynn, Shacham (2001), "Short signatures from the Weil pairing"

3. **Threshold Cryptography**:
   - Shamir (1979), "How to share a secret"
   - Feldman (1987), "A practical scheme for non-interactive verifiable secret sharing"

4. **Pairing-Based Cryptography**:
   - Barreto, Lynn, Scott (2002), "Constructing elliptic curves with prescribed embedding degrees"

5. **ECDSA**:
   - Johnson, Menezes, Vanstone (2001), "The Elliptic Curve Digital Signature Algorithm"

6. **Security Proofs**:
   - Bellare, Rogaway (1993), "Random oracles are practical"
   - Pointcheval, Stern (2000), "Security arguments for digital signatures and blind signatures"

---

## 다음 단계

- [코드 분석](./code-analysis.md): 구현 세부사항
- [실용 가이드](./practical-guide.md): 사용 예시 및 모범 사례
