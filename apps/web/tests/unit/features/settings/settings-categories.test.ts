import { beforeEach, expect, it, vi } from 'vitest';
import { settingsCategories } from '../../../../src/features/settings/settings-categories';
import { initialSettingsSection, parseSettingsSearch } from '../../../../src/features/settings/settings-search';

const capability = vi.hoisted(() => ({ enabled: true }));
vi.mock('../../../../src/app/capabilities', () => ({ personalAgentEnabled: () => capability.enabled }));
beforeEach(() => {
  capability.enabled = true;
});

it('offers the eight categories in order when Agent is enabled', () => {
  expect(settingsCategories.filter(category => category.visible()).map(category => category.label)).toEqual([
    '通用',
    'Agent',
    '数据管理',
    '连接与授权',
    '博客',
    '设备与会话',
    '回收站',
    '快捷键',
  ]);
});

it('hides both Agent categories and resolves their deep links to general when disabled', () => {
  capability.enabled = false;
  expect(settingsCategories.filter(category => category.visible()).map(category => category.slug)).toEqual([
    'general',
    'data',
    'blog',
    'devices',
    'trash',
    'shortcuts',
  ]);
  for (const section of ['agent', 'connections']) {
    expect(parseSettingsSearch({ section }).section).toBe('general');
    expect(initialSettingsSection(section as 'agent' | 'connections')).toBe('通用');
  }
});
