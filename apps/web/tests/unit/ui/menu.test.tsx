import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it } from 'vitest';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem } from '@dontskb/ui/kit/dropdown-menu';

it('skips disabled menu commands and leaves composing keys untouched', async () => {
  render(
    <DropdownMenu defaultOpen>
      <DropdownMenuContent aria-label="整理操作">
        <DropdownMenuItem>关联</DropdownMenuItem>
        <DropdownMenuItem disabled>暂不可用</DropdownMenuItem>
        <DropdownMenuItem>归档</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>,
  );
  const first = screen.getByRole('menuitem', { name: '关联' });
  first.focus();
  await act(async () => {
    fireEvent.keyDown(first, { key: 'ArrowDown', isComposing: true });
    // Radix schedules roving focus on the next task. Drain it before checking.
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  expect(first).toHaveFocus();
  fireEvent.keyDown(first, { key: 'ArrowDown' });
  await waitFor(() => expect(screen.getByRole('menuitem', { name: '归档' })).toHaveFocus());
  fireEvent.keyDown(screen.getByRole('menuitem', { name: '归档' }), { key: 'Enter', isComposing: true });
  expect(screen.getByRole('menu')).toBeVisible();
  fireEvent.keyDown(screen.getByRole('menuitem', { name: '归档' }), { key: 'Escape', isComposing: true });
  expect(screen.getByRole('menu')).toBeVisible();
});
