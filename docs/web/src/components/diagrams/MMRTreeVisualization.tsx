/**
 * MMR (Merkle Mountain Range) Tree Visualization
 *
 * MMR 트리 구조를 시각화:
 * - 피크들이 있는 트리 구조 표시
 * - append 작업 애니메이션
 * - proof 생성 시연
 */

import React, { useState, useEffect } from 'react';

interface MMRNode {
  id: number;
  height: number;
  hash: string;
  isPeak: boolean;
  isNew?: boolean;
  isProof?: boolean;
}

// MMR 헬퍼 함수
function getNodeHeight(pos: number): number {
  let height = 0;
  let testPos = pos;

  while (testPos > 0) {
    if ((testPos & 1) === 0) break;
    testPos = (testPos + 1) / 2 - 1;
    height++;
  }

  return height;
}

function isPeak(pos: number, size: number): boolean {
  const height = getNodeHeight(pos);
  const nextPos = pos + (1 << (height + 1));
  return nextPos > size;
}

function generateMMR(size: number): MMRNode[] {
  const nodes: MMRNode[] = [];

  for (let i = 0; i < size; i++) {
    const height = getNodeHeight(i);
    const isPeakNode = isPeak(i, size);

    nodes.push({
      id: i,
      height,
      hash: `h${i.toString(16).padStart(2, '0')}`,
      isPeak: isPeakNode,
    });
  }

  return nodes;
}

export default function MMRTreeVisualization(): JSX.Element {
  const [mmrSize, setMMRSize] = useState(7); // 초기 크기: 7개 노드 (피크: 3개)
  const [nodes, setNodes] = useState<MMRNode[]>([]);
  const [proofIndices, setProofIndices] = useState<number[]>([]);
  const [targetIndex, setTargetIndex] = useState<number | null>(null);
  const [isAnimating, setIsAnimating] = useState(false);

  useEffect(() => {
    setNodes(generateMMR(mmrSize));
  }, [mmrSize]);

  const appendNode = () => {
    if (isAnimating) return;

    setIsAnimating(true);
    const newSize = mmrSize + 1;
    const newNodes = generateMMR(newSize);

    // 새 노드 표시
    newNodes[newSize - 1].isNew = true;
    setNodes(newNodes);

    setTimeout(() => {
      setMMRSize(newSize);
      setIsAnimating(false);
    }, 1000);
  };

  const generateProof = (index: number) => {
    if (index >= mmrSize) return;

    setTargetIndex(index);
    const proof: number[] = [];

    // 간단한 proof 생성 로직 (실제와 다를 수 있음)
    let pos = index;
    let height = getNodeHeight(pos);

    while (pos < mmrSize - 1) {
      // 형제 노드 찾기
      const siblingPos = pos % 2 === 0 ? pos + 1 : pos - 1;
      if (siblingPos < mmrSize && getNodeHeight(siblingPos) === height) {
        proof.push(siblingPos);
      }

      // 부모로 이동
      const parentPos = (pos + 1) / 2 - 1;
      if (parentPos >= mmrSize) break;
      pos = Math.floor(parentPos);
      height++;
    }

    setProofIndices(proof);
  };

  const reset = () => {
    setMMRSize(7);
    setProofIndices([]);
    setTargetIndex(null);
    setIsAnimating(false);
  };

  // 노드 위치 계산
  const calculateNodePosition = (node: MMRNode, index: number) => {
    const maxHeight = Math.max(...nodes.map(n => n.height));
    const baseY = 50;
    const heightSpacing = 80;
    const y = baseY + (maxHeight - node.height) * heightSpacing;

    // X 위치: 같은 높이의 노드들을 균등 배치
    const sameHeightNodes = nodes.filter(n => n.height === node.height);
    const indexInHeight = sameHeightNodes.indexOf(node);
    const totalInHeight = sameHeightNodes.length;
    const containerWidth = 100; // %
    const spacing = containerWidth / (totalInHeight + 1);
    const x = spacing * (indexInHeight + 1);

    return { x, y };
  };

  return (
    <div style={styles.container}>
      <div style={styles.header}>
        <h3 style={styles.title}>MMR Tree Visualization</h3>
        <div style={styles.controls}>
          <button onClick={appendNode} disabled={isAnimating} style={styles.button}>
            ➕ Append Node
          </button>
          <button onClick={reset} style={styles.button}>
            🔄 Reset
          </button>
        </div>
      </div>

      <div style={styles.description}>
        <p style={styles.descText}>
          <strong>Merkle Mountain Range (MMR)</strong> is an append-only data structure
          that maintains multiple perfect binary trees (peaks) for efficient proof generation.
        </p>
      </div>

      {/* SVG 트리 시각화 */}
      <div style={styles.treeContainer}>
        <svg width="100%" height="400" style={styles.svg}>
          {/* 엣지 그리기 */}
          {nodes.map((node, i) => {
            const pos = calculateNodePosition(node, i);

            // 자식 노드들과 연결
            const leftChildId = 2 * (node.id + 1) - 1;
            const rightChildId = 2 * (node.id + 1);

            return (
              <g key={`edges-${i}`}>
                {leftChildId < mmrSize && (
                  <line
                    x1={`${pos.x}%`}
                    y1={pos.y}
                    x2={`${calculateNodePosition(nodes[leftChildId], leftChildId).x}%`}
                    y2={calculateNodePosition(nodes[leftChildId], leftChildId).y}
                    stroke="var(--ifm-color-emphasis-400)"
                    strokeWidth="2"
                    style={styles.edge}
                  />
                )}
                {rightChildId < mmrSize && (
                  <line
                    x1={`${pos.x}%`}
                    y1={pos.y}
                    x2={`${calculateNodePosition(nodes[rightChildId], rightChildId).x}%`}
                    y2={calculateNodePosition(nodes[rightChildId], rightChildId).y}
                    stroke="var(--ifm-color-emphasis-400)"
                    strokeWidth="2"
                    style={styles.edge}
                  />
                )}
              </g>
            );
          })}

          {/* 노드 그리기 */}
          {nodes.map((node, i) => {
            const pos = calculateNodePosition(node, i);
            const isTarget = targetIndex === i;
            const isProofNode = proofIndices.includes(i);

            return (
              <g
                key={`node-${i}`}
                onClick={() => generateProof(i)}
                style={{ cursor: 'pointer' }}
              >
                <circle
                  cx={`${pos.x}%`}
                  cy={pos.y}
                  r={node.isPeak ? 20 : 16}
                  fill={
                    node.isNew
                      ? '#10b981'
                      : isTarget
                      ? '#f59e0b'
                      : isProofNode
                      ? '#3b82f6'
                      : node.isPeak
                      ? '#dc2626'
                      : '#6b7280'
                  }
                  stroke={node.isPeak ? '#991b1b' : 'none'}
                  strokeWidth="2"
                  style={{
                    transition: 'all 0.3s ease',
                    filter: isTarget || isProofNode || node.isNew ? 'drop-shadow(0 0 8px currentColor)' : 'none',
                  }}
                />
                <text
                  x={`${pos.x}%`}
                  y={pos.y}
                  fill="white"
                  fontSize="10"
                  fontWeight="bold"
                  textAnchor="middle"
                  dominantBaseline="central"
                  style={{ pointerEvents: 'none' }}
                >
                  {node.hash}
                </text>
                {node.isPeak && (
                  <text
                    x={`${pos.x}%`}
                    y={pos.y - 28}
                    fill="#dc2626"
                    fontSize="12"
                    fontWeight="bold"
                    textAnchor="middle"
                    style={{ pointerEvents: 'none' }}
                  >
                    ⛰️
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* 정보 패널 */}
      <div style={styles.infoGrid}>
        <div style={styles.infoCard}>
          <div style={styles.infoLabel}>Total Nodes</div>
          <div style={styles.infoValue}>{mmrSize}</div>
        </div>
        <div style={styles.infoCard}>
          <div style={styles.infoLabel}>Peaks</div>
          <div style={styles.infoValue}>{nodes.filter(n => n.isPeak).length}</div>
        </div>
        <div style={styles.infoCard}>
          <div style={styles.infoLabel}>Max Height</div>
          <div style={styles.infoValue}>{Math.max(...nodes.map(n => n.height), 0)}</div>
        </div>
      </div>

      {/* Proof 정보 */}
      {targetIndex !== null && (
        <div style={styles.proofBox}>
          <div style={styles.proofTitle}>
            🔍 Proof for Node {nodes[targetIndex].hash}
          </div>
          <div style={styles.proofContent}>
            <div style={styles.proofRow}>
              <span style={styles.proofLabel}>Target:</span>
              <span style={styles.proofBadge}>{nodes[targetIndex].hash}</span>
            </div>
            <div style={styles.proofRow}>
              <span style={styles.proofLabel}>Proof Nodes:</span>
              <div style={styles.proofBadges}>
                {proofIndices.length > 0 ? (
                  proofIndices.map(idx => (
                    <span key={idx} style={styles.proofBadge}>
                      {nodes[idx].hash}
                    </span>
                  ))
                ) : (
                  <span style={styles.proofNote}>No proof nodes needed</span>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 범례 */}
      <div style={styles.legend}>
        <div style={styles.legendItem}>
          <div style={{ ...styles.legendCircle, background: '#dc2626' }} />
          <span>Peak</span>
        </div>
        <div style={styles.legendItem}>
          <div style={{ ...styles.legendCircle, background: '#6b7280' }} />
          <span>Internal Node</span>
        </div>
        <div style={styles.legendItem}>
          <div style={{ ...styles.legendCircle, background: '#f59e0b' }} />
          <span>Target</span>
        </div>
        <div style={styles.legendItem}>
          <div style={{ ...styles.legendCircle, background: '#3b82f6' }} />
          <span>Proof Node</span>
        </div>
        <div style={styles.legendItem}>
          <div style={{ ...styles.legendCircle, background: '#10b981' }} />
          <span>New Node</span>
        </div>
      </div>

      <div style={styles.hint}>
        💡 Click any node to generate a Merkle proof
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
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '1rem',
    flexWrap: 'wrap',
    gap: '1rem',
  },
  title: {
    margin: 0,
    fontSize: '1.5rem',
    fontWeight: 700,
    background: 'linear-gradient(135deg, #dc2626 0%, #f59e0b 100%)',
    WebkitBackgroundClip: 'text',
    WebkitTextFillColor: 'transparent',
    backgroundClip: 'text',
  },
  controls: {
    display: 'flex',
    gap: '0.5rem',
  },
  button: {
    padding: '0.5rem 1rem',
    background: 'var(--ifm-color-primary)',
    color: 'white',
    border: 'none',
    borderRadius: '8px',
    cursor: 'pointer',
    fontSize: '0.875rem',
    fontWeight: 600,
    transition: 'all 0.2s ease',
  },
  description: {
    background: 'var(--ifm-color-emphasis-100)',
    padding: '1rem',
    borderRadius: '8px',
    marginBottom: '1.5rem',
  },
  descText: {
    margin: 0,
    fontSize: '0.875rem',
    color: 'var(--ifm-color-emphasis-700)',
    lineHeight: 1.6,
  },
  treeContainer: {
    background: 'var(--ifm-color-emphasis-50)',
    borderRadius: '12px',
    padding: '2rem 1rem',
    marginBottom: '1.5rem',
    border: '1px solid var(--ifm-color-emphasis-200)',
    overflow: 'auto',
  },
  svg: {
    display: 'block',
  },
  edge: {
    transition: 'all 0.3s ease',
  },
  infoGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))',
    gap: '1rem',
    marginBottom: '1.5rem',
  },
  infoCard: {
    background: 'var(--ifm-color-emphasis-100)',
    padding: '1rem',
    borderRadius: '8px',
    textAlign: 'center',
  },
  infoLabel: {
    fontSize: '0.75rem',
    color: 'var(--ifm-color-emphasis-600)',
    fontWeight: 600,
    marginBottom: '0.5rem',
  },
  infoValue: {
    fontSize: '1.5rem',
    fontWeight: 700,
    color: 'var(--ifm-color-primary)',
  },
  proofBox: {
    background: 'linear-gradient(135deg, #dbeafe 0%, #bfdbfe 100%)',
    border: '2px solid #3b82f6',
    borderRadius: '12px',
    padding: '1.5rem',
    marginBottom: '1.5rem',
  },
  proofTitle: {
    fontSize: '1rem',
    fontWeight: 700,
    color: '#1e40af',
    marginBottom: '1rem',
  },
  proofContent: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.75rem',
  },
  proofRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.75rem',
    flexWrap: 'wrap',
  },
  proofLabel: {
    fontSize: '0.875rem',
    fontWeight: 600,
    color: '#1e3a8a',
    minWidth: '100px',
  },
  proofBadges: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '0.5rem',
  },
  proofBadge: {
    background: '#3b82f6',
    color: 'white',
    padding: '0.25rem 0.75rem',
    borderRadius: '6px',
    fontSize: '0.75rem',
    fontWeight: 700,
    fontFamily: 'var(--ifm-font-family-monospace)',
  },
  proofNote: {
    fontSize: '0.75rem',
    color: '#64748b',
    fontStyle: 'italic',
  },
  legend: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '1rem',
    justifyContent: 'center',
    padding: '1rem',
    background: 'var(--ifm-color-emphasis-100)',
    borderRadius: '8px',
    marginBottom: '1rem',
  },
  legendItem: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    fontSize: '0.8rem',
    color: 'var(--ifm-color-emphasis-700)',
  },
  legendCircle: {
    width: '16px',
    height: '16px',
    borderRadius: '50%',
  },
  hint: {
    fontSize: '0.875rem',
    color: 'var(--ifm-color-emphasis-600)',
    textAlign: 'center',
    fontStyle: 'italic',
  },
};
