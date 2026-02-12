/**
 * Stream Encryption Handshake Visualization
 *
 * 스트림 암호화 핸드셰이크를 시각화:
 * - Client/Server 교환
 * - X25519 키 유도
 * - ChaCha20-Poly1305 세션 수립
 */

import React, { useState, useEffect } from 'react';

interface HandshakeStep {
  id: number;
  phase: 'client' | 'server' | 'both';
  title: string;
  description: string;
  data?: string;
}

const handshakeSteps: HandshakeStep[] = [
  {
    id: 0,
    phase: 'client',
    title: 'Client: Generate Ephemeral Key Pair',
    description: 'Client generates X25519 ephemeral key pair (sk_c, pk_c)',
    data: 'pk_c: 0x4a3f2e...',
  },
  {
    id: 1,
    phase: 'client',
    title: 'Client → Server: ClientHello',
    description: 'Send public key pk_c and connection parameters',
    data: 'ClientHello { pk_c, version, cipher_suites }',
  },
  {
    id: 2,
    phase: 'server',
    title: 'Server: Generate Ephemeral Key Pair',
    description: 'Server generates X25519 ephemeral key pair (sk_s, pk_s)',
    data: 'pk_s: 0x7b8c1d...',
  },
  {
    id: 3,
    phase: 'server',
    title: 'Server: Compute Shared Secret',
    description: 'Server performs X25519(sk_s, pk_c) to derive shared secret',
    data: 'shared_secret: 0x9e4f3a...',
  },
  {
    id: 4,
    phase: 'server',
    title: 'Server → Client: ServerHello',
    description: 'Send public key pk_s and selected cipher suite',
    data: 'ServerHello { pk_s, cipher: ChaCha20-Poly1305 }',
  },
  {
    id: 5,
    phase: 'client',
    title: 'Client: Compute Shared Secret',
    description: 'Client performs X25519(sk_c, pk_s) to derive same shared secret',
    data: 'shared_secret: 0x9e4f3a...',
  },
  {
    id: 6,
    phase: 'both',
    title: 'Both: Derive Session Keys',
    description: 'HKDF-SHA256 derives send/receive keys from shared secret',
    data: 'tx_key, rx_key, tx_nonce, rx_nonce',
  },
  {
    id: 7,
    phase: 'both',
    title: 'Secure Channel Established',
    description: 'All messages encrypted with ChaCha20-Poly1305 AEAD',
    data: '🔒 Encrypted Stream Active',
  },
];

export default function HandshakeSequence(): JSX.Element {
  const [currentStep, setCurrentStep] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [completedSteps, setCompletedSteps] = useState<Set<number>>(new Set());

  useEffect(() => {
    if (!isPlaying) return;

    if (currentStep >= handshakeSteps.length) {
      setIsPlaying(false);
      return;
    }

    const timer = setTimeout(() => {
      setCompletedSteps(prev => new Set(prev).add(currentStep));
      setCurrentStep(prev => prev + 1);
    }, 1500);

    return () => clearTimeout(timer);
  }, [isPlaying, currentStep]);

  const play = () => {
    setIsPlaying(true);
  };

  const reset = () => {
    setIsPlaying(false);
    setCurrentStep(0);
    setCompletedSteps(new Set());
  };

  const jumpToStep = (step: number) => {
    setIsPlaying(false);
    setCurrentStep(step);
    setCompletedSteps(new Set(Array.from({ length: step }, (_, i) => i)));
  };

  return (
    <div style={styles.container}>
      <div style={styles.header}>
        <h3 style={styles.title}>Stream Encryption Handshake</h3>
        <div style={styles.controls}>
          <button onClick={play} disabled={isPlaying || currentStep >= handshakeSteps.length} style={styles.button}>
            ▶️ Play
          </button>
          <button onClick={reset} style={styles.button}>
            🔄 Reset
          </button>
        </div>
      </div>

      {/* 프로토콜 개요 */}
      <div style={styles.protocolBox}>
        <div style={styles.protocolTitle}>Protocol: X25519 + ChaCha20-Poly1305</div>
        <div style={styles.protocolDetails}>
          <div style={styles.protocolItem}>
            <span style={styles.protocolLabel}>Key Exchange:</span>
            <span style={styles.protocolValue}>X25519 (ECDH)</span>
          </div>
          <div style={styles.protocolItem}>
            <span style={styles.protocolLabel}>Encryption:</span>
            <span style={styles.protocolValue}>ChaCha20-Poly1305 AEAD</span>
          </div>
          <div style={styles.protocolItem}>
            <span style={styles.protocolLabel}>KDF:</span>
            <span style={styles.protocolValue}>HKDF-SHA256</span>
          </div>
        </div>
      </div>

      {/* 메인 시퀀스 다이어그램 */}
      <div style={styles.sequence}>
        {/* 클라이언트 */}
        <div style={styles.participant}>
          <div style={styles.participantBox}>
            <div style={styles.participantIcon}>💻</div>
            <div style={styles.participantLabel}>Client</div>
          </div>
          <div style={styles.lifeline} />
        </div>

        {/* 메시지 영역 */}
        <div style={styles.messages}>
          {handshakeSteps.map((step, idx) => (
            <div
              key={step.id}
              style={{
                ...styles.messageRow,
                opacity: idx <= currentStep ? 1 : 0.3,
              }}
            >
              {/* 클라이언트 측 액션 */}
              {step.phase === 'client' && (
                <div
                  style={{
                    ...styles.actionBox,
                    ...styles.clientAction,
                    ...(idx === currentStep ? styles.actionActive : {}),
                  }}
                >
                  <div style={styles.actionTitle}>{step.title}</div>
                  <div style={styles.actionDesc}>{step.description}</div>
                  {step.data && <div style={styles.actionData}>{step.data}</div>}
                  {completedSteps.has(idx) && (
                    <div style={styles.checkmark}>✓</div>
                  )}
                </div>
              )}

              {/* 양방향 액션 */}
              {step.phase === 'both' && (
                <div
                  style={{
                    ...styles.actionBox,
                    ...styles.bothAction,
                    ...(idx === currentStep ? styles.actionActive : {}),
                  }}
                >
                  <div style={styles.actionTitle}>{step.title}</div>
                  <div style={styles.actionDesc}>{step.description}</div>
                  {step.data && <div style={styles.actionData}>{step.data}</div>}
                  {completedSteps.has(idx) && (
                    <div style={styles.checkmark}>✓</div>
                  )}
                </div>
              )}

              {/* 서버 측 액션 */}
              {step.phase === 'server' && (
                <div
                  style={{
                    ...styles.actionBox,
                    ...styles.serverAction,
                    ...(idx === currentStep ? styles.actionActive : {}),
                  }}
                >
                  <div style={styles.actionTitle}>{step.title}</div>
                  <div style={styles.actionDesc}>{step.description}</div>
                  {step.data && <div style={styles.actionData}>{step.data}</div>}
                  {completedSteps.has(idx) && (
                    <div style={styles.checkmark}>✓</div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>

        {/* 서버 */}
        <div style={styles.participant}>
          <div style={styles.participantBox}>
            <div style={styles.participantIcon}>🖥️</div>
            <div style={styles.participantLabel}>Server</div>
          </div>
          <div style={styles.lifeline} />
        </div>
      </div>

      {/* 진행 상태 바 */}
      <div style={styles.progressBar}>
        <div
          style={{
            ...styles.progressFill,
            width: `${(currentStep / handshakeSteps.length) * 100}%`,
          }}
        />
      </div>

      {/* 단계 네비게이션 */}
      <div style={styles.stepNav}>
        {handshakeSteps.map((step, idx) => (
          <div
            key={step.id}
            onClick={() => jumpToStep(idx)}
            style={{
              ...styles.stepDot,
              ...(completedSteps.has(idx) ? styles.stepCompleted : {}),
              ...(idx === currentStep ? styles.stepCurrent : {}),
            }}
            title={step.title}
          >
            {idx + 1}
          </div>
        ))}
      </div>

      {/* 현재 단계 정보 */}
      {currentStep < handshakeSteps.length && (
        <div style={styles.currentStep}>
          <div style={styles.currentStepTitle}>
            Step {currentStep + 1}/{handshakeSteps.length}
          </div>
          <div style={styles.currentStepContent}>
            <div style={styles.currentStepName}>
              {handshakeSteps[currentStep].title}
            </div>
            <div style={styles.currentStepDesc}>
              {handshakeSteps[currentStep].description}
            </div>
          </div>
        </div>
      )}

      {/* 완료 메시지 */}
      {currentStep >= handshakeSteps.length && (
        <div style={styles.completedBox}>
          <div style={styles.completedIcon}>🎉</div>
          <div style={styles.completedTitle}>Handshake Complete!</div>
          <div style={styles.completedText}>
            Secure encrypted channel established. All subsequent messages are
            authenticated and encrypted with ChaCha20-Poly1305.
          </div>
        </div>
      )}

      {/* 보안 속성 */}
      <div style={styles.securityBox}>
        <div style={styles.securityTitle}>🔒 Security Properties</div>
        <div style={styles.securityList}>
          <div style={styles.securityItem}>
            <span style={styles.securityCheck}>✓</span>
            <span>Forward Secrecy (ephemeral keys)</span>
          </div>
          <div style={styles.securityItem}>
            <span style={styles.securityCheck}>✓</span>
            <span>Authenticated Encryption (AEAD)</span>
          </div>
          <div style={styles.securityItem}>
            <span style={styles.securityCheck}>✓</span>
            <span>No Certificate Required</span>
          </div>
          <div style={styles.securityItem}>
            <span style={styles.securityCheck}>✓</span>
            <span>Quantum-Resistant KDF (SHA256)</span>
          </div>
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
    marginBottom: '1.5rem',
    flexWrap: 'wrap',
    gap: '1rem',
  },
  title: {
    margin: 0,
    fontSize: '1.5rem',
    fontWeight: 700,
    background: 'linear-gradient(135deg, #7c3aed 0%, #2563eb 100%)',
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
  protocolBox: {
    background: 'linear-gradient(135deg, #f3e8ff 0%, #e9d5ff 100%)',
    border: '2px solid #7c3aed',
    borderRadius: '12px',
    padding: '1.5rem',
    marginBottom: '2rem',
  },
  protocolTitle: {
    fontSize: '1rem',
    fontWeight: 700,
    color: '#5b21b6',
    marginBottom: '1rem',
  },
  protocolDetails: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
    gap: '1rem',
  },
  protocolItem: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  protocolLabel: {
    fontSize: '0.875rem',
    fontWeight: 600,
    color: '#6b21a8',
  },
  protocolValue: {
    fontSize: '0.875rem',
    fontFamily: 'var(--ifm-font-family-monospace)',
    color: '#4c1d95',
    background: 'white',
    padding: '0.25rem 0.5rem',
    borderRadius: '4px',
  },
  sequence: {
    display: 'flex',
    gap: '2rem',
    marginBottom: '2rem',
    minHeight: '600px',
  },
  participant: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    minWidth: '100px',
  },
  participantBox: {
    background: 'var(--ifm-color-emphasis-100)',
    border: '2px solid var(--ifm-color-primary)',
    borderRadius: '12px',
    padding: '1rem',
    textAlign: 'center',
    marginBottom: '1rem',
  },
  participantIcon: {
    fontSize: '2rem',
    marginBottom: '0.5rem',
  },
  participantLabel: {
    fontSize: '0.875rem',
    fontWeight: 700,
    color: 'var(--ifm-color-emphasis-800)',
  },
  lifeline: {
    width: '2px',
    flex: 1,
    background: 'var(--ifm-color-emphasis-300)',
    borderRadius: '2px',
  },
  messages: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    gap: '1.5rem',
    paddingTop: '5rem',
  },
  messageRow: {
    transition: 'opacity 0.3s ease',
  },
  actionBox: {
    padding: '1rem',
    borderRadius: '12px',
    border: '2px solid transparent',
    transition: 'all 0.3s ease',
    position: 'relative',
  },
  clientAction: {
    background: 'linear-gradient(135deg, #dbeafe 0%, #bfdbfe 100%)',
    marginRight: 'auto',
    maxWidth: '80%',
  },
  serverAction: {
    background: 'linear-gradient(135deg, #fce7f3 0%, #fbcfe8 100%)',
    marginLeft: 'auto',
    maxWidth: '80%',
  },
  bothAction: {
    background: 'linear-gradient(135deg, #d1fae5 0%, #a7f3d0 100%)',
    margin: '0 auto',
    maxWidth: '90%',
  },
  actionActive: {
    border: '2px solid var(--ifm-color-primary)',
    boxShadow: '0 4px 12px rgba(37, 99, 235, 0.3)',
    transform: 'scale(1.02)',
  },
  actionTitle: {
    fontSize: '0.875rem',
    fontWeight: 700,
    color: 'var(--ifm-color-emphasis-900)',
    marginBottom: '0.5rem',
  },
  actionDesc: {
    fontSize: '0.75rem',
    color: 'var(--ifm-color-emphasis-700)',
    lineHeight: 1.5,
    marginBottom: '0.5rem',
  },
  actionData: {
    fontSize: '0.7rem',
    fontFamily: 'var(--ifm-font-family-monospace)',
    color: 'var(--ifm-color-emphasis-600)',
    background: 'rgba(255, 255, 255, 0.5)',
    padding: '0.5rem',
    borderRadius: '6px',
    marginTop: '0.5rem',
  },
  checkmark: {
    position: 'absolute',
    top: '0.5rem',
    right: '0.5rem',
    width: '24px',
    height: '24px',
    background: '#10b981',
    color: 'white',
    borderRadius: '50%',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: '0.875rem',
    fontWeight: 700,
  },
  progressBar: {
    height: '8px',
    background: 'var(--ifm-color-emphasis-200)',
    borderRadius: '4px',
    overflow: 'hidden',
    marginBottom: '1.5rem',
  },
  progressFill: {
    height: '100%',
    background: 'linear-gradient(90deg, #2563eb 0%, #7c3aed 100%)',
    transition: 'width 0.5s ease',
    borderRadius: '4px',
  },
  stepNav: {
    display: 'flex',
    justifyContent: 'center',
    gap: '0.5rem',
    marginBottom: '1.5rem',
    flexWrap: 'wrap',
  },
  stepDot: {
    width: '32px',
    height: '32px',
    borderRadius: '50%',
    background: 'var(--ifm-color-emphasis-300)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: '0.75rem',
    fontWeight: 700,
    color: 'white',
    cursor: 'pointer',
    transition: 'all 0.3s ease',
  },
  stepCompleted: {
    background: '#10b981',
  },
  stepCurrent: {
    background: 'var(--ifm-color-primary)',
    transform: 'scale(1.2)',
    boxShadow: '0 2px 8px rgba(37, 99, 235, 0.4)',
  },
  currentStep: {
    background: 'var(--ifm-color-emphasis-100)',
    borderRadius: '12px',
    padding: '1.5rem',
    marginBottom: '1.5rem',
  },
  currentStepTitle: {
    fontSize: '0.75rem',
    fontWeight: 600,
    color: 'var(--ifm-color-emphasis-600)',
    marginBottom: '0.5rem',
  },
  currentStepContent: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.5rem',
  },
  currentStepName: {
    fontSize: '1rem',
    fontWeight: 700,
    color: 'var(--ifm-color-primary)',
  },
  currentStepDesc: {
    fontSize: '0.875rem',
    color: 'var(--ifm-color-emphasis-700)',
    lineHeight: 1.5,
  },
  completedBox: {
    background: 'linear-gradient(135deg, #d1fae5 0%, #a7f3d0 100%)',
    border: '2px solid #10b981',
    borderRadius: '12px',
    padding: '2rem',
    textAlign: 'center',
    marginBottom: '1.5rem',
  },
  completedIcon: {
    fontSize: '3rem',
    marginBottom: '1rem',
  },
  completedTitle: {
    fontSize: '1.5rem',
    fontWeight: 700,
    color: '#065f46',
    marginBottom: '0.5rem',
  },
  completedText: {
    fontSize: '0.875rem',
    color: '#047857',
    lineHeight: 1.6,
  },
  securityBox: {
    background: 'var(--ifm-color-emphasis-100)',
    borderRadius: '12px',
    padding: '1.5rem',
  },
  securityTitle: {
    fontSize: '1rem',
    fontWeight: 700,
    color: 'var(--ifm-color-emphasis-800)',
    marginBottom: '1rem',
  },
  securityList: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
    gap: '0.75rem',
  },
  securityItem: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    fontSize: '0.875rem',
    color: 'var(--ifm-color-emphasis-700)',
  },
  securityCheck: {
    color: '#10b981',
    fontWeight: 700,
    fontSize: '1rem',
  },
};
