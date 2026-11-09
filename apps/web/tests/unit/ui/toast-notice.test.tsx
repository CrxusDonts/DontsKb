import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { ToastNotice } from '../../../src/ui/toast-notice';

afterEach(cleanup);
it('stacks concurrent document and capture notices in one presentation viewport without losing either action', () => {
  const input = document.createElement('input');
  document.body.append(input);
  input.focus();
  const first = render(
    <ToastNotice action={<button type="button">撤销页面删除</button>}>页面已移入回收站</ToastNotice>,
  );
  render(
    <ToastNotice tone="error" action={<button type="button">重试卡片撤销</button>}>
      卡片恢复失败
    </ToastNotice>,
  );
  const firstNotice = screen.getByRole('status');
  const secondNotice = screen.getByRole('alert');
  expect(firstNotice.parentElement).toBe(secondNotice.parentElement);
  expect(firstNotice.parentElement).toHaveAttribute('id', 'dontskb-toast-viewport');
  expect(input).toHaveFocus();
  first.unmount();
  expect(screen.getByRole('button', { name: '重试卡片撤销' })).toBeVisible();
  input.remove();
});
