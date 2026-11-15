import { render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ShortcutsSettings } from '../../../../src/features/settings/shortcuts-settings';
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it('shows current navigation and writing help including Agent', () => {
  vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)');
  render(<ShortcutsSettings />);
  for (const action of [
    '命令面板',
    '详情',
    '折叠侧栏',
    '快捷键',
    '查找替换',
    '选中文字出现格式工具条',
    '行首 / 插入',
  ]) {
    expect(screen.getByText(action)).toBeVisible();
  }
  expect(screen.getByText('Agent 面板')).toBeVisible();
  expect(screen.getByText('命令面板').parentElement).toHaveTextContent('⌘');
  expect(screen.getByText('折叠侧栏').parentElement!.querySelectorAll('kbd')[1]).toHaveTextContent(/^\\$/);
  expect(screen.getByText('选中文字出现格式工具条').parentElement!.querySelector('kbd')).toBeNull();
});
it('uses Ctrl on Windows for Agent', () => {
  vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Windows NT 10.0; Win64; x64)');
  render(<ShortcutsSettings />);
  const navigation = screen.getByRole('group', { name: '导航' });
  expect(within(navigation).getByText('Agent 面板').parentElement).toHaveTextContent('Ctrl');
  expect(navigation).not.toHaveTextContent('⌘');
});

it.each([
  ['macOS', 'Mozilla/5.0 (Windows NT 10.0)', '⌘'],
  ['Windows', 'Mozilla/5.0 (Macintosh)', 'Ctrl'],
])('prefers userAgentData platform %s over the fallback', (platform, userAgent, modifier) => {
  vi.stubGlobal('navigator', { userAgentData: { platform }, userAgent });
  render(<ShortcutsSettings />);
  expect(screen.getByText('命令面板').parentElement).toHaveTextContent(modifier);
});
