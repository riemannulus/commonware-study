/**
 * Type Definitions for Visualization Components
 *
 * 시각화 컴포넌트에서 사용되는 공통 타입 정의
 */

// ============================================================================
// Common Types
// ============================================================================

/**
 * 기본 컴포넌트 props (모든 시각화 컴포넌트는 props가 없음)
 */
export interface VisualizationProps {
  // 현재는 모든 컴포넌트가 props를 받지 않지만,
  // 향후 확장을 위해 인터페이스 정의
}

/**
 * 애니메이션 상태
 */
export type AnimationState = 'idle' | 'playing' | 'paused' | 'completed';

/**
 * 테마 모드
 */
export type ThemeMode = 'light' | 'dark';

// ============================================================================
// SimplexConsensusFlow Types
// ============================================================================

/**
 * 합의 단계
 */
export type ConsensusPhase = 'propose' | 'vote' | 'notarize' | 'finalize';

/**
 * 뷰 상태
 */
export interface ViewState {
  viewNumber: number;
  phase: ConsensusPhase;
  progress: number;
}

// ============================================================================
// PrimitivesDependencyGraph Types
// ============================================================================

/**
 * 프리미티브 레이어
 */
export type PrimitiveLayer =
  | 'foundation'
  | 'core'
  | 'networking'
  | 'data'
  | 'coordination';

/**
 * 프리미티브 정의
 */
export interface Primitive {
  id: string;
  name: string;
  layer: PrimitiveLayer;
  dependencies: string[];
  description: string;
}

/**
 * 레이어 설정
 */
export interface LayerConfig {
  color: string;
  icon: string;
  label: string;
}

/**
 * 노드 데이터 (React Flow 용)
 */
export interface NodeData extends Primitive {
  isHighlighted: boolean;
  isDimmed: boolean;
}

// ============================================================================
// MMRTreeVisualization Types
// ============================================================================

/**
 * MMR 노드
 */
export interface MMRNode {
  id: number;
  height: number;
  hash: string;
  isPeak: boolean;
  isNew?: boolean;
  isProof?: boolean;
}

/**
 * 노드 위치
 */
export interface NodePosition {
  x: number;
  y: number;
}

// ============================================================================
// ReedSolomonDemo Types
// ============================================================================

/**
 * 블록 타입
 */
export type BlockType = 'data' | 'parity';

/**
 * 블록 정의
 */
export interface Block {
  id: number;
  type: BlockType;
  value: number;
  isLost?: boolean;
  isRecovered?: boolean;
}

/**
 * Reed-Solomon 단계
 */
export type ReedSolomonStep = 'initial' | 'generated' | 'corrupted' | 'recovered';

// ============================================================================
// HandshakeSequence Types
// ============================================================================

/**
 * 핸드셰이크 참여자
 */
export type HandshakeParticipant = 'client' | 'server' | 'both';

/**
 * 핸드셰이크 단계
 */
export interface HandshakeStep {
  id: number;
  phase: HandshakeParticipant;
  title: string;
  description: string;
  data?: string;
}

/**
 * 암호화 프로토콜 정보
 */
export interface CryptoProtocol {
  keyExchange: string;
  encryption: string;
  kdf: string;
}

// ============================================================================
// Styling Types
// ============================================================================

/**
 * CSS 스타일 객체 (React.CSSProperties 확장)
 */
export type StyleObject = React.CSSProperties;

/**
 * 스타일 딕셔너리
 */
export type StylesDict = Record<string, StyleObject>;

// ============================================================================
// Utility Types
// ============================================================================

/**
 * 선택적 콜백 함수
 */
export type OptionalCallback<T = void> = (() => T) | undefined;

/**
 * 이벤트 핸들러
 */
export type EventHandler<T = void> = (event: React.MouseEvent) => T;

/**
 * 애니메이션 완료 콜백
 */
export type AnimationCompleteCallback = () => void;

// ============================================================================
// Configuration Types
// ============================================================================

/**
 * 시각화 설정
 */
export interface VisualizationConfig {
  /** 애니메이션 속도 (ms) */
  animationSpeed?: number;

  /** 자동 재생 여부 */
  autoPlay?: boolean;

  /** 반복 재생 여부 */
  loop?: boolean;

  /** 모바일 최적화 활성화 */
  mobileOptimized?: boolean;

  /** 다크모드 활성화 */
  darkMode?: boolean;
}

/**
 * 그래프 설정 (React Flow)
 */
export interface GraphConfig {
  /** 줌 최소값 */
  minZoom?: number;

  /** 줌 최대값 */
  maxZoom?: number;

  /** 초기 뷰포트 */
  defaultViewport?: {
    x: number;
    y: number;
    zoom: number;
  };

  /** 애니메이션 활성화 */
  animated?: boolean;
}

// ============================================================================
// Export All
// ============================================================================

export type {
  // Re-export React types for convenience
  React,
  CSSProperties,
} from 'react';

/**
 * 모든 시각화 컴포넌트의 공통 props 타입
 */
export type CommonVisualizationProps = VisualizationProps & {
  config?: VisualizationConfig;
};

/**
 * 컴포넌트 ref 타입
 */
export interface VisualizationRef {
  play: () => void;
  pause: () => void;
  reset: () => void;
  getCurrentState: () => any;
}
