import { ContextMenu, ContextMenuContent, ContextMenuTrigger, ContextMenuItem } from '@dontskb/ui/kit/context-menu';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createRef } from 'react';
import { expect, it, vi } from 'vitest';

it('navigates enabled commands and returns focus to the persistent trigger on Escape', async () => {
  const close = vi.fn();
  const anchor = createRef<HTMLButtonElement>();
  render(
    <ContextMenu onOpenChange={close}>
      <ContextMenuTrigger asChild>
        <button type="button" ref={anchor}>
          页面操作
        </button>
      </ContextMenuTrigger>
      <ContextMenuContent
        aria-label="页面菜单"
        onCloseAutoFocus={event => {
          event.preventDefault();
          anchor.current?.focus();
        }}
      >
        <ContextMenuItem>打开</ContextMenuItem>
        <ContextMenuItem disabled>不可用</ContextMenuItem>
        <ContextMenuItem>移动</ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>,
  );
  fireEvent.contextMenu(screen.getByRole('button', { name: '页面操作' }), { clientX: 20, clientY: 20 });
  close.mockClear();
  await waitFor(() => expect(screen.getByRole('menuitem', { name: '打开' })).toHaveFocus());
  fireEvent.keyDown(screen.getByRole('menuitem', { name: '打开' }), { key: 'ArrowDown' });
  await waitFor(() => expect(screen.getByRole('menuitem', { name: '移动' })).toHaveFocus());
  fireEvent.keyDown(screen.getByRole('menuitem', { name: '移动' }), { key: 'Enter', isComposing: true });
  expect(close).not.toHaveBeenCalled();
  fireEvent.keyDown(screen.getByRole('menuitem', { name: '移动' }), { key: 'Escape', isComposing: true });
  expect(close).not.toHaveBeenCalled();
  fireEvent.keyDown(screen.getByRole('menuitem', { name: '移动' }), { key: 'Escape' });
  expect(close).toHaveBeenCalledWith(false);
  await waitFor(() => expect(anchor.current).toHaveFocus());
});
