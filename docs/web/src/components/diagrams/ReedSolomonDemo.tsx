/**
 * Reed-Solomon Erasure Coding Demo
 *
 * Reed-Solomon 에러 정정 코드를 교육적으로 시각화:
 * - 원본 데이터 블록 표시
 * - 패리티 블록 생성
 * - 손실된 블록 복구 시연
 */

import React, { useState } from 'react';

interface Block {
  id: number;
  type: 'data' | 'parity';
  value: number;
  isLost?: boolean;
  isRecovered?: boolean;
}

// 간단한 Reed-Solomon 시뮬레이션 (실제와 다를 수 있음)
function generateParityBlocks(dataBlocks: Block[]): Block[] {
  const parityBlocks: Block[] = [];

  // 간단한 XOR 기반 패리티 (실제 RS는 훨씬 복잡함)
  for (let i = 0; i < dataBlocks.length; i++) {
    let parityValue = 0;
    for (let j = 0; j < dataBlocks.length; j++) {
      parityValue ^= dataBlocks[j].value * (i + j + 1);
    }
    parityBlocks.push({
      id: dataBlocks.length + i,
      type: 'parity',
      value: parityValue & 0xff,
    });
  }

  return parityBlocks;
}

export default function ReedSolomonDemo(): JSX.Element {
  const [dataSize, setDataSize] = useState(4);
  const [dataBlocks, setDataBlocks] = useState<Block[]>([
    { id: 0, type: 'data', value: 0x41 }, // 'A'
    { id: 1, type: 'data', value: 0x42 }, // 'B'
    { id: 2, type: 'data', value: 0x43 }, // 'C'
    { id: 3, type: 'data', value: 0x44 }, // 'D'
  ]);
  const [parityBlocks, setParityBlocks] = useState<Block[]>(generateParityBlocks(dataBlocks));
  const [step, setStep] = useState<'initial' | 'generated' | 'corrupted' | 'recovered'>('initial');

  const generateParity = () => {
    const parity = generateParityBlocks(dataBlocks);
    setParityBlocks(parity);
    setStep('generated');
  };

  const simulateCorruption = () => {
    // 랜덤하게 일부 블록 손실 (최대 50%)
    const allBlocks = [...dataBlocks, ...parityBlocks];
    const numToCorrupt = Math.floor(Math.random() * (dataSize / 2)) + 1;
    const corruptIndices = new Set<number>();

    while (corruptIndices.size < numToCorrupt) {
      corruptIndices.add(Math.floor(Math.random() * allBlocks.length));
    }

    const newDataBlocks = dataBlocks.map((block, i) => ({
      ...block,
      isLost: corruptIndices.has(i),
    }));

    const newParityBlocks = parityBlocks.map((block, i) => ({
      ...block,
      isLost: corruptIndices.has(dataSize + i),
    }));

    setDataBlocks(newDataBlocks);
    setParityBlocks(newParityBlocks);
    setStep('corrupted');
  };

  const recoverBlocks = () => {
    // 손실된 블록 복구 (시뮬레이션)
    const newDataBlocks = dataBlocks.map(block => ({
      ...block,
      isRecovered: block.isLost,
      isLost: false,
    }));

    const newParityBlocks = parityBlocks.map(block => ({
      ...block,
      isRecovered: block.isLost,
      isLost: false,
    }));

    setDataBlocks(newDataBlocks);
    setParityBlocks(newParityBlocks);
    setStep('recovered');
  };

  const reset = () => {
    const newDataBlocks = Array.from({ length: dataSize }, (_, i) => ({
      id: i,
      type: 'data' as const,
      value: 0x41 + i,
    }));

    setDataBlocks(newDataBlocks);
    setParityBlocks([]);
    setStep('initial');
  };

  const getBlockChar = (value: number) => {
    return String.fromCharCode(value);
  };

  return (
    <div style={styles.container}>
      <div style={styles.header}>
        <h3 style={styles.title}>Reed-Solomon Erasure Coding Demo</h3>
        <div style={styles.controls}>
          <button
            onClick={generateParity}
            disabled={step !== 'initial'}
            style={{
              ...styles.button,
              opacity: step !== 'initial' ? 0.5 : 1,
            }}
          >
            1️⃣ Generate Parity
          </button>
          <button
            onClick={simulateCorruption}
            disabled={step !== 'generated'}
            style={{
              ...styles.button,
              opacity: step !== 'generated' ? 0.5 : 1,
            }}
          >
            2️⃣ Simulate Loss
          </button>
          <button
            onClick={recoverBlocks}
            disabled={step !== 'corrupted'}
            style={{
              ...styles.button,
              opacity: step !== 'corrupted' ? 0.5 : 1,
            }}
          >
            3️⃣ Recover
          </button>
          <button onClick={reset} style={styles.button}>
            🔄 Reset
          </button>
        </div>
      </div>

      {/* 설명 */}
      <div style={styles.explanation}>
        <div style={styles.explainTitle}>How Reed-Solomon Works</div>
        <div style={styles.explainText}>
          Reed-Solomon coding adds redundant "parity" blocks that can recover lost data blocks.
          With <strong>k data blocks</strong> and <strong>m parity blocks</strong>, you can
          recover from up to <strong>m block losses</strong>.
        </div>
      </div>

      {/* 현재 상태 표시 */}
      <div style={styles.statusBar}>
        <div style={styles.statusStep}>
          <div style={{ ...styles.stepIndicator, ...(step === 'initial' ? styles.stepActive : {}) }}>
            1
          </div>
          <span style={styles.stepLabel}>Original Data</span>
        </div>
        <div style={styles.statusArrow}>→</div>
        <div style={styles.statusStep}>
          <div style={{ ...styles.stepIndicator, ...(step === 'generated' ? styles.stepActive : {}) }}>
            2
          </div>
          <span style={styles.stepLabel}>Add Parity</span>
        </div>
        <div style={styles.statusArrow}>→</div>
        <div style={styles.statusStep}>
          <div style={{ ...styles.stepIndicator, ...(step === 'corrupted' ? styles.stepActive : {}) }}>
            3
          </div>
          <span style={styles.stepLabel}>Data Loss</span>
        </div>
        <div style={styles.statusArrow}>→</div>
        <div style={styles.statusStep}>
          <div style={{ ...styles.stepIndicator, ...(step === 'recovered' ? styles.stepActive : {}) }}>
            4
          </div>
          <span style={styles.stepLabel}>Recovery</span>
        </div>
      </div>

      {/* 데이터 블록 시각화 */}
      <div style={styles.blocksSection}>
        <div style={styles.blockGroup}>
          <div style={styles.groupLabel}>
            <span style={styles.groupIcon}>📦</span>
            Data Blocks ({dataBlocks.length})
          </div>
          <div style={styles.blocks}>
            {dataBlocks.map(block => (
              <div
                key={block.id}
                style={{
                  ...styles.block,
                  ...styles.dataBlock,
                  ...(block.isLost ? styles.blockLost : {}),
                  ...(block.isRecovered ? styles.blockRecovered : {}),
                }}
              >
                <div style={styles.blockId}>D{block.id}</div>
                <div style={styles.blockValue}>
                  {block.isLost && !block.isRecovered ? '❌' : getBlockChar(block.value)}
                </div>
                <div style={styles.blockHex}>0x{block.value.toString(16).toUpperCase()}</div>
                {block.isRecovered && (
                  <div style={styles.recoveredBadge}>✓ Recovered</div>
                )}
              </div>
            ))}
          </div>
        </div>

        {parityBlocks.length > 0 && (
          <>
            <div style={styles.plusSign}>+</div>
            <div style={styles.blockGroup}>
              <div style={styles.groupLabel}>
                <span style={styles.groupIcon}>🛡️</span>
                Parity Blocks ({parityBlocks.length})
              </div>
              <div style={styles.blocks}>
                {parityBlocks.map(block => (
                  <div
                    key={block.id}
                    style={{
                      ...styles.block,
                      ...styles.parityBlock,
                      ...(block.isLost ? styles.blockLost : {}),
                      ...(block.isRecovered ? styles.blockRecovered : {}),
                    }}
                  >
                    <div style={styles.blockId}>P{block.id - dataSize}</div>
                    <div style={styles.blockValue}>
                      {block.isLost && !block.isRecovered ? '❌' : '🔒'}
                    </div>
                    <div style={styles.blockHex}>0x{block.value.toString(16).toUpperCase()}</div>
                    {block.isRecovered && (
                      <div style={styles.recoveredBadge}>✓ Recovered</div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
      </div>

      {/* 통계 */}
      <div style={styles.stats}>
        <div style={styles.statCard}>
          <div style={styles.statLabel}>Data Blocks</div>
          <div style={styles.statValue}>{dataBlocks.length}</div>
        </div>
        <div style={styles.statCard}>
          <div style={styles.statLabel}>Parity Blocks</div>
          <div style={styles.statValue}>{parityBlocks.length}</div>
        </div>
        <div style={styles.statCard}>
          <div style={styles.statLabel}>Lost Blocks</div>
          <div style={styles.statValue}>
            {[...dataBlocks, ...parityBlocks].filter(b => b.isLost).length}
          </div>
        </div>
        <div style={styles.statCard}>
          <div style={styles.statLabel}>Recovery Rate</div>
          <div style={styles.statValue}>
            {parityBlocks.length > 0
              ? `${Math.min(100, Math.floor((parityBlocks.length / dataBlocks.length) * 100))}%`
              : 'N/A'}
          </div>
        </div>
      </div>

      {/* 복구 가능 여부 */}
      {step === 'corrupted' && (
        <div style={styles.recoveryBox}>
          <div style={styles.recoveryTitle}>
            {[...dataBlocks, ...parityBlocks].filter(b => b.isLost).length <= parityBlocks.length
              ? '✅ Recovery Possible'
              : '❌ Too Many Losses'}
          </div>
          <div style={styles.recoveryText}>
            {[...dataBlocks, ...parityBlocks].filter(b => b.isLost).length <= parityBlocks.length
              ? `Lost ${[...dataBlocks, ...parityBlocks].filter(b => b.isLost).length} blocks, can recover up to ${parityBlocks.length}`
              : `Lost ${[...dataBlocks, ...parityBlocks].filter(b => b.isLost).length} blocks, can only recover up to ${parityBlocks.length}`}
          </div>
        </div>
      )}

      {step === 'recovered' && (
        <div style={styles.successBox}>
          <div style={styles.successIcon}>🎉</div>
          <div style={styles.successTitle}>Recovery Successful!</div>
          <div style={styles.successText}>
            All lost blocks have been recovered using parity information.
          </div>
        </div>
      )}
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
    background: 'linear-gradient(135deg, #10b981 0%, #3b82f6 100%)',
    WebkitBackgroundClip: 'text',
    WebkitTextFillColor: 'transparent',
    backgroundClip: 'text',
  },
  controls: {
    display: 'flex',
    gap: '0.5rem',
    flexWrap: 'wrap',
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
  explanation: {
    background: 'linear-gradient(135deg, #dbeafe 0%, #bfdbfe 100%)',
    padding: '1.5rem',
    borderRadius: '12px',
    marginBottom: '1.5rem',
    border: '1px solid #3b82f6',
  },
  explainTitle: {
    fontSize: '1rem',
    fontWeight: 700,
    color: '#1e40af',
    marginBottom: '0.5rem',
  },
  explainText: {
    fontSize: '0.875rem',
    color: '#1e3a8a',
    lineHeight: 1.6,
  },
  statusBar: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '1rem',
    marginBottom: '2rem',
    padding: '1rem',
    background: 'var(--ifm-color-emphasis-100)',
    borderRadius: '12px',
    flexWrap: 'wrap',
  },
  statusStep: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '0.5rem',
  },
  stepIndicator: {
    width: '40px',
    height: '40px',
    borderRadius: '50%',
    background: 'var(--ifm-color-emphasis-300)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontWeight: 700,
    color: 'white',
    transition: 'all 0.3s ease',
  },
  stepActive: {
    background: 'var(--ifm-color-primary)',
    transform: 'scale(1.2)',
    boxShadow: '0 4px 12px rgba(37, 99, 235, 0.4)',
  },
  stepLabel: {
    fontSize: '0.75rem',
    fontWeight: 600,
    color: 'var(--ifm-color-emphasis-700)',
    textAlign: 'center',
  },
  statusArrow: {
    fontSize: '1.5rem',
    color: 'var(--ifm-color-emphasis-500)',
  },
  blocksSection: {
    display: 'flex',
    gap: '2rem',
    marginBottom: '2rem',
    alignItems: 'flex-start',
    flexWrap: 'wrap',
    justifyContent: 'center',
  },
  blockGroup: {
    flex: 1,
    minWidth: '250px',
  },
  groupLabel: {
    fontSize: '1rem',
    fontWeight: 700,
    color: 'var(--ifm-color-emphasis-800)',
    marginBottom: '1rem',
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
  },
  groupIcon: {
    fontSize: '1.5rem',
  },
  blocks: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(100px, 1fr))',
    gap: '1rem',
  },
  block: {
    padding: '1rem',
    borderRadius: '12px',
    textAlign: 'center',
    transition: 'all 0.3s ease',
    position: 'relative',
    border: '2px solid transparent',
  },
  dataBlock: {
    background: 'linear-gradient(135deg, #3b82f6 0%, #2563eb 100%)',
    color: 'white',
  },
  parityBlock: {
    background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
    color: 'white',
  },
  blockLost: {
    background: '#ef4444',
    transform: 'scale(0.95)',
    opacity: 0.6,
  },
  blockRecovered: {
    background: 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)',
    border: '2px solid #92400e',
    animation: 'pulse 1s ease-in-out',
  },
  blockId: {
    fontSize: '0.7rem',
    fontWeight: 600,
    opacity: 0.8,
    marginBottom: '0.25rem',
  },
  blockValue: {
    fontSize: '2rem',
    fontWeight: 700,
    marginBottom: '0.25rem',
  },
  blockHex: {
    fontSize: '0.65rem',
    fontFamily: 'var(--ifm-font-family-monospace)',
    opacity: 0.8,
  },
  recoveredBadge: {
    position: 'absolute',
    top: '-8px',
    right: '-8px',
    background: '#22c55e',
    color: 'white',
    fontSize: '0.6rem',
    fontWeight: 700,
    padding: '2px 6px',
    borderRadius: '4px',
    whiteSpace: 'nowrap',
  },
  plusSign: {
    fontSize: '2rem',
    fontWeight: 700,
    color: 'var(--ifm-color-emphasis-500)',
    display: 'flex',
    alignItems: 'center',
  },
  stats: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
    gap: '1rem',
    marginBottom: '1.5rem',
  },
  statCard: {
    background: 'var(--ifm-color-emphasis-100)',
    padding: '1rem',
    borderRadius: '8px',
    textAlign: 'center',
  },
  statLabel: {
    fontSize: '0.75rem',
    color: 'var(--ifm-color-emphasis-600)',
    fontWeight: 600,
    marginBottom: '0.5rem',
  },
  statValue: {
    fontSize: '1.5rem',
    fontWeight: 700,
    color: 'var(--ifm-color-primary)',
  },
  recoveryBox: {
    background: 'linear-gradient(135deg, #fef3c7 0%, #fde68a 100%)',
    border: '2px solid #f59e0b',
    borderRadius: '12px',
    padding: '1.5rem',
    textAlign: 'center',
  },
  recoveryTitle: {
    fontSize: '1.25rem',
    fontWeight: 700,
    color: '#92400e',
    marginBottom: '0.5rem',
  },
  recoveryText: {
    fontSize: '0.875rem',
    color: '#78350f',
  },
  successBox: {
    background: 'linear-gradient(135deg, #d1fae5 0%, #a7f3d0 100%)',
    border: '2px solid #10b981',
    borderRadius: '12px',
    padding: '2rem',
    textAlign: 'center',
  },
  successIcon: {
    fontSize: '3rem',
    marginBottom: '1rem',
  },
  successTitle: {
    fontSize: '1.5rem',
    fontWeight: 700,
    color: '#065f46',
    marginBottom: '0.5rem',
  },
  successText: {
    fontSize: '0.875rem',
    color: '#047857',
  },
};
