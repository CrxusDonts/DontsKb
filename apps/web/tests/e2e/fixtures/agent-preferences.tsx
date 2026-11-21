import { createRoot } from 'react-dom/client';
import type { PersonalAgentApi } from '../../../src/features/personal-agent/personal-agent-api';
import { MemorySettingsPanel } from '../../../src/features/personal-agent/settings/memory-settings';
import type {
  AgentSkillDetail,
  AgentSkillSummary,
  AgentSkillsApi,
} from '../../../src/features/personal-agent/skills/agent-skills-api';
import { AgentSkillsSettings } from '../../../src/features/personal-agent/skills/agent-skills-settings';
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

let syntheticSkills: AgentSkillSummary[] = [
  {
    id: 'builtin:knowledge-synthesis',
    name: 'knowledge-synthesis',
    description: '跨文档综述与严格引文提炼',
    builtin: true,
    enabled: true,
    sourceKind: 'builtin',
    sourceRef: null,
    fileCount: 0,
    files: [],
    revision: 1,
    createdAt: null,
    updatedAt: null,
  },
  {
    id: 'synthetic-skill',
    name: 'plot-chart',
    description: '根据数据绘制中文图表',
    builtin: false,
    enabled: true,
    sourceKind: 'manual',
    sourceRef: null,
    fileCount: 1,
    files: [{ path: 'references/style.md', size: 42, sha256: 'a'.repeat(64) }],
    revision: 1,
    createdAt: '2026-11-15T00:00:00Z',
    updatedAt: '2026-11-15T00:00:00Z',
  },
];

const skillsApi = {
  list: async () => {
    if (mode === 'loading') return new Promise(() => {});
    if (mode === 'empty') return [];
    return syntheticSkills;
  },
  get: async (id: string): Promise<AgentSkillDetail> => {
    const found = syntheticSkills.find(item => item.id === id) ?? syntheticSkills[0]!;
    return {
      ...found,
      skillMd: `---\nname: ${found.name}\ndescription: ${found.description}\n---\n\n# 技能说明\n\n按步骤完成任务。\n`,
      files: found.files.map(file => ({ ...file, content: '# 样式参考\n使用鼠尾草配色。' })),
    };
  },
  create: async ({ skillMd }: { skillMd: string }): Promise<AgentSkillDetail> => {
    const created: AgentSkillDetail = {
      id: 'created-skill',
      name: 'custom-skill',
      description: '新建技能',
      builtin: false,
      enabled: true,
      sourceKind: 'manual',
      sourceRef: null,
      fileCount: 0,
      skillMd,
      files: [],
      revision: 1,
      createdAt: '2026-11-16T00:00:00Z',
      updatedAt: '2026-11-16T00:00:00Z',
    };
    syntheticSkills = [...syntheticSkills, created];
    return created;
  },
  update: async (id: string, { skillMd }: { skillMd: string }): Promise<AgentSkillDetail> => {
    const found = syntheticSkills.find(item => item.id === id) ?? syntheticSkills[0]!;
    return { ...found, skillMd, files: [], revision: found.revision + 1 };
  },
  setEnabled: async (id: string, enabled: boolean): Promise<AgentSkillSummary> => {
    syntheticSkills = syntheticSkills.map(item => (item.id === id ? { ...item, enabled } : item));
    return syntheticSkills.find(item => item.id === id)!;
  },
  remove: async (id: string) => {
    syntheticSkills = syntheticSkills.filter(item => item.id !== id);
  },
  importFile: async () => syntheticSkills[0] as unknown as AgentSkillDetail,
  inspectUrl: async (url: string) => ({
    sourceType: 'github_repo' as const,
    canonicalUrl: url,
    skills: [],
  }),
  importUrl: async () => syntheticSkills[0] as unknown as AgentSkillDetail,
} as unknown as AgentSkillsApi;

createRoot(document.getElementById('root')!).render(
  <main className="min-h-dvh bg-kb-surface p-8 text-kb-fg">
    <div className="mx-auto max-w-[640px]">
      <h1>Agent 设置（合成数据）</h1>
      <MemorySettingsPanel api={memoryApi} scope="fixture" conversation={null} close={() => {}} presentation="page" />
      <AgentSkillsSettings api={skillsApi} scope="fixture" />
    </div>
  </main>,
);
