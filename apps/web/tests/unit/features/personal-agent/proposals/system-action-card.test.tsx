import type { BackendComponents } from '@dontskb/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveToolIcon } from '../../../../../src/features/personal-agent/messages/execution-tool-meta';
import {
  formatTaskActionLabel,
  TOOL_DISPLAY_LABELS,
  toolDisplayLabel,
} from '../../../../../src/features/personal-agent/messages/task-progress-meta';
import { buildConversationOverview } from '../../../../../src/features/personal-agent/overview/overview-summary';
import type { PersonalAgentApi } from '../../../../../src/features/personal-agent/personal-agent-api';
import { ProposalViewer } from '../../../../../src/features/personal-agent/proposals/proposal-controller';
import { SystemActionCard } from '../../../../../src/features/personal-agent/proposals/system-action-card';
import {
  ACCOUNT_PREFERENCES_REFRESH_EVENT,
  invalidateSystemActionCaches,
} from '../../../../../src/features/personal-agent/proposals/system-action-refresh';
import type { PersonalTask } from '../../../../../src/features/personal-agent/runtime/task-stream';

type Proposal = BackendComponents['schemas']['AgentProposal'];
type ProposalDetail = BackendComponents['schemas']['AgentProposalDetail'];
type SystemActionDetail = BackendComponents['schemas']['AgentSystemActionDetail'];

beforeEach(() => {
  localStorage.clear();
});

function makeProposal(overrides: Partial<Proposal> = {}): Proposal {
  return {
    id: 'prop-sys-1',
    taskId: 'task-1',
    kind: 'system_action',
    targetId: 'doc-1',
    baseRevision: 1,
    goalRevision: 1,
    status: 'pending',
    summary: '移动文档《架构设计》',
    digest: 'digest-sys-1',
    expiresAt: '2099-01-01T00:00:00Z',
    ...overrides,
  };
}

function makeDetail(proposal: Proposal, systemAction: SystemActionDetail): ProposalDetail {
  return {
    proposal,
    beforeTitle: '',
    beforeMarkdown: systemAction.summary,
    afterTitle: systemAction.title,
    afterMarkdown: '',
    beforeContent: null,
    afterContent: null,
    changedBlockIds: [],
    warnings: [],
    artifacts: [],
    userInput: null,
    systemAction,
  };
}

describe('SystemActionCard and ProposalViewer integration', () => {
  it('renders domain, risk badge, target link, structured changes, and confirm/reject actions', () => {
    const proposal = makeProposal();
    const detail = makeDetail(proposal, {
      domain: 'document',
      action: 'move',
      title: '移动文档到新目录',
      summary: '将《架构设计》移动到「工程规范」目录并调整顺序。',
      riskLevel: 'medium',
      requiresExplicitApproval: false,
      targetRef: { refType: 'document', documentId: 'doc-1', revision: 2 },
      targetLabel: '架构设计',
      changes: [
        { label: '父目录', before: '根目录', after: '工程规范' },
        { label: '排序位置', after: '第 1 位' },
      ],
    });
    const onConfirm = vi.fn();
    const onReject = vi.fn();

    render(
      <SystemActionCard
        proposal={proposal}
        detail={detail}
        status="pending"
        busy={false}
        onConfirm={onConfirm}
        onReject={onReject}
        onVerify={vi.fn()}
      />,
    );

    expect(screen.getByText('移动文档到新目录')).toBeVisible();
    expect(screen.getByText('中风险')).toBeVisible();
    expect(screen.getByText('待确认')).toBeVisible();
    expect(screen.getByText('将《架构设计》移动到「工程规范」目录并调整顺序。')).toBeVisible();
    expect(screen.getByRole('link', { name: '打开文章《架构设计》' })).toHaveAttribute('href', '/documents/doc-1');
    expect(screen.getByText('父目录')).toBeVisible();
    expect(screen.getByText('根目录')).toBeVisible();
    expect(screen.getByText('工程规范')).toBeVisible();
    expect(screen.getByText('第 1 位')).toBeVisible();
    expect(screen.queryByText(/即使在免审批/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '确认执行' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: '拒绝' }));
    expect(onReject).toHaveBeenCalledTimes(1);
  });

  it('highlights explicit non-bypassable approval for manage_blog publish and share_create', () => {
    const publishProposal = makeProposal({ id: 'prop-pub', summary: '发布博客文章' });
    const publishDetail = makeDetail(publishProposal, {
      domain: 'blog',
      action: 'publish',
      title: '公开发布博客文章',
      summary: '文章将在公开博客地址对外可见。',
      riskLevel: 'high',
      requiresExplicitApproval: true,
      targetRef: { refType: 'document', documentId: 'doc-1', revision: 3 },
      targetLabel: '发布指南',
      changes: [{ label: '公开路径', after: '/posts/release-guide' }],
    });

    const view = render(
      <SystemActionCard
        proposal={publishProposal}
        detail={publishDetail}
        status="pending"
        busy={false}
        onConfirm={vi.fn()}
        onReject={vi.fn()}
        onVerify={vi.fn()}
      />,
    );

    expect(screen.getByText('高风险')).toBeVisible();
    expect(screen.getByText(/对外公开操作，即使在免审批（Bypass）模式下也必须由你手动确认/)).toBeVisible();
    expect(screen.getByRole('button', { name: '确认发布' })).toBeVisible();

    const shareDetail = makeDetail(publishProposal, {
      domain: 'blog',
      action: 'share_create',
      title: '创建公开分享链接',
      summary: '生成只读分享链接。',
      riskLevel: 'high',
      requiresExplicitApproval: true,
      targetRef: { refType: 'document', documentId: 'doc-1', revision: 3 },
      targetLabel: '发布指南',
      changes: [{ label: '有效期', after: '7 天' }],
    });
    view.rerender(
      <SystemActionCard
        proposal={publishProposal}
        detail={shareDetail}
        status="pending"
        busy={false}
        onConfirm={vi.fn()}
        onReject={vi.fn()}
        onVerify={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: '确认创建分享' })).toBeVisible();
  });

  it('renders Bypass badge for autoApproved applied system actions and invalidates domain caches on confirm', async () => {
    const appliedProposal = makeProposal({
      id: 'prop-bypass',
      status: 'applied',
      autoApproved: true,
      receipt: {
        operationId: 'op-1',
        action: 'system_action',
        targetId: 'cap-1',
        revision: 2,
        resultHash: 'hash-1',
        changedBlockIds: [],
      },
    });
    const appliedDetail = makeDetail(appliedProposal, {
      domain: 'capture',
      action: 'add_tag',
      title: '为收集卡片添加标签',
      summary: '自动添加了「架构」标签。',
      riskLevel: 'low',
      requiresExplicitApproval: false,
      targetRef: { refType: 'capture', captureId: 'cap-1', revision: 2 },
      targetLabel: '会议记录',
      changes: [{ label: '标签', after: '架构' }],
    });

    render(
      <SystemActionCard
        proposal={appliedProposal}
        detail={appliedDetail}
        status="applied"
        busy={false}
        onConfirm={vi.fn()}
        onReject={vi.fn()}
        onVerify={vi.fn()}
      />,
    );
    expect(screen.getByText('Bypass')).toBeVisible();
    expect(screen.getByText('已应用')).toBeVisible();
    expect(screen.getByText('系统操作已执行')).toBeVisible();
    expect(screen.getByRole('link', { name: '打开收集条目《会议记录》' })).toHaveAttribute('href', '/captures/cap-1');

    // Confirming through ProposalViewer triggers domain cache invalidation + preferences refresh event for workspace.
    const pendingWorkspace = makeProposal({ id: 'prop-ws', targetId: 'preferences', summary: '更新界面主题' });
    const workspaceDetail = makeDetail(pendingWorkspace, {
      domain: 'workspace',
      action: 'preferences_update',
      title: '切换外观主题',
      summary: '将界面主题切换为深色模式。',
      riskLevel: 'low',
      requiresExplicitApproval: false,
      changes: [{ label: '主题', before: 'light', after: 'dark' }],
    });
    const api = {
      proposal: vi.fn(async () => workspaceDetail),
      decide: vi.fn(async () => ({
        ...pendingWorkspace,
        status: 'applied' as const,
        receipt: {
          operationId: 'op-ws',
          action: 'system_action' as const,
          targetId: 'preferences',
          revision: 1,
          resultHash: 'hash-ws',
          changedBlockIds: [],
        },
      })),
    } as unknown as PersonalAgentApi;

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    const refreshListener = vi.fn();
    window.addEventListener(ACCOUNT_PREFERENCES_REFRESH_EVENT, refreshListener);

    try {
      render(
        <QueryClientProvider client={queryClient}>
          <ProposalViewer
            proposal={pendingWorkspace}
            presentation="inline"
            api={api}
            scope="scope-1"
            close={vi.fn()}
            refresh={vi.fn()}
          />
        </QueryClientProvider>,
      );

      await waitFor(() => expect(screen.getByRole('button', { name: '确认执行' })).toBeVisible());
      fireEvent.click(screen.getByRole('button', { name: '确认执行' }));

      await waitFor(() => expect(api.decide).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(refreshListener).toHaveBeenCalledTimes(1));
      expect(invalidateSpy).toHaveBeenCalledWith(expect.objectContaining({ queryKey: ['personal-agent', 'skills'] }));
      expect(invalidateSpy).toHaveBeenCalledWith(expect.objectContaining({ queryKey: ['settings'] }));
    } finally {
      window.removeEventListener(ACCOUNT_PREFERENCES_REFRESH_EVENT, refreshListener);
    }
  });

  it('invalidates domain-specific caches cleanly across capture, document, blog, and workspace', () => {
    const queryClient = new QueryClient();
    const spy = vi.spyOn(queryClient, 'invalidateQueries');

    invalidateSystemActionCaches(queryClient, { domain: 'capture', action: 'add_tag' });
    expect(spy).toHaveBeenCalledWith({ queryKey: ['captures'] });

    spy.mockClear();
    invalidateSystemActionCaches(queryClient, { domain: 'blog', action: 'share_create' });
    expect(spy).toHaveBeenCalledWith({ queryKey: ['document-shares'] });
    expect(spy).toHaveBeenCalledWith({ queryKey: ['document-share'] });
    expect(spy).toHaveBeenCalledWith({ queryKey: ['blog'] });
  });
});

describe('Domain system tools execution semantics and overview summary', () => {
  it('provides Chinese labels and semantic icons for capture, manage_doc, manage_blog, workspace and legacy create_capture', () => {
    expect(TOOL_DISPLAY_LABELS.capture).toBe('管理收集箱');
    expect(TOOL_DISPLAY_LABELS.manage_doc).toBe('管理文档');
    expect(TOOL_DISPLAY_LABELS.manage_blog).toBe('管理博客与分享');
    expect(TOOL_DISPLAY_LABELS.workspace).toBe('工作区管理');
    expect(TOOL_DISPLAY_LABELS.create_capture).toBe('整理收集条目');

    expect(toolDisplayLabel('capture')).toBe('管理收集箱');
    expect(formatTaskActionLabel('preparing:manage_blog')).toBe('正在准备：管理博客与分享');

    expect(resolveToolIcon('capture', 'read').category).toBe('inbox');
    expect(resolveToolIcon('capture', 'write').category).toBe('inbox');
    expect(resolveToolIcon('manage_doc', 'write').category).toBe('folder-cog');
    expect(resolveToolIcon('manage_blog', 'write').category).toBe('globe');
    expect(resolveToolIcon('workspace', 'read').category).toBe('sliders');
    expect(resolveToolIcon('create_capture').category).toBe('file-pen');
  });

  it('counts pending system_action proposals in conversation overview summary', () => {
    const task = {
      id: 'task-1',
      conversationId: 'conv-1',
      goal: '发布文章',
      goalRevision: 1,
      status: 'waiting_confirmation' as const,
      modelId: 'm-1',
      toolCalls: 1,
      modelRequests: 1,
      activeMillis: 1000,
      authorization: 1,
      materials: [],
      deliveries: [],
      historyTurns: 0,
      historyOmitted: 0,
      createdAt: '2026-12-09T02:00:00Z',
      updatedAt: '2026-12-09T02:00:01Z',
      proposals: [makeProposal({ status: 'pending' })],
    } as PersonalTask;

    const overview = buildConversationOverview({ tasks: [task] });
    expect(overview.review.pendingOtherCount).toBe(1);
    expect(overview.pendingTotal).toBe(1);
    expect(overview.review.primaryLabel).toBe('待处理 1');
    expect(overview.review.target).toEqual({
      kind: 'scroll-proposal',
      taskId: 'task-1',
      proposalId: 'prop-sys-1',
    });
  });
});
