import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { PreferencesSnapshot } from '../../../../src/app/account-preferences';
import { AccountPreferencesContext } from '../../../../src/app/preference-context';
import { SettingsPreferences } from '../../../../src/features/settings/settings-preferences';

function show(snapshot: Partial<PreferencesSnapshot> = {}) {
  const account = {
    preferences: { theme: 'system', readingFont: 'sans', readingWidth: 'standard' } as const,
    ready: true,
    status: 'saved' as const,
    error: null,
    ...snapshot,
    update: vi.fn(),
    retry: vi.fn(),
  };
  render(
    <AccountPreferencesContext.Provider value={account}>
      <SettingsPreferences />
    </AccountPreferencesContext.Provider>,
  );
  return account;
}

it('saves theme, font and width immediately through the account store', () => {
  const account = show();
  fireEvent.click(screen.getByRole('radio', { name: '暗色' }));
  expect(account.update).toHaveBeenLastCalledWith({ theme: 'dark' });
  fireEvent.click(screen.getByRole('radio', { name: '衬线' }));
  expect(account.update).toHaveBeenLastCalledWith({ readingFont: 'serif' });
  fireEvent.click(within(screen.getByRole('radiogroup', { name: '正文宽度' })).getByRole('radio', { name: '宽' }));
  expect(account.update).toHaveBeenLastCalledWith({ readingWidth: 'wide' });
  expect(screen.queryByRole('radio', { name: '窄' })).not.toBeInTheDocument();
});

it('shows a failed save and retries without losing the choices', () => {
  const account = show({ status: 'error', error: '偏好尚未保存到账号，请重试。' });
  expect(screen.getByRole('alert')).toHaveTextContent('保存失败');
  fireEvent.click(screen.getByRole('button', { name: '重试' }));
  expect(account.retry).toHaveBeenCalledOnce();
  expect(screen.getByRole('radio', { name: '跟随系统' })).toHaveAttribute('aria-checked', 'true');
});

it.each(['loading', 'error'] as const)('disables all choices until account preferences are ready (%s)', status => {
  const account = show({ ready: false, status, error: status === 'error' ? '无法读取账号偏好，请重试。' : null });
  expect(screen.getByText('正在读取账号偏好…')).toBeVisible();
  for (const control of screen.getAllByRole('radio')) expect(control).toBeDisabled();
  expect(account.update).not.toHaveBeenCalled();
});

it.each([
  ['saving', '保存中…'],
  ['saved', '已保存'],
] as const)('shows the %s status', (status, message) => {
  show({ status });
  expect(screen.getByRole('status', { name: '账号偏好保存状态' })).toHaveTextContent(message);
});

it('supports arrow-key navigation across visual theme radios and reflects font/width in the live preview', () => {
  const account = show({
    preferences: { theme: 'light', readingFont: 'serif', readingWidth: 'wide' },
  });
  const lightRadio = screen.getByRole('radio', { name: '浅色' });
  lightRadio.focus();
  fireEvent.keyDown(lightRadio, { key: 'ArrowRight' });
  expect(account.update).toHaveBeenCalledWith({ theme: 'dark' });
  expect(screen.getByRole('radio', { name: '暗色' })).toHaveFocus();

  const preview = screen.getByLabelText('排版效果预览');
  expect(preview).toHaveTextContent('衬线 · 宽栏阅读');
});
