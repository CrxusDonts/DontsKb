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
  for (const action of ['命令面板', '详情', '折叠侧栏', '快捷键', '查找替换', '选中文字出现格式工具条', '行首 / 插入'])
    expect(screen.getByText(action, { selector: 'dt' })).toBeVisible();
  expect(screen.getByText('向上 / 向下移动块')).toBeVisible();
  expect(screen.getByText('切换页面树、正文与打开的辅助面板').parentElement).toHaveTextContent('F6');
  fireEvent.click(screen.getByRole('button', { name: '关闭' }));
  expect(close).toHaveBeenCalledOnce();
  result.unmount();
  expect(opener).toHaveFocus();
  opener.remove();
});

it('does not close the help while Escape is used by an IME', () => {
  const close = vi.fn();
  render(<KeyboardShortcutsDialog onClose={close} />);
  const dialog = screen.getByRole('dialog', { name: '快捷键' });
  fireEvent.keyDown(dialog, { key: 'Escape', isComposing: true });

  expect(close).not.toHaveBeenCalled();
  fireEvent.keyDown(dialog, { key: 'Escape' });

  expect(close).toHaveBeenCalledOnce();
});
