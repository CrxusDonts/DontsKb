import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ConversationForkContext } from '../../../../../src/features/personal-agent/messages/conversation-fork-menu';
import { TaskMessage } from '../../../../../src/features/personal-agent/messages/task-message';
import type { PersonalTask } from '../../../../../src/features/personal-agent/runtime/task-stream';
import * as downloads from '../../../../../src/ui/download-file';

const renderDiagram = vi.hoisted(() => vi.fn());
vi.mock('@dontskb/editor/browser/mermaid-renderer', () => ({
  renderMermaid: renderDiagram,
}));

beforeEach(() => {
  renderDiagram
    .mockReset()
    .mockResolvedValue('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><text>diagram</text></svg>');
  vi.stubGlobal(
    'URL',
    Object.assign(URL, {
      createObjectURL: vi.fn(() => 'blob:mermaid-chat'),
      revokeObjectURL: vi.fn(),
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const material = (id: string, title: string) => ({
  id,
  title,
  documentId: id,
  captureId: null,
  externalSource: null,
  revision: 2,
  sha256: 'abc',
  characters: 50,
  readCharacters: 20,
  byteSize: 50,
  card: {
    kind: 'document' as const,
    subtitle: '修订 v2',
    summary: `摘要 ${id}`,
    url: null,
    items: [],
  },
});
const materials = [material('a', '文章甲'), material('b', '文章乙')];
const task: PersonalTask = {
  id: 't',
  conversationId: 'c',
  goal: '原目标',
  goalRevision: 1,
  status: 'completed',
  modelId: 'm',

  answer:
    '[乙](dontskb-material:b) 与 [甲](dontskb-material:a)，再次[乙](dontskb-material:b)，[失效](dontskb-material:missing)',
  materials,
  usedSources: materials.map(material => ({ sourceTaskId: 'prior', material })),
  proposals: [],
  deliveries: [],
  modelRequests: 1,
  toolCalls: 2,
  activeMillis: 63000,
  historyTurns: 0,
  historyOmitted: 0,
  authorization: 1,
  plan: '',
  createdAt: '',
  updatedAt: '',
};
const read = vi.fn(async (_: string, id: string) => ({
  material: materials.find(m => m.id === id)!,
  offset: 0,
  text: `摘录 ${id}`,
  card: materials.find(m => m.id === id)!.card,
}));
const props = { task, busy: false, pending: null, save: vi.fn(async () => 'acknowledged' as const), read };
it('numbers references by first appearance, repeats numbers, maps cards without N+1 reads and opens the frozen material on demand', async () => {
  const localRead = vi.fn(async (_: string, id: string) => ({
    material: materials.find(m => m.id === id)!,
    offset: 0,
    text: `摘录 ${id}`,
    card: materials.find(m => m.id === id)!.card,
  }));
  render(<TaskMessage {...props} read={localRead} />);
  const answer = screen.getByLabelText('Agent 回答');
  expect(
    within(answer)
      .getAllByRole('button')
      .map(el => el.textContent),
  ).toEqual(['1', '2', '1']);
  expect(within(answer).getByText('失效（来源未核实）')).toBeVisible();
  const sourcesToggle = screen.getByRole('button', { name: /本回答引用了 2 份来源/ });
  expect(sourcesToggle).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByRole('region', { name: '来源' })).not.toBeInTheDocument();
  expect(localRead).not.toHaveBeenCalled();
  fireEvent.click(sourcesToggle);
  expect(sourcesToggle).toHaveAttribute('aria-expanded', 'true');
  const sources = screen.getByRole('region', { name: '来源' });
  expect(
    within(sources)
      .getAllByRole('button')
      .map(el => el.getAttribute('aria-label')),
  ).toEqual(['来源 1：文章乙 · 修订 v2', '来源 2：文章甲 · 修订 v2']);
  expect(localRead).not.toHaveBeenCalled();
  fireEvent.click(within(answer).getAllByRole('button')[0]!);
  expect(await screen.findByRole('dialog', { name: '文章乙' })).toBeVisible();
  expect(localRead).toHaveBeenCalledTimes(1);
  expect(localRead).toHaveBeenCalledWith('prior', 'b', 0, expect.any(AbortSignal));
});
it('keeps the subjects of a comparison next to their citation chips and copies portable Markdown', async () => {
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  const answer = '> [商城设计](dontskb-material:a)最多重试 3 次，[外卖设计](dontskb-material:b)最多重试 9 次。';
  render(<TaskMessage {...props} task={{ ...task, answer }} />);
  expect(screen.getByLabelText('Agent 回答')).toHaveTextContent('商城设计1最多重试 3 次，外卖设计2最多重试 9 次。');
  fireEvent.click(screen.getByRole('button', { name: '复制回答' }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith('> 商城设计最多重试 3 次，外卖设计最多重试 9 次。'));
});

it('does not display sources without materials and copies Markdown verbatim', async () => {
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  render(<TaskMessage {...props} task={{ ...task, materials: [], usedSources: [], answer: '**原文**' }} />);
  expect(screen.queryByRole('button', { name: /本回答引用了.*份来源/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('region', { name: '来源' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '复制回答' }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith('**原文**'));
});
it('opens active processing details and lets the reader collapse them', () => {
  const activeWithStep: PersonalTask = {
    ...task,
    status: 'running',
    currentAction: 'read_doc',
    activityEvents: [
      {
        schemaVersion: 2,
        eventId: 'step-1',
        conversationId: 'conv-1',
        taskId: task.id,
        sequence: 1,
        occurredAt: '2026-11-14T00:00:00Z',
        kind: 'activity',
        payload: {
          executionItem: {
            id: 'item-1',
            taskId: task.id,
            callId: 'call-1',
            kind: 'tool',
            name: 'read_doc',
            status: 'running',
            preview: '文章甲',
            outputPreview: '',
            startedAt: '2026-11-14T00:00:00Z',
            durationMillis: 0,
            revision: 1,
          },
        },
      },
    ],
  };
  const view = render(<TaskMessage {...props} task={activeWithStep} />);
  const trigger = screen
    .getByText('读取文章', { selector: '[data-slot="chain-of-thought-trigger"] span' })
    .closest('[data-slot="chain-of-thought-trigger"]')!;
  expect(trigger).toHaveAttribute('aria-expanded', 'true');
  fireEvent.click(trigger);
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  view.rerender(<TaskMessage {...props} />);
  expect(
    screen.getByText('已回复 · 1 分 3 秒', {
      selector: '[data-slot="chain-of-thought-trigger"] span',
    }),
  ).toBeVisible();
});
it('edits only queued messages inline and freezes unknown edits until reconciliation', async () => {
  const save = vi.fn(async () => 'unknown' as const);
  const view = render(<TaskMessage {...props} save={save} task={{ ...task, status: 'queued' }} />);
  fireEvent.click(screen.getByRole('button', { name: '编辑消息' }));
  const input = screen.getByRole('textbox', { name: '新的排队目标' });
  fireEvent.change(input, { target: { value: '新目标' } });
  fireEvent.click(screen.getByRole('button', { name: '保存排队目标' }));
  await waitFor(() => expect(save).toHaveBeenCalledWith('新目标'));
  expect(input).toHaveAttribute('readonly');
  fireEvent.click(screen.getByRole('button', { name: '核实上次编辑' }));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
  view.rerender(<TaskMessage {...props} />);
  expect(screen.queryByRole('button', { name: '编辑消息' })).not.toBeInTheDocument();
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
});
it('does not project candidate materials as user attachments and shows a motion-safe streaming cursor', () => {
  render(<TaskMessage {...props} task={{ ...task, status: 'running' }} />);
  expect(screen.queryByLabelText('消息关联材料')).not.toBeInTheDocument();
  expect(screen.getByLabelText('正在输出')).toHaveClass('motion-safe:animate-pulse');
});
it('does not call candidates or unverified citations sources before a verified answer arrives', () => {
  render(<TaskMessage {...props} task={{ ...task, usedSources: [], status: 'running' }} />);
  expect(screen.queryByRole('button', { name: /本回答引用了.*份来源/ })).not.toBeInTheDocument();
  expect(screen.getByText('甲（来源未核实）')).toBeVisible();
});
it('keeps the original unknown edit frozen when closing and reopening immediately', async () => {
  const save = vi.fn(async () => 'unknown' as const);
  render(<TaskMessage {...props} save={save} task={{ ...task, status: 'queued' }} />);
  fireEvent.click(screen.getByRole('button', { name: '编辑消息' }));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '未核实目标' } });
  fireEvent.click(screen.getByRole('button', { name: '保存排队目标' }));
  await screen.findByRole('button', { name: '核实上次编辑' });
  fireEvent.click(screen.getByRole('button', { name: '关闭编辑' }));
  fireEvent.click(screen.getByRole('button', { name: '编辑消息' }));
  expect(screen.getByRole('textbox')).toHaveValue('未核实目标');
  expect(screen.getByRole('textbox')).toHaveAttribute('readonly');
});
it('binds frozen edits to their goal revision and reopens the current server goal', async () => {
  const save = vi.fn(async () => 'unknown' as const);
  const view = render(<TaskMessage {...props} save={save} task={{ ...task, status: 'queued' }} />);
  fireEvent.click(screen.getByRole('button', { name: '编辑消息' }));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '旧的未知目标' } });
  fireEvent.click(screen.getByRole('button', { name: '保存排队目标' }));
  await screen.findByRole('button', { name: '核实上次编辑' });
  view.rerender(
    <TaskMessage
      {...props}
      save={save}
      task={{ ...task, status: 'queued', goalRevision: 2, goal: '服务器最新目标' }}
    />,
  );
  const close = screen.queryByRole('button', { name: '关闭编辑' });
  if (close) fireEvent.click(close);
  fireEvent.click(screen.getByRole('button', { name: '编辑消息' }));
  expect(screen.getByRole('textbox')).toHaveValue('服务器最新目标');
  expect(screen.getByRole('textbox')).not.toHaveAttribute('readonly');
  expect(save).toHaveBeenCalledOnce();
});
it('restores keyboard focus after closing the inline editor', async () => {
  render(<TaskMessage {...props} task={{ ...task, status: 'queued' }} />);
  fireEvent.click(screen.getByRole('button', { name: '编辑消息' }));
  screen.getByRole('button', { name: '关闭编辑' }).focus();
  fireEvent.click(screen.getByRole('button', { name: '关闭编辑' }));
  await waitFor(() => expect(screen.getByRole('button', { name: '编辑消息' })).toHaveFocus());
});

it.each(['footnote', 'card'])(
  'returns focus to the actual %s trigger even when pointer activation does not focus it',
  async kind => {
    render(<TaskMessage {...props} />);
    if (kind === 'card') {
      fireEvent.click(screen.getByRole('button', { name: /本回答引用了 2 份来源/ }));
    }
    const trigger =
      kind === 'footnote'
        ? screen.getAllByRole('button', { name: '引用 1：文章乙' })[0]!
        : within(screen.getByRole('region', { name: '来源' })).getAllByRole('button')[0]!;
    expect(trigger).not.toHaveFocus();
    fireEvent.click(trigger);
    await screen.findByRole('dialog', { name: '文章乙' });
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    await waitFor(() => expect(trigger).toHaveFocus());
  },
);

it('adopts a newly pending edit before reopening the hidden queued editor', async () => {
  const view = render(<TaskMessage {...props} task={{ ...task, status: 'queued' }} />);
  view.rerender(<TaskMessage {...props} task={{ ...task, status: 'queued' }} pending="另一个入口尚未核实的目标" />);
  fireEvent.click(screen.getByRole('button', { name: '编辑消息' }));
  expect(screen.getByRole('textbox')).toHaveValue('另一个入口尚未核实的目标');
  expect(screen.getByRole('textbox')).toHaveAttribute('readonly');
});

it.each(['真实回答', '```js\nconst a = 1\n```'])(
  'reports clipboard rejection after a successful copy of %s',
  async answer => {
    const writeText = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('Clipboard permission rejected'));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    render(<TaskMessage {...props} task={{ ...task, materials: [], answer }} />);
    fireEvent.click(screen.getByRole('button', { name: '复制回答' }));
    expect(await screen.findByText('已复制', { exact: true })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '复制回答' }));
    expect(await screen.findByText('复制失败，请重试', { exact: true })).toBeVisible();
    expect(screen.queryByText('已复制', { exact: true })).not.toBeInTheDocument();
    expect(writeText).toHaveBeenNthCalledWith(2, answer);
  },
);

it('keeps completed reasoning available inline during the reply', () => {
  const activityEvents = ['先读材料。', '再准备提案。'].map((text, index) => ({
    schemaVersion: 2 as const,
    eventId: `think-${index}`,
    conversationId: 'c',
    taskId: 't',
    sequence: index + 1,
    occurredAt: '',
    kind: 'thinking_delta' as const,
    payload: { text },
  }));
  const view = render(<TaskMessage {...props} task={{ ...task, status: 'running', activityEvents }} />);
  const outerTrigger = screen.getByText('正在回复', { selector: '[data-slot="chain-of-thought-trigger"] span' });
  expect(outerTrigger.closest('[data-slot="chain-of-thought-trigger"]')).toHaveAttribute('aria-expanded', 'true');
  const thinkingTrigger = screen.getByText('思考过程').closest('[data-slot="reasoning-trigger"]')!;
  expect(thinkingTrigger).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(thinkingTrigger);
  expect(thinkingTrigger).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByText('先读材料。再准备提案。')).toBeVisible();
  view.rerender(<TaskMessage {...props} />);
  expect(screen.queryByText('思考过程')).not.toBeInTheDocument();
});
it.each([
  ['read_doc', '读取文章'],
  ['write_doc', '写入文章'],
  ['edit_doc', '修改文章'],
  ['render_diagram', '渲染图表'],
  ['read_file', '读取文件'],
  ['write_file', '编写代码文件'],
  ['edit_file', '修改代码文件'],
  ['execute', '运行代码'],
  ['publish_output', '发布产物'],
  ['search', '搜索知识库'],
  ['read_ref', '读取引用材料'],
  ['web_search', '搜索互联网'],
  ['web_fetch', '提取网页'],
  ['ask_user', '向用户确认'],
  ['delegate_tasks', '分派子任务'],
  ['manage_schedule', '管理定时计划'],
  ['load_skill', '加载技能'],
  ['memory', '个人记忆'],
  ['mcp_discover', '查看外部服务'],
  ['mcp_call', '调用外部服务'],
  ['unknown_tool', '工具操作'],
])('renders the execution label for %s', (currentAction, label) => {
  render(<TaskMessage {...props} task={{ ...task, status: 'running', answer: '', materials: [], currentAction }} />);
  fireEvent.click(within(screen.getByRole('group', { name: '执行步骤' })).getByText(label, { exact: true }));
  expect(screen.getByText(label, { exact: true })).toBeVisible();
});

it('streams public thinking deltas in the conversation', () => {
  const active: PersonalTask = {
    ...task,
    status: 'running',
    answer: '',

    materials: [],
    currentAction: 'model',
    activityEvents: [],
  };
  const view = render(<TaskMessage {...props} task={active} />);
  expect(screen.getByText('思考中')).toBeVisible();
  const first = {
    schemaVersion: 2 as const,
    eventId: 'first',
    conversationId: 'c',
    taskId: 't',
    sequence: 1,
    occurredAt: '',
    kind: 'thinking_delta' as const,
    payload: { text: '第一段正在到达。' },
  };
  view.rerender(<TaskMessage {...props} task={{ ...active, activityEvents: [first] }} />);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByText('正在思考…')).toHaveAttribute('role', 'status');
  expect(screen.getByText('第一段正在到达。')).toBeVisible();
  expect(screen.queryByText('等待模型响应…')).not.toBeInTheDocument();
  view.rerender(
    <TaskMessage
      {...props}
      task={{
        ...active,
        activityEvents: [first, { ...first, eventId: 'second', sequence: 2, payload: { text: '第二段继续到达。' } }],
      }}
    />,
  );
  expect(screen.getByText('第一段正在到达。第二段继续到达。')).toBeVisible();
});
it('breaks long Chinese paragraphs at sentence boundaries while preserving inline code and copy source', async () => {
  const sentence = '这是保留原始含义的长篇说明，需要有舒适的段落层次，阅读过程不能挤成一整块文字。';
  const answer = sentence.repeat(4) + '`needs_correction`' + sentence.repeat(4);
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  render(<TaskMessage {...props} task={{ ...task, materials: [], answer }} />);
  expect(screen.getByLabelText('Agent 回答').querySelectorAll('p').length).toBeGreaterThan(1);
  expect(screen.getByText('needs_correction', { selector: 'code' })).toBeVisible();
  expect(screen.getByLabelText('Agent 回答').textContent?.replaceAll('\n', '')).toBe(answer.replaceAll('`', ''));
  fireEvent.click(screen.getByRole('button', { name: '复制回答' }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith(answer));
});

it('keeps interrupted text in the process history until the task supplies an answer', () => {
  const interrupted = { ...task };
  delete interrupted.answer;
  render(
    <TaskMessage
      {...props}
      task={{
        ...interrupted,
        status: 'blocked',
        blocker: 'model_stream_interrupted',
        currentMessageId: 'partial',
        currentText: '未完成的一句',
      }}
    />,
  );
  expect(screen.getByText('未完成的一句')).toBeVisible();
  expect(screen.queryByLabelText('Agent 回答')).toBeNull();
  expect(screen.queryByRole('button', { name: '复制回答' })).toBeNull();
});

it('keeps current response separate from earlier execution commentary', () => {
  const value = {
    ...task,
    status: 'running',
    currentAction: 'model',
    answer: null,
    currentMessageId: 'live-response',
    currentText: '现在的正文。',
  } as unknown as PersonalTask;
  render(<TaskMessage {...props} task={value} />);
  expect(screen.getByLabelText('Agent 回答')).toHaveTextContent('现在的正文。');
  expect(screen.getByLabelText('Agent 回答')).not.toHaveTextContent('旧执行说明');
});
it('keeps the confirmed article primary and opens the exact file from a collapsed ten-file list', () => {
  const openFile = vi.fn();
  const outputs = Array.from({ length: 10 }, (_, i) => {
    const fileName = `fig${Math.floor(i / 2) + 1}.${i % 2 ? 'html' : 'png'}`;
    return {
      id: `o-${i}`,
      fileName,
      relativePath: 'outputs/' + fileName,
      workspacePath: '/workspace/outputs/' + fileName,
      role: 'output' as const,
      sourceKind: 'explicit' as const,
      contentType: i % 2 ? 'text/html' : 'image/png',
      version: 1,
      size: 128,
      sha256: String(i).repeat(64),
      assetId: 'a-' + i,
      createdAt: '',
      updatedAt: '',
    };
  });
  const documentDelivery = {
    kind: 'document_edit' as const,
    required: true,
    status: 'delivered' as const,
    label: '同一操作的交付',
    deliveryId: 'edit',
    receiptOperationId: 'receipt',
    ref: { refType: 'document' as const, documentId: 'article', revision: 5 },
  };
  const proposal = {
    kind: 'document_edit' as const,
    targetId: 'article',
    goalRevision: 1,
    baseRevision: 4,
    taskId: task.id,
    id: 'proposal',
    summary: '合成文章',
    digest: '',
    expiresAt: '',
    status: 'applied' as const,
    deliveryId: 'edit',
    receipt: {
      action: 'document_edit' as const,
      operationId: 'receipt',
      targetId: 'article',
      revision: 5,
      resultHash: 'hash',
      changedBlockIds: [],
    },
  };
  render(
    <TaskMessage
      {...props}
      task={{
        ...task,
        workspaceOutputs: outputs,
        proposals: [proposal],
        deliveries: [
          documentDelivery,
          { ...documentDelivery, deliveryId: 'other', receiptOperationId: 'different-receipt', label: '另一次交付' },
        ],
      }}
      articleProposals={<a href="/documents/article">合成文章</a>}
      onOpenWorkspaceOutput={openFile}
    />,
  );
  expect(screen.queryByText('同一操作的交付')).toBeNull();
  expect(screen.getByText('另一次交付')).toBeVisible();
  const files = screen.getByRole('button', { name: '工作区文件 (10)' });
  expect(files).toHaveAttribute('aria-expanded', 'false');
  expect(
    screen.getByRole('link', { name: '合成文章' }).compareDocumentPosition(files) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(screen.queryByRole('button', { name: /fig4.html/ })).toBeNull();
  fireEvent.click(files);
  fireEvent.click(screen.getByRole('button', { name: /fig4.html/ }));
  expect(openFile).toHaveBeenCalledWith({
    kind: 'output',
    taskId: task.id,
    id: 'o-7',
    version: 1,
    sha256: '7'.repeat(64),
  });
  expect(files.parentElement).not.toHaveTextContent('附件');
});

it('keeps a delivered older output version openable without awarding its receipt to the head of the same path', () => {
  const openFile = vi.fn();
  const now = '2026-12-01T02:00:00Z';
  const output = {
    id: 'chart',
    fileName: 'chart.html',
    relativePath: 'outputs/chart.html',
    workspacePath: '/workspace/outputs/chart.html',
    role: 'output' as const,
    sourceKind: 'explicit' as const,
    contentType: 'text/html',
    version: 3,
    size: 5,
    sha256: '3'.repeat(64),
    assetId: 'new-bytes',
    createdAt: now,
    updatedAt: now,
  };
  render(
    <TaskMessage
      {...props}
      task={{
        ...task,
        workspaceOutputs: [output],
        deliveries: [
          {
            kind: 'output',
            status: 'delivered',
            required: true,
            label: '图表',
            deliveryId: 'd',
            ref: {
              refType: 'output',
              sourceTaskId: task.id,
              outputId: output.id,
              version: 2,
              relativePath: output.relativePath,
              sha256: '2'.repeat(64),
            },
          },
        ],
      }}
      onOpenWorkspaceOutput={openFile}
    />,
  );
  const cards = screen.getAllByRole('button', { name: /chart\.html/ });
  expect(cards).toHaveLength(2);
  fireEvent.click(cards[0]!);
  expect(openFile).toHaveBeenLastCalledWith({
    kind: 'output',
    taskId: task.id,
    id: 'chart',
    version: 2,
    sha256: '2'.repeat(64),
  });
  expect(cards[1]).not.toHaveTextContent('已交付');
  fireEvent.click(cards[1]!);
  expect(openFile).toHaveBeenLastCalledWith({
    kind: 'output',
    taskId: task.id,
    id: 'chart',
    version: 3,
    sha256: '3'.repeat(64),
  });
});

it('renders delivered outputs and draft badges BEFORE unfulfilled delivery gaps and replaces blunt failure copy', () => {
  const resume = vi.fn();
  const onOpenWorkspaceOutput = vi.fn();
  const now = '2026-11-24T00:00:00Z';
  render(
    <TaskMessage
      {...props}
      resume={resume}
      onOpenWorkspaceOutput={onOpenWorkspaceOutput}
      task={{
        ...task,
        materials: [],
        usedSources: [],
        status: 'blocked',
        blocker: 'partial_delivery',
        canResume: true,
        answer: '已完成访谈摘要并导出分析报告，图表仍需补齐。',
        workspaceOutputs: [
          {
            id: 'out-summary',
            relativePath: 'outputs/summary.md',
            workspacePath: '/home/user/workspace/outputs/summary.md',
            fileName: 'summary.md',
            role: 'output',
            contentType: 'text/markdown',
            size: 1024,
            sha256: 'a'.repeat(64),
            assetId: 'asset-summary',
            sourceKind: 'explicit',
            version: 2,
            parentOutputId: 'out-summary-v1',
            createdAt: now,
            updatedAt: now,
          },
          {
            id: 'out-draft',
            relativePath: 'outputs/chart_draft.html',
            workspacePath: '/home/user/workspace/outputs/chart_draft.html',
            fileName: 'chart_draft.html',
            role: 'output',
            contentType: 'text/html',
            size: 512,
            sha256: 'b'.repeat(64),
            assetId: 'asset-draft',
            sourceKind: 'auto_scan',
            version: 1,
            parentOutputId: null,
            createdAt: now,
            updatedAt: now,
          },
        ],
        deliveries: [
          {
            deliveryId: 'd-1',
            kind: 'output',
            label: 'summary.md',
            required: true,
            status: 'delivered',
            ref: {
              refType: 'output',
              sourceTaskId: 't',
              outputId: 'out-summary',
              version: 2,
              sha256: 'a'.repeat(64),
              relativePath: 'outputs/summary.md',
            },
            reason: null,
            nextAction: null,
            receiptOperationId: null,
          },
          {
            deliveryId: 'd-2',
            kind: 'output',
            label: 'chart_draft.html',
            required: true,
            status: 'draft',
            ref: {
              refType: 'output',
              sourceTaskId: 't',
              outputId: 'out-draft',
              version: 1,
              sha256: 'b'.repeat(64),
              relativePath: 'outputs/chart_draft.html',
            },
            reason: 'output_unpublished',
            nextAction: 'publish_workspace_output',
            receiptOperationId: null,
          },
        ],
      }}
    />,
  );
  const answerNode = screen.getByLabelText('Agent 回答');
  const artifactsSection = screen.getByRole('region', { name: '任务产物' });
  const banner = document.querySelector('[data-slot="task-banner"]')!;

  // Delivered prose & artifact entry cards appear BEFORE the gap banner in DOM order
  expect(answerNode.compareDocumentPosition(artifactsSection) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(artifactsSection.compareDocumentPosition(banner) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

  const summaryCard = within(artifactsSection).getByRole('button', { name: /summary\.md/ });
  expect(summaryCard).toHaveTextContent('Markdown 文档');
  expect(summaryCard).not.toHaveTextContent('v2');
  expect(summaryCard).not.toHaveTextContent('已交付');
  expect(summaryCard).not.toHaveTextContent('1 KB');

  const draftCard = within(artifactsSection).getByRole('button', { name: /chart_draft\.html/ });
  expect(draftCard).not.toHaveTextContent('v1');
  expect(draftCard).toHaveTextContent('草稿');
  expect(within(artifactsSection).queryByRole('button', { name: /任务文件/ })).not.toBeInTheDocument();

  expect(banner).toHaveTextContent('已完成部分交付成果，其余项目仍待继续处理。');
  const gaps = within(banner as HTMLElement).getByRole('list', { name: '未完成交付项' });
  expect(gaps).toHaveTextContent('chart_draft.html');
  expect(gaps).toHaveTextContent('文件尚未正式发布。');
  expect(gaps).not.toHaveTextContent('summary.md');
  expect(banner).not.toHaveTextContent(/下一步|publish_workspace_output/);
  expect(screen.queryByText('这次还没有完成目标。')).not.toBeInTheDocument();

  fireEvent.click(summaryCard);
  expect(onOpenWorkspaceOutput).toHaveBeenCalledWith({
    kind: 'output',
    taskId: task.id,
    id: 'out-summary',
    version: 2,
    sha256: 'a'.repeat(64),
  });
  fireEvent.click(within(banner as HTMLElement).getByRole('button', { name: '继续任务' }));
  expect(resume).toHaveBeenCalledOnce();
});

it('presents a blocked budget limit without technical status language while keeping available answer', () => {
  render(
    <TaskMessage
      {...props}
      task={{
        ...task,
        status: 'blocked',
        blocker: 'agent_budget_exhausted',
        answer: '已整理现有资料',
        deliveries: [],
      }}
    />,
  );
  expect(screen.getByText('已整理现有资料')).toBeVisible();
  expect(screen.getByText('本次处理已达到执行上限，当前结果已保留。')).toBeVisible();
  expect(screen.queryByText(/执行预算|受阻|框架/)).not.toBeInTheDocument();
});

it('renders clickable versioned sourceRef badges for active modification and settled lineage', () => {
  const onOpenWorkRef = vi.fn();
  const sourceRef = {
    ref: {
      refType: 'output' as const,
      sourceTaskId: 'task-prev',
      outputId: 'out-v2',
      version: 2,
      sha256: 'c'.repeat(64),
      relativePath: 'outputs/interview.md',
    },
    title: '访谈纪要',
    versionLabel: 'v2',
    status: 'output',
    sourceTaskId: 'task-prev',
    goalRevision: 1,
    touchedAt: '2026-11-24T00:00:00Z',
  };
  const view = render(
    <TaskMessage
      {...props}
      onOpenWorkRef={onOpenWorkRef}
      task={{ ...task, status: 'running', sourceRef, reworkOfTaskId: 'task-prev' }}
    />,
  );
  const activeBadge = screen.getByRole('button', { name: /正在修改《访谈纪要》v2/ });
  expect(activeBadge).toHaveAttribute('data-slot', 'source-ref-badge');
  expect(activeBadge).toHaveTextContent('返工');
  fireEvent.click(activeBadge);
  expect(onOpenWorkRef).toHaveBeenCalledWith(sourceRef.ref);

  view.rerender(
    <TaskMessage
      {...props}
      onOpenWorkRef={onOpenWorkRef}
      task={{ ...task, status: 'completed', sourceRef, reworkOfTaskId: null }}
    />,
  );
  expect(screen.getByRole('button', { name: '基于《访谈纪要》v2' })).toBeVisible();
});

it('does not repeat a closed message as the current response', () => {
  const { answer: _answer, ...withoutAnswer } = task;
  render(
    <TaskMessage
      {...props}
      task={{
        ...withoutAnswer,
        status: 'running',

        messageHistory: { snapshotSequence: 3, items: [{ id: 'old', text: '旧消息' }] },
      }}
    />,
  );
  expect(screen.queryByLabelText('Agent 回答')).not.toBeInTheDocument();
});

it('renders all MaterialCardKind variants without N+1 reads and opens structured card details in MaterialViewer', async () => {
  const cardMaterials = [
    {
      id: 'm-doc',
      title: '架构文档',
      documentId: 'doc-1',
      captureId: null,
      externalSource: null,
      revision: 3,
      sha256: '111',
      characters: 300,
      readCharacters: 300,
      byteSize: 300,
      card: { kind: 'document' as const, subtitle: '修订 v3', summary: '文档摘要内容', url: null, items: [] },
    },
    {
      id: 'm-cap',
      title: '灵感收集',
      documentId: null,
      captureId: 'cap-1',
      externalSource: null,
      revision: 1,
      sha256: '222',
      characters: 120,
      readCharacters: 120,
      byteSize: 120,
      card: { kind: 'capture' as const, subtitle: '收集卡片', summary: '卡片摘要内容', url: null, items: [] },
    },
    {
      id: 'm-search',
      title: 'Tavily 网络搜索',
      documentId: null,
      captureId: null,
      externalSource: 'tavily',
      revision: 1,
      sha256: '333',
      characters: 500,
      readCharacters: 500,
      byteSize: 500,
      card: {
        kind: 'web_search' as const,
        subtitle: 'gist.github.com · 2 个来源',
        summary: 'PiAgent uses a concise tool loop and workspace sandbox.',
        url: 'https://gist.github.com/dabit3/e97dbfe',
        items: [
          {
            title: 'PiAgent Architecture',
            url: 'https://gist.github.com/dabit3/e97dbfe',
            domain: 'gist.github.com',
            snippet: 'Concise tool loop and workspace sandbox.',
          },
          {
            title: 'Unsafe Link Item',
            url: 'javascript:alert(1)',
            domain: 'evil.example',
            snippet: 'Should not render as clickable anchor.',
          },
        ],
      },
    },
    {
      id: 'm-page',
      title: '网页正文提取',
      documentId: null,
      captureId: null,
      externalSource: 'tavily',
      revision: 1,
      sha256: '444',
      characters: 400,
      readCharacters: 400,
      byteSize: 400,
      card: {
        kind: 'web_page' as const,
        subtitle: 'docs.example.com',
        summary: '单页正文摘要',
        url: 'https://docs.example.com/guide',
        items: [],
      },
    },
    {
      id: 'm-mcp',
      title: 'GitHub Issues 查询',
      documentId: null,
      captureId: null,
      externalSource: 'mcp:github',
      revision: 1,
      sha256: '555',
      characters: 260,
      readCharacters: 260,
      byteSize: 260,
      card: {
        kind: 'mcp' as const,
        subtitle: 'github · list_issues',
        summary: '共返回 3 条开放问题',
        url: null,
        items: [],
      },
    },
    {
      id: 'm-text',
      title: '纯文本材料',
      documentId: null,
      captureId: null,
      externalSource: null,
      revision: 1,
      sha256: '666',
      characters: 80,
      readCharacters: 80,
      byteSize: 80,
      card: { kind: 'text' as const, subtitle: null, summary: '纯文本摘要信息', url: null, items: [] },
    },
  ];

  const cardRead = vi.fn(async (_taskId: string, materialId: string) => {
    const found = cardMaterials.find(m => m.id === materialId)!;
    return {
      material: found,
      offset: 0,
      text: `RAW_FROZEN_TEXT:${materialId}`,
      card: found.card,
    };
  });

  render(
    <TaskMessage
      {...props}
      read={cardRead}
      task={{
        ...task,
        answer: '综合参考[搜索](dontskb-material:m-search)。',
        materials: cardMaterials,
        usedSources: cardMaterials.map(material => ({ sourceTaskId: 't', material })),
      }}
    />,
  );

  expect(cardRead).not.toHaveBeenCalled();

  const toggle = screen.getByRole('button', { name: /本回答引用了 6 份来源/ });
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByRole('region', { name: '来源' })).not.toBeInTheDocument();

  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  const sources = screen.getByRole('region', { name: '来源' });

  const buttons = within(sources).getAllByRole('button', { name: /^来源 \d+：/ });
  expect(buttons.map(btn => btn.getAttribute('aria-label'))).toEqual([
    '来源 1：Tavily 网络搜索 · gist.github.com · 2 个来源',
    '来源 2：架构文档 · 修订 v3',
    '来源 3：灵感收集 · 收集卡片',
    '来源 4：网页正文提取 · docs.example.com',
    '来源 5：GitHub Issues 查询 · github · list_issues',
    '来源 6：纯文本材料',
  ]);
  expect(within(sources).getByText('gist.github.com · 2 个来源')).toBeVisible();
  expect(within(sources).getByText('docs.example.com')).toBeVisible();
  expect(within(sources).getByText('GitHub Issues 查询')).toBeVisible();
  expect(within(sources).getByText('纯文本材料')).toBeVisible();

  fireEvent.click(within(sources).getByRole('button', { name: /Tavily 网络搜索/ }));
  const dialog = await screen.findByRole('dialog', { name: 'Tavily 网络搜索' });
  expect(cardRead).toHaveBeenCalledTimes(1);
  expect(within(dialog).getByText('PiAgent uses a concise tool loop and workspace sandbox.')).toBeVisible();
  expect(within(dialog).getByText('PiAgent Architecture')).toBeVisible();
  expect(within(dialog).getByRole('link', { name: '打开链接' })).toHaveAttribute(
    'href',
    'https://gist.github.com/dabit3/e97dbfe',
  );
  const itemLink = within(dialog).getByRole('link', { name: '打开原网页' });
  expect(itemLink).toHaveAttribute('href', 'https://gist.github.com/dabit3/e97dbfe');
  expect(itemLink).toHaveAttribute('rel', 'noopener noreferrer');
  expect(within(dialog).getAllByRole('link', { name: '打开原网页' })).toHaveLength(1);
  expect(within(dialog).getByText('Unsafe Link Item')).toBeVisible();

  const rawSummary = within(dialog).getByText('查看冻结原文');
  expect(rawSummary.closest('details')).not.toHaveAttribute('open');
  fireEvent.click(rawSummary);
  expect(rawSummary.closest('details')).toHaveAttribute('open');
  expect(within(dialog).getByLabelText('冻结原文')).toHaveTextContent('RAW_FROZEN_TEXT:m-search');
});

it('falls back cleanly to frozen revision when legacy material.card is null without issuing read calls', () => {
  const legacyMaterial = {
    id: 'legacy-1',
    title: '历史外部材料',
    documentId: null,
    captureId: null,
    externalSource: 'tavily',
    revision: 4,
    sha256: 'old',
    characters: 200,
    readCharacters: 200,
    byteSize: 200,
    card: null,
  };
  const legacyRead = vi.fn(async () => ({
    material: legacyMaterial,
    offset: 0,
    text: '{"sources":[{"url":"https://example.com"}]}',
    card: null,
  }));

  render(
    <TaskMessage
      {...props}
      read={legacyRead}
      task={{
        ...task,
        answer: '参考[历史](dontskb-material:legacy-1)。',
        materials: [legacyMaterial],
        usedSources: [{ sourceTaskId: 't', material: legacyMaterial }],
      }}
    />,
  );

  expect(legacyRead).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: /本回答引用了 1 份来源/ }));
  const sources = screen.getByRole('region', { name: '来源' });
  expect(within(sources).getByRole('button', { name: '来源 1：历史外部材料' })).toHaveTextContent('历史外部材料');
  expect(sources.textContent).not.toContain('{"sources"');
});

it('collapses many legacy Tavily sources into one compact disclosure and strips vendor prefix when expanded', async () => {
  const legacyMany = Array.from({ length: 12 }, (_, index) => ({
    id: `tavily-${index + 1}`,
    title: index % 2 === 0 ? 'Tavily 网络搜索' : 'Tavily 网页正文',
    documentId: null,
    captureId: null,
    externalSource: 'tavily',
    revision: 1,
    sha256: `sha-${index + 1}`,
    characters: (index + 1) * 1000,
    readCharacters: (index + 1) * 1000,
    byteSize: (index + 1) * 1000,
    card: null,
  }));
  const manyRead = vi.fn(async (_taskId: string, materialId: string) => ({
    material: legacyMany.find(item => item.id === materialId)!,
    offset: 0,
    text: `内容 ${materialId}`,
    card: null,
  }));

  render(
    <TaskMessage
      {...props}
      read={manyRead}
      task={{
        ...task,
        status: 'completed',
        answer: '已核对这些来源。',
        materials: legacyMany,
        usedSources: legacyMany.map(material => ({ sourceTaskId: 't', material })),
      }}
    />,
  );

  const toggle = screen.getByRole('button', { name: /本回答引用了 12 份来源/ });
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByRole('region', { name: '来源' })).not.toBeInTheDocument();

  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  const sources = screen.getByRole('region', { name: '来源' });
  const rows = within(sources).getAllByRole('button', { name: /^来源 \d+：/ });
  expect(rows).toHaveLength(12);
  expect(rows[0]).toHaveTextContent('网络搜索');
  expect(rows[0]).toHaveTextContent('1,000 字');
  expect(rows[0]!.textContent).not.toContain('Tavily');
  expect(rows[1]).toHaveTextContent('网页正文');
  expect(rows[1]).toHaveTextContent('2,000 字');

  fireEvent.click(rows[0]!);
  expect(await screen.findByRole('dialog', { name: 'Tavily 网络搜索' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '关闭' }));
  await waitFor(() => expect(rows[0]).toHaveFocus());
});

it('renders a user turn, fenced code actions, the current output preview and answer actions', async () => {
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  const now = '2026-11-20T00:00:00Z';
  render(
    <TaskMessage
      {...props}
      isLatest
      triggerMessage={
        { id: 'input', role: 'user', content: '原目标' } as NonNullable<
          React.ComponentProps<typeof TaskMessage>['triggerMessage']
        >
      }
      activeWorkspaceOutput={{ kind: 'output', taskId: task.id, id: 'out-svg', version: 1 }}
      onOpenWorkspaceOutput={vi.fn()}
      task={{
        ...task,
        materials: [],
        usedSources: [],
        answer: '示例代码：\n\n```python\nprint("hello")\n```',
        workspaceOutputs: [
          {
            id: 'out-svg',
            relativePath: 'outputs/arch.svg',
            workspacePath: '/home/user/workspace/outputs/arch.svg',
            fileName: 'arch.svg',
            role: 'output',
            contentType: 'image/svg+xml',
            size: 24576,
            sha256: 'a'.repeat(64),
            assetId: 'asset-svg',
            sourceKind: 'explicit',
            version: 1,
            createdAt: now,
            updatedAt: now,
          },
        ],
      }}
    />,
  );

  const userBubble = screen.getByText('原目标');
  expect(userBubble.closest('[data-slot=message]')).toHaveAttribute('data-from', 'user');

  const answer = screen.getByLabelText('Agent 回答');
  expect(within(answer).getByText('python')).toBeVisible();
  const wrapToggle = within(answer).getByRole('button', { name: '自动换行' });
  const pre = within(answer).getByText('print("hello")').closest('pre')!;
  const container = pre.parentElement!;
  expect(container).toHaveAttribute('data-block-variant', 'code');
  expect(container).toHaveAttribute('data-slot', 'code-block');
  expect(wrapToggle).toHaveAttribute('aria-pressed', 'false');
  expect(pre).toHaveAttribute('data-wrapped', 'false');
  fireEvent.click(wrapToggle);
  expect(wrapToggle).toHaveAttribute('aria-pressed', 'true');
  expect(pre).toHaveAttribute('data-wrapped', 'true');
  const copyButton = within(answer).getByRole('button', { name: '复制代码' });
  expect(copyButton).toBeEnabled();
  fireEvent.click(copyButton);
  await waitFor(() => expect(writeText).toHaveBeenCalledWith('print("hello")'));
  expect(within(answer).getByRole('button', { name: '已复制' })).toBeVisible();

  const card = within(screen.getByRole('region', { name: '任务产物' })).getByRole('button', { name: /arch\.svg/ });
  expect(card).toHaveAttribute('data-slot', 'artifact-entry-card');
  expect(card).toHaveAttribute('aria-pressed', 'true');
  expect(card).toHaveTextContent('SVG 矢量图');
  expect(card).toHaveTextContent('预览中');

  const copyBar = screen.getByRole('button', { name: '复制回答' }).parentElement!;
  expect(copyBar).toHaveAttribute('data-slot', 'message-actions');
});

it('shows only primary deliverables in chat output chips and hides auto-scanned scratch scripts', () => {
  const now = '2026-11-20T00:00:00Z';
  const onOpenWorkspaceOutput = vi.fn();
  render(
    <TaskMessage
      {...props}
      onOpenWorkspaceOutput={onOpenWorkspaceOutput}
      task={{
        ...task,
        materials: [],
        usedSources: [],
        workspaceOutputs: [
          {
            id: 'out-png',
            relativePath: 'outputs/piagent_architecture.png',
            workspacePath: '/home/user/workspace/outputs/piagent_architecture.png',
            fileName: 'piagent_architecture.png',
            role: 'output',
            contentType: 'image/png',
            size: 4096,
            sha256: 'a'.repeat(64),
            assetId: 'asset-png',
            sourceKind: 'auto_scan',
            version: 1,
            createdAt: now,
            updatedAt: now,
          },
          {
            id: 'src-scratch',
            relativePath: 'draw_arch.py',
            workspacePath: '/home/user/workspace/draw_arch.py',
            fileName: 'draw_arch.py',
            role: 'source',
            contentType: 'text/x-python',
            size: 120,
            sha256: 'b'.repeat(64),
            assetId: 'asset-py',
            sourceKind: 'auto_scan',
            version: 1,
            createdAt: now,
            updatedAt: now,
          },
          {
            id: 'src-explicit',
            relativePath: 'script_export.py',
            workspacePath: '/home/user/workspace/script_export.py',
            fileName: 'script_export.py',
            role: 'source',
            contentType: 'text/x-python',
            size: 240,
            sha256: 'c'.repeat(64),
            assetId: 'asset-py2',
            sourceKind: 'explicit',
            version: 1,
            createdAt: now,
            updatedAt: now,
          },
        ],
      }}
    />,
  );

  const outputSection = screen.getByRole('region', { name: '任务产物' });
  expect(within(outputSection).getByRole('button', { name: /script_export\.py/ })).toBeVisible();
  expect(within(outputSection).queryByRole('button', { name: /任务文件/ })).not.toBeInTheDocument();
  expect(within(outputSection).queryByText(/draw_arch\.py/)).not.toBeInTheDocument();

  const workspaceFilesTrigger = within(outputSection).getByRole('button', { name: '工作区文件 (2)' });
  fireEvent.click(workspaceFilesTrigger);
  expect(within(outputSection).getByRole('button', { name: /piagent_architecture\.png/ })).toBeVisible();
  expect(within(outputSection).getByRole('button', { name: /draw_arch\.py/ })).toBeVisible();

  fireEvent.click(within(outputSection).getByRole('button', { name: /piagent_architecture\.png/ }));
  expect(onOpenWorkspaceOutput).toHaveBeenCalledWith({
    kind: 'output',
    taskId: task.id,
    id: 'out-png',
    version: 1,
    sha256: 'a'.repeat(64),
  });
});

it('renders one-click document reflow buttons on completed answers with status feedback', () => {
  const onInsertToDocument = vi.fn();
  const onCreatePageFromAnswer = vi.fn();
  const view = render(
    <TaskMessage
      {...props}
      isLatest
      canReplaceSelection
      onInsertToDocument={onInsertToDocument}
      onCreatePageFromAnswer={onCreatePageFromAnswer}
      task={{ ...task, status: 'completed', materials: [], usedSources: [], answer: '## 优化结果\n\n更清晰的表达。' }}
    />,
  );

  fireEvent.click(screen.getByRole('button', { name: '插入光标' }));
  expect(onInsertToDocument).toHaveBeenLastCalledWith('## 优化结果\n\n更清晰的表达。', 'cursor');
  expect(screen.getByText('已插入')).toBeVisible();

  fireEvent.click(screen.getByRole('button', { name: '追加文末' }));
  expect(onInsertToDocument).toHaveBeenLastCalledWith('## 优化结果\n\n更清晰的表达。', 'append');

  fireEvent.click(screen.getByRole('button', { name: '替换选区' }));
  expect(onInsertToDocument).toHaveBeenLastCalledWith('## 优化结果\n\n更清晰的表达。', 'replace');

  fireEvent.click(screen.getByRole('button', { name: '存为新页' }));
  expect(onCreatePageFromAnswer).toHaveBeenCalledWith('## 优化结果\n\n更清晰的表达。');
  expect(screen.getByText('已存为新页')).toBeVisible();

  // Hide replace button when not triggered from selection
  view.rerender(
    <TaskMessage
      {...props}
      isLatest
      canReplaceSelection={false}
      onInsertToDocument={onInsertToDocument}
      onCreatePageFromAnswer={onCreatePageFromAnswer}
      task={{ ...task, status: 'completed', materials: [], usedSources: [], answer: '## 优化结果\n\n更清晰的表达。' }}
    />,
  );
  expect(screen.queryByRole('button', { name: '替换选区' })).not.toBeInTheDocument();

  // Hide reflow buttons while streaming
  view.rerender(
    <TaskMessage
      {...props}
      isLatest
      canReplaceSelection
      onInsertToDocument={onInsertToDocument}
      onCreatePageFromAnswer={onCreatePageFromAnswer}
      task={{ ...task, status: 'running', materials: [], usedSources: [], answer: '正在生成…' }}
    />,
  );
  expect(screen.queryByRole('button', { name: '插入光标' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '存为新页' })).not.toBeInTheDocument();
});

it('locks reflow actions while pending and surfaces an alert on rejection', async () => {
  let rejectInsert!: (error: Error) => void;
  const onInsertToDocument = vi.fn(
    () =>
      new Promise<void>((_resolve, reject) => {
        rejectInsert = reject;
      }),
  );
  render(
    <TaskMessage
      {...props}
      isLatest
      canReplaceSelection
      onInsertToDocument={onInsertToDocument}
      onCreatePageFromAnswer={vi.fn()}
      task={{ ...task, status: 'completed', materials: [], usedSources: [], answer: '生成段落' }}
    />,
  );

  const cursorBtn = screen.getByRole('button', { name: '插入光标' });
  const appendBtn = screen.getByRole('button', { name: '追加文末' });
  fireEvent.click(cursorBtn);
  expect(cursorBtn).toBeDisabled();
  expect(appendBtn).toBeDisabled();
  fireEvent.click(appendBtn);
  expect(onInsertToDocument).toHaveBeenCalledTimes(1);

  rejectInsert(new Error('写入文档失败'));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('写入文档失败'));
  expect(cursorBtn).toBeEnabled();
});

it('keeps interim closed prose visible as calm Markdown during waiting_confirmation and does not blank active currentMessageId during tools', () => {
  const { answer: _answer, ...withoutAnswer } = task;
  const view = render(
    <TaskMessage
      {...props}
      task={{
        ...withoutAnswer,
        status: 'waiting_confirmation',
        currentAction: 'ask_user',
        closedMessages: [{ id: 'c1', text: '我先检索了 **两篇笔记**，需要确认输出格式。' }],
      }}
    />,
  );
  const interim = document.querySelector('[data-slot="interim-prose"]') as HTMLElement;
  expect(interim).toBeInTheDocument();
  expect(within(interim).getByText('两篇笔记').closest('strong')).not.toBeNull();
  expect(screen.queryByLabelText('Agent 回答')).not.toBeInTheDocument();

  // Active currentMessageId keeps streaming even when currentAction transitions to a tool
  view.rerender(
    <TaskMessage
      {...props}
      task={{
        ...withoutAnswer,
        status: 'running',
        currentAction: 'search_knowledge',
        currentMessageId: 'live-2',
        currentText: '正在继续核对第三篇。',
        closedMessages: [{ id: 'c1', text: '前置说明' }],
      }}
    />,
  );
  expect(screen.getByLabelText('Agent 回答')).toHaveTextContent('正在继续核对第三篇。');
  expect(document.querySelector('[data-slot="interim-prose"]')).not.toBeInTheDocument();
});

it('only offers local text downloads after streaming and keeps the original code intact', () => {
  const download = vi.spyOn(downloads, 'downloadFile').mockImplementation(() => {});
  try {
    const answer = ['```md', '# 支付值班', '', '  保留空格', '```', '', '```html', '<b>代码</b>', '```'].join('\n');
    const view = render(
      <TaskMessage {...props} task={{ ...task, answer, status: 'running', currentMessageId: 'm' }} />,
    );
    expect(screen.queryByRole('button', { name: '下载到本地' })).toBeNull();
    view.rerender(<TaskMessage {...props} task={{ ...task, answer, status: 'completed' }} />);
    const buttons = screen.getAllByRole('button', { name: '下载到本地' });
    expect(buttons).toHaveLength(2);
    fireEvent.click(buttons[0]!);
    fireEvent.click(buttons[1]!);
    expect(download.mock.calls).toEqual([
      ['# 支付值班\n\n  保留空格', '回答.md'],
      ['<b>代码</b>', '代码.txt'],
    ]);
  } finally {
    download.mockRestore();
  }
});

it('soft-wraps markdown and unlabelled fenced blocks by default while copying verbatim text', async () => {
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  render(
    <TaskMessage
      {...props}
      task={{
        ...task,
        materials: [],
        usedSources: [],
        answer: [
          '```markdown',
          '# 角色与任务',
          '请围绕很长的行业调研说明开展分析并输出完整结论。',
          '```',
          '',
          '```',
          '无语言标识的长文本提示词模板',
          '```',
        ].join('\n'),
      }}
    />,
  );
  const answer = screen.getByLabelText('Agent 回答');
  const wrapButtons = within(answer).getAllByRole('button', { name: '自动换行' });
  expect(wrapButtons).toHaveLength(2);
  const markdownPre = within(answer)
    .getByText(/# 角色与任务/)
    .closest('pre')!;
  const plainPre = within(answer).getByText('无语言标识的长文本提示词模板').closest('pre')!;
  expect(markdownPre.parentElement).toHaveAttribute('data-block-variant', 'prose');
  expect(markdownPre.parentElement).toHaveAttribute('data-slot', 'code-block');
  expect(plainPre.parentElement).toHaveAttribute('data-block-variant', 'prose');
  expect(within(answer).getByText('纯文本')).toBeVisible();
  expect(wrapButtons[0]).toHaveAttribute('aria-pressed', 'true');
  expect(wrapButtons[1]).toHaveAttribute('aria-pressed', 'true');
  expect(markdownPre).toHaveAttribute('data-wrapped', 'true');
  expect(plainPre).toHaveAttribute('data-wrapped', 'true');

  fireEvent.click(wrapButtons[0]!);
  expect(wrapButtons[0]).toHaveAttribute('aria-pressed', 'false');
  expect(markdownPre).toHaveAttribute('data-wrapped', 'false');

  const copyButtons = within(answer).getAllByRole('button', { name: '复制代码' });
  expect(copyButtons[0]).toBeEnabled();
  fireEvent.click(copyButtons[0]!);
  await waitFor(() =>
    expect(writeText).toHaveBeenCalledWith('# 角色与任务\n请围绕很长的行业调研说明开展分析并输出完整结论。'),
  );
});

it('renders inline Mermaid diagrams in chat with diagram/source toggle, zoom trigger, copy button, and calm streaming placeholder', async () => {
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  const view = render(
    <TaskMessage
      {...props}
      task={{
        ...task,
        status: 'running',
        materials: [],
        usedSources: [],
        answer: ['```mermaid', 'flowchart LR', '  A -->'].join('\n'),
      }}
    />,
  );

  const answer = screen.getByLabelText('Agent 回答');
  const card = answer.querySelector('[data-block-variant="mermaid"]') as HTMLElement;
  expect(card).toBeInTheDocument();
  expect(card).toHaveClass('kb-reading-sheet');
  expect(within(card).getByRole('radio', { name: '图表' })).toHaveAttribute('aria-checked', 'true');
  expect(within(card).getByRole('status')).toHaveTextContent('正在生成 Mermaid 图表');
  expect(within(card).queryByRole('alert')).not.toBeInTheDocument();
  expect(renderDiagram).not.toHaveBeenCalled();

  const fullSource = 'flowchart LR\n  A[开始] --> B[完成]';
  view.rerender(
    <TaskMessage
      {...props}
      task={{
        ...task,
        status: 'completed',
        materials: [],
        usedSources: [],
        answer: ['```mermaid', fullSource, '```'].join('\n'),
      }}
    />,
  );

  const renderedDiagram = await within(card).findByRole('img', { name: 'Mermaid 图表' });
  expect(renderedDiagram).toBeVisible();
  expect(within(card).getByRole('button', { name: '放大查看：Mermaid 图表' })).toBeVisible();
  const renderCallsAfterInitial = renderDiagram.mock.calls.length;

  fireEvent.click(within(card).getByRole('radio', { name: '源码' }));
  const pre = card.querySelector('pre')!;
  expect(pre).toHaveTextContent('A[开始] --> B[完成]');
  expect(within(card).getByRole('button', { name: '自动换行' })).toBeVisible();

  fireEvent.click(within(card).getByRole('button', { name: '复制代码' }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith(fullSource));

  // Switching back to 图表 preserves the exact rendered Mermaid SVG node without re-running Mermaid.
  fireEvent.click(within(card).getByRole('radio', { name: '图表' }));
  expect(within(card).getByRole('img', { name: 'Mermaid 图表' })).toBe(renderedDiagram);
  expect(renderDiagram).toHaveBeenCalledTimes(renderCallsAfterInitial);
});

it('renders GitHub Alert callout blockquotes cleanly and falls back for normal blockquotes', () => {
  render(
    <TaskMessage
      {...props}
      task={{
        ...task,
        materials: [],
        usedSources: [],
        answer: [
          '> [!note] 普通备注说明',
          '',
          '> [!TIP]',
          '> 实用提示内容',
          '',
          '> [!IMPORTANT] 关键信息映射为提示',
          '',
          '> [!WARNING] 风险警示',
          '',
          '> [!CAUTION] 严重警告映射为警告',
          '',
          '> 普通引用文本',
        ].join('\n'),
      }}
    />,
  );

  const answer = screen.getByLabelText('Agent 回答');
  const callouts = Array.from(answer.querySelectorAll('aside[data-callout-kind]'));
  expect(callouts.map(el => el.getAttribute('data-callout-kind'))).toEqual([
    'note',
    'tip',
    'tip',
    'warning',
    'warning',
  ]);
  expect(callouts[0]).toHaveTextContent('备注');
  expect(callouts[0]).toHaveTextContent('普通备注说明');
  expect(callouts[0]!.textContent).not.toContain('[!note]');
  expect(callouts[1]).toHaveTextContent('实用提示内容');
  expect(callouts[2]).toHaveTextContent('关键信息映射为提示');
  expect(callouts[3]).toHaveTextContent('风险警示');
  expect(callouts[4]).toHaveTextContent('严重警告映射为警告');

  const normalQuote = answer.querySelector('blockquote')!;
  expect(normalQuote).toBeInTheDocument();
  expect(normalQuote).toHaveTextContent('普通引用文本');
});

it('renders GFM tables in Native cards with Markdown copy, TSV copy, and wide dialog view', async () => {
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  render(
    <TaskMessage
      {...props}
      task={{
        ...task,
        answer: [
          '| 指标 | 数值 | 参考 |',
          '| :--- | ---: | :--- |',
          '| **吞吐** | `120` | [乙](dontskb-material:b) |',
          '| 延迟 | 15ms | 正常 |',
        ].join('\n'),
      }}
    />,
  );

  const answer = screen.getByLabelText('Agent 回答');
  const tableCard = answer.querySelector('[data-slot="markdown-table-card"]') as HTMLElement;
  expect(tableCard).toBeInTheDocument();
  expect(tableCard).toHaveClass('kb-reading-sheet', 'rounded-kb-tile');
  expect(within(tableCard).getByText('2 行 × 3 列')).toBeVisible();

  fireEvent.click(within(tableCard).getByRole('button', { name: '复制表格' }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith('指标\t数值\t参考\n吞吐\t120\t乙\n延迟\t15ms\t正常'));

  fireEvent.click(within(tableCard).getByRole('button', { name: '复制 Markdown' }));
  await waitFor(() =>
    expect(writeText).toHaveBeenCalledWith(
      '| 指标 | 数值 | 参考 |\n| :--- | ---: | :--- |\n| 吞吐 | 120 | 乙 |\n| 延迟 | 15ms | 正常 |',
    ),
  );

  fireEvent.click(within(tableCard).getByRole('button', { name: '宽屏展开' }));
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByText('表格详情')).toBeVisible();
  expect(within(dialog).getByRole('table')).toHaveTextContent('吞吐');
  fireEvent.click(within(dialog).getByRole('button', { name: '关闭' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});

it('renders all four dontskb-* rich blocks in TaskMessage with view/source toggle, copy, and calm streaming', async () => {
  const user = userEvent.setup();
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  const chartJson = JSON.stringify({
    type: 'bar',
    title: '月度检索量',
    unit: '次',
    data: [
      { label: '1月', value: 120 },
      { label: '2月', value: 185 },
    ],
  });
  const metricsJson = JSON.stringify({
    title: '核心指标',
    columns: 2,
    items: [
      { label: '命中率', value: '94.2%', delta: '+3.1%', trend: 'up' },
      { label: '平均延迟', value: '140ms', trend: 'neutral' },
    ],
  });
  const timelineJson = JSON.stringify({
    title: '上线里程碑',
    items: [
      { time: '10:00', title: '索引完成', status: 'done' },
      { time: '14:00', title: '灰度验证', status: 'active' },
    ],
  });
  const tabsJson = JSON.stringify({
    title: '方案对比',
    tabs: [
      { label: '方案 A', summary: '低延迟路线', items: ['本地缓存'] },
      { label: '方案 B', summary: '高召回路线', body: '向量重排' },
    ],
  });

  const view = render(
    <TaskMessage
      {...props}
      task={{
        ...task,
        status: 'running',
        materials: [],
        usedSources: [],
        answer: ['```dontskb-metrics', '{"title":"核心指标","items":[', '```'].join('\n'),
      }}
    />,
  );
  const streamingAnswer = screen.getByLabelText('Agent 回答');
  expect(within(streamingAnswer).getByRole('status')).toHaveTextContent('正在生成指标卡内容');

  view.rerender(
    <TaskMessage
      {...props}
      task={{
        ...task,
        status: 'completed',
        materials: [],
        usedSources: [],
        answer: [
          '```dontskb-chart',
          chartJson,
          '```',
          '',
          '```dontskb-metrics',
          metricsJson,
          '```',
          '',
          '```dontskb-timeline',
          timelineJson,
          '```',
          '',
          '```dontskb-tabs',
          tabsJson,
          '```',
        ].join('\n'),
      }}
    />,
  );

  const answer = screen.getByLabelText('Agent 回答');
  for (const [variant, badge, expectedText] of [
    ['dontskb-chart', '图表', '月度检索量'],
    ['dontskb-metrics', '指标卡', '94.2%'],
    ['dontskb-timeline', '时间线', '灰度验证'],
    ['dontskb-tabs', '分栏视图', '低延迟路线'],
  ] as const) {
    const card = answer.querySelector(`[data-block-variant="${variant}"]`) as HTMLElement;
    expect(card).toBeInTheDocument();
    expect(card).toHaveClass('kb-reading-sheet');
    expect(within(card).getByText(badge, { selector: 'span' })).toBeVisible();
    expect(within(card).getByRole('radio', { name: '视图' })).toHaveAttribute('aria-checked', 'true');
    expect(card).toHaveTextContent(expectedText);
  }

  const tabsCard = answer.querySelector('[data-block-variant="dontskb-tabs"]') as HTMLElement;
  await user.click(within(tabsCard).getByRole('tab', { name: '方案 B' }));
  expect(tabsCard).toHaveTextContent('向量重排');

  const chartCard = answer.querySelector('[data-block-variant="dontskb-chart"]') as HTMLElement;
  fireEvent.click(within(chartCard).getByRole('radio', { name: '源码' }));
  expect(chartCard.querySelector('pre')).toHaveTextContent(chartJson);
  fireEvent.click(within(chartCard).getByRole('button', { name: '复制代码' }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith(chartJson));
});

it('targets the displayed goal revision and closed stream ID, excluding unclosed fallback text', async () => {
  const user = userEvent.setup();
  const fork = vi.fn().mockResolvedValue(undefined);
  const renderMessages = (task: PersonalTask) => (
    <ConversationForkContext.Provider value={{ fork, busy: false }}>
      <TaskMessage {...props} task={task} />
    </ConversationForkContext.Provider>
  );
  const { answer: _previousAnswer, ...taskWithoutAnswer } = task;
  const blocked = {
    ...taskWithoutAnswer,
    goalRevision: 4,
    status: 'blocked' as const,
    closedMessages: [{ id: 'closed', text: '已闭合的说明' }],
    currentMessageId: 'open',
    currentText: '还没闭合的文本',
  };
  const view = render(renderMessages(blocked));
  expect(screen.getByText('还没闭合的文本')).toBeVisible();
  const actions = screen.getAllByRole('button', { name: '消息操作' });
  expect(actions).toHaveLength(2);
  for (const menu of actions) {
    await user.click(menu);
    await user.click(screen.getByRole('menuitem', { name: '从这里另开对话' }));
  }
  expect(fork.mock.calls).toEqual([
    [{ kind: 'task_goal', id: 't', goalRevision: 4 }],
    [{ kind: 'task_message', id: 'closed' }],
  ]);
  view.rerender(renderMessages({ ...blocked, status: 'running' }));
  const answer = screen.getByLabelText('Agent 回答');
  expect(answer).toHaveTextContent('还没闭合的文本');
  expect(within(answer).queryByRole('button', { name: '消息操作' })).toBeNull();
  const history = screen.getByRole('region', { name: '消息历史' });
  expect(within(history).getByText('已闭合的说明')).toBeVisible();
  expect(within(history).getByRole('button', { name: '消息操作' })).toBeVisible();
});

it('shows one-click 转为图解 menu on completed answers, sends selected follow-up prompt, and respects busy/running state', async () => {
  const user = userEvent.setup();
  let resolveFollowUp!: () => void;
  const onQuickVisualFollowUp = vi.fn(
    () =>
      new Promise<void>(resolve => {
        resolveFollowUp = resolve;
      }),
  );

  // Hidden while running
  const view = render(
    <TaskMessage
      {...props}
      task={{ ...task, status: 'running', answer: '流式输出中' }}
      onQuickVisualFollowUp={onQuickVisualFollowUp}
    />,
  );
  expect(screen.queryByRole('button', { name: '转为图解' })).not.toBeInTheDocument();

  // Disabled when busy
  view.rerender(<TaskMessage {...props} busy onQuickVisualFollowUp={onQuickVisualFollowUp} />);
  expect(screen.getByRole('button', { name: '转为图解' })).toBeDisabled();

  // Enabled on settled completed answer
  view.rerender(<TaskMessage {...props} busy={false} onQuickVisualFollowUp={onQuickVisualFollowUp} />);
  const trigger = screen.getByRole('button', { name: '转为图解' });
  expect(trigger).toBeEnabled();

  await user.click(trigger);
  expect(screen.getByRole('menuitem', { name: '思维导图' })).toBeVisible();
  expect(screen.getByRole('menuitem', { name: '时间线' })).toBeVisible();
  expect(screen.getByRole('menuitem', { name: '指标卡' })).toBeVisible();
  expect(screen.getByRole('menuitem', { name: '流程图' })).toBeVisible();
  expect(screen.getByRole('menuitem', { name: '交互微件' })).toBeVisible();

  await user.click(screen.getByRole('menuitem', { name: '思维导图' }));
  expect(onQuickVisualFollowUp).toHaveBeenCalledTimes(1);
  expect(onQuickVisualFollowUp).toHaveBeenCalledWith(
    '请把上面这份回答整理成思维导图（dontskb-mindmap），保留核心结构与要点',
  );
  // While the follow-up promise is still pending, trigger is disabled to prevent duplicate sends
  expect(screen.getByRole('button', { name: '转为图解' })).toBeDisabled();

  await act(async () => {
    resolveFollowUp();
  });
  await waitFor(() => expect(screen.getByRole('button', { name: '转为图解' })).toBeEnabled());

  await user.click(screen.getByRole('button', { name: '转为图解' }));
  await user.click(screen.getByRole('menuitem', { name: '交互微件' }));
  expect(onQuickVisualFollowUp).toHaveBeenCalledTimes(2);
  expect(onQuickVisualFollowUp).toHaveBeenLastCalledWith(
    '请先参考内置技能 interactive-visual，把上面这份回答做成紧凑可交互的内联微件（dontskb-widget）',
  );
  await act(async () => {
    resolveFollowUp();
  });
});

it('只根据服务端任务快照标记只读', () => {
  const view = render(<TaskMessage {...props} task={{ ...task, readOnly: true }} />);
  expect(screen.getByText('仅本次任务只读')).toBeInTheDocument();
  view.rerender(<TaskMessage {...props} task={{ ...task, goal: '只读' }} />);
  expect(screen.queryByText('仅本次任务只读')).toBeNull();
});
