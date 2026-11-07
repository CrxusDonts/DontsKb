vi.mock('../../../../src/app/capabilities', () => ({
  backendCapabilities: { agent: true },
  legacyAgentEnabled: true,
  personalAgentEnabled: () => false,
}));

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { WorkspaceShell } from '../../../../src/features/workspace/workspace-shell';
import { matchMediaStub } from '../../../support/match-media';

vi.mock('../../../../src/features/workspace/workspace-content-regions', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../../src/features/workspace/workspace-content-regions')>()),
  WorkspaceAgentPanel: ({ open, onClose }: { open: boolean; onClose: () => void }) =>
    open ? (
      <aside>
        <button onClick={onClose}>关闭测试助手</button>
      </aside>
    ) : null,
}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});
it('temporarily yields navigation space to the assistant without changing the saved sidebar preference', () => {
  localStorage.clear();
  vi.stubGlobal(
    'matchMedia',
    matchMediaStub(query => ['(min-width: 720px) and (max-width: 1439px)', '(max-width: 1179px)'].includes(query)),
  );
  render(<WorkspaceShell editor={<button>正文操作</button>} />);
  const tree = screen.getByRole('navigation', { name: '页面列表' });
  const preference = localStorage.getItem('dontskb:page-tree-collapsed');
  fireEvent.click(screen.getByRole('button', { name: '助手' }));
  expect(screen.queryByRole('navigation', { name: '页面列表' })).toBeNull();
  expect(screen.getByRole('button', { name: '正文操作' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: '关闭测试助手' }));
  expect(screen.getByRole('navigation', { name: '页面列表' })).toBe(tree);
  expect(localStorage.getItem('dontskb:page-tree-collapsed')).toBe(preference);
});

it('keeps navigation visible beside the 370px assistant at the reference desktop width', () => {
  vi.stubGlobal(
    'matchMedia',
    matchMediaStub(query => query === '(min-width: 720px) and (max-width: 1439px)'),
  );
  render(<WorkspaceShell editor={<button>正文操作</button>} />);
  fireEvent.click(screen.getByRole('button', { name: '助手' }));
  expect(screen.getByRole('navigation', { name: '页面列表' })).toBeVisible();
  expect(screen.getByRole('button', { name: '正文操作' })).toBeEnabled();
});
