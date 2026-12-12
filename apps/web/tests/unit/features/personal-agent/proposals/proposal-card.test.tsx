import type { BackendComponents } from '@dontskb/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { queryKeys } from '../../../../../src/app/query-keys';
import { readAgentWrite } from '../../../../../src/features/personal-agent/approval/write-recovery';
import type { PersonalAgentApi } from '../../../../../src/features/personal-agent/personal-agent-api';
import { ProposalViewer } from '../../../../../src/features/personal-agent/proposals/proposal-controller';

vi.mock('../../../../../src/features/auth/account-scope', () => ({ useAccountId: () => 'owner' }));
vi.mock('../../../../../src/platform/runtime', () => ({
  getPlatform: () => ({ apiOrigin: 'http://local', storage: globalThis.localStorage, fetch: globalThis.fetch }),
}));
type Proposal = BackendComponents['schemas']['AgentProposal'];
const proposal: Proposal = {
  id: 'p',
  taskId: 't',
  kind: 'document_edit',
  targetId: 'doc',
  baseRevision: 14,
  goalRevision: 1,
  summary: '改写一段',
  digest: 'a'.repeat(64),
  status: 'pending',
  expiresAt: '2099-01-01T00:00:00Z',
};
const detail = {
  proposal,
  beforeTitle: '思考，快与慢',
  afterTitle: '思考，快与慢',
  beforeMarkdown: '原句',
  afterMarkdown: '新句',
  beforeContent: null,
  afterContent: null,
  changedBlockIds: ['b'],
  warnings: [],
};
beforeEach(() => localStorage.clear());
function mount(p = proposal, fields = {}, extra = {}, router = false) {
  const api = {
    proposal: vi.fn().mockResolvedValue({ ...detail, ...fields, proposal: p }),
    decide: vi.fn().mockResolvedValue({
      ...p,
      status: 'applied',
      receipt: {
        action: p.kind,
        targetId: p.targetId,
        operationId: 'op',
        revision: 15,
        resultHash: 'hash',
        changedBlockIds: [],
      },
    }),
    reconcile: vi.fn().mockRejectedValue(new Error('offline')),
  };
  const props = {
    proposal: p,
    api: api as unknown as PersonalAgentApi,
    scope: 'test',
    refresh: vi.fn(),
    close: vi.fn(),
    presentation: 'inline' as const,
    ...extra,
  };
  const cache = new QueryClient();
  const routeTree = createRootRoute({ component: () => <ProposalViewer {...props} /> });
  const routing = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: ['/'] }) });
  return {
    ...render(
      <QueryClientProvider client={cache}>
        {router ? <RouterProvider router={routing} /> : <ProposalViewer {...props} />}
      </QueryClientProvider>,
    ),
    api,
    props,
    cache,
  };
}
it('renders +N -M diff stats, document diff, and only confirms after the editor guard, retaining the write lock and receipt', async () => {
  const beforeConfirm = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  const { api } = mount(proposal, {}, { beforeConfirm });
  await screen.findByRole('heading', { name: '修改《思考，快与慢》' });
  const statPills = document.querySelector('[data-slot="diff-stat-pills"]') as HTMLElement;
  expect(statPills).toBeInTheDocument();
  expect(within(statPills).getByText('+1')).toHaveClass('bg-kb-success-tint', 'text-kb-success');
  expect(within(statPills).getByText('-1')).toHaveClass('bg-kb-danger-tint', 'text-kb-danger');

  fireEvent.click(screen.getByRole('button', { name: '查看差异' }));
  expect(document.querySelector('[data-proposal-id="p"]')).toHaveAttribute('data-reviewing', 'true');
  expect(document.querySelector('[data-proposal-id="p"]')?.textContent).toContain('正在审阅');
  fireEvent.mouseDown(screen.getByRole('tab', { name: '查看差异' }), { button: 0 });
  expect(screen.getByText('原句').closest('[data-change]')).toHaveAttribute('data-change', 'removed');
  expect(api.decide).not.toHaveBeenCalled();
  fireEvent.click(within(screen.getByRole('region', { name: '审阅文章' })).getByRole('button', { name: '确认保存' }));
  await screen.findByRole('alert');
  expect(within(screen.getByRole('region', { name: '审阅文章' })).getByRole('alert')).toHaveTextContent(
    '目标文章尚未安全保存',
  );
  expect(beforeConfirm).toHaveBeenCalledWith('doc');
  expect(api.decide).not.toHaveBeenCalled();
  fireEvent.click(within(screen.getByRole('region', { name: '审阅文章' })).getByRole('button', { name: '确认保存' }));
  await waitFor(() => expect(api.decide).toHaveBeenCalledTimes(1));
  expect(readAgentWrite('http://local', 'owner', 'doc')?.status).toBe('applied');
  expect(screen.queryByRole('button', { name: '确认保存' })).not.toBeInTheDocument();
});
it('keeps unknown approval identity across unmount and verifies by retrying the same decision', async () => {
  const first = mount();
  first.api.decide.mockRejectedValue(new Error('offline'));
  fireEvent.click(await screen.findByRole('button', { name: '查看差异' }));
  const confirm = await within(screen.getByRole('region', { name: '审阅文章' })).findByRole('button', {
    name: '确认保存',
  });
  fireEvent.click(confirm);
  await screen.findByText(/审批结果尚未确认/);
  const original = first.api.decide.mock.calls[0];
  first.unmount();
  const second = mount();
  fireEvent.click(await screen.findByRole('button', { name: '查看原提案' }));
  await screen.findByRole('button', { name: '核实结果' });
  fireEvent.click(screen.getByRole('button', { name: '核实结果' }));
  await waitFor(() => expect(second.api.decide).toHaveBeenCalledTimes(1));
  expect(second.api.decide.mock.calls[0]).toEqual(original);
});
it('opens full comparison without confirming and offers it on conflict', async () => {
  const onAdjust = vi.fn();
  const { api } = mount({ ...proposal, status: 'conflicted' }, {}, { onAdjust });
  await screen.findByText(/文章已更新/);
  fireEvent.click(screen.getByRole('button', { name: '查看原提案' }));
  fireEvent.mouseDown(await screen.findByRole('tab', { name: '查看差异' }), { button: 0 });
  expect(screen.getByLabelText('审阅内容')).toHaveTextContent('原句');
  expect(screen.getByLabelText('审阅内容')).toHaveTextContent('新句');
  fireEvent.click(screen.getByRole('button', { name: '起草重试请求' }));
  await waitFor(() => expect(onAdjust).toHaveBeenCalledWith(expect.stringContaining('最新版本，保留其他改动')));
  expect(api.decide).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: '确认保存' })).not.toBeInTheDocument();
});
it('requests composer adjustment without sending or approving', async () => {
  const onAdjust = vi.fn();
  const { api } = mount(proposal, {}, { onAdjust });
  fireEvent.click(await screen.findByRole('button', { name: '查看差异' }));
  fireEvent.click(await screen.findByRole('button', { name: '让助手调整…' }));
  await waitFor(() => expect(onAdjust).toHaveBeenCalledWith('请调整：'));
  expect(api.decide).not.toHaveBeenCalled();
});
it('folds document diffs after twelve lines and expands on request', async () => {
  mount(proposal, { beforeMarkdown: '', afterMarkdown: Array.from({ length: 20 }, (_, i) => `新增行${i}`).join('\n') });
  fireEvent.click(await screen.findByRole('button', { name: '查看差异' }));
  fireEvent.mouseDown(await screen.findByRole('tab', { name: '查看差异' }), { button: 0 });
  await screen.findByRole('button', { name: '展开差异' });
  expect(within(screen.getByRole('region', { name: '提案文字差异' })).getByText('+20')).toBeVisible();
  expect(screen.queryByText('新增行19')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '展开差异' }));
  expect(screen.getByText('新增行19')).toBeVisible();
});
it.each([
  ['low', '低风险'],
  ['content', '中风险'],
  ['high', '高风险'],
])('shows %s service risk, all parameters and explicit actions', async (risk, label) => {
  const { api } = mount(
    { ...proposal, kind: 'mcp_action' },
    {
      beforeTitle: 'GitHub / create_issue',
      beforeMarkdown: `资源：repo\n基准版本：3\n风险：${risk}`,
      afterMarkdown: JSON.stringify({ title: '整理笔记', body: '长'.repeat(220), nested: { enabled: true } }),
    },
  );
  await screen.findByRole('heading', { name: 'GitHub / create_issue' });
  expect(screen.getByText(label!)).toBeVisible();
  expect(screen.queryByText(/^风险：/m)).not.toBeInTheDocument();
  expect(screen.getByText(/有效期至 2099年/)).toBeVisible();
  expect(screen.getByRole('table', { name: '全部参数' })).toHaveTextContent('nested');
  fireEvent.click(screen.getByText('展开', { exact: true }));
  expect(screen.getByText('长'.repeat(220))).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '确认执行' }));
  await waitFor(() => expect(api.decide).toHaveBeenCalledWith('p', 'confirm', expect.any(String), proposal.digest));
});
it('previews capture text and saves only on explicit click', async () => {
  const { api } = mount(
    { ...proposal, kind: 'capture_note' },
    { afterTitle: '摘录', afterMarkdown: '第一行\n第二行\n第三行\n第四行' },
    {},
    true,
  );
  await screen.findByRole('heading', { name: '摘录' });
  expect(screen.getByLabelText('收集正文')).toHaveClass('line-clamp-3');
  expect(api.decide).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '保存到收集箱' }));
  await screen.findByText('已应用');
});
it.each(['applied', 'rejected', 'expired', 'cancelled', 'executing'] as const)(
  'hides decision buttons in %s status',
  async status => {
    mount({ ...proposal, status });
    await screen.findByRole('heading', { name: '修改《思考，快与慢》' });
    expect(
      screen.queryByRole('button', { name: /确认保存|应用到页面|放弃提案|拒绝|让助手调整/ }),
    ).not.toBeInTheDocument();
  },
);
it('treats elapsed pending proposals as expired and allows rejection while pending', async () => {
  const first = mount({ ...proposal, expiresAt: '2000-01-01T00:00:00Z' });
  await screen.findByText('提案已过期');
  expect(screen.queryByRole('button', { name: '确认保存' })).not.toBeInTheDocument();
  first.unmount();
  const second = mount();
  second.api.decide.mockResolvedValueOnce({ ...proposal, status: 'rejected' });
  fireEvent.click(await screen.findByRole('button', { name: '查看差异' }));
  fireEvent.click(await screen.findByRole('button', { name: '放弃提案' }));
  await waitFor(() => expect(screen.queryByRole('region', { name: '审阅文章' })).not.toBeInTheDocument());
  expect(screen.getByRole('button', { name: '查看原提案' })).toBeVisible();
  await waitFor(() =>
    expect(second.api.decide).toHaveBeenCalledWith('p', 'reject', expect.any(String), proposal.digest),
  );
});

it('allows reviewing capture text after the three-line preview before saving', async () => {
  const { api } = mount({ ...proposal, kind: 'capture_note' }, { afterMarkdown: '行一\n行二\n行三\n重要的第四行' });
  fireEvent.click(await screen.findByText('查看完整正文'));
  expect(await screen.findByLabelText('完整收集正文')).toBeVisible();
  expect(screen.getByLabelText('完整收集正文')).toHaveTextContent('重要的第四行');
  expect(api.decide).not.toHaveBeenCalled();
});

it.each([
  ['document_edit', '/documents/doc', '思考，快与慢'],
  ['document_create', '/documents/doc', '思考，快与慢'],
  ['capture_note', '/captures/doc', '打开收集条目'],
] as const)('keeps navigation to the applied %s receipt target', async (kind, href, label) => {
  const p = {
    ...proposal,
    kind,
    status: 'applied' as const,
    receipt: {
      action: kind,
      targetId: 'doc',
      operationId: 'op',
      revision: 15,
      resultHash: 'hash',
      changedBlockIds: [],
    },
  };
  const api = { proposal: async () => ({ ...detail, proposal: p }) } as unknown as PersonalAgentApi;
  const routeTree = createRootRoute({
    component: () => (
      <ProposalViewer proposal={p} api={api} scope="links" close={() => {}} refresh={() => {}} presentation="inline" />
    ),
  });
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: ['/'] }) });
  await router.load();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  expect(await screen.findByRole('link', { name: label })).toHaveAttribute('href', href);
  expect(screen.queryByRole('button', { name: '确认保存' })).not.toBeInTheDocument();
});

it('previews a new page without a base revision and refreshes its receipt target and tree after confirmation', async () => {
  const created = { ...proposal, kind: 'document_create' as const, targetId: 'create-operation', baseRevision: 0 };
  const beforeConfirm = vi.fn().mockResolvedValue(false);
  const { api, cache, props } = mount(
    created,
    { beforeTitle: '', beforeMarkdown: '', afterTitle: '新页面', afterMarkdown: '新正文' },
    { beforeConfirm },
    true,
  );
  cache.setQueryData(queryKeys.documents.tree, []);
  // Creation has no existing editor to guard; its operation ID is not a document ID.
  api.decide.mockResolvedValue({
    ...created,
    status: 'applied',
    targetId: 'create-operation',
    receipt: {
      action: 'document_create',
      targetId: 'created-page',
      operationId: 'op',
      revision: 1,
      resultHash: 'hash',
      changedBlockIds: [],
    },
  });
  await screen.findByRole('region', { name: '新建页面提案' });
  await screen.findByRole('heading', { name: '新建《新页面》' });
  expect(screen.queryByText(/基于第/)).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: '打开文章' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '预览文章' }));
  expect(await screen.findByLabelText('审阅内容')).toHaveTextContent('新正文');
  expect(screen.queryByRole('tab', { name: '查看差异' })).not.toBeInTheDocument();
  fireEvent.click(within(screen.getByRole('region', { name: '审阅文章' })).getByRole('button', { name: '确认保存' }));
  await waitFor(() => expect(api.decide).toHaveBeenCalledTimes(1));
  await screen.findByText('已创建文章');
  expect(cache.getQueryState(queryKeys.documents.tree)?.isInvalidated).toBe(true);
  expect(props.refresh).toHaveBeenCalled();
  expect(readAgentWrite('http://local', 'owner', 'created-page')?.status).toBe('applied');
  expect(readAgentWrite('http://local', 'owner', 'create-operation')).toBeNull();
  expect(beforeConfirm).not.toHaveBeenCalled();
});

it('shows the frozen native heading, emphasis and table as a read-only proposal before confirmation', async () => {
  const paragraph = (id: string, text: string) => ({
    type: 'paragraph',
    attrs: { blockId: id },
    content: [{ type: 'text', text }],
  });
  const cell = (id: string, text: string) => ({
    type: 'tableCell',
    attrs: { blockId: id },
    content: [paragraph(id + '-p', text)],
  });
  const afterContent = {
    schemaVersion: 4,
    editor: {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { blockId: 'h', level: 2 }, content: [{ type: 'text', text: '原生标题' }] },
        {
          type: 'paragraph',
          attrs: { blockId: 'p' },
          content: [{ type: 'text', text: '重点内容', marks: [{ type: 'bold' }] }],
        },
        {
          type: 'table',
          attrs: { blockId: 'table' },
          content: [{ type: 'tableRow', attrs: { blockId: 'row' }, content: [cell('c1', '项目'), cell('c2', '说明')] }],
        },
      ],
    },
  };
  const { api } = mount(
    { ...proposal, kind: 'document_create' },
    { afterContent, afterMarkdown: '交换文字不能替代原生格式' },
  );
  // Native content proposals require opening review before confirmation
  expect(screen.queryByRole('button', { name: '确认保存' })).not.toBeInTheDocument();
  fireEvent.click(await screen.findByRole('button', { name: '预览文章' }));
  const preview = await screen.findByRole('region', { name: '候选正文预览' });
  expect(await within(preview).findByRole('heading', { name: '原生标题', level: 2 })).toBeVisible();
  expect(within(preview).getByText('重点内容').closest('strong')).not.toBeNull();
  expect(within(preview).getByRole('table')).toHaveTextContent('项目说明');
  expect(within(preview).getByRole('textbox')).toHaveAttribute('contenteditable', 'false');
  expect(api.decide).not.toHaveBeenCalled();
});

it('disables approval when provided native content cannot be parsed by the current editor', async () => {
  const { api } = mount(proposal, { afterContent: { schemaVersion: 4, editor: { type: 'unknown-node' } } });
  expect(screen.queryByRole('button', { name: '确认保存' })).not.toBeInTheDocument();
  fireEvent.click(await screen.findByRole('button', { name: '查看差异' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('完整正文无法显示');
  expect(screen.getByRole('button', { name: '确认保存' })).toBeDisabled();
  expect(api.decide).not.toHaveBeenCalled();
});
it('shows a compact document card with diff stats, quick save guarded by beforeConfirm, and split review', async () => {
  const beforeConfirm = vi.fn().mockResolvedValue(false);
  const { api } = mount(proposal, {}, { beforeConfirm });
  await screen.findByRole('heading', { name: '修改《思考，快与慢》' });
  expect(screen.queryByText('原句')).not.toBeInTheDocument();
  // Quick save still enforces editor guard
  fireEvent.click(screen.getByRole('button', { name: '确认保存' }));
  await screen.findByRole('alert');
  expect(beforeConfirm).toHaveBeenCalledWith('doc');
  expect(api.decide).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: '查看差异' }));
  expect(
    await within(screen.getByRole('region', { name: '审阅文章' })).findByRole('button', { name: '确认保存' }),
  ).toBeVisible();
  expect(api.decide).not.toHaveBeenCalled();
});

it('requires opening split review before confirmation when a markdown proposal carries server warnings', async () => {
  const { api } = mount(proposal, {
    warnings: [{ code: 'LOSSY_EXPORT', desc: '部分格式在交换文本中省略' }],
  });
  await screen.findByRole('heading', { name: '修改《思考，快与慢》' });
  expect(screen.queryByRole('button', { name: '确认保存' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '查看差异' }));
  const review = await screen.findByRole('region', { name: '审阅文章' });
  expect(within(review).getByRole('alert')).toHaveTextContent('部分格式在交换文本中省略');
  expect(within(review).getByRole('button', { name: '确认保存' })).toBeVisible();
  expect(api.decide).not.toHaveBeenCalled();
});

it('does not label a non-applied proposal as saved just because it contains a receipt', async () => {
  const receipt = {
    action: 'document_edit' as const,
    targetId: 'doc',
    operationId: 'op',
    revision: 15,
    resultHash: 'hash',
    changedBlockIds: [],
  };
  mount({ ...proposal, status: 'unknown', receipt });
  await screen.findByRole('heading', { name: '修改《思考，快与慢》' });
  expect(screen.queryByText('已保存修改')).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: '打开文章' })).not.toBeInTheDocument();
});

it('uses the saved article title as the primary link and puts the original change in the overflow menu', async () => {
  const applied: Proposal = {
    ...proposal,
    status: 'applied',
    receipt: {
      action: 'document_edit',
      targetId: 'doc',
      operationId: 'op',
      revision: 15,
      resultHash: 'hash',
      changedBlockIds: [],
    },
  };
  const { api } = mount(applied, { afterTitle: '更新后的标题' });
  expect(await screen.findByRole('link', { name: '更新后的标题' })).toHaveAttribute('href', '/documents/doc');
  expect(screen.queryByRole('button', { name: '查看原提案' })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: '打开文章' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '文章操作' }));
  await userEvent.click(screen.getByRole('menuitem', { name: '查看本次变更' }));
  expect(await screen.findByRole('region', { name: '审阅文章' })).toBeVisible();
  expect(api.decide).not.toHaveBeenCalled();
});

it('prefers structured server detail.mcpAction over legacy beforeMarkdown/afterMarkdown parsing', async () => {
  mount(
    { ...proposal, kind: 'mcp_action', summary: '创建 GitHub Issue' },
    {
      beforeMarkdown: 'legacy-ignored-text',
      afterMarkdown: 'not-json',
      mcpAction: {
        connectionName: 'GitHub 企业版',
        tool: 'create_issue',
        risk: 'high',
        arguments: { repo: 'org/kb', title: '修复同步问题' },
      },
    },
  );
  await screen.findByRole('heading', { name: 'GitHub 企业版 / create_issue' });
  expect(screen.getByText('高风险')).toBeVisible();
  expect(document.querySelector('[data-risk="high"]')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '查看参数' }));
  const paramsTable = await screen.findByRole('table', { name: '全部参数' });
  expect(within(paramsTable).getByText('org/kb')).toBeVisible();
  expect(within(paramsTable).getByText('修复同步问题')).toBeVisible();
});
