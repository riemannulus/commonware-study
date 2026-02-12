/**
 * Simplex Consensus Flow Visualization
 *
 * Simplex 합의의 핵심 플로우를 시각화:
 * - View N: 리더 제안 → 투표자 공증 → Quorum Certificate
 * - View N+1: 다음 리더 → 이전 참조 → 체인 성장
 * - 3-hop 최종화 플로우
 * - 2-hop 블록 시간 이점 강조
 */

import React, { useState, useEffect } from 'react';

interface ViewState {
  viewNumber: number;
  phase: 'propose' | 'vote' | 'notarize' | 'finalize';
  progress: number;
}

export default function SimplexConsensusFlow(): JSX.Element {
  const [viewState, setViewState] = useState<ViewState>({
    viewNumber: 0,
    phase: 'propose',
    progress: 0,
  });
  const [isPlaying, setIsPlaying] = useState(false);
  const [highlightFinalization, setHighlightFinalization] = useState(false);

  // 애니메이션 자동 재생
  useEffect(() => {
    if (!isPlaying) return;

    const interval = setInterval(() => {
      setViewState((prev) => {
        const phases: ViewState['phase'][] = ['propose', 'vote', 'notarize', 'finalize'];
        const currentIndex = phases.indexOf(prev.phase);

        if (prev.progress < 100) {
          return { ...prev, progress: prev.progress + 2 };
        }

        if (currentIndex < phases.length - 1) {
          return {
            ...prev,
            phase: phases[currentIndex + 1],
            progress: 0,
          };
        }

        // 3-hop 최종화 체크 (view 2에서 최종화)
        if (prev.viewNumber === 2) {
          setHighlightFinalization(true);
          setTimeout(() => setHighlightFinalization(false), 2000);
        }

        return {
          viewNumber: (prev.viewNumber + 1) % 4,
          phase: 'propose',
          progress: 0,
        };
      });
    }, 50);

    return () => clearInterval(interval);
  }, [isPlaying]);

  const togglePlay = () => setIsPlaying(!isPlaying);

  const reset = () => {
    setIsPlaying(false);
    setViewState({ viewNumber: 0, phase: 'propose', progress: 0 });
    setHighlightFinalization(false);
  };

  return (
    <div style={styles.container}>
      <div style={styles.header}>
        <h3 style={styles.title}>Simplex Consensus Flow</h3>
        <div style={styles.controls}>
          <button onClick={togglePlay} style={styles.button}>
            {isPlaying ? '⏸️ Pause' : '▶️ Play'}
          </button>
          <button onClick={reset} style={styles.button}>
            🔄 Reset
          </button>
        </div>
      </div>

      {/* 뷰 타임라인 */}
      <div style={styles.timeline}>
        {[0, 1, 2, 3].map((view) => (
          <div
            key={view}
            style={{
              ...styles.timelineView,
              ...(viewState.viewNumber === view ? styles.timelineViewActive : {}),
              ...(view <= 2 && highlightFinalization ? styles.timelineViewFinalized : {}),
            }}
          >
            <div style={styles.viewLabel}>View {view}</div>
            {view === 2 && highlightFinalization && (
              <div style={styles.finalizeLabel}>✓ Finalized</div>
            )}
          </div>
        ))}
      </div>

      {/* 메인 플로우 다이어그램 */}
      <div style={styles.flowContainer}>
        {/* 리더 노드 */}
        <div style={styles.nodeSection}>
          <div
            style={{
              ...styles.node,
              ...styles.leaderNode,
              ...(viewState.phase === 'propose' ? styles.nodeActive : {}),
            }}
          >
            <div style={styles.nodeIcon}>👑</div>
            <div style={styles.nodeLabel}>Leader</div>
            {viewState.phase === 'propose' && (
              <div style={styles.progressBar}>
                <div
                  style={{
                    ...styles.progressFill,
                    width: `${viewState.progress}%`,
                  }}
                />
              </div>
            )}
          </div>
          {viewState.phase === 'propose' && (
            <div style={styles.actionLabel}>Proposes Block</div>
          )}
        </div>

        {/* 화살표 */}
        <div style={styles.arrow}>
          <svg width="60" height="20" style={styles.arrowSvg}>
            <defs>
              <marker
                id="arrowhead"
                markerWidth="10"
                markerHeight="10"
                refX="9"
                refY="3"
                orient="auto"
              >
                <polygon
                  points="0 0, 10 3, 0 6"
                  fill="var(--ifm-color-primary)"
                />
              </marker>
            </defs>
            <line
              x1="0"
              y1="10"
              x2="50"
              y2="10"
              stroke="var(--ifm-color-primary)"
              strokeWidth="2"
              markerEnd="url(#arrowhead)"
              style={{
                opacity: viewState.phase === 'propose' ? 1 : 0.3,
              }}
            />
          </svg>
        </div>

        {/* 투표자 노드들 */}
        <div style={styles.nodeSection}>
          <div style={styles.votersContainer}>
            {[0, 1, 2, 3].map((voter) => (
              <div
                key={voter}
                style={{
                  ...styles.node,
                  ...styles.voterNode,
                  ...(viewState.phase === 'vote' ? styles.nodeActive : {}),
                }}
              >
                <div style={styles.nodeIcon}>🗳️</div>
              </div>
            ))}
          </div>
          <div style={styles.nodeLabel}>Voters (4 nodes)</div>
          {viewState.phase === 'vote' && (
            <>
              <div style={styles.progressBar}>
                <div
                  style={{
                    ...styles.progressFill,
                    width: `${viewState.progress}%`,
                  }}
                />
              </div>
              <div style={styles.actionLabel}>Vote & Notarize</div>
            </>
          )}
        </div>

        {/* 화살표 */}
        <div style={styles.arrow}>
          <svg width="60" height="20" style={styles.arrowSvg}>
            <line
              x1="0"
              y1="10"
              x2="50"
              y2="10"
              stroke="var(--ifm-color-primary)"
              strokeWidth="2"
              markerEnd="url(#arrowhead)"
              style={{
                opacity: viewState.phase === 'vote' ? 1 : 0.3,
              }}
            />
          </svg>
        </div>

        {/* QC 노드 */}
        <div style={styles.nodeSection}>
          <div
            style={{
              ...styles.node,
              ...styles.qcNode,
              ...(viewState.phase === 'notarize' ? styles.nodeActive : {}),
            }}
          >
            <div style={styles.nodeIcon}>📜</div>
            <div style={styles.nodeLabel}>QC</div>
            {viewState.phase === 'notarize' && (
              <div style={styles.progressBar}>
                <div
                  style={{
                    ...styles.progressFill,
                    width: `${viewState.progress}%`,
                  }}
                />
              </div>
            )}
          </div>
          {viewState.phase === 'notarize' && (
            <div style={styles.actionLabel}>Quorum Certificate</div>
          )}
        </div>
      </div>

      {/* 2-hop 이점 설명 */}
      <div style={styles.advantageBox}>
        <div style={styles.advantageTitle}>⚡ 2-Hop Block Time Advantage</div>
        <div style={styles.advantageContent}>
          <div style={styles.comparisonRow}>
            <span style={styles.comparisonLabel}>Traditional (3-chain):</span>
            <span style={styles.comparisonValue}>3 blocks → finality</span>
          </div>
          <div style={styles.comparisonRow}>
            <span style={styles.comparisonLabel}>Simplex (2-chain):</span>
            <span style={{ ...styles.comparisonValue, ...styles.highlight }}>
              2 blocks → finality
            </span>
          </div>
          <div style={styles.advantageNote}>
            33% faster finalization with same security guarantees
          </div>
        </div>
      </div>

      {/* 3-hop 최종화 인디케이터 */}
      <div style={styles.finalizationInfo}>
        <div style={styles.infoRow}>
          <span style={styles.infoLabel}>Current View:</span>
          <span style={styles.infoValue}>{viewState.viewNumber}</span>
        </div>
        <div style={styles.infoRow}>
          <span style={styles.infoLabel}>Phase:</span>
          <span style={styles.infoValue}>{viewState.phase}</span>
        </div>
        <div style={styles.infoRow}>
          <span style={styles.infoLabel}>Finalized Blocks:</span>
          <span style={styles.infoValue}>
            {viewState.viewNumber >= 2 ? viewState.viewNumber - 2 : 0}
          </span>
        </div>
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
    marginBottom: '2rem',
    flexWrap: 'wrap',
    gap: '1rem',
  },
  title: {
    margin: 0,
    fontSize: '1.5rem',
    fontWeight: 700,
    background: 'linear-gradient(135deg, #2563eb 0%, #7c3aed 100%)',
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
  timeline: {
    display: 'flex',
    gap: '0.5rem',
    marginBottom: '2rem',
    justifyContent: 'center',
  },
  timelineView: {
    flex: 1,
    padding: '1rem',
    background: 'var(--ifm-color-emphasis-100)',
    borderRadius: '8px',
    textAlign: 'center',
    transition: 'all 0.3s ease',
    position: 'relative',
  },
  timelineViewActive: {
    background: 'var(--ifm-color-primary)',
    color: 'white',
    transform: 'scale(1.05)',
    boxShadow: '0 4px 12px rgba(37, 99, 235, 0.3)',
  },
  timelineViewFinalized: {
    background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
    color: 'white',
  },
  viewLabel: {
    fontSize: '0.875rem',
    fontWeight: 600,
  },
  finalizeLabel: {
    fontSize: '0.75rem',
    marginTop: '0.25rem',
    fontWeight: 700,
  },
  flowContainer: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '1rem',
    marginBottom: '2rem',
    flexWrap: 'wrap',
  },
  nodeSection: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '0.5rem',
  },
  node: {
    width: '80px',
    height: '80px',
    borderRadius: '16px',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    background: 'var(--ifm-color-emphasis-200)',
    transition: 'all 0.3s ease',
    border: '2px solid transparent',
    position: 'relative',
  },
  nodeActive: {
    background: 'var(--ifm-color-primary)',
    transform: 'scale(1.1)',
    boxShadow: '0 8px 24px rgba(37, 99, 235, 0.4)',
    border: '2px solid var(--ifm-color-primary-light)',
  },
  leaderNode: {
    background: 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)',
  },
  voterNode: {
    width: '60px',
    height: '60px',
    background: 'linear-gradient(135deg, #3b82f6 0%, #2563eb 100%)',
  },
  qcNode: {
    background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
  },
  nodeIcon: {
    fontSize: '2rem',
  },
  nodeLabel: {
    fontSize: '0.75rem',
    fontWeight: 600,
    textAlign: 'center',
    color: 'var(--ifm-color-emphasis-800)',
  },
  votersContainer: {
    display: 'grid',
    gridTemplateColumns: 'repeat(2, 1fr)',
    gap: '0.5rem',
  },
  arrow: {
    display: 'flex',
    alignItems: 'center',
  },
  arrowSvg: {
    overflow: 'visible',
  },
  progressBar: {
    position: 'absolute',
    bottom: '4px',
    left: '4px',
    right: '4px',
    height: '4px',
    background: 'rgba(255, 255, 255, 0.3)',
    borderRadius: '2px',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    background: 'white',
    borderRadius: '2px',
    transition: 'width 0.05s linear',
  },
  actionLabel: {
    fontSize: '0.75rem',
    color: 'var(--ifm-color-primary)',
    fontWeight: 600,
    textAlign: 'center',
  },
  advantageBox: {
    background: 'linear-gradient(135deg, #fef3c7 0%, #fde68a 100%)',
    border: '2px solid #f59e0b',
    borderRadius: '12px',
    padding: '1.5rem',
    marginBottom: '1.5rem',
  },
  advantageTitle: {
    fontSize: '1.125rem',
    fontWeight: 700,
    color: '#92400e',
    marginBottom: '1rem',
  },
  advantageContent: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.5rem',
  },
  comparisonRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  comparisonLabel: {
    fontSize: '0.875rem',
    fontWeight: 600,
    color: '#78350f',
  },
  comparisonValue: {
    fontSize: '0.875rem',
    fontWeight: 500,
    color: '#78350f',
  },
  highlight: {
    background: '#10b981',
    color: 'white',
    padding: '0.25rem 0.75rem',
    borderRadius: '6px',
    fontWeight: 700,
  },
  advantageNote: {
    fontSize: '0.75rem',
    color: '#92400e',
    fontStyle: 'italic',
    marginTop: '0.5rem',
  },
  finalizationInfo: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
    gap: '1rem',
    padding: '1rem',
    background: 'var(--ifm-color-emphasis-100)',
    borderRadius: '8px',
  },
  infoRow: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.25rem',
  },
  infoLabel: {
    fontSize: '0.75rem',
    color: 'var(--ifm-color-emphasis-600)',
    fontWeight: 600,
  },
  infoValue: {
    fontSize: '1.125rem',
    fontWeight: 700,
    color: 'var(--ifm-color-primary)',
  },
};
