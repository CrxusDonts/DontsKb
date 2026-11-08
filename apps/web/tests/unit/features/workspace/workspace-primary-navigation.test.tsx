import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { WorkspaceShell } from '../../../../src/features/workspace/workspace-shell';

const navigate = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('@tanstack/react-router', async importOriginal => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useRouter: () => ({ navigate }),
}));
vi.mock('../../../../src/app/capabilities', () => ({ personalAgentEnabled: () => true, legacyAgentEnabled: false }));
beforeEach(() => {
  navigate.mockClear();
  window.localStorage.clear();
});
it.each([false, true])('preserves the document departure checkpoint before Agent navigation: %s', async accepted => {
  const guard = vi.fn(async () => accepted);
  render(
    <WorkspaceShell
      editor={<div data-testid="editor" />}
      currentDocumentId="doc-1"
      beforeWorkspaceNavigation={guard}
    />,
  );
  const original = screen.getByTestId('editor');
  fireEvent.click(screen.getByRole('link', { name: 'Agent' }));
  await waitFor(() => expect(guard).toHaveBeenCalledOnce());
  if (accepted) await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/agent' }));
  else expect(navigate).not.toHaveBeenCalled();
  expect(screen.getByTestId('editor')).toBe(original);
  expect(screen.getByRole('button', { name: '与 Agent 讨论这篇文章' })).toBeVisible();
});

vi.mock('../../../../src/features/personal-agent/context-sidebar', () => ({
  ContextAgentSidebar: ({ onOpenSettings }: { onOpenSettings?: (href: string) => void }) => (
    <button
      type="button"
      onClick={() =>
        onOpenSettings?.('/settings?section=agent&conversation=conversation-1&returnTo=%2Fdocuments%2Fdoc-1')
      }
    >
      侧栏设置入口
    </button>
  ),
}));
it.each([false, true])(
  'checks departure before opening settings from the article Agent sidebar: %s',
  async accepted => {
    const guard = vi.fn(async () => accepted);
    render(<WorkspaceShell editor={<div />} currentDocumentId="doc-1" beforeWorkspaceNavigation={guard} />);
    fireEvent.click(screen.getByRole('button', { name: '与 Agent 讨论这篇文章' }));
    fireEvent.click(screen.getByRole('button', { name: '侧栏设置入口' }));
    await waitFor(() => expect(guard).toHaveBeenCalledOnce());
    if (accepted)
      await waitFor(() =>
        expect(navigate).toHaveBeenCalledWith({
          href: '/settings?section=agent&conversation=conversation-1&returnTo=%2Fdocuments%2Fdoc-1',
        }),
      );
    else expect(navigate).not.toHaveBeenCalled();
  },
);
