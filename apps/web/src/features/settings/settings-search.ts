import { type SettingsSection, type SettingsSlug, settingsCategories } from './settings-categories';
export type AgentSettingsTab = 'memory' | 'skills' | 'connections' | 'permissions';
export type SettingsSearch = {
  section?: SettingsSlug;
  tab?: AgentSettingsTab;
  conversation?: string;
  returnTo?: string;
};
export function parseSettingsSearch(search: Record<string, unknown>): SettingsSearch {
  const tab = ['memory', 'skills', 'connections', 'permissions'].includes(String(search.tab))
    ? (search.tab as AgentSettingsTab)
    : undefined;
  const category = settingsCategories.find(category => category.slug === search.section);
  const returnTo =
    typeof search.returnTo === 'string' &&
    /^\/(?:agent|publishing|all-docs|captures(?:\/[\w-]+)?|documents\/[\w-]+)?$/.test(search.returnTo)
      ? search.returnTo
      : undefined;
  const conversation =
    typeof search.conversation === 'string' && /^[\w-]{1,64}$/.test(search.conversation)
      ? search.conversation
      : undefined;
  return {
    ...(category ? { section: category.slug } : {}),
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
  const category = settingsCategories.find(category => category.slug === section);
  return category?.label ?? '通用';
}
export function settingsSectionSearch(section: SettingsSection): SettingsSlug {
  return settingsCategories.find(category => category.label === section)!.slug;
}
