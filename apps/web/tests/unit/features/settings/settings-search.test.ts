import { describe, expect, it } from 'vitest';
import { settingsSections } from '../../../../src/features/settings/settings-navigation';
import {
  agentSettingsHref,
  initialSettingsSection,
  parseSettingsSearch,
  settingsSectionSearch,
} from '../../../../src/features/settings/settings-search';

describe('settings navigation search', () => {
  it('exposes the trash destination inside settings categories', () => {
    expect(initialSettingsSection(parseSettingsSearch({ section: 'trash' }).section)).toBe('回收站');
    expect(settingsSections).toContain('回收站');
  });
  it('allows returning to all-docs safely', () => {
    expect(parseSettingsSearch({ returnTo: '/all-docs' }).returnTo).toBe('/all-docs');
  });
  it('opens the model service category directly', () => {
    expect(initialSettingsSection(parseSettingsSearch({ section: 'models' }).section)).toBe('模型服务');
  });
  it.each(settingsSections)('round trips category %s without resetting it to general', section => {
    expect(initialSettingsSection(parseSettingsSearch({ section: settingsSectionSearch(section) }).section)).toBe(
      section,
    );
  });
  it.each([
    'https://example.com',
    '//example.com',
    '/login',
    '/agent?token=secret',
    '/documents/../settings',
    '/settings',
  ])('rejects unsafe return destination %s', returnTo => {
    expect(parseSettingsSearch({ returnTo }).returnTo).toBeUndefined();
  });
  it('only carries validated local context and supported tabs', () => {
    expect(parseSettingsSearch({ section: 'invalid', tab: 'invalid', conversation: '../owner' })).toEqual({});
    expect(agentSettingsHref('conversation-1', '/captures/card-1')).toBe(
      '/settings?section=agent&tab=memory&returnTo=%2Fcaptures%2Fcard-1&conversation=conversation-1',
    );
  });
  it.each([
    ['connections', 'agent', 'Agent'],
    ['permissions', 'agent', 'Agent'],
    ['memory', 'agent', 'Agent'],
    ['skills', 'agent', 'Agent'],
  ] as const)('keeps the requested category for Agent tab %s', (tab, section, label) => {
    const search = parseSettingsSearch({ section: 'agent', tab });
    expect(search.section).toBe(section);
    expect(search.tab).toBe(tab);
    expect(initialSettingsSection(search.section)).toBe(label);
  });
  it('keeps the existing devices deep link pointing at the device list', () => {
    expect(initialSettingsSection(parseSettingsSearch({ section: 'devices' }).section)).toBe('设备与会话');
  });
});
