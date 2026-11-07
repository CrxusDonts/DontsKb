// These fixtures exercise deferred Agent sources with the capability explicitly enabled.
vi.mock('../../../../src/app/capabilities', () => ({
  backendCapabilities: { agent: true },
  legacyAgentEnabled: true,
  personalAgentEnabled: () => false,
}));

import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { StrictMode, useEffect, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentPanel } from '../../../../src/features/agent/agent-panel';
import { AgentProvider, useAgentSessionStore } from '../../../../src/features/agent/agent-provider';
import { useAgentPanelController } from '../../../../src/features/agent/use-agent-panel-controller';
import { deferred } from '../../../support/deferred';

const upload = vi.hoisted(() => vi.fn());
vi.mock('../../../../src/features/assets/asset-api', () => ({ createAssetApi: () => ({ upload }) }));
const api = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn() }));
vi.mock('../../../../src/app/providers', () => ({ useApiClient: () => api, useBackendClient: () => api }));
vi.mock('../../../../src/features/auth/auth-client', () => ({
  authenticatedFetch: vi.fn(() => new Promise(() => {})),
  authSession: { subscribe: () => () => {} },
}));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a href="/settings">{children}</a>,
}));
vi.mock('../../../../src/features/editor/document-editor', () => ({ DocumentEditor: () => <div>只读文章</div> }));
const settings = {
  connections: [
    { id: 'connection', enabled: true, name: '测试连接', models: [{ id: 'model', name: '测试模型', enabled: true }] },
  ],
  defaultModelId: 'model',
  tavily: { enabled: false, apiKeyConfigured: false },
};
beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  upload.mockReset();
  api.GET.mockReset();
  api.POST.mockReset();
  api.GET.mockResolvedValue({ data: settings });
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }),
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('prefers the actual running task over an earlier queued edit so stopping remains available', async () => {
  const snapshot = {
    conversation: { id: 'conversation' },
    messages: [],
    sequence: 1,
    runs: [
      { id: 'queued-edit', taskId: 'edit', status: 'queued' },
      { id: 'running-ask', taskId: 'ask', status: 'running' },
    ],
    tasks: [],
    proposals: [],
    artifacts: [],
  };
  api.GET.mockImplementation((path: string) =>
    Promise.resolve({ data: path === '/api/v1/settings' ? settings : snapshot }),
  );
  const view = renderHook(() => useAgentPanelController({ open: true, onClose() {} }), { wrapper: AgentProvider });
  act(() => view.result.current.agent.setConversationId('conversation'));
  await waitFor(() => expect(view.result.current.active?.id).toBe('running-ask'));
});

it.each(['typing', 'mode'] as const)(
  'regeneration does not overwrite newer %s while the target page is being read',
  async change => {
    const page = deferred<{ response: Response; data: unknown }>();
    const snapshot = {
      conversation: { id: 'conversation' },
      messages: [],
      sequence: 1,
      runs: [{ id: 'old', taskId: 'edit', status: 'completed', interaction: { mode: 'edit', documentId: 'target' } }],
      tasks: [],
      proposals: [
        { id: 'proposal', runId: 'old', documentId: 'target', summary: '改善表达', status: 'expired', preview: {} },
      ],
      artifacts: [],
    };
    api.GET.mockImplementation((path: string) =>
      path === '/api/v1/documents/{id}'
        ? page.promise
        : Promise.resolve({ data: path === '/api/v1/settings' ? settings : snapshot }),
    );
    const view = renderHook(() => useAgentPanelController({ open: true, onClose() {} }), { wrapper: AgentProvider });
    act(() => view.result.current.agent.setConversationId('conversation'));
    await waitFor(() => expect(view.result.current.snapshot?.proposals.length).toBe(1));
    let request!: Promise<void>;
    act(() => {
      request = view.result.current.regenerateProposal(view.result.current.snapshot!.proposals[0]!);
    });
    act(() =>
      view.result.current.agent.updateDraft(
        change === 'typing' ? { text: '我刚补充的新要求' } : { mode: 'ask', editTargetDocumentId: undefined },
      ),
    );
    await act(async () => {
      page.resolve({
        response: new Response(),
        data: {
          code: 'success',
          desc: '成功',
          data: {
            id: 'target',
            ownerId: 'owner',
            title: '目标文章',
            revision: 4,
            updatedAt: '2026-11-07T00:00:00Z',
            content: {
              schemaVersion: 4,
              editor: {
                type: 'doc',
                content: [{ type: 'paragraph', attrs: { blockId: 'p' }, content: [{ type: 'text', text: 'Latest' }] }],
              },
            },
          },
        },
      });
      await request;
    });
    if (change === 'typing') {
      expect(view.result.current.draft.text).toBe('我刚补充的新要求');
      expect(view.result.current.draft.contexts[0]?.baseRevision).toBe(4);
    } else {
      expect(view.result.current.mode).toBe('ask');
      expect(view.result.current.draft.contexts).toEqual([]);
    }
  },
);
describe('AgentPanel safe composition', () => {
  it.each(['active', 'blocked', 'completed'])(
    'keeps a superseded business result from becoming successful when its task is %s',
    async status => {
      const answer = JSON.stringify({ title: '旧建议', summary: '旧摘要', slug: 'old', tags: ['旧标签'] });
      const snapshot = {
        schemaVersion: 1,
        sequence: 0,
        conversation: { id: 'conversation', title: '博客发布信息', purpose: 'blog_metadata' },
        messages: [{ id: 'a1', runId: 'r1', role: 'assistant', text: answer, contexts: [] }],
        runs: [
          { id: 'r1', taskId: 'task', status: 'completed', modelId: 'model' },
          {
            id: 'r2',
            taskId: 'task',
            status: status === 'active' ? 'running' : 'completed',
            modelId: 'model',
            resumedFrom: 'r1',
          },
        ],
        tasks: [{ id: 'task', runId: 'r2', status, structured: false, progress: [] }],
        proposals: [],
        artifacts: [],
      };
      api.GET.mockImplementation((path: string) =>
        Promise.resolve({ data: path === '/api/v1/settings' ? settings : snapshot }),
      );
      function Selected() {
        const session = useAgentSessionStore();
        useEffect(() => session.setConversationId('conversation'), []);
        return <AgentPanel open onClose={() => {}} />;
      }
      render(
        <AgentProvider>
          <Selected />
        </AgentProvider>,
      );
      expect(await screen.findByText('已有后续运行，请查看最新结果。')).toBeVisible();
      const oldReply = document.querySelector('[data-row-key="assistant-r1"]')!;
      expect(oldReply).not.toHaveTextContent('发布信息建议');
      expect(oldReply.querySelector('.agent-response-actions')).toBeNull();
    },
  );
  it('places the task plan inside its latest related reply and exposes one recovery action', async () => {
    const snapshot = {
      schemaVersion: 1,
      sequence: 0,
      conversation: { id: 'conversation', title: '整理资料' },
      messages: [
        { id: 'u1', runId: 'r1', role: 'user', text: '整理文章', contexts: [] },
        { id: 'u2', runId: 'r2', role: 'user', text: '其他问题', contexts: [] },
      ],
      runs: [
        { id: 'r1', taskId: 'task', status: 'failed', modelId: 'model' },
        { id: 'r2', taskId: 'other', status: 'completed', modelId: 'model' },
      ],
      tasks: [
        {
          id: 'task',
          runId: 'r1',
          goal: '整理文章',
          structured: true,
          progress: [{ id: 'read', label: '阅读资料', status: 'blocked' }],
          status: 'blocked',
        },
      ],
      proposals: [],
      artifacts: [],
    };
    api.GET.mockImplementation((path: string) =>
      Promise.resolve({ data: path === '/api/v1/settings' ? settings : snapshot }),
    );
    function Selected() {
      const session = useAgentSessionStore();
      useEffect(() => session.setConversationId('conversation'), []);
      return <AgentPanel open onClose={() => {}} />;
    }
    render(
      <AgentProvider>
        <Selected />
      </AgentProvider>,
    );
    const plan = await screen.findByRole('button', { name: /任务计划/ });
    expect(plan.closest('[data-row-key]')).toHaveAttribute('data-row-key', 'assistant-r1');
    expect(screen.getAllByRole('button', { name: '继续运行' })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: '继续处理' })).not.toBeInTheDocument();
  });
  it('does not send on Chinese composition enter and shows removable current draft', async () => {
    render(
      <AgentProvider>
        <AgentPanel
          open
          onClose={() => {}}
          currentDocumentId="article"
          documentTitle="文章甲"
          documentContent={{
            type: 'doc',
            content: [
              { type: 'paragraph', attrs: { blockId: 'block-1' }, content: [{ type: 'text', text: '草稿内容' }] },
            ],
          }}
          saveStatus="dirty"
        />
      </AgentProvider>,
    );
    const input = screen.getByRole('textbox', { name: '给助手的问题' });
    await waitFor(() => expect(screen.getByRole('combobox', { name: '选择助手模型' })).toHaveValue('测试模型'));
    expect(screen.getByText('未保存草稿 · 文章甲')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '移除文章甲' }));
    expect(screen.queryByText('未保存草稿 · 文章甲')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '附加上下文' }));
    fireEvent.click(screen.getByRole('button', { name: '＋ 附加当前文章' }));
    expect(screen.getByText('未保存草稿 · 文章甲')).toBeTruthy();
    fireEvent.change(input, { target: { value: '解释一下' } });
    fireEvent.compositionStart(input);
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    expect(api.POST).not.toHaveBeenCalled();
    fireEvent.compositionEnd(input);
    fireEvent.click(screen.getByRole('button', { name: '解释这篇文章' }));
    expect(api.POST).not.toHaveBeenCalled();
  });
  it('preserves unsent input while closing the panel and visiting a different document', () => {
    function View({ open, documentId }: { open: boolean; documentId: string }) {
      return (
        <AgentProvider>
          <AgentPanel open={open} onClose={() => {}} currentDocumentId={documentId} />
        </AgentProvider>
      );
    }
    const view = render(<View open documentId="first" />);
    fireEvent.change(screen.getByRole('textbox', { name: '给助手的问题' }), { target: { value: '尚未发送的问题' } });
    view.rerender(<View open={false} documentId="second" />);
    view.rerender(<View open documentId="second" />);
    expect((screen.getByRole('textbox', { name: '给助手的问题' }) as HTMLTextAreaElement).value).toBe('尚未发送的问题');
  });
  it('focuses the composer when a new selection is quoted while the panel is already open', async () => {
    render(
      <AgentProvider>
        <AgentPanel open onClose={() => {}} currentDocumentId="article" />
      </AgentProvider>,
    );
    const input = screen.getByRole('textbox', { name: '给助手的问题' });
    screen.getByRole('button', { name: '关闭助手' }).focus();

    window.dispatchEvent(new Event('dontskb:agent-focus'));

    await waitFor(() => expect(input).toHaveFocus());
  });
  it('blocks sending after an attachment upload failure until it is removed', async () => {
    upload.mockRejectedValue(new Error('文件上传失败，请重试。'));
    render(
      <AgentProvider>
        <AgentPanel open onClose={() => {}} />
      </AgentProvider>,
    );
    await waitFor(() => expect(screen.getByRole('combobox', { name: '选择助手模型' })).toHaveValue('测试模型'));
    fireEvent.change(screen.getByRole('textbox', { name: '给助手的问题' }), { target: { value: '请读取附件' } });
    fireEvent.change(screen.getByLabelText('附加文件'), {
      target: { files: [new File(['hello'], 'note.txt', { type: 'text/plain' })] },
    });
    await waitFor(() => expect(screen.getByText('文件上传失败，请重试。')).toBeTruthy());
    expect((screen.getByRole('button', { name: '发送' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '移除附件' }));
    expect((screen.getByRole('button', { name: '发送' }) as HTMLButtonElement).disabled).toBe(false);
  });
  it('shows immutable preview but disables approval for the active dirty article', async () => {
    const content = {
      type: 'doc',
      content: [{ type: 'paragraph', attrs: { blockId: 'block-1' }, content: [{ type: 'text', text: '原文' }] }],
    };
    const snapshot = {
      schemaVersion: 1,
      sequence: 0,
      conversation: { id: 'conversation', title: '修订文章' },
      messages: [],
      runs: [{ id: 'run', status: 'waiting_confirmation', modelId: 'model', networkEnabled: false }],
      proposals: [
        {
          id: 'proposal',
          documentId: 'article',
          runId: 'run',
          status: 'pending',
          summary: '修改标题',
          digest: 'digest',
          preview: {
            document: { title: '建议标题', content },
            before: { title: '原始标题', content },
            changedBlockIds: [],
          },
        },
      ],
      tasks: [],
      artifacts: [],
    };
    api.GET.mockImplementation((path: string) =>
      Promise.resolve({ data: path === '/api/v1/settings' ? settings : snapshot }),
    );
    function SelectConversation() {
      const { setConversationId } = useAgentSessionStore();
      useEffect(() => setConversationId('conversation'), []);
      return <AgentPanel open onClose={() => {}} currentDocumentId="article" saveStatus="dirty" />;
    }
    render(
      <AgentProvider>
        <SelectConversation />
      </AgentProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: '查看修改' }));
    expect(await screen.findByText('原始标题')).toBeTruthy();
    expect(screen.getByRole('textbox', { name: '给助手的问题' })).toBeTruthy();
    expect(screen.getByText('有一项修改等待你确认。')).toBeTruthy();
    expect((screen.getByRole('button', { name: '确认修改《建议标题》' }) as HTMLButtonElement).disabled).toBe(true);
    expect(api.POST).not.toHaveBeenCalled();
  });

  it('restores an executing proposal lock and reconciles its original confirmation after a failed connection', async () => {
    const onApplyingChange = vi.fn();
    const onApplied = vi.fn();
    const guard = vi.fn();
    const item = {
      id: 'original-proposal',
      documentId: 'article',
      runId: 'run',
      status: 'executing',
      summary: '已批准的修改',
      digest: 'original-digest',
      preview: { affectedPages: [{ documentId: 'child' }] },
    };
    const snapshot = {
      schemaVersion: 1,
      sequence: 0,
      conversation: { id: 'conversation', title: '修订文章' },
      messages: [],
      runs: [{ id: 'run', status: 'waiting_confirmation', modelId: 'model', networkEnabled: false }],
      proposals: [item],
      tasks: [],
      artifacts: [],
    };
    api.GET.mockImplementation((path: string) =>
      Promise.resolve({ data: path === '/api/v1/settings' ? settings : { ...snapshot, proposals: [{ ...item }] } }),
    );
    api.POST.mockRejectedValueOnce(new Error('connection lost')).mockImplementationOnce(async () => {
      item.status = 'applied';
      return { data: { ...item } };
    });
    function SelectConversation() {
      const { setConversationId } = useAgentSessionStore();
      useEffect(() => setConversationId('conversation'), []);
      return (
        <AgentPanel
          open
          onClose={() => {}}
          currentDocumentId="child"
          onApplyingChange={onApplyingChange}
          onApplied={onApplied}
          beforeAgentApply={guard}
        />
      );
    }
    render(
      <AgentProvider>
        <SelectConversation />
      </AgentProvider>,
    );
    const verify = await screen.findByRole('button', { name: '核实修改结果' });
    expect(onApplyingChange).toHaveBeenCalledWith('child');
    expect(api.POST).not.toHaveBeenCalled();
    fireEvent.click(verify);
    await waitFor(() => expect(api.POST).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect((screen.getByRole('button', { name: '核实修改结果' }) as HTMLButtonElement).disabled).toBe(false),
    );
    expect(onApplyingChange).not.toHaveBeenCalledWith(null);
    expect(onApplied).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '核实修改结果' }));
    await waitFor(() => expect(onApplied).toHaveBeenCalledWith('article'));
    expect(onApplyingChange).toHaveBeenLastCalledWith(null);
    expect(guard).not.toHaveBeenCalled();
    for (const call of api.POST.mock.calls) {
      expect(call[0]).toBe('/api/v1/agent/proposals/{id}/confirm');
      expect(call[1].params.path.id).toBe('original-proposal');
      expect(call[1].body.digest).toBe('original-digest');
    }
    expect(screen.queryByRole('button', { name: '核实修改结果' })).toBeNull();
  });
});

it('keeps the same send operation across panel unmount after an unknown response', async () => {
  let conversationId = '';
  let attempts = 0;
  api.POST.mockImplementation(async (path: string, request: { body: { clientOperationId: string } }) => {
    if (path === '/api/v1/agent/conversations') {
      conversationId = request.body.clientOperationId;
      return { data: { id: conversationId } };
    }
    if (++attempts === 1) throw new Error('response lost');
    return { data: { id: 'accepted-run' } };
  });
  api.GET.mockImplementation(async (path: string) => ({
    data:
      path === '/api/v1/settings'
        ? settings
        : {
            schemaVersion: 1,
            sequence: 1,
            conversation: { id: conversationId, title: '已发送' },
            messages: [],
            runs: [],
            proposals: [],
            tasks: [],
            artifacts: [],
          },
  }));
  const view = render(
    <AgentProvider>
      <AgentPanel open onClose={() => {}} />
    </AgentProvider>,
  );
  await waitFor(() => expect(screen.getByRole('combobox', { name: '选择助手模型' })).toHaveValue('测试模型'));
  fireEvent.change(screen.getByRole('textbox', { name: '给助手的问题' }), {
    target: { value: '这条请求只应接收一次' },
  });
  fireEvent.click(screen.getByRole('button', { name: '发送' }));
  await screen.findByText('response lost');
  view.rerender(
    <AgentProvider>
      <div>设置页</div>
    </AgentProvider>,
  );
  view.rerender(
    <AgentProvider>
      <AgentPanel open onClose={() => {}} />
    </AgentProvider>,
  );
  await waitFor(() => expect(screen.getByRole('combobox', { name: '选择助手模型' })).toHaveValue('测试模型'));
  fireEvent.click(screen.getByRole('button', { name: '发送' }));
  await waitFor(() => expect(attempts).toBe(2));
  const creates = api.POST.mock.calls.filter(call => call[0] === '/api/v1/agent/conversations');
  const sends = api.POST.mock.calls.filter(call => call[0] === '/api/v1/agent/conversations/{id}/messages');
  expect(creates[1]?.[1].body.clientOperationId).toBe(creates[0]?.[1].body.clientOperationId);
  expect(sends[1]?.[1].body.clientOperationId).toBe(sends[0]?.[1].body.clientOperationId);
});

it('offers keyboard-accessible history paging without automatically draining history, without a manual networking control', async () => {
  const state = {
    schemaVersion: 1,
    sequence: 1,
    conversation: { id: 'conversation', title: '旧对话' },
    messages: [{ id: 'recent', role: 'user', text: '最近一条', createdAt: '2026-09-09T00:00:00Z', contexts: [] }],
    nextMessageCursor: 'recent',
    runs: [],
    proposals: [],
    tasks: [],
    artifacts: [],
  };
  api.GET.mockImplementation(async (path: string) => ({
    data:
      path === '/api/v1/settings'
        ? { ...settings, tavily: { enabled: true, apiKeyConfigured: true } }
        : path.endsWith('/messages')
          ? { items: [], nextCursor: null }
          : state,
  }));
  function View() {
    const agent = useAgentSessionStore();
    useEffect(() => agent.setConversationId('conversation'), []);
    return <AgentPanel open onClose={() => {}} />;
  }
  render(
    <AgentProvider>
      <View />
    </AgentProvider>,
  );
  const button = await screen.findByRole('button', { name: '加载更早消息' });
  expect(screen.queryByText('自动联网')).toBeNull();
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(api.GET.mock.calls.filter(([path]) => path.endsWith('/messages'))).toHaveLength(0);
  button.focus();
  expect(document.activeElement).toBe(button);
  fireEvent.click(button);
  await waitFor(() => expect(screen.queryByRole('button', { name: '加载更早消息' })).toBeNull());
  expect(api.GET.mock.calls.filter(([path]) => path.endsWith('/messages'))).toHaveLength(1);
});

it('keeps context, sources and proposals with their own conversational turn', async () => {
  const state = {
    schemaVersion: 1,
    sequence: 1,
    conversation: { id: 'conversation', title: '两轮讨论' },
    messages: [
      {
        id: 'user-one',
        runId: 'one',
        role: 'user',
        text: '第一轮问题',
        createdAt: '2026-09-09T00:00:00Z',
        contexts: [{ kind: 'selection', title: '第一轮选区', text: '被选中的内容' }],
      },
      {
        id: 'assistant-one',
        runId: 'one',
        role: 'assistant',
        text: '第一轮回答',
        createdAt: '2026-09-09T00:00:01Z',
        contexts: [],
      },
      {
        id: 'user-two',
        runId: 'two',
        role: 'user',
        text: '第二轮问题',
        createdAt: '2026-09-09T00:00:02Z',
        contexts: [],
      },
    ],
    runs: [
      {
        id: 'one',
        status: 'completed',
        timeline: [
          {
            name: 'web_search',
            status: 'completed',
            sources: [
              { title: '参考文章', url: 'https://example.com/article' },
              { title: '不安全来源', url: 'javascript:alert(1)' },
            ],
          },
        ],
      },
    ],
    proposals: [{ id: 'proposal-one', runId: 'one', status: 'applied', summary: '第一轮修改', preview: {} }],
    tasks: [],
    artifacts: [],
  };
  api.GET.mockImplementation(async (path: string) => ({ data: path === '/api/v1/settings' ? settings : state }));
  function View() {
    const agent = useAgentSessionStore();
    useEffect(() => agent.setConversationId('conversation'), []);
    return <AgentPanel open onClose={() => {}} />;
  }
  const view = render(
    <AgentProvider>
      <View />
    </AgentProvider>,
  );
  await screen.findByText('第一轮回答');
  const first = view.container.querySelector('[data-message-id="assistant-one"]');
  expect(first?.textContent).toContain('第一轮修改');
  expect(first?.textContent).toContain('参考文章');
  expect(first?.querySelector('.agent-source-list')?.textContent).not.toContain('不安全来源');
  expect(first?.querySelector('a[href^="javascript:"]')).toBeNull();
  expect(view.container.querySelector('[data-message-id="user-one"]')?.textContent).toContain('第一轮选区');
  expect(view.container.querySelector('[data-message-id="user-two"]')?.textContent).not.toContain('第一轮修改');
  expect(view.container.querySelector('[data-message-id="user-one"]')?.getAttribute('data-role')).toBe('user');
});

it('returns focus to the composer when continuing from the review, without applying or rejecting immediately', async () => {
  const content = {
    type: 'doc',
    content: [{ type: 'paragraph', attrs: { blockId: 'one' }, content: [{ type: 'text', text: '原文' }] }],
  };
  const snapshot = {
    sequence: 1,
    conversation: { id: 'conversation' },
    messages: [],
    runs: [{ id: 'run', status: 'waiting_confirmation' }],
    proposals: [
      {
        id: 'proposal',
        documentId: 'article',
        runId: 'run',
        status: 'pending',
        summary: '修改标题',
        preview: { document: { title: '建议标题', content }, before: { title: '原标题', content } },
      },
    ],
    tasks: [],
    artifacts: [],
  };
  api.GET.mockImplementation(async (path: string) => ({ data: path === '/api/v1/settings' ? settings : snapshot }));
  function View() {
    const agent = useAgentSessionStore();
    useEffect(() => agent.setConversationId('conversation'), []);
    return <AgentPanel open onClose={() => {}} />;
  }
  render(
    <AgentProvider>
      <View />
    </AgentProvider>,
  );
  const trigger = await screen.findByRole('button', { name: '查看修改' });
  trigger.focus();
  fireEvent.click(trigger);
  const review = screen.getByRole('region', { name: '修改预览' });
  fireEvent.click([...review.querySelectorAll('button')].find(button => button.textContent === '继续调整')!);
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('textbox', { name: '给助手的问题' })));
  expect(screen.getByText('继续调整：修改标题')).toBeTruthy();
  expect(api.POST).not.toHaveBeenCalled();
});

it('continues the task runId even when older runs are paged after it', async () => {
  const snapshot = {
    schemaVersion: 1,
    sequence: 1,
    conversation: { id: 'conversation', title: '任务' },
    messages: [],
    runs: [
      { id: 'latest', taskId: 'task', status: 'completed' },
      { id: 'older', taskId: 'task', status: 'failed' },
    ],
    proposals: [],
    artifacts: [],
    tasks: [
      {
        id: 'task',
        runId: 'latest',
        requestMessageId: 'message',
        goal: '完成研究',
        goalRevision: 1,
        delivery: 'answer',
        structured: true,
        criteria: ['完成'],
        progress: [],
        status: 'blocked',
        modelRequests: 2,
        toolCalls: 3,
        repairCount: 2,
        createdAt: '2026-09-15T00:00:00Z',
        updatedAt: '2026-09-15T00:00:00Z',
        check: {
          goalRevision: 1,
          boundaryKey: 'key',
          status: 'incomplete',
          feedback: '还需补充',
          checkedAt: '2026-09-15T00:00:00Z',
        },
      },
    ],
  };
  api.GET.mockImplementation(async (path: string) => ({ data: path === '/api/v1/settings' ? settings : snapshot }));
  api.POST.mockResolvedValue({ data: { id: 'new-run' } });
  function View() {
    const agent = useAgentSessionStore();
    useEffect(() => agent.setConversationId('conversation'), []);
    return <AgentPanel open onClose={() => {}} />;
  }
  render(
    <AgentProvider>
      <View />
    </AgentProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: '继续运行' }));
  await waitFor(() =>
    expect(api.POST).toHaveBeenCalledWith(
      '/api/v1/agent/runs/{id}/resume',
      expect.objectContaining({ params: { path: { id: 'latest' } } }),
    ),
  );
});

it('keeps desktop reading interactive and reserves modal behavior for mobile and expanded review', async () => {
  vi.stubGlobal('innerWidth', 1024);
  try {
    render(
      <div>
        <button>正文操作</button>
        <AgentProvider>
          <AgentPanel open onClose={() => {}} />
        </AgentProvider>
      </div>,
    );
    expect(await screen.findByRole('complementary', { name: '助手' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '关闭助手覆盖层' })).toBeNull();
    expect(screen.getByRole('button', { name: '正文操作' }).inert).not.toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '展开宽阅读模式' }));
    expect(screen.getByRole('dialog', { name: '助手' })).toHaveAttribute('aria-modal', 'true');
    fireEvent.click(screen.getByRole('button', { name: '收起宽阅读模式' }));
    expect(screen.getByRole('button', { name: '正文操作' }).inert).not.toBe(true);
    vi.stubGlobal('innerWidth', 390);
    fireEvent(window, new Event('resize'));
    expect(screen.getByRole('dialog', { name: '助手' })).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByRole('button', { name: '正文操作' }).inert).toBe(true);
  } finally {
    cleanup();
    vi.unstubAllGlobals();
  }
});

for (const width of [1280, 390]) {
  it(`returns focus to the pointer trigger when the browser blurs it before opening at ${width}px`, async () => {
    vi.stubGlobal('innerWidth', width);
    function View() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button onClick={() => setOpen(true)}>打开助手</button>
          <AgentProvider>
            <AgentPanel open={open} onClose={() => setOpen(false)} />
          </AgentProvider>
        </>
      );
    }
    render(<View />);
    const trigger = screen.getByRole('button', { name: /^打开助手$/ });
    trigger.focus();
    fireEvent.pointerDown(trigger);
    // WebKit's native mouse default blurs a button before its click handler runs.
    trigger.blur();
    fireEvent.click(trigger);
    await waitFor(() => expect(screen.getByRole('textbox', { name: '给助手的问题' })).toHaveFocus());
    fireEvent.click(screen.getByRole('button', { name: /^关闭助手$/ }));
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(trigger.inert).not.toBe(true);
  });
}

it('keeps the composer focused when StrictMode replays the open-panel effect', async () => {
  render(<button>键盘触发助手</button>);
  screen.getByRole('button', { name: '键盘触发助手' }).focus();
  render(
    <StrictMode>
      <AgentProvider>
        <AgentPanel open onClose={() => {}} />
      </AgentProvider>
    </StrictMode>,
  );
  await act(async () => {});
  expect(screen.getByRole('textbox', { name: '给助手的问题' })).toHaveFocus();
});

it('keeps an already verified preview ready when viewing the same proposal again from split chat', async () => {
  const content = {
    type: 'doc',
    content: [{ type: 'paragraph', attrs: { blockId: 'one' }, content: [{ type: 'text', text: '正文' }] }],
  };
  const snapshot = {
    schemaVersion: 1,
    sequence: 0,
    conversation: { id: 'conversation', title: '审阅' },
    messages: [],
    runs: [{ id: 'run', status: 'waiting_confirmation', modelId: 'model', networkEnabled: false }],
    proposals: [
      {
        id: 'proposal',
        documentId: 'article',
        runId: 'run',
        status: 'pending',
        summary: '修改标题',
        digest: 'digest',
        preview: {
          document: { title: '建议标题', content },
          before: { title: '原始标题', content },
          changedBlockIds: [],
        },
      },
    ],
    tasks: [],
    artifacts: [],
  };
  api.GET.mockImplementation((path: string) =>
    Promise.resolve({ data: path === '/api/v1/settings' ? settings : snapshot }),
  );
  function View() {
    const { setConversationId } = useAgentSessionStore();
    useEffect(() => setConversationId('conversation'), []);
    return <AgentPanel open onClose={() => {}} currentDocumentId="article" saveStatus="saved" />;
  }
  render(
    <AgentProvider>
      <View />
    </AgentProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: '查看修改' }));
  const approval = await screen.findByRole('button', { name: '确认修改《建议标题》' });
  await waitFor(() => expect(approval).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: '查看修改' }));
  expect(approval).toBeEnabled();
});

const automaticDocument = {
  type: 'doc' as const,
  content: [
    {
      type: 'paragraph' as const,
      attrs: { blockId: 'auto-p' },
      content: [{ type: 'text' as const, text: '当前事实' }],
    },
  ],
};
async function automaticController(
  extra: Parameters<typeof useAgentPanelController>[0] = { open: true, onClose() {} },
) {
  const snapshot = {
    conversation: { id: 'auto-conversation' },
    messages: [],
    sequence: 1,
    runs: [],
    tasks: [],
    proposals: [],
    artifacts: [],
  };
  api.GET.mockImplementation((path: string) =>
    Promise.resolve({ data: path === '/api/v1/settings' ? settings : snapshot }),
  );
  api.POST.mockResolvedValue({ data: { id: 'auto-run' } });
  const view = renderHook(() => useAgentPanelController(extra), { wrapper: AgentProvider });
  act(() => view.result.current.agent.setConversationId('auto-conversation'));
  await waitFor(() => expect(view.result.current.models).toHaveLength(1));
  act(() => view.result.current.agent.updateDraft({ text: '先解释，再提出精简建议' }));
  return view;
}
function automaticRequest() {
  return api.POST.mock.calls.find(call => call[0] === '/api/v1/agent/conversations/{id}/messages')?.[1]?.body;
}
it('automatically binds the current article while treating other attached pages as references', async () => {
  const prepareAgentEdit = vi.fn().mockResolvedValue(5);
  const view = await automaticController({
    open: true,
    onClose() {},
    currentDocumentId: 'current',
    documentContent: automaticDocument,
    documentRevision: 4,
    prepareAgentEdit,
  });
  act(() =>
    view.result.current.agent.addContext({
      kind: 'document',
      documentId: 'reference',
      content: automaticDocument,
      baseRevision: 2,
    }),
  );
  await act(() => view.result.current.send());
  expect(automaticRequest()).toMatchObject({ mode: 'auto', editTargetDocumentId: 'current' });
  expect(
    automaticRequest().contexts.find((item: { documentId: string }) => item.documentId === 'current').baseRevision,
  ).toBe(5);
  expect(prepareAgentEdit).toHaveBeenCalledWith({ content: automaticDocument, title: '无标题' });
});
it('does not guess an editable article among multiple reference pages', async () => {
  const view = await automaticController();
  for (const documentId of ['a', 'b'])
    act(() =>
      view.result.current.agent.addContext({
        kind: 'document',
        documentId,
        content: automaticDocument,
        baseRevision: 2,
      }),
    );
  await act(() => view.result.current.send());
  expect(automaticRequest()).toMatchObject({ mode: 'auto' });
  expect(automaticRequest()).not.toHaveProperty('editTargetDocumentId');
});
it('explicitly sends read-only after a failed checkpoint instead of allowing a sole target to be inferred again', async () => {
  const view = await automaticController({
    open: true,
    onClose() {},
    currentDocumentId: 'current',
    documentContent: automaticDocument,
    documentRevision: 4,
    prepareAgentEdit: vi.fn().mockRejectedValue(new Error('offline')),
  });
  await act(() => view.result.current.send());
  expect(automaticRequest()).toMatchObject({ mode: 'ask' });
  expect(automaticRequest()).not.toHaveProperty('editTargetDocumentId');
  expect(automaticRequest().contexts[0].content).toEqual(automaticDocument);
});
it('refining an automatic proposal inherits its original target even if a different article is open', async () => {
  const snapshot = {
    conversation: { id: 'auto-conversation' },
    messages: [],
    sequence: 1,
    runs: [
      {
        id: 'auto-run',
        taskId: 'task',
        status: 'waiting_confirmation',
        interaction: { mode: 'auto', documentId: 'original', baseRevision: 2 },
      },
    ],
    tasks: [],
    proposals: [
      {
        id: 'proposal',
        runId: 'auto-run',
        documentId: 'original',
        status: 'pending',
        preview: {},
        action: { kind: 'content' },
      },
    ],
    artifacts: [],
  };
  api.GET.mockImplementation((path: string) =>
    Promise.resolve({ data: path === '/api/v1/settings' ? settings : snapshot }),
  );
  api.POST.mockResolvedValue({ data: { id: 'refinement' } });
  const view = renderHook(
    () =>
      useAgentPanelController({
        open: true,
        onClose() {},
        currentDocumentId: 'different',
        documentContent: automaticDocument,
        documentRevision: 4,
      }),
    { wrapper: AgentProvider },
  );
  act(() => view.result.current.agent.setConversationId('auto-conversation'));
  await waitFor(() => expect(view.result.current.snapshot?.proposals).toHaveLength(1));
  act(() => {
    view.result.current.refineProposal(view.result.current.snapshot!.proposals[0]!);
    view.result.current.agent.updateDraft({ text: '只改第一段' });
  });
  await act(() => view.result.current.send());
  expect(automaticRequest()).toMatchObject({
    mode: 'auto',
    refineProposalId: 'proposal',
    editTargetDocumentId: 'original',
  });
});
