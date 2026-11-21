import { fireEvent, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useWorkspaceShortcuts } from '../../../../src/features/shell/shared-shell';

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

it('blocks Cmd+J when a modal dialog is open while allowing it for the right-panel sheet', () => {
  const dispatch = vi.fn();
  renderHook(() =>
    useWorkspaceShortcuts({
      agentPanelEnabled: true,
      dispatch,
      onSearch: vi.fn(),
      onShortcuts: vi.fn(),
      dialogSelector: '[role="dialog"], dialog[open]',
    }),
  );

  const modal = document.createElement('div');
  modal.setAttribute('role', 'dialog');
  document.body.appendChild(modal);
  fireEvent.keyDown(window, { key: 'j', metaKey: true });
  expect(dispatch).not.toHaveBeenCalled();

  modal.remove();
  const rightSheet = document.createElement('div');
  rightSheet.setAttribute('role', 'dialog');
  rightSheet.setAttribute('data-shell-right-panel-sheet', '');
  document.body.appendChild(rightSheet);
  fireEvent.keyDown(window, { key: 'j', metaKey: true });
  expect(dispatch).toHaveBeenCalledWith({ type: 'togglePanel', panel: 'agent' });
});
