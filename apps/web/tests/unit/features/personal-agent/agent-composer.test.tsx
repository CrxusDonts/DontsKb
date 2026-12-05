import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { AgentComposer } from '../../../../src/features/personal-agent/composer/agent-composer';
import type { PersonalTask } from '../../../../src/features/personal-agent/runtime/task-stream';
import { clearNotifications, NotificationViewport } from '../../../../src/ui/notifications';

beforeEach(() => {
  localStorage.clear();
  clearNotifications();
});
it('does not send a composing Enter and keeps one durable operation across unknown response and remount', async () => {
  const send = vi.fn().mockResolvedValue(false);
  const props = { scope: 'origin:owner:conversation', running: false, available: true, busy: false, onSend: send };
  const first = render(<AgentComposer {...props} />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '中文问题' } });
  fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter', isComposing: true, keyCode: 229 });
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '发送' }));
  await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  const operation = send.mock.calls[0]?.[0];
  expect(operation).toMatch(/^[0-9a-f-]{36}$/);
  first.unmount();
  render(<AgentComposer {...props} />);
  expect(screen.getByRole('textbox')).toHaveValue('中文问题');
  fireEvent.click(screen.getByRole('button', { name: '核实并重试' }));
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  expect(send.mock.calls[1]).toEqual([operation, '中文问题']);
});
it('queues by default and clears only an acknowledged draft', async () => {
  const send = vi.fn().mockResolvedValue(true);
  render(<AgentComposer scope="owner-conversation" running available busy={false} onSend={send} />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '下一个问题' } });
  fireEvent.click(screen.getByRole('button', { name: '排队为新任务' }));
  await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue(''));
  expect(send).toHaveBeenCalledWith(expect.any(String), '下一个问题', { action: 'new_task' });
});
it('allows correcting an input after a definite server rejection while retaining unknown intents', async () => {
  const send = vi.fn().mockResolvedValue('rejected');
  render(<AgentComposer scope="known-rejection" running={false} available busy={false} onSend={send} />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '原始输入' } });
  fireEvent.click(screen.getByRole('button', { name: '发送' }));
  await waitFor(() => expect(screen.getByRole('textbox')).not.toHaveAttribute('readonly'));
  expect(screen.getByRole('textbox')).toHaveValue('原始输入');
});
it('persists queued input and never turns queued text into steering implicitly', async () => {
  const send = vi.fn().mockResolvedValue(false);
  const props = {
    scope: 'research',
    running: true,
    activeTask: { id: 'active', goalRevision: 3 },
    available: true,
    busy: false,
    onSend: send,
  };
  const mounted = render(<AgentComposer {...props} />);
  expect(screen.queryByRole('combobox', { name: '任务类型' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '比较资料中的结论' } });
  fireEvent.click(screen.getByRole('button', { name: '排队为新任务' }));
  await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  expect(send.mock.calls[0]?.[2]?.steer).toBeUndefined();
  mounted.unmount();
  render(<AgentComposer {...props} />);
  fireEvent.click(screen.getByRole('button', { name: '核实并重试' }));
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
});
it('freezes the explicit steering target revision across an unknown response', async () => {
  const send = vi.fn().mockResolvedValue(false);
  const props = {
    scope: 'steer',
    running: true,
    activeTask: { id: 'active', goalRevision: 3 },
    available: true,
    busy: false,
    onSend: send,
  };
  const mounted = render(<AgentComposer {...props} />);
  expect(screen.queryByRole('button', { name: '补充到当前任务' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '只分析风险' } });
  fireEvent.click(screen.getByRole('button', { name: '补充到当前任务' }));
  await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  expect(send.mock.calls[0]?.[2]).toMatchObject({ steer: { id: 'active', goalRevision: 3 } });
  mounted.unmount();
  render(<AgentComposer {...props} activeTask={{ id: 'new', goalRevision: 4 }} />);
  fireEvent.click(screen.getByRole('button', { name: '核实并重试' }));
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
});
it('attaches only the saved article identity on explicit request and never copies editor drafts', async () => {
  const send = vi.fn().mockResolvedValue(true);
  render(
    <AgentComposer
      scope="article-context"
      running={false}
      available
      busy={false}
      onSend={send}
      currentDocument={{ id: 'article', title: '当前文章', revision: 7 }}
    />,
  );
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '附加当前文章' }));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '修改这篇文章' } });
  fireEvent.click(screen.getByRole('button', { name: '发送' }));
  await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  expect(send.mock.calls[0]?.[2]).toMatchObject({ contexts: [{ id: 'article', title: '当前文章' }] });
  expect(send.mock.calls[0]?.[2]?.contexts[0]).not.toHaveProperty('content');
});
it('attaches a saved capture identity explicitly and freezes capture identity for replay', async () => {
  const send = vi.fn().mockResolvedValue(false);
  render(
    <AgentComposer
      scope="capture-context"
      running={false}
      available
      busy={false}
      onSend={send}
      currentCapture={{ id: 'capture-id', title: '收集卡片', revision: 2 }}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: '附加当前卡片' }));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '整理成一条新想法' } });
  fireEvent.click(screen.getByRole('button', { name: '发送' }));
  await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  expect(send.mock.calls[0]?.[2]).toMatchObject({
    captures: [{ id: 'capture-id', title: '收集卡片' }],
  });
});

it('defaults to queueing again after a one-off supplement', async () => {
  const send = vi.fn().mockResolvedValue(true);
  render(
    <AgentComposer
      scope="compact"
      running
      available
      busy={false}
      activeTask={{ id: 'active', goalRevision: 4 }}
      onSend={send}
    />,
  );
  expect(screen.queryByRole('combobox', { name: '任务类型' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '引导当前任务' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '聚焦当前目标的风险' } });
  fireEvent.click(screen.getByRole('button', { name: '补充到当前任务' }));
  await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  expect(send.mock.calls[0]?.[2]).toMatchObject({ steer: { id: 'active', goalRevision: 4 } });
  await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue(''));
  const input = screen.getByRole('textbox');
  fireEvent.change(input, { target: { value: '下一项' } });
  fireEvent.keyDown(input, { key: 'Enter', metaKey: true });
  expect(send).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(input, { key: 'Enter' });
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  expect(send.mock.calls[1]?.[2]?.steer).toBeUndefined();
});

it('prefills a chosen task without sending and preserves an existing local draft', async () => {
  const onSend = vi.fn();
  const consumed = vi.fn();
  const props = { scope: 'starter', running: false, available: true, busy: false, onSend, onStarterConsumed: consumed };
  const view = render(<AgentComposer {...props} starter={{ id: 'one', text: '比较这些资料' }} />);
  await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue('比较这些资料'));
  expect(consumed).toHaveBeenCalledTimes(1);
  expect(onSend).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '我的未发送草稿' } });
  view.rerender(<AgentComposer {...props} starter={{ id: 'two', text: '修改文章' }} />);
  expect(screen.getByRole('textbox')).toHaveValue('我的未发送草稿');
  expect(consumed).toHaveBeenCalledTimes(2);
  expect(JSON.parse(localStorage.getItem('dontskb:personal-agent-draft:v2:starter')!).text).toBe('我的未发送草稿');
});

it('adds selected text as a chip without sending or replacing the current draft', async () => {
  const send = vi.fn();
  const props = {
    scope: 'selection',
    running: false,
    available: true,
    busy: false,
    onSend: send,
    currentDocument: { id: 'page', title: '选区页面', revision: 1 },
  };
  const view = render(<AgentComposer {...props} />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '现有草稿' } });
  view.rerender(<AgentComposer {...props} starter={{ id: 'selection-one', text: '选中的正文', selection: true }} />);
  await waitFor(() => expect(screen.getByRole('button', { name: '移除选区' })).toBeVisible());
  expect(screen.getByRole('textbox')).toHaveValue('现有草稿');
  expect(send).not.toHaveBeenCalled();
});

it('keeps a pending selection until the frozen unknown operation is acknowledged', async () => {
  const send = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  const props = {
    scope: 'frozen-selection',
    running: false,
    available: true,
    busy: false,
    onSend: send,
    currentDocument: { id: 'page', title: '选区页面', revision: 1 },
  };
  const view = render(<AgentComposer {...props} />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '原始任务' } });
  fireEvent.click(screen.getByRole('button', { name: '发送' }));
  await waitFor(() => expect(screen.getByRole('textbox')).toHaveAttribute('readonly'));
  view.rerender(<AgentComposer {...props} starter={{ id: 'selection-two', text: '新选区', selection: true }} />);
  expect(screen.getByRole('textbox')).toHaveValue('原始任务');
  fireEvent.click(screen.getByRole('button', { name: '核实并重试' }));
  await waitFor(() => expect(screen.getByRole('button', { name: '移除选区' })).toBeVisible());
  expect(screen.getByRole('textbox')).toHaveValue('');
  expect(send.mock.calls[0]).toEqual(send.mock.calls[1]);
});

it('enforces the combined five-item context limit without discarding existing attachments', () => {
  const contexts = Array.from({ length: 4 }, (_, i) => ({ id: `doc-${i}`, title: `文章${i}` }));
  const captures = [{ id: 'capture', title: '已有卡片' }];
  localStorage.setItem(
    'dontskb:personal-agent-draft:v2:limit',
    JSON.stringify({ text: '待发送', options: { contexts, captures } }),
  );
  render(
    <AgentComposer
      scope="limit"
      running={false}
      available
      busy={false}
      onSend={vi.fn()}
      currentDocument={{ id: 'sixth-document', title: '第六篇', revision: 1 }}
      currentCapture={{ id: 'sixth-capture', title: '第六条', revision: 1 }}
    />,
  );
  expect(screen.getByRole('button', { name: '附加当前文章' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '附加当前卡片' })).toBeDisabled();
  expect(screen.getAllByRole('button', { name: /移除上下文|移除卡片/ })).toHaveLength(5);
  fireEvent.click(screen.getByRole('button', { name: '移除上下文 文章0' }));
  expect(screen.getByRole('button', { name: '附加当前文章' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: '附加当前文章' }));
  expect(screen.getByRole('button', { name: '附加当前卡片' })).toBeDisabled();
  expect(JSON.parse(localStorage.getItem('dontskb:personal-agent-draft:v2:limit')!).options.captures).toEqual(captures);
});
it('shows the confirmed conversation model and changes it independently of sending', async () => {
  const choose = vi.fn().mockResolvedValue(true);
  const modelChoice = {
    label: '模型 A',
    groups: [
      {
        id: 'p',
        name: '测试服务商',
        models: [
          { id: 'a', name: '模型 A' },
          { id: 'b', name: '模型 B' },
        ],
      },
    ],
    onChoose: choose,
    pending: false,
  };
  const send = vi.fn();
  render(
    <AgentComposer
      scope="model-choice"
      running={false}
      available
      busy={false}
      onSend={send}
      modelChoice={modelChoice}
    />,
  );
  fireEvent.keyDown(screen.getByRole('button', { name: '选择会话模型' }), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: '模型 B' }));
  await waitFor(() => expect(choose).toHaveBeenCalledWith('b'));
  expect(send).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: '选择会话模型' })).toHaveTextContent('模型 A');
});
it('shows attached current document once without persistent version explanations', () => {
  render(
    <AgentComposer
      scope="context-chip"
      running={false}
      available
      busy={false}
      onSend={vi.fn()}
      currentDocument={{ id: 'doc', title: '示例文章', revision: 3 }}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: '附加当前文章' }));
  expect(screen.getByRole('button', { name: '移除上下文 示例文章' })).toBeVisible();
  expect(screen.queryByText(/使用文章已保存版本/)).not.toBeInTheDocument();
  expect(screen.queryByText(/关闭页面不会停止任务/)).not.toBeInTheDocument();
});
it('freezes the confirmed model selection revision with an unknown queued submission', async () => {
  const send = vi.fn().mockResolvedValue(false);
  const view = render(
    <AgentComposer scope="selection-freeze" running available busy={false} onSend={send} selectionRevision={4} />,
  );
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '问题' } });
  fireEvent.click(screen.getByRole('button', { name: '排队为新任务' }));
  await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  expect(send.mock.calls[0]![2].expectedSelectionRevision).toBe(4);
  view.rerender(
    <AgentComposer scope="selection-freeze" running available busy={false} onSend={send} selectionRevision={5} />,
  );
  fireEvent.click(screen.getByRole('button', { name: '核实并重试' }));
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
});
it('opens the current source from the draft chip without claiming it is frozen', () => {
  render(
    <AgentComposer
      scope="source-link"
      running={false}
      available
      busy={false}
      onSend={vi.fn()}
      currentDocument={{ id: 'doc', title: '示例文章', revision: 3 }}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: '附加当前文章' }));
  expect(screen.getByRole('link', { name: '查看当前文章 示例文章' })).toHaveAttribute('href', '/documents/doc');
  expect(screen.queryByText(/冻结/)).not.toBeInTheDocument();
});

it('starts a capture workflow once and retains its target for manual replay', async () => {
  const send = vi.fn().mockResolvedValue(false);
  const props = {
    scope: 'capture-task-start',
    running: false,
    available: false,
    busy: false,
    selectionRevision: 3,
    onSend: send,
  };
  const starter = {
    id: 'capture-request',
    text: '读取这张卡片并准备文章',
    workflow: {
      type: 'organize_capture' as const,
      captureId: 'card-a',
      captureRevision: 2,
      sourceMode: 'auto' as const,
    },
    autoSend: true,
  };
  const view = render(<AgentComposer {...props} starter={starter} />);
  await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue(starter.text));
  expect(send).not.toHaveBeenCalled();
  view.rerender(<AgentComposer {...props} available starter={starter} />);
  await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  expect(send.mock.calls[0]?.[2]).toMatchObject({ workflow: starter.workflow, expectedSelectionRevision: 3 });
  const operation = send.mock.calls[0]?.[0];
  view.rerender(<AgentComposer {...props} available starter={starter} />);
  await waitFor(() => expect(screen.getByRole('button', { name: '核实并重试' })).toBeEnabled());
  expect(send).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: '核实并重试' }));
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  expect(send.mock.calls[1]).toEqual([operation, starter.text, send.mock.calls[0]?.[2]]);
});

it('keeps a user draft when a capture task is started and does not send it automatically', async () => {
  const send = vi.fn();
  const props = { scope: 'capture-task-draft', running: false, available: true, busy: false, onSend: send };
  const view = render(<AgentComposer {...props} />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '我还没写完的要求' } });
  view.rerender(
    <AgentComposer
      {...props}
      starter={{
        id: 'start',
        text: '整理当前卡片',
        workflow: { type: 'organize_capture', captureId: 'card-a', captureRevision: 1, sourceMode: 'auto' },
        autoSend: true,
      }}
    />,
  );
  await waitFor(() => expect(screen.getByRole('button', { name: '移除任务目标' })).toBeVisible());
  expect(screen.getByRole('textbox')).toHaveValue('我还没写完的要求');
  expect(send).not.toHaveBeenCalled();
});

it('does not automatically submit edits made while a capture task waits for readiness', async () => {
  const send = vi.fn();
  const props = { scope: 'capture-start-edited', running: false, available: false, busy: false, onSend: send };
  const starter = {
    id: 'start',
    text: '整理当前卡片',
    workflow: { type: 'organize_capture' as const, captureId: 'a', captureRevision: 1, sourceMode: 'auto' as const },
    autoSend: true,
  };
  const view = render(<AgentComposer {...props} starter={starter} />);
  await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue(starter.text));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '先等等，我想补充要求' } });
  view.rerender(<AgentComposer {...props} available starter={starter} />);
  await waitFor(() => expect(screen.getByRole('button', { name: '发送' })).toBeEnabled());
  expect(send).not.toHaveBeenCalled();
});

it('mounts lean ContextMeter popover in the composer toolbar, prefills /compact safely, and forwards focus instruction via /compact', async () => {
  const onSend = vi.fn();
  const onCompact = vi.fn().mockResolvedValue({
    id: 'comp-1',
    conversationId: 'conv-1',
    messageId: 'msg-comp-1',
    compactedTurns: 2,
    sourceChars: 4000,
    summaryChars: 300,
    instruction: '保留接口决策',
    summary: '## 摘要',
    createdAt: '2026-12-04T10:05:00Z',
    sequence: 5,
  });
  const tasks = [
    {
      id: 'task-1',
      status: 'completed',
      modelRequests: 2,
      toolCalls: 3,
      activeMillis: 61000,
      createdAt: '2026-12-04T10:00:00Z',
      updatedAt: '2026-12-04T10:01:00Z',
    },
    {
      id: 'task-2',
      status: 'completed',
      modelRequests: 1,
      toolCalls: 2,
      activeMillis: 2000,
      createdAt: '2026-12-04T10:02:00Z',
      updatedAt: '2026-12-04T10:03:00Z',
    },
  ] as unknown as PersonalTask[];
  render(
    <>
      <NotificationViewport />
      <AgentComposer
        scope="composer-context-meter"
        running={false}
        available
        busy={false}
        onSend={onSend}
        compactionControl={{
          scopeKey: 'conv-1',
          tasks,
          messages: [],
          hasSnapshot: true,
          compacting: false,
          onCompact,
        }}
      />
    </>,
  );
  const textbox = screen.getByRole('textbox') as HTMLTextAreaElement;
  expect(textbox).toHaveAttribute('placeholder', '输入消息…（@ 引用，/ 命令与技能）');

  // Non-empty non-/compact draft guard: clicking ghost prefill must NOT overwrite existing draft
  fireEvent.change(textbox, { target: { value: '未发送草稿' } });
  const trigger = screen.getByRole('button', { name: /上下文占用/ });
  expect(trigger).toBeEnabled();
  fireEvent.click(trigger);
  expect(screen.getByText('模型请求 3 次')).toBeVisible();
  expect(screen.getByText('工具调用 5 次')).toBeVisible();
  expect(screen.getByText('用时 01:03')).toBeVisible();
  expect(screen.getByText('2 次任务')).toBeVisible();
  expect(screen.queryByLabelText('保留重点（可选）')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '压缩上下文' })).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: '输入 /compact 压缩较早上下文' }));
  expect(textbox).toHaveValue('未发送草稿');
  expect(screen.getByText('输入框已有未发送草稿，清空后输入 /compact 即可压缩')).toBeVisible();

  // Clear draft -> clicking ghost prefill fills "/compact " and focuses textarea
  fireEvent.change(textbox, { target: { value: '' } });
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole('button', { name: '输入 /compact 压缩较早上下文' }));
  expect(textbox).toHaveValue('/compact ');
  expect(textbox).toHaveFocus();

  // Add focus instruction and submit -> calls onCompact and never leaks to onSend
  fireEvent.change(textbox, { target: { value: '/compact 保留接口决策' } });
  expect(screen.getByText('压缩上下文 · Enter 立即执行')).toBeVisible();
  expect(screen.getByText('6 / 500')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '发送' }));
  await waitFor(() => expect(onCompact).toHaveBeenCalledWith('保留接口决策'));
  expect(onSend).not.toHaveBeenCalled();
  await waitFor(() => expect(textbox).toHaveValue(''));
  expect(screen.getByText('已压缩较早上下文（涵盖 2 轮）')).toBeVisible();
});

it('intercepts /compact across running/!canCompact, __new__, >500 emojis, IME composition, and preserves text on error', async () => {
  const onSend = vi.fn();
  const onStage = vi.fn(() => true);
  const onCompact = vi.fn().mockRejectedValueOnce(new Error('服务繁忙，请稍后重试'));
  const runningTask = {
    id: 'task-run',
    status: 'running',
    modelRequests: 1,
    toolCalls: 0,
    activeMillis: 1000,
    createdAt: '2026-12-04T10:00:00Z',
    updatedAt: '2026-12-04T10:01:00Z',
  } as unknown as PersonalTask;

  // 1. Running conversation: canSupplement suppressed, submitting /compact notifies reason & never calls onSend/onStage
  const view = render(
    <>
      <NotificationViewport />
      <AgentComposer
        scope="compact-guard-running"
        running
        activeTask={{ id: 'task-run', goalRevision: 1 }}
        available
        busy={false}
        onStage={onStage}
        onSend={onSend}
        compactionControl={{
          scopeKey: 'conv-run',
          tasks: [runningTask],
          messages: [],
          hasSnapshot: true,
          compacting: false,
          onCompact,
        }}
      />
    </>,
  );
  const textbox = screen.getByRole('textbox');
  fireEvent.change(textbox, { target: { value: '/compact 保留决策' } });
  expect(screen.queryByRole('button', { name: '补充到当前任务' })).not.toBeInTheDocument();
  fireEvent.keyDown(textbox, { key: 'Enter' });
  expect(onSend).not.toHaveBeenCalled();
  expect(onStage).not.toHaveBeenCalled();
  expect(onCompact).not.toHaveBeenCalled();
  expect(screen.getAllByText(/当前有任务运行、排队或等待确认/).length).toBeGreaterThan(0);

  // 2. __new__ (no compactionControl): submitting /compact never leaks to onSend/onStage
  view.rerender(
    <>
      <NotificationViewport />
      <AgentComposer
        scope="compact-guard-new"
        running={false}
        available
        busy={false}
        onStage={onStage}
        onSend={onSend}
      />
    </>,
  );
  const newBox = screen.getByRole('textbox');
  fireEvent.change(newBox, { target: { value: '/compact ' } });
  fireEvent.click(screen.getByRole('button', { name: '发送' }));
  expect(onSend).not.toHaveBeenCalled();
  expect(onStage).not.toHaveBeenCalled();
  expect(screen.getAllByText('开始对话后可压缩上下文').length).toBeGreaterThan(0);

  // 3. > 500 Unicode surrogate-pair code points disables send and shows inline alert
  const completedTask = { ...runningTask, status: 'completed' } as unknown as PersonalTask;
  view.rerender(
    <>
      <NotificationViewport />
      <AgentComposer
        scope="compact-guard-limit"
        running={false}
        available
        busy={false}
        onStage={onStage}
        onSend={onSend}
        compactionControl={{
          scopeKey: 'conv-ok',
          tasks: [completedTask],
          messages: [],
          hasSnapshot: true,
          compacting: false,
          onCompact,
        }}
      />
    </>,
  );
  const limitBox = screen.getByRole('textbox');
  fireEvent.change(limitBox, { target: { value: `/compact ${'🚀'.repeat(501)}` } });
  const commandBar = document.querySelector('[data-slot="composer-slash-command-bar"]');
  expect(commandBar).toHaveAttribute('role', 'alert');
  expect(commandBar).toHaveTextContent('保留重点最多 500 字（当前 501 / 500）');
  expect(screen.getByRole('button', { name: '发送' })).toBeDisabled();

  // 4. IME composition guards Enter on /compact
  fireEvent.change(limitBox, { target: { value: '/compact 保留关键决策' } });
  fireEvent.compositionStart(limitBox);
  fireEvent.keyDown(limitBox, { key: 'Enter', isComposing: true, keyCode: 229 });
  expect(onCompact).not.toHaveBeenCalled();
  expect(onSend).not.toHaveBeenCalled();
  fireEvent.compositionEnd(limitBox);

  // 5. Failed onCompact preserves /compact text and shows error toast
  fireEvent.keyDown(limitBox, { key: 'Enter' });
  await waitFor(() => expect(onCompact).toHaveBeenCalledWith('保留关键决策'));
  expect(onSend).not.toHaveBeenCalled();
  expect(limitBox).toHaveValue('/compact 保留关键决策');
  expect(await screen.findByText('服务繁忙，请稍后重试')).toBeVisible();
});
