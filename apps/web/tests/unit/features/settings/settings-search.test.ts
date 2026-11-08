import { describe, expect, it } from 'vitest';
import { settingsSections } from '../../../../src/features/settings/settings-navigation';
import {
  agentSettingsHref,
  initialSettingsSection,
  parseSettingsSearch,
  settingsSectionSearch,
} from '../../../../src/features/settings/settings-search';

describe('settings navigation search', () => {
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
});
