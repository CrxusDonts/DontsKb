import { fireEvent, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useWorkspaceShortcuts } from '../../../../src/features/shell/shared-shell';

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
