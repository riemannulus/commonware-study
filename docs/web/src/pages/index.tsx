import React from 'react';
import clsx from 'clsx';
import Link from '@docusaurus/Link';
import useDocusaurusContext from '@docusaurus/useDocusaurusContext';
import Layout from '@theme/Layout';
import styles from './index.module.css';

type FeatureItem = {
  title: string;
  description: JSX.Element;
  icon: string;
};

const FeatureList: FeatureItem[] = [
  {
    title: '초고속 합의',
    icon: '⚡',
    description: (
      <>
        Simplex BFT는 <strong>~200ms</strong> 블록 타임을 달성합니다.
        기존 Tendermint(1-7초) 대비 6배 이상 빠른 최종성을 제공합니다.
      </>
    ),
  },
  {
    title: 'Anti-Framework 철학',
    icon: '🧩',
    description: (
      <>
        15개의 독립적인 primitive를 조합하여 나만의 체인을 구축하세요.
        불필요한 추상화 없이 필요한 것만 선택합니다.
      </>
    ),
  },
  {
    title: '프로덕션 준비',
    icon: '🔒',
    description: (
      <>
        Ed25519, BLS12-381 threshold 서명, SIMD 가속 erasure coding.
        보안과 성능 모두를 잡은 구현체입니다.
      </>
    ),
  },
];

function Feature({title, description, icon}: FeatureItem) {
  return (
    <div className={clsx('col col--4')}>
      <div className="text--center padding-horiz--md">
        <div style={{fontSize: '3rem', marginBottom: '1rem'}}>{icon}</div>
        <h3>{title}</h3>
        <p>{description}</p>
      </div>
    </div>
  );
}

function HomepageHeader() {
  const {siteConfig} = useDocusaurusContext();
  return (
    <header className={clsx('hero hero--primary', styles.heroBanner)}>
      <div className="container">
        <h1 className="hero__title">{siteConfig.title}</h1>
        <p className="hero__subtitle">{siteConfig.tagline}</p>
        <div className={styles.buttons}>
          <Link
            className="button button--secondary button--lg"
            to="/docs/">
            시작하기 📚
          </Link>
          <Link
            className="button button--secondary button--lg"
            style={{marginLeft: '1rem'}}
            to="/docs/LEARNING_PATH">
            학습 경로 🗺️
          </Link>
        </div>
      </div>
    </header>
  );
}

function PrimitiveOverview() {
  const layers = [
    {
      name: '기초 (Foundation)',
      color: '#3b82f6',
      primitives: ['runtime', 'codec', 'parallel'],
    },
    {
      name: '암호화 (Cryptography)',
      color: '#8b5cf6',
      primitives: ['cryptography', 'math'],
    },
    {
      name: '네트워킹 (Networking)',
      color: '#06b6d4',
      primitives: ['stream', 'p2p', 'broadcast'],
    },
    {
      name: '스토리지 (Storage)',
      color: '#10b981',
      primitives: ['storage'],
    },
    {
      name: '합의 (Consensus)',
      color: '#f59e0b',
      primitives: ['consensus', 'collector', 'resolver'],
    },
    {
      name: '데이터 가용성 (Data Availability)',
      color: '#ef4444',
      primitives: ['coding', 'conformance'],
    },
  ];

  return (
    <section style={{padding: '4rem 0', background: 'var(--ifm-background-surface-color)'}}>
      <div className="container">
        <h2 className="text--center" style={{marginBottom: '2rem'}}>
          15개 Primitive 아키텍처
        </h2>
        <div style={{display: 'flex', flexDirection: 'column', gap: '1rem'}}>
          {layers.map((layer) => (
            <div
              key={layer.name}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '1rem',
                padding: '1rem',
                borderLeft: `4px solid ${layer.color}`,
                background: 'var(--ifm-card-background-color)',
                borderRadius: '0 8px 8px 0',
              }}
            >
              <div style={{minWidth: '200px', fontWeight: 600}}>{layer.name}</div>
              <div style={{display: 'flex', gap: '0.5rem', flexWrap: 'wrap'}}>
                {layer.primitives.map((p) => (
                  <Link
                    key={p}
                    to={`/docs/${layer.name.includes('기초') ? 'foundations' :
                          layer.name.includes('암호화') ? 'cryptography' :
                          layer.name.includes('네트워킹') ? 'networking' :
                          layer.name.includes('스토리지') ? 'storage' :
                          layer.name.includes('합의') ? 'consensus' :
                          'data-availability'}/${p}/`}
                    style={{
                      padding: '4px 12px',
                      background: layer.color,
                      color: 'white',
                      borderRadius: '4px',
                      textDecoration: 'none',
                      fontSize: '0.9rem',
                    }}
                  >
                    {p}
                  </Link>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function ComparisonTable() {
  return (
    <section style={{padding: '4rem 0'}}>
      <div className="container">
        <h2 className="text--center" style={{marginBottom: '2rem'}}>
          프레임워크 비교
        </h2>
        <div style={{overflowX: 'auto'}}>
          <table style={{width: '100%', borderCollapse: 'collapse'}}>
            <thead>
              <tr>
                <th>Framework</th>
                <th>블록 타임</th>
                <th>최종성</th>
                <th>모듈화</th>
                <th>주요 특징</th>
              </tr>
            </thead>
            <tbody>
              <tr className="comparison-winner">
                <td><strong>Commonware</strong></td>
                <td><strong>~200ms</strong></td>
                <td><strong>~300ms</strong></td>
                <td>⭐⭐⭐⭐⭐</td>
                <td>Simplex BFT, 15개 독립 primitive</td>
              </tr>
              <tr>
                <td>CometBFT</td>
                <td>1-7s</td>
                <td>동일</td>
                <td>⭐⭐⭐⭐</td>
                <td>Tendermint 후속, 검증됨</td>
              </tr>
              <tr>
                <td>Substrate</td>
                <td>~6s</td>
                <td>12-18s</td>
                <td>⭐⭐⭐⭐</td>
                <td>FRAME/pallet, Polkadot 생태계</td>
              </tr>
              <tr>
                <td>Cosmos SDK</td>
                <td>1-7s</td>
                <td>동일</td>
                <td>⭐⭐⭐⭐</td>
                <td>IBC, 모듈 기반</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div className="text--center" style={{marginTop: '1rem'}}>
          <Link to="/docs/introduction/comparisons/">
            자세한 비교 보기 →
          </Link>
        </div>
      </div>
    </section>
  );
}

export default function Home(): JSX.Element {
  const {siteConfig} = useDocusaurusContext();
  return (
    <Layout
      title="홈"
      description="블록체인 코어 엔지니어를 위한 Commonware 완벽 가이드">
      <HomepageHeader />
      <main>
        <section className={styles.features}>
          <div className="container">
            <div className="row">
              {FeatureList.map((props, idx) => (
                <Feature key={idx} {...props} />
              ))}
            </div>
          </div>
        </section>
        <PrimitiveOverview />
        <ComparisonTable />
      </main>
    </Layout>
  );
}
