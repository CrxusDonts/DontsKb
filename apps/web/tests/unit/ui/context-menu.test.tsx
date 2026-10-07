import { ContextMenu, ContextMenuItem } from '@dontskb/ui/context-menu';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createRef } from 'react';
import { expect, it, vi } from 'vitest';

it('navigates enabled commands and returns focus to the persistent trigger on Escape', async () => {
  const close = vi.fn();
  const anchor = createRef<HTMLButtonElement>();
  render(
    <>
      <button type="button" ref={anchor}>
        页面操作
      </button>
      <ContextMenu open point={{ x: 20, y: 20 }} onOpenChange={close} returnFocusRef={anchor} aria-label="页面菜单">
        <ContextMenuItem>打开</ContextMenuItem>
        <ContextMenuItem disabled>不可用</ContextMenuItem>
        <ContextMenuItem>移动</ContextMenuItem>
      </ContextMenu>
    </>,
  );
  await waitFor(() => expect(screen.getByRole('menuitem', { name: '打开' })).toHaveFocus());
  fireEvent.keyDown(screen.getByRole('menuitem', { name: '打开' }), { key: 'ArrowDown' });
  expect(screen.getByRole('menuitem', { name: '移动' })).toHaveFocus();
  fireEvent.keyDown(screen.getByRole('menuitem', { name: '移动' }), { key: 'Escape', isComposing: true });
  expect(close).not.toHaveBeenCalled();
  fireEvent.keyDown(screen.getByRole('menuitem', { name: '移动' }), { key: 'Escape' });
  expect(close).toHaveBeenCalledWith(false);
  expect(anchor.current).toHaveFocus();
});
