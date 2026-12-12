import { fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ShellAgentPanel, useWorkspaceShortcuts } from '../../../../src/features/shell/shared-shell';

afterEach(() => {
  document.body.innerHTML = '';
});

it('preserves a standalone shell drawer when its Agent shortcut toggles the panel', () => {
  const dispatch = vi.fn();
  renderHook(() =>
    useWorkspaceShortcuts({
      agentPanelEnabled: true,
      closeDrawerOnPanelToggle: false,
      dispatch,
      onSearch: vi.fn(),
      onShortcuts: vi.fn(),
      dialogSelector: '[aria-modal="true"]',
    }),
  );
  fireEvent.keyDown(window, { key: 'j', metaKey: true });
  expect(dispatch.mock.calls).toEqual([[{ type: 'togglePanel', panel: 'agent' }]]);
});

it('blocks shell shortcuts in modal dialogs and keeps the right panel toggle available', () => {
  const dispatch = vi.fn();
  const onSearch = vi.fn();
  renderHook(() =>
    useWorkspaceShortcuts({
      agentPanelEnabled: true,
      dispatch,
      onSearch,
      onShortcuts: vi.fn(),
      dialogSelector: '[role="dialog"], dialog[open]',
    }),
  );

  const modal = document.createElement('div');
  modal.setAttribute('role', 'dialog');
  document.body.appendChild(modal);
  fireEvent.keyDown(window, { key: 'j', metaKey: true });
  fireEvent.keyDown(window, { key: 'k', metaKey: true });
  fireEvent.keyDown(window, { key: '\\', ctrlKey: true });
  expect(dispatch).not.toHaveBeenCalled();
  expect(onSearch).not.toHaveBeenCalled();

  modal.remove();
  const handled = new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, cancelable: true });
  handled.preventDefault();
  window.dispatchEvent(handled);
  expect(onSearch).not.toHaveBeenCalled();
  const rightSheet = document.createElement('div');
  rightSheet.setAttribute('role', 'dialog');
  rightSheet.setAttribute('data-shell-right-panel-sheet', '');
  document.body.appendChild(rightSheet);
  fireEvent.keyDown(window, { key: 'j', metaKey: true });
  expect(dispatch).toHaveBeenCalledWith({ type: 'togglePanel', panel: 'agent' });
});

it('keeps header controls available before the lazy Agent panel loads', () => {
  const close = vi.fn();
  const switchPanel = vi.fn();
  render(
    <ShellAgentPanel
      visible
      onClose={close}
      headerAccessory={
        <button type="button" onClick={switchPanel}>
          切换到页面详情
        </button>
      }
    />,
  );
  expect(screen.getByRole('status', { name: '正在载入 Agent 面板' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '切换到页面详情' }));
  fireEvent.click(screen.getByRole('button', { name: '关闭 Agent' }));
  expect(switchPanel).toHaveBeenCalledOnce();
  expect(close).toHaveBeenCalledOnce();
});
