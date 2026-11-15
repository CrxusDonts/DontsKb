import { createRoot } from 'react-dom/client';
import type { CodeArtifactApi } from '../../../src/features/personal-agent/code/code-artifact-api';
import { CodeSkillsSettings } from '../../../src/features/personal-agent/code/code-skills-settings';
import type { PersonalAgentApi } from '../../../src/features/personal-agent/personal-agent-api';
import { MemorySettingsPanel } from '../../../src/features/personal-agent/settings/memory-settings';
import '../../../src/styles/tailwind.css';
import '../../../src/styles/tokens.css';
import '../../../src/styles/base.css';

const mode = new URLSearchParams(location.search).get('mode');
let failed = false;
const memories = [
  { id: 'synthetic-memory', content: '偏好简体中文，回答简洁清楚。', revision: 1, updatedAt: '2026-11-15T00:00:00Z' },
];
const memoryApi = {
  memories: async () => {
    if (mode === 'loading') return new Promise(() => {});
    if (mode === 'error' && !failed) {
      failed = true;
      throw Error('synthetic');
    }
    return mode === 'empty' ? [] : memories;
  },
  memorySettings: async () => ({ enabled: true, revision: 1 }),
  setMemorySettings: async () => ({}),
  saveMemory: async () => ({}),
  clearMemories: async (operation: string) => {
    if (mode === 'clear-unknown') {
      sessionStorage.setItem('clear-operation', operation);
      throw Error('synthetic response loss');
    }
    return {};
  },
  revokeMemory: async () => ({}),
} as unknown as PersonalAgentApi;
const codeApi = {
  skills: async () =>
    mode === 'loading'
      ? new Promise(() => {})
      : mode === 'empty' || (mode === 'revoke-disappear' && sessionStorage.getItem('revoked-operation'))
        ? []
        : [
            {
              id: 'synthetic-skill',
              name: 'plot-chart',
              description: '根据数据绘制图表',
              artifact: { artifactId: 'synthetic-artifact', version: 1 },
              entrypoint: 'main.py',
              status: 'active',
              revision: 1,
            },
          ],
  list: async () => ({ items: [], nextCursor: null }),
  get: async () => ({
    artifactId: 'synthetic-artifact',
    version: 1,
    title: '合成绘图作品',
    entrypoint: 'main.py',
    files: [],
  }),
  revokeSkill: async (_skill: unknown, operation: string) => {
    if (mode === 'revoke-disappear') {
      const previous = sessionStorage.getItem('revoked-operation');
      if (previous) {
        sessionStorage.setItem('retried-operation', operation);
        return {};
      }
      sessionStorage.setItem('revoked-operation', operation);
    }
    throw Error('synthetic response loss');
  },
} as unknown as CodeArtifactApi;
createRoot(document.getElementById('root')!).render(
  <main className="min-h-dvh bg-kb-surface p-8 text-kb-fg">
    <div className="mx-auto max-w-[640px]">
      <h1>Agent 设置（合成数据）</h1>
      <MemorySettingsPanel api={memoryApi} scope="fixture" conversation={null} close={() => {}} presentation="page" />
      <CodeSkillsSettings api={codeApi} scope="fixture" />
    </div>
  </main>,
);
