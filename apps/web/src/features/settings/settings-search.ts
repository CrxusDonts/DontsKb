import type { SettingsSection } from './settings-navigation';
export type AgentSettingsTab = 'memory' | 'connections' | 'permissions';
export type SettingsSearch = {
  section?: 'general' | 'agent' | 'data' | 'devices' | 'blog';
  tab?: AgentSettingsTab;
  conversation?: string;
  returnTo?: string;
};
export function parseSettingsSearch(search: Record<string, unknown>): SettingsSearch {
  const tab = ['memory', 'connections', 'permissions'].includes(String(search.tab))
    ? (search.tab as AgentSettingsTab)
    : undefined;
  const returnTo =
    typeof search.returnTo === 'string' &&
    /^\/(?:agent|captures(?:\/[\w-]+)?|documents\/[\w-]+)?$/.test(search.returnTo)
      ? search.returnTo
      : undefined;
  const conversation =
    typeof search.conversation === 'string' && /^[\w-]{1,64}$/.test(search.conversation)
      ? search.conversation
      : undefined;
  return {
    ...(['general', 'agent', 'data', 'devices', 'blog'].includes(String(search.section))
      ? { section: search.section as NonNullable<SettingsSearch['section']> }
      : {}),
    ...(tab ? { tab } : {}),
    ...(returnTo ? { returnTo } : {}),
    ...(conversation ? { conversation } : {}),
  };
}
export function agentSettingsHref(conversation: string | null, returnTo: string) {
  const search = parseSettingsSearch({ section: 'agent', tab: 'memory', conversation, returnTo });
  return '/settings?' + new URLSearchParams(search).toString();
}
export function initialSettingsSection(section: SettingsSearch['section']): SettingsSection {
  return section ? settingsSectionNames[section] : '通用';
}

const settingsSectionNames = {
  general: '通用',
  agent: 'Agent',
  data: '数据管理',
  devices: '连接与授权',
  blog: '博客',
} as const;
export function settingsSectionSearch(section: SettingsSection): NonNullable<SettingsSearch['section']> {
  return (Object.keys(settingsSectionNames) as NonNullable<SettingsSearch['section']>[]).find(
    key => settingsSectionNames[key] === section,
  )!;
}
