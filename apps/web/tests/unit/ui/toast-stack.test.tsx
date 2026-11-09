import { ToastStack } from '@dontskb/ui/kit/toast-stack';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

it('keeps every persistent error accessible and dismisses the addressed notification', () => {
  const dismiss = vi.fn();
  render(
    <ToastStack
      items={Array.from({ length: 6 }, (_, i) => ({ id: String(i), tone: 'error' as const, content: `错误 ${i}` }))}
      onDismiss={dismiss}
    />,
  );
  const list = screen.getByRole('list', { name: '通知' });
  expect(within(list).getAllByRole('alert')).toHaveLength(6);
  fireEvent.click(within(list).getAllByRole('button', { name: '关闭通知' })[4]!);
  expect(dismiss).toHaveBeenCalledWith('4');
});
