import { BackendApiError } from '@dontskb/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AgentApprovalControl } from '../../../../src/features/personal-agent/composer/agent-approval-control';
import { ProposalViewer } from '../../../../src/features/personal-agent/proposals/proposal-controller';
import { applyTaskEvent, type TaskSnapshot } from '../../../../src/features/personal-agent/runtime/task-stream';
import { ApprovalSettingsPanel } from '../../../../src/features/personal-agent/settings/approval-settings';

vi.mock('../../../../src/features/auth/account-scope', () => ({ useAccountId: () => 'owner-1' }));
vi.mock('../../../../src/platform/runtime', () => ({
  getPlatform: () => ({ apiOrigin: 'https://example.test', storage: globalThis.localStorage, fetch: globalThis.fetch }),
}));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, ...props }: { children: ReactNode; to: string }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));

function withQueryClient(ui: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return <QueryClientProvider client={client}>{ui}</QueryClientProvider>;
}

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('Agent Bypass mode & Checkpoint', () => {
  it('applies approval_mode_changed SSE event onto conversation without resync', () => {
    const initial: TaskSnapshot = {
      conversation: {
        id: 'conv-1',
        title: '会话',
        sequence: 2,
        approvalMode: 'default',
        attention: [],
        createdAt: '2026-12-04T00:00:00Z',
        updatedAt: '2026-12-04T00:00:00Z',
      },
      messages: [],
      tasks: [],
      references: [],
      sequence: 2,
    };
    const next = applyTaskEvent(initial, {
      schemaVersion: 2,
      eventId: 'evt-mode',
      conversationId: 'conv-1',
      taskId: null,
      sequence: 3,
      occurredAt: '2026-12-04T00:00:01Z',
      kind: 'approval_mode_changed',
      payload: { approvalMode: 'bypass' },
    });
    expect(next.sequence).toBe(3);
    expect(next.conversation.sequence).toBe(3);
    expect(next.conversation.approvalMode).toBe('bypass');
  });

  it('switches approval mode via composer control dropdown', async () => {
    const onChange = vi.fn();
    render(<AgentApprovalControl mode="default" onChange={onChange} />);
    const trigger = screen.getByRole('button', { name: /默认审批模式/ });
    expect(trigger).toHaveAttribute('data-approval-mode', 'default');
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    const bypassItem = await screen.findByText('Bypass 免审批');
    fireEvent.click(bypassItem);
    expect(onChange).toHaveBeenCalledWith('bypass');
  });

  it('saves account default approval settings with CAS and handles 409 conflict', async () => {
    const api = {
      approvalSettings: vi
        .fn()
        .mockResolvedValueOnce({ defaultMode: 'default', revision: 1, updatedAt: null })
        .mockResolvedValueOnce({ defaultMode: 'bypass', revision: 2, updatedAt: null }),
      updateApprovalSettings: vi
        .fn()
        .mockResolvedValueOnce({ defaultMode: 'bypass', revision: 2, updatedAt: '2026-12-04T00:00:00Z' })
        .mockRejectedValueOnce(new BackendApiError(409, 'revision_conflict', 'stale')),
    };
    render(withQueryClient(<ApprovalSettingsPanel api={api} scope="owner-1" />));
    const bypassRadio = await screen.findByRole('radio', { name: /Bypass 免审批/ });
    fireEvent.click(bypassRadio);
    await waitFor(() =>
      expect(api.updateApprovalSettings).toHaveBeenCalledWith(
        expect.objectContaining({ baseRevision: 1, defaultMode: 'bypass' }),
      ),
    );
    await screen.findByText(/新对话将默认使用「Bypass 免审批」/);

    const defaultRadio = screen.getByRole('radio', { name: /默认审批/ });
    fireEvent.click(defaultRadio);
    await screen.findByText(/审批设置已被其他终端更新/);
  });

  it('renders Cuelark Checkpoint for auto-applied edit, restores or surfaces 409, and shows Bypass badge on auto-created items', async () => {
    const restoreDocumentVersion = vi
      .fn()
      .mockResolvedValueOnce({ id: 'doc-1', revision: 5 })
      .mockRejectedValueOnce(new BackendApiError(409, 'revision_conflict', 'modified'));
    const proposalApi = {
      proposal: vi.fn().mockResolvedValue({
        proposal: {
          id: 'prop-edit',
          taskId: 'task-1',
          kind: 'document_edit',
          targetId: 'doc-1',
          baseRevision: 2,
          goalRevision: 1,
          summary: '补充总结',
          digest: 'd1',
          status: 'applied',
          autoApproved: true,
          updatedAt: '2026-12-04T02:00:00Z',
          expiresAt: '2026-12-04T03:00:00Z',
          receipt: {
            action: 'document_edit',
            targetId: 'doc-1',
            operationId: 'op-1',
            revision: 3,
            resultHash: 'h1',
            changedBlockIds: ['b1'],
          },
        },
        beforeTitle: '架构设计',
        beforeMarkdown: '旧',
        afterTitle: '架构设计',
        afterMarkdown: '新',
        beforeContent: null,
        afterContent: null,
        changedBlockIds: ['b1'],
        warnings: [],
        artifacts: [],
        userInput: null,
      }),
      restoreDocumentVersion,
    } as unknown as Parameters<typeof ProposalViewer>[0]['api'];

    const refresh = vi.fn();
    render(
      withQueryClient(
        <ProposalViewer
          presentation="inline"
          proposal={{
            id: 'prop-edit',
            taskId: 'task-1',
            kind: 'document_edit',
            targetId: 'doc-1',
            baseRevision: 2,
            goalRevision: 1,
            summary: '补充总结',
            digest: 'd1',
            status: 'applied',
            autoApproved: true,
            updatedAt: '2026-12-04T02:00:00Z',
            expiresAt: '2026-12-04T03:00:00Z',
            receipt: {
              action: 'document_edit',
              targetId: 'doc-1',
              operationId: 'op-1',
              revision: 3,
              resultHash: 'h1',
              changedBlockIds: ['b1'],
            },
          }}
          api={proposalApi}
          scope="scope-1"
          close={vi.fn()}
          refresh={refresh}
        />,
      ),
    );

    const separator = await screen.findByRole('separator');
    expect(separator).toHaveTextContent('已自动编辑《架构设计》');
    const pill = separator.querySelector('[data-slot="checkpoint-pill"]');
    expect(pill).not.toBeNull();
    expect(pill).toHaveClass('sm:flex-nowrap', 'rounded-kb-tile', 'sm:rounded-full');
    const titleSpan = screen.getByText('已自动编辑《架构设计》');
    expect(titleSpan).toHaveClass('min-w-0', 'truncate');
    expect(titleSpan).toHaveAttribute('title', '已自动编辑《架构设计》');
    fireEvent.click(screen.getByRole('button', { name: '恢复改前' }));
    await waitFor(() => expect(restoreDocumentVersion).toHaveBeenCalledWith('doc-1', 2, 3));
    await screen.findByText('已恢复改前');
    expect(refresh).toHaveBeenCalled();

    // 409 冲突场景：文章在自动编辑后已被修改时，显示清晰提示并保持可进入版本历史
    cleanup();
    render(
      withQueryClient(
        <ProposalViewer
          presentation="inline"
          proposal={{
            id: 'prop-edit-conflict',
            taskId: 'task-1',
            kind: 'document_edit',
            targetId: 'doc-1',
            baseRevision: 2,
            goalRevision: 1,
            summary: '冲突编辑',
            digest: 'd1',
            status: 'applied',
            autoApproved: true,
            updatedAt: '2026-12-04T02:01:00Z',
            expiresAt: '2026-12-04T03:00:00Z',
            receipt: {
              action: 'document_edit',
              targetId: 'doc-1',
              operationId: 'op-1b',
              revision: 3,
              resultHash: 'h1',
              changedBlockIds: ['b1'],
            },
          }}
          api={proposalApi}
          scope="scope-1"
          close={vi.fn()}
          refresh={vi.fn()}
        />,
      ),
    );
    await screen.findByRole('separator');
    fireEvent.click(screen.getByRole('button', { name: '恢复改前' }));
    await screen.findByText(/文章在自动编辑后已被修改/);

    cleanup();
    const createApi = {
      proposal: vi.fn().mockRejectedValue(new Error('skip')),
      restoreDocumentVersion,
    } as unknown as Parameters<typeof ProposalViewer>[0]['api'];
    render(
      withQueryClient(
        <ProposalViewer
          presentation="inline"
          proposal={{
            id: 'prop-cap',
            taskId: 'task-1',
            kind: 'capture_note',
            targetId: 'new-inbox',
            baseRevision: 0,
            goalRevision: 1,
            summary: '新建收集条目：灵感',
            digest: 'd2',
            status: 'applied',
            autoApproved: true,
            expiresAt: '2026-12-04T03:00:00Z',
            receipt: {
              action: 'capture_note',
              targetId: 'cap-1',
              operationId: 'op-2',
              revision: 1,
              resultHash: 'h2',
              changedBlockIds: [],
            },
          }}
          api={createApi}
          scope="scope-1"
          close={vi.fn()}
          refresh={vi.fn()}
        />,
      ),
    );
    expect(screen.getByText('Bypass')).toBeInTheDocument();
  });
});
