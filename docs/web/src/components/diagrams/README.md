# Commonware Visualization Components

Educational, interactive visualization components for the Commonware documentation site.

## Components

### 1. SimplexConsensusFlow

Interactive visualization of the Simplex consensus protocol flow.

**Features:**
- View progression (View N → View N+1)
- Leader proposal → Voter notarization → Quorum Certificate
- 3-hop finalization animation
- Highlights 2-hop block time advantage over traditional 3-chain consensus

**Usage:**
```tsx
import { SimplexConsensusFlow } from '@site/src/components/diagrams';

<SimplexConsensusFlow />
```

**Props:** None

**Korean comments:** 합의 프로세스의 각 단계를 시각화

---

### 2. PrimitivesDependencyGraph

Interactive dependency graph showing all 15 Commonware primitives.

**Features:**
- All primitives as nodes with layer grouping
- Dependencies shown as directed edges
- Hover to highlight dependencies
- Uses React Flow for pan/zoom interaction
- Layer-based color coding

**Layers:**
- 🏗️ Foundation (Runtime, Codec, Parallel)
- 🔐 Core (Cryptography, Math)
- 🌐 Networking (P2P, Stream, Broadcast)
- 💾 Data (Storage, Coding, Conformance)
- ⚡ Coordination (Consensus, Collector, Resolver)

**Usage:**
```tsx
import { PrimitivesDependencyGraph } from '@site/src/components/diagrams';

<PrimitivesDependencyGraph />
```

**Props:** None

**Korean comments:** 프리미티브 간 의존성을 그래프로 시각화

---

### 3. MMRTreeVisualization

Interactive Merkle Mountain Range tree structure visualization.

**Features:**
- Visual representation of MMR peaks
- Animated append operations
- Click any node to generate Merkle proof
- Shows proof path highlighting
- Real-time node count and peak statistics

**Usage:**
```tsx
import { MMRTreeVisualization } from '@site/src/components/diagrams';

<MMRTreeVisualization />
```

**Props:** None

**Korean comments:** MMR 트리 구조와 proof 생성 과정 시각화

---

### 4. ReedSolomonDemo

Educational demonstration of Reed-Solomon erasure coding.

**Features:**
- Original data blocks visualization
- Parity block generation animation
- Simulated block loss/corruption
- Recovery demonstration
- Step-by-step walkthrough with status indicators

**Educational Flow:**
1. Generate Parity → adds redundant blocks
2. Simulate Loss → randomly corrupts blocks
3. Recover → demonstrates recovery capability

**Usage:**
```tsx
import { ReedSolomonDemo } from '@site/src/components/diagrams';

<ReedSolomonDemo />
```

**Props:** None

**Korean comments:** Reed-Solomon 에러 정정 코드 동작 원리 시각화

---

### 5. HandshakeSequence

Stream encryption handshake sequence diagram.

**Features:**
- Client/Server message exchange visualization
- X25519 key derivation steps
- ChaCha20-Poly1305 session establishment
- Animated step progression
- Security properties summary

**Protocol Steps:**
1. Client generates ephemeral key pair
2. ClientHello message
3. Server generates ephemeral key pair
4. Server computes shared secret
5. ServerHello message
6. Client computes shared secret
7. Derive session keys (HKDF)
8. Secure channel established

**Usage:**
```tsx
import { HandshakeSequence } from '@site/src/components/diagrams';

<HandshakeSequence />
```

**Props:** None

**Korean comments:** 스트림 암호화 핸드셰이크 프로토콜 시각화

---

## Design Philosophy

All components follow these principles:

1. **Educational First**: Clear, step-by-step demonstrations
2. **Interactive**: User-controlled animations and explorations
3. **Responsive**: Mobile-friendly layouts
4. **Dark Mode Compatible**: Uses CSS variables for theming
5. **Accessible**: Keyboard navigation and screen reader support
6. **Performance**: CSS-only animations where possible
7. **Bold Aesthetic**: Memorable visual design with gradients and smooth transitions

## Styling

All components use:
- CSS-in-JS with inline styles
- Docusaurus CSS variables for theming
- Custom gradient backgrounds
- Smooth transitions and animations
- Responsive grid layouts

## Dependencies

- **React 18**: Core framework
- **D3**: Not directly used yet, available for future enhancements
- **React Flow**: Used in PrimitivesDependencyGraph for interactive graph
- **Docusaurus**: Theming and CSS variables

## Browser Support

- Modern browsers (Chrome, Firefox, Safari, Edge)
- Mobile browsers (iOS Safari, Chrome Mobile)
- Requires JavaScript enabled

## Development

All components are written in TypeScript with full type safety.

**File Structure:**
```
diagrams/
├── SimplexConsensusFlow.tsx
├── PrimitivesDependencyGraph.tsx
├── MMRTreeVisualization.tsx
├── ReedSolomonDemo.tsx
├── HandshakeSequence.tsx
├── index.ts
└── README.md
```

## Future Enhancements

Potential additions:
- D3-powered force-directed graphs
- WebGL-accelerated animations
- Export diagram as SVG/PNG
- Accessibility improvements (ARIA labels)
- Internationalization (i18n)
- More interactive controls

## License

Part of the Commonware documentation project.
