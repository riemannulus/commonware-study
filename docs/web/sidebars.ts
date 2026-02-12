import type {SidebarsConfig} from '@docusaurus/plugin-content-docs';

const sidebars: SidebarsConfig = {
  tutorialSidebar: [
    {
      type: 'doc',
      id: 'README',
      label: '시작하기',
    },
    {
      type: 'doc',
      id: 'LEARNING_PATH',
      label: '학습 경로',
    },
    {
      type: 'doc',
      id: 'glossary',
      label: '용어 사전',
    },
    {
      type: 'category',
      label: '00. 소개',
      items: [
        'introduction/what-is-commonware',
        'introduction/anti-framework-philosophy',
        'introduction/architecture-overview',
        {
          type: 'category',
          label: '프레임워크 비교',
          items: [
            'introduction/comparisons/README',
            'introduction/comparisons/vs-cometbft',
            'introduction/comparisons/vs-reth',
            'introduction/comparisons/vs-geth',
            'introduction/comparisons/vs-substrate',
            'introduction/comparisons/vs-cosmos-sdk',
            'introduction/comparisons/when-to-choose',
          ],
        },
      ],
    },
    {
      type: 'category',
      label: '01. 기초 (Foundations)',
      items: [
        {
          type: 'category',
          label: 'Runtime',
          items: [
            'foundations/runtime/README',
            'foundations/runtime/code-analysis',
            'foundations/runtime/theory',
            'foundations/runtime/practical-guide',
          ],
        },
        {
          type: 'category',
          label: 'Codec',
          items: [
            'foundations/codec/README',
            'foundations/codec/code-analysis',
            'foundations/codec/theory',
            'foundations/codec/practical-guide',
          ],
        },
        {
          type: 'category',
          label: 'Parallel',
          items: [
            'foundations/parallel/README',
            'foundations/parallel/code-analysis',
            'foundations/parallel/theory',
            'foundations/parallel/practical-guide',
          ],
        },
      ],
    },
    {
      type: 'category',
      label: '02. 암호화 (Cryptography)',
      items: [
        {
          type: 'category',
          label: 'Cryptography',
          items: [
            'cryptography/cryptography/README',
            'cryptography/cryptography/code-analysis',
            'cryptography/cryptography/theory',
            'cryptography/cryptography/practical-guide',
          ],
        },
        {
          type: 'category',
          label: 'Math',
          items: [
            'cryptography/math/README',
            'cryptography/math/code-analysis',
            'cryptography/math/theory',
            'cryptography/math/practical-guide',
          ],
        },
      ],
    },
    {
      type: 'category',
      label: '03. 네트워킹 (Networking)',
      items: [
        {
          type: 'category',
          label: 'P2P',
          items: [
            'networking/p2p/README',
            'networking/p2p/code-analysis',
            'networking/p2p/theory',
            'networking/p2p/practical-guide',
          ],
        },
        {
          type: 'category',
          label: 'Stream',
          items: [
            'networking/stream/README',
            'networking/stream/code-analysis',
            'networking/stream/theory',
            'networking/stream/practical-guide',
          ],
        },
        {
          type: 'category',
          label: 'Broadcast',
          items: [
            'networking/broadcast/README',
            'networking/broadcast/code-analysis',
            'networking/broadcast/theory',
            'networking/broadcast/practical-guide',
          ],
        },
      ],
    },
    {
      type: 'category',
      label: '04. 스토리지 (Storage)',
      items: [
        {
          type: 'category',
          label: 'Storage',
          items: [
            'storage/storage/README',
            'storage/storage/code-analysis',
            'storage/storage/theory',
            'storage/storage/practical-guide',
          ],
        },
      ],
    },
    {
      type: 'category',
      label: '05. 합의 (Consensus)',
      items: [
        {
          type: 'category',
          label: 'Consensus (Simplex)',
          items: [
            'consensus/consensus/README',
            'consensus/consensus/code-analysis',
            'consensus/consensus/theory',
            'consensus/consensus/practical-guide',
          ],
        },
        {
          type: 'category',
          label: 'Collector',
          items: [
            'consensus/collector/README',
            'consensus/collector/code-analysis',
            'consensus/collector/theory',
            'consensus/collector/practical-guide',
          ],
        },
        {
          type: 'category',
          label: 'Resolver',
          items: [
            'consensus/resolver/README',
            'consensus/resolver/code-analysis',
            'consensus/resolver/theory',
            'consensus/resolver/practical-guide',
          ],
        },
      ],
    },
    {
      type: 'category',
      label: '06. 데이터 가용성 (Data Availability)',
      items: [
        {
          type: 'category',
          label: 'Coding',
          items: [
            'data-availability/coding/README',
            'data-availability/coding/code-analysis',
            'data-availability/coding/theory',
            'data-availability/coding/practical-guide',
          ],
        },
        {
          type: 'category',
          label: 'Conformance',
          items: [
            'data-availability/conformance/README',
            'data-availability/conformance/code-analysis',
            'data-availability/conformance/theory',
            'data-availability/conformance/practical-guide',
          ],
        },
      ],
    },
    {
      type: 'category',
      label: '07. 통합 (Integration)',
      items: [
        {
          type: 'category',
          label: 'Alto 예제',
          items: [
            'integration/alto-walkthrough/README',
            'integration/alto-walkthrough/architecture',
            'integration/alto-walkthrough/code-walkthrough',
          ],
        },
        {
          type: 'category',
          label: '나만의 체인 만들기',
          items: [
            'integration/building-your-chain/README',
            'integration/building-your-chain/step-by-step',
            'integration/building-your-chain/best-practices',
          ],
        },
      ],
    },
  ],
};

export default sidebars;
