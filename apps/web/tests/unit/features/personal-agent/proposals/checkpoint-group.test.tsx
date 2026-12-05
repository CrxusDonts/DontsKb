import { BackendApiError, type BackendComponents } from '@dontskb/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { type ReactNode, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReviewHost } from '../../../../../src/features/personal-agent/approval/review-host';
import type { PersonalAgentApi } from '../../../../../src/features/personal-agent/personal-agent-api';
import {
  CheckpointGroup,
  groupTaskProposals,
  resolveCheckpointArticleTitle,
} from '../../../../../src/features/personal-agent/proposals/checkpoint-group';
import type { WorkRefSummary } from '../../../../../src/features/personal-agent/runtime/task-stream';

vi.mock('../../../../../src/features/auth/account-scope', () => ({ useAccountId: () => 'owner-1' }));
vi.mock('../../../../../src/platform/runtime', () => ({
  getPlatform: () => ({ apiOrigin: 'https://example.test', storage: globalThis.localStorage, fetch: globalThis.fetch }),
}));
vi.mock('@tanstack/react-router', () => ({
  useRouter: undefined,
  Link: ({ children, to, ...props }: { children: ReactNode; to: string }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));

type Proposal = BackendComponents['schemas']['AgentProposal'];

function withQueryClient(ui: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return <QueryClientProvider client={client}>{ui}</QueryClientProvider>;
}

function makeAutoEdit(
  id: string,
  docId: string,
  baseRevision: number,
  updatedAt: string,
  summary = `自动修订 ${id}`,
): Proposal {
  return {
    id,
    taskId: 'task-1',
    kind: 'document_edit',
    targetId: docId,
    baseRevision,
    goalRevision: 1,
    summary,
    digest: `digest-${id}`,
    status: 'applied',
    autoApproved: true,
    updatedAt,
    expiresAt: '2026-12-06T00:00:00Z',
    receipt: {
      action: 'document_edit',
      targetId: docId,
      operationId: `op-${id}`,
      revision: baseRevision + 1,
      resultHash: `hash-${id}`,
      changedBlockIds: ['b1'],
    },
  };
}

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('groupTaskProposals', () => {
  it('keeps a single auto-edit as single, groups >= 2 consecutive auto-edits, and splits on any non-matching proposal', () => {
    const p1 = makeAutoEdit('p1', 'doc-1', 1, '2026-12-05T08:21:00Z');
    const { receipt: _r1, ...p1WithoutReceipt } = p1;
    const pending: Proposal = {
      ...p1WithoutReceipt,
      id: 'p-pending',
      status: 'pending',
      autoApproved: false,
    };
    const p2 = makeAutoEdit('p2', 'doc-1', 2, '2026-12-05T08:22:00Z');
    const p3 = makeAutoEdit('p3', 'doc-1', 3, '2026-12-05T08:23:00Z');
    const createProp: Proposal = {
      ...p1,
      id: 'p-create',
      kind: 'document_create',
      receipt: {
        action: 'document_create',
        targetId: 'doc-new',
        operationId: 'op-create',
        revision: 1,
        resultHash: 'h-create',
        changedBlockIds: [],
      },
    };
    const p4 = makeAutoEdit('p4', 'doc-2', 1, '2026-12-05T08:24:00Z');
    const conflicted: Proposal = {
      ...p1WithoutReceipt,
      id: 'p-conflicted',
      status: 'conflicted',
    };
    const p5 = makeAutoEdit('p5', 'doc-2', 2, '2026-12-05T08:25:00Z');
    const p6 = makeAutoEdit('p6', 'doc-2', 3, '2026-12-05T08:26:00Z');

    const segments = groupTaskProposals([p1, pending, p2, p3, createProp, p4, conflicted, p5, p6]);
    expect(
      segments.map(s => (s.kind === 'single' ? s.proposal.id : `group:${s.proposals.map(p => p.id).join(',')}`)),
    ).toEqual(['p1', 'p-pending', 'group:p2,p3', 'p-create', 'p4', 'p-conflicted', 'group:p5,p6']);
  });

  it('resolves article title from snapshot.references matching exact revision first, then latest doc ref', () => {
    const refs: WorkRefSummary[] = [
      {
        ref: { refType: 'document', documentId: 'doc-1', revision: 4 },
        title: '读懂 Pi AI（修订版）',
        goalRevision: 1,
      },
      {
        ref: { refType: 'document', documentId: 'doc-1', revision: 2 },
        title: '读懂 Pi AI',
        goalRevision: 1,
      },
    ];
    const pExact = makeAutoEdit('p1', 'doc-1', 1, '2026-12-05T08:21:00Z'); // receipt.revision = 2
    const pFallbackDoc = makeAutoEdit('p2', 'doc-1', 5, '2026-12-05T08:22:00Z'); // receipt.revision = 6
    expect(resolveCheckpointArticleTitle(pExact, refs)).toBe('读懂 Pi AI');
    expect(resolveCheckpointArticleTitle(pFallbackDoc, refs)).toBe('读懂 Pi AI（修订版）');
  });
});

describe('CheckpointGroup', () => {
  const localTime = (hh: number, mm: number) => {
    const d = new Date(2026, 11, 5, hh, mm, 0);
    return d.toISOString();
  };

  it('folds 5 consecutive auto-edits into 1 capsule with zero eager proposal detail fetches, opens ReviewPanel while collapsed, expands with 较早修订 & restore, and auto-expands on focusTarget', async () => {
    const proposals: Proposal[] = [
      makeAutoEdit('p1', 'doc-1', 1, localTime(16, 21), '修订导语'),
      makeAutoEdit('p2', 'doc-1', 2, localTime(16, 22), '润色第二段'),
      makeAutoEdit('p3', 'doc-2', 1, localTime(16, 23), '补全代码示例'),
      makeAutoEdit('p4', 'doc-2', 2, localTime(16, 24), '整理小节标题'),
      makeAutoEdit('p5', 'doc-2', 3, localTime(16, 26), '收尾总结'),
    ];
    const references: WorkRefSummary[] = [
      { ref: { refType: 'document', documentId: 'doc-1', revision: 3 }, title: '读懂 Pi AI', goalRevision: 1 },
      { ref: { refType: 'document', documentId: 'doc-2', revision: 4 }, title: '展开一次编码循环', goalRevision: 1 },
    ];

    const proposalFetch = vi.fn(async (id: string) => {
      const matched = proposals.find(p => p.id === id) ?? proposals[4]!;
      return {
        proposal: matched,
        beforeTitle: matched.targetId === 'doc-1' ? '读懂 Pi AI' : '展开一次编码循环',
        beforeMarkdown: '旧内容',
        afterTitle: matched.targetId === 'doc-1' ? '读懂 Pi AI' : '展开一次编码循环',
        afterMarkdown: '新内容',
        beforeContent: null,
        afterContent: null,
        changedBlockIds: ['b1'],
        warnings: [],
        artifacts: [],
        userInput: null,
      };
    });
    const restoreDocumentVersion = vi
      .fn()
      .mockResolvedValueOnce({ id: 'doc-2', revision: 5 })
      .mockRejectedValueOnce(new BackendApiError(409, 'revision_conflict', 'modified'));

    const api = {
      proposal: proposalFetch,
      restoreDocumentVersion,
    } as unknown as PersonalAgentApi;

    function Harness({ focusedProposalId }: { focusedProposalId?: string }) {
      const [portalTarget, setPortalTarget] = useState<HTMLDivElement | null>(null);
      const [req, setReq] = useState<{ id: string | null; seq: number }>({ id: null, seq: 0 });
      return (
        <div>
          <button type="button" onClick={() => setReq(prev => ({ id: 'p2', seq: prev.seq + 1 }))}>
            从概览打开p2
          </button>
          <ReviewHost
            externalHost={{
              target: portalTarget,
              requestOpenId: req.id,
              requestOpenSeq: req.seq,
            }}
          >
            <CheckpointGroup
              proposals={proposals}
              references={references}
              api={api}
              scope="scope-1"
              refresh={vi.fn()}
              focusedProposalId={focusedProposalId}
            />
          </ReviewHost>
          <div data-testid="workspace-portal" ref={setPortalTarget} />
        </div>
      );
    }

    const view = render(withQueryClient(<Harness />));

    // Collapsed by default: 1 summary capsule with multi-doc wording and time range 16:21–16:26
    const summarySep = screen.getByRole('separator');
    expect(summarySep).toHaveTextContent('已自动编辑 2 篇文章 · 共 5 处修订');
    expect(summarySep).toHaveTextContent('16:21–16:26');

    // ZERO eager proposal detail fetches while collapsed!
    expect(proposalFetch).not.toHaveBeenCalled();

    // Clicking 查看变更 while collapsed opens ReviewPanel for the latest proposal (p5) inside workspace-portal!
    fireEvent.click(within(summarySep).getByRole('button', { name: '查看变更' }));
    const portal = screen.getByTestId('workspace-portal');
    await waitFor(() => expect(within(portal).getByRole('region', { name: '审阅文章' })).toBeVisible());
    expect(proposalFetch).toHaveBeenCalledTimes(1);
    expect(proposalFetch).toHaveBeenCalledWith('p5');

    // Opening ANY grouped proposal from top-right 概览 while still collapsed also mounts ReviewPanel!
    fireEvent.click(screen.getByRole('button', { name: '从概览打开p2' }));
    await waitFor(() => expect(proposalFetch).toHaveBeenCalledWith('p2'));
    expect(within(portal).getByRole('region', { name: '审阅文章' })).toBeVisible();
    await waitFor(() => expect(within(portal).getByRole('heading', { name: '读懂 Pi AI' })).toBeVisible());

    // Expand details -> shows all 5 rows with resolved titles, 较早修订 on older revisions, and independent restore
    fireEvent.click(within(summarySep).getByRole('button', { name: /展开明细/ }));
    const groupList = screen.getByRole('region', { name: '自动编辑明细' });
    expect(within(groupList).getAllByText('《读懂 Pi AI》')).toHaveLength(2);
    expect(within(groupList).getAllByText('《展开一次编码循环》')).toHaveLength(3);
    // p1 (older doc-1), p3 & p4 (older doc-2) get 较早修订; p2 & p5 are latest per doc
    expect(within(groupList).getAllByText('较早修订')).toHaveLength(3);

    // Restore latest doc-2 row (p5) succeeds
    const restoreButtons = within(groupList).getAllByRole('button', { name: '恢复改前' });
    expect(restoreButtons).toHaveLength(5);
    fireEvent.click(restoreButtons[4]!);
    await waitFor(() => expect(restoreDocumentVersion).toHaveBeenCalledWith('doc-2', 3, 4));
    await within(groupList).findByText('已恢复改前');

    // Restore older row (p1) gets 409 conflict alert
    fireEvent.click(restoreButtons[0]!);
    await within(groupList).findByText(/文章在自动编辑后已被修改/);

    // Collapse then verify focusedProposalId auto-expands
    fireEvent.click(within(summarySep).getByRole('button', { name: /收起/ }));
    expect(screen.queryByRole('region', { name: '自动编辑明细' })).not.toBeInTheDocument();

    view.rerender(withQueryClient(<Harness focusedProposalId="p3" />));
    expect(await screen.findByRole('region', { name: '自动编辑明细' })).toBeVisible();
  });

  it('uses single-article wording when all grouped auto-edits target the same document', () => {
    const proposals: Proposal[] = [
      makeAutoEdit('p1', 'doc-1', 1, localTime(16, 21)),
      makeAutoEdit('p2', 'doc-1', 2, localTime(16, 21)),
    ];
    const references: WorkRefSummary[] = [
      { ref: { refType: 'document', documentId: 'doc-1', revision: 3 }, title: '读懂 Pi AI', goalRevision: 1 },
    ];
    const api = { proposal: vi.fn(), restoreDocumentVersion: vi.fn() } as unknown as PersonalAgentApi;

    render(
      withQueryClient(
        <CheckpointGroup proposals={proposals} references={references} api={api} scope="s1" refresh={vi.fn()} />,
      ),
    );
    const sep = screen.getByRole('separator');
    expect(sep).toHaveTextContent('已自动编辑《读懂 Pi AI》· 2 处修订');
    expect(sep).toHaveTextContent('16:21');
    expect(sep).not.toHaveTextContent('16:21–16:21');
    expect(api.proposal).not.toHaveBeenCalled();
  });
});
