/**
 * Primitives Dependency Graph Visualization
 *
 * Commonware의 15개 프리미티브와 의존성을 시각화:
 * - 모든 프리미티브를 노드로 표시
 * - 의존성을 방향성 엣지로 표시
 * - 레이어별 그룹화 (Foundation, Core, Networking, Data, Coordination)
 * - 인터랙티브 hover로 의존성 하이라이트
 */

import React, { useState, useCallback } from 'react';
import ReactFlow, {
  Node,
  Edge,
  Controls,
  Background,
  BackgroundVariant,
  NodeTypes,
  Handle,
  Position,
  ConnectionLineType,
} from 'reactflow';
import 'reactflow/dist/style.css';

// 프리미티브 정의
interface Primitive {
  id: string;
  name: string;
  layer: 'foundation' | 'core' | 'networking' | 'data' | 'coordination';
  dependencies: string[];
  description: string;
}

const primitives: Primitive[] = [
  // Foundation Layer (3)
  { id: 'runtime', name: 'Runtime', layer: 'foundation', dependencies: [], description: 'Async task execution' },
  { id: 'codec', name: 'Codec', layer: 'foundation', dependencies: [], description: 'Serialization' },
  { id: 'parallel', name: 'Parallel', layer: 'foundation', dependencies: ['runtime'], description: 'Concurrent batch operations' },

  // Core Layer (2)
  { id: 'cryptography', name: 'Cryptography', layer: 'core', dependencies: ['codec'], description: 'Digital signatures & hashing' },
  { id: 'math', name: 'Math', layer: 'core', dependencies: [], description: 'Field arithmetic for erasure coding' },

  // Networking Layer (3)
  { id: 'p2p', name: 'P2P', layer: 'networking', dependencies: ['runtime', 'codec', 'cryptography'], description: 'Peer discovery & routing' },
  { id: 'stream', name: 'Stream', layer: 'networking', dependencies: ['runtime', 'codec', 'cryptography'], description: 'Encrypted streaming' },
  { id: 'broadcast', name: 'Broadcast', layer: 'networking', dependencies: ['runtime', 'codec', 'p2p'], description: 'Message propagation' },

  // Data Layer (3)
  { id: 'storage', name: 'Storage', layer: 'data', dependencies: ['codec', 'cryptography'], description: 'Persistent key-value store' },
  { id: 'coding', name: 'Coding', layer: 'data', dependencies: ['math', 'codec'], description: 'Reed-Solomon erasure coding' },
  { id: 'conformance', name: 'Conformance', layer: 'data', dependencies: ['cryptography', 'coding'], description: 'Data availability sampling' },

  // Coordination Layer (4)
  { id: 'consensus', name: 'Consensus', layer: 'coordination', dependencies: ['runtime', 'codec', 'cryptography', 'storage'], description: 'Simplex Byzantine consensus' },
  { id: 'collector', name: 'Collector', layer: 'coordination', dependencies: ['runtime', 'codec', 'cryptography', 'p2p', 'broadcast'], description: 'Synchronized mempool' },
  { id: 'resolver', name: 'Resolver', layer: 'coordination', dependencies: ['runtime', 'codec', 'cryptography', 'p2p'], description: 'Threshold decryption' },
];

// 레이어 색상 및 아이콘
const layerConfig = {
  foundation: { color: '#7c3aed', icon: '🏗️', label: 'Foundation' },
  core: { color: '#2563eb', icon: '🔐', label: 'Core' },
  networking: { color: '#0891b2', icon: '🌐', label: 'Networking' },
  data: { color: '#059669', icon: '💾', label: 'Data' },
  coordination: { color: '#dc2626', icon: '⚡', label: 'Coordination' },
};

// 커스텀 노드 컴포넌트
function PrimitiveNode({ data }: { data: any }) {
  const config = layerConfig[data.layer];

  return (
    <div
      style={{
        padding: '12px 16px',
        borderRadius: '12px',
        background: data.isHighlighted
          ? `linear-gradient(135deg, ${config.color} 0%, ${config.color}dd 100%)`
          : data.isDimmed
          ? 'var(--ifm-color-emphasis-200)'
          : 'var(--ifm-background-surface-color)',
        border: `2px solid ${data.isHighlighted ? config.color : 'var(--ifm-color-emphasis-300)'}`,
        boxShadow: data.isHighlighted
          ? `0 4px 12px ${config.color}40`
          : '0 2px 4px rgba(0, 0, 0, 0.1)',
        minWidth: '140px',
        transition: 'all 0.3s ease',
        opacity: data.isDimmed ? 0.3 : 1,
        transform: data.isHighlighted ? 'scale(1.05)' : 'scale(1)',
      }}
    >
      <Handle type="target" position={Position.Top} style={{ background: config.color }} />
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
        <span style={{ fontSize: '1.25rem' }}>{config.icon}</span>
        <div style={{ fontSize: '0.875rem', fontWeight: 700, color: data.isHighlighted ? 'white' : 'var(--ifm-color-emphasis-900)' }}>
          {data.name}
        </div>
      </div>
      <div style={{ fontSize: '0.7rem', color: data.isHighlighted ? 'rgba(255, 255, 255, 0.9)' : 'var(--ifm-color-emphasis-600)', marginTop: '4px' }}>
        {data.description}
      </div>
      <Handle type="source" position={Position.Bottom} style={{ background: config.color }} />
    </div>
  );
}

const nodeTypes: NodeTypes = {
  primitive: PrimitiveNode,
};

export default function PrimitivesDependencyGraph(): JSX.Element {
  const [hoveredNode, setHoveredNode] = useState<string | null>(null);

  // 레이어별 노드 위치 계산
  const layerOrder = ['foundation', 'core', 'networking', 'data', 'coordination'];
  const layerY = { foundation: 0, core: 200, networking: 400, data: 600, coordination: 800 };

  const nodesByLayer = primitives.reduce((acc, p) => {
    if (!acc[p.layer]) acc[p.layer] = [];
    acc[p.layer].push(p);
    return acc;
  }, {} as Record<string, Primitive[]>);

  // 노드 생성
  const nodes: Node[] = primitives.map((primitive, idx) => {
    const layerNodes = nodesByLayer[primitive.layer];
    const indexInLayer = layerNodes.indexOf(primitive);
    const xSpacing = 200;
    const xOffset = -((layerNodes.length - 1) * xSpacing) / 2;

    // hover 상태 계산
    const isHighlighted = hoveredNode === primitive.id;
    const isDependency = hoveredNode ? primitives.find(p => p.id === hoveredNode)?.dependencies.includes(primitive.id) : false;
    const isDimmed = hoveredNode && !isHighlighted && !isDependency;

    return {
      id: primitive.id,
      type: 'primitive',
      position: {
        x: xOffset + indexInLayer * xSpacing,
        y: layerY[primitive.layer],
      },
      data: {
        ...primitive,
        isHighlighted: isHighlighted || isDependency,
        isDimmed,
      },
    };
  });

  // 엣지 생성
  const edges: Edge[] = primitives.flatMap((primitive) =>
    primitive.dependencies.map((depId) => ({
      id: `${depId}-${primitive.id}`,
      source: depId,
      target: primitive.id,
      type: ConnectionLineType.SmoothStep,
      animated: hoveredNode === primitive.id || hoveredNode === depId,
      style: {
        stroke: hoveredNode === primitive.id || hoveredNode === depId
          ? layerConfig[primitive.layer].color
          : 'var(--ifm-color-emphasis-400)',
        strokeWidth: hoveredNode === primitive.id || hoveredNode === depId ? 3 : 1.5,
        opacity: hoveredNode && hoveredNode !== primitive.id && hoveredNode !== depId ? 0.2 : 1,
      },
    }))
  );

  const onNodeMouseEnter = useCallback((_: React.MouseEvent, node: Node) => {
    setHoveredNode(node.id);
  }, []);

  const onNodeMouseLeave = useCallback(() => {
    setHoveredNode(null);
  }, []);

  return (
    <div style={styles.container}>
      <div style={styles.header}>
        <h3 style={styles.title}>Primitives Dependency Graph</h3>
        <div style={styles.legend}>
          {layerOrder.map((layer) => {
            const config = layerConfig[layer as keyof typeof layerConfig];
            return (
              <div key={layer} style={styles.legendItem}>
                <div style={{ ...styles.legendColor, background: config.color }} />
                <span style={styles.legendLabel}>
                  {config.icon} {config.label}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <div style={styles.graphContainer}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodeMouseEnter={onNodeMouseEnter}
          onNodeMouseLeave={onNodeMouseLeave}
          fitView
          minZoom={0.5}
          maxZoom={1.5}
          defaultViewport={{ x: 0, y: 0, zoom: 0.8 }}
          proOptions={{ hideAttribution: true }}
        >
          <Controls />
          <Background variant={BackgroundVariant.Dots} gap={20} size={1} />
        </ReactFlow>
      </div>

      <div style={styles.stats}>
        <div style={styles.statItem}>
          <div style={styles.statValue}>{primitives.length}</div>
          <div style={styles.statLabel}>Total Primitives</div>
        </div>
        <div style={styles.statItem}>
          <div style={styles.statValue}>{layerOrder.length}</div>
          <div style={styles.statLabel}>Layers</div>
        </div>
        <div style={styles.statItem}>
          <div style={styles.statValue}>{edges.length}</div>
          <div style={styles.statLabel}>Dependencies</div>
        </div>
      </div>

      <div style={styles.hint}>
        💡 Hover over a primitive to highlight its dependencies
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  container: {
    padding: '2rem',
    background: 'var(--ifm-background-surface-color)',
    borderRadius: '16px',
    border: '1px solid var(--ifm-color-emphasis-300)',
    margin: '2rem 0',
    fontFamily: 'var(--ifm-font-family-base)',
  },
  header: {
    marginBottom: '1.5rem',
  },
  title: {
    margin: '0 0 1rem 0',
    fontSize: '1.5rem',
    fontWeight: 700,
    background: 'linear-gradient(135deg, #2563eb 0%, #7c3aed 100%)',
    WebkitBackgroundClip: 'text',
    WebkitTextFillColor: 'transparent',
    backgroundClip: 'text',
  },
  legend: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '1rem',
  },
  legendItem: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
  },
  legendColor: {
    width: '12px',
    height: '12px',
    borderRadius: '50%',
  },
  legendLabel: {
    fontSize: '0.8rem',
    color: 'var(--ifm-color-emphasis-700)',
    fontWeight: 600,
  },
  graphContainer: {
    height: '900px',
    background: 'var(--ifm-color-emphasis-100)',
    borderRadius: '12px',
    border: '1px solid var(--ifm-color-emphasis-300)',
    overflow: 'hidden',
    marginBottom: '1.5rem',
  },
  stats: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
    gap: '1rem',
    marginBottom: '1rem',
  },
  statItem: {
    padding: '1rem',
    background: 'var(--ifm-color-emphasis-100)',
    borderRadius: '8px',
    textAlign: 'center',
  },
  statValue: {
    fontSize: '2rem',
    fontWeight: 700,
    color: 'var(--ifm-color-primary)',
  },
  statLabel: {
    fontSize: '0.8rem',
    color: 'var(--ifm-color-emphasis-600)',
    marginTop: '0.25rem',
  },
  hint: {
    fontSize: '0.875rem',
    color: 'var(--ifm-color-emphasis-600)',
    textAlign: 'center',
    fontStyle: 'italic',
  },
};
