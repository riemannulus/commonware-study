import {themes as prismThemes} from 'prism-react-renderer';
import type {Config} from '@docusaurus/types';
import type * as Preset from '@docusaurus/preset-classic';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';

const config: Config = {
  title: 'Commonware 학습 가이드',
  tagline: '블록체인 코어 엔지니어를 위한 Commonware 완벽 가이드',
  favicon: 'img/favicon.ico',

  url: 'https://commonware-docs.example.com',
  baseUrl: '/',

  organizationName: 'commonware',
  projectName: 'commonware-docs',

  onBrokenLinks: 'warn',

  i18n: {
    defaultLocale: 'ko',
    locales: ['ko', 'en'],
  },

  markdown: {
    mermaid: true,
  },

  themes: ['@docusaurus/theme-mermaid'],

  presets: [
    [
      'classic',
      {
        docs: {
          sidebarPath: './sidebars.ts',
          remarkPlugins: [remarkMath],
          rehypePlugins: [rehypeKatex],
          path: '../',
          exclude: ['web/**'],
        },
        blog: false,
        theme: {
          customCss: './src/css/custom.css',
        },
      } satisfies Preset.Options,
    ],
  ],

  stylesheets: [
    {
      href: 'https://cdn.jsdelivr.net/npm/katex@0.16.9/dist/katex.min.css',
      type: 'text/css',
      integrity: 'sha384-n8MVd4RsNIU0tAv4ct0nTaAbDJwPJzDEaqSD1odI+WdtXRGWt2kTvGFasHpSy3SV',
      crossorigin: 'anonymous',
    },
  ],

  themeConfig: {
    image: 'img/commonware-social-card.jpg',
    navbar: {
      title: 'Commonware',
      logo: {
        alt: 'Commonware Logo',
        src: 'img/logo.svg',
      },
      items: [
        {
          type: 'docSidebar',
          sidebarId: 'tutorialSidebar',
          position: 'left',
          label: '학습 가이드',
        },
        {
          href: 'https://github.com/commonwarexyz/monorepo',
          label: 'GitHub',
          position: 'right',
        },
      ],
    },
    footer: {
      style: 'dark',
      links: [
        {
          title: '문서',
          items: [
            {
              label: '시작하기',
              to: '/docs/',
            },
            {
              label: '학습 경로',
              to: '/docs/LEARNING_PATH',
            },
          ],
        },
        {
          title: '참고 자료',
          items: [
            {
              label: 'Commonware GitHub',
              href: 'https://github.com/commonwarexyz/monorepo',
            },
            {
              label: 'docs.rs',
              href: 'https://docs.rs/commonware-consensus',
            },
          ],
        },
      ],
      copyright: `Copyright © ${new Date().getFullYear()} Commonware Learning Guide. Built with Docusaurus.`,
    },
    prism: {
      theme: prismThemes.github,
      darkTheme: prismThemes.dracula,
      additionalLanguages: ['rust', 'toml'],
    },
    mermaid: {
      theme: {light: 'neutral', dark: 'dark'},
    },
  } satisfies Preset.ThemeConfig,
};

export default config;
