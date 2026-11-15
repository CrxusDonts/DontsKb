import { expect, it } from 'vitest';
import { settingsCategories } from '../../../../src/features/settings/settings-categories';
import { initialSettingsSection, parseSettingsSearch } from '../../../../src/features/settings/settings-search';

it('offers the eight categories in order', () => {
  expect(settingsCategories.map(category => category.label)).toEqual([
    '通用',
    'Agent',
    '模型服务',
    '数据管理',
    '连接与授权',
    '设备与会话',
    '回收站',
    '快捷键',
  ]);
});

it('keeps Agent deep links available', () => {
  for (const section of ['agent', 'models', 'connections'] as const) {
    expect(parseSettingsSearch({ section }).section).toBe(section);
    expect(initialSettingsSection(section)).not.toBe('通用');
  }
});
