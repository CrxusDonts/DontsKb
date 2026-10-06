import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { KeyboardShortcutsDialog } from '../../../src/ui/keyboard-shortcuts';

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
afterEach(() => vi.restoreAllMocks());

it('groups real shortcuts and returns focus to the opener when closed', () => {
  const opener = document.createElement('button');
  document.body.append(opener);
  opener.focus();
  const close = vi.fn();
  const result = render(<KeyboardShortcutsDialog onClose={close} />);
  expect(screen.getByRole('dialog', { name: '快捷键' })).toBeVisible();
  for (const name of ['写作', '块操作', '导航']) {
    expect(screen.getByRole('heading', { name })).toBeVisible();
  }
  expect(screen.getByText('打开页面搜索')).toBeVisible();
  expect(screen.getByText('向上 / 向下移动块')).toBeVisible();
  expect(screen.queryByText('F6')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '关闭快捷键帮助' }));
  expect(close).toHaveBeenCalledOnce();
  result.unmount();
  expect(opener).toHaveFocus();
  opener.remove();
});

it('does not close the help while Escape is used by an IME', () => {
  const close = vi.fn();
  render(<KeyboardShortcutsDialog onClose={close} />);
  const dialog = screen.getByRole('dialog', { name: '快捷键' });
  expect(fireEvent.keyDown(dialog, { key: 'Escape', isComposing: true })).toBe(true);
  fireEvent(dialog, new Event('cancel', { cancelable: true }));
  expect(close).not.toHaveBeenCalled();
  fireEvent.keyDown(dialog, { key: 'Escape' });
  fireEvent(dialog, new Event('cancel', { cancelable: true }));
  expect(close).toHaveBeenCalledOnce();
});
