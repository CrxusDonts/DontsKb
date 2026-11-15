import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { TaskMessage } from '../../../../../src/features/personal-agent/messages/task-message';
import type { PersonalTask } from '../../../../../src/features/personal-agent/runtime/task-stream';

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
});
const materials = [material('a', '文章甲'), material('b', '文章乙')];
const task: PersonalTask = {
  id: 't',
  conversationId: 'c',
  goal: '原目标',
  goalRevision: 1,
  status: 'completed',
  kind: 'research',
  requestedKind: 'agent',
  modelId: 'm',

  answer:
    '[乙](dontskb-material:b) 与 [甲](dontskb-material:a)，再次[乙](dontskb-material:b)，[失效](dontskb-material:missing)',
  materials,
  proposals: [],
  codeArtifacts: [],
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
}));
const props = { task, busy: false, pending: null, save: vi.fn(async () => 'acknowledged' as const), read };
it('numbers references by first appearance, repeats numbers, maps cards and opens the frozen material', async () => {
  render(<TaskMessage {...props} />);
  const answer = screen.getByLabelText('Agent 回答');
  expect(
    within(answer)
      .getAllByRole('button')
      .map(el => el.textContent),
  ).toEqual(['[1]', '[2]', '[1]']);
  expect(within(answer).getByText('失效（来源未核实）')).toBeVisible();
  const sources = screen.getByRole('region', { name: '来源' });
  expect(
    within(sources)
      .getAllByRole('button')
      .map(el => el.textContent),
  ).toEqual(expect.arrayContaining([expect.stringContaining('[1]文章乙'), expect.stringContaining('[2]文章甲')]));
  expect(await within(sources).findByText('摘录 b')).toBeVisible();
  fireEvent.click(within(answer).getAllByRole('button')[0]!);
  expect(await screen.findByRole('dialog', { name: '文章乙' })).toBeVisible();
  expect(read).toHaveBeenCalledWith('t', 'b', 0);
});
it('does not display sources without materials and copies Markdown verbatim', async () => {
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  render(<TaskMessage {...props} task={{ ...task, materials: [], answer: '**原文**' }} />);
  expect(screen.queryByRole('region', { name: '来源' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '复制回答' }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith('**原文**'));
});
it('keeps processing details collapsed until explicitly opened', () => {
  const view = render(<TaskMessage {...props} task={{ ...task, status: 'running', currentAction: 'read_document' }} />);
  const summary = screen.getByText('读取材料');
  expect(summary.closest('details')).not.toHaveAttribute('open');
  fireEvent.click(summary);
  expect(summary.closest('details')).toHaveAttribute('open');
  view.rerender(<TaskMessage {...props} />);
  expect(screen.getByText('用时 1 分 3 秒', { selector: 'summary span' })).toBeVisible();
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
it('renders associated material chips and a motion-safe streaming cursor', () => {
  render(<TaskMessage {...props} task={{ ...task, status: 'running' }} />);
  expect(screen.getByLabelText('消息关联材料')).toHaveTextContent('文章甲');
  expect(screen.getByLabelText('正在输出')).toHaveClass('motion-safe:animate-pulse');
});
it('shows materials even before the answer arrives', async () => {
  render(<TaskMessage {...props} task={{ ...task, answer: '', status: 'running' }} />);
  expect(await screen.findByRole('region', { name: '来源' })).toBeVisible();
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
    const trigger =
      kind === 'footnote'
        ? screen.getAllByRole('button', { name: '来源 1：文章乙' })[0]!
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

it('keeps thinking available inside collapsed processing details', () => {
  const activityEvents = ['先读材料。', '再准备提案。'].map((text, index) => ({
    schemaVersion: 1 as const,
    eventId: `think-${index}`,
    conversationId: 'c',
    taskId: 't',
    sequence: index + 1,
    occurredAt: '',
    kind: 'thinking_delta' as const,
    payload: { text },
  }));
  const view = render(<TaskMessage {...props} task={{ ...task, kind: 'agent', status: 'running', activityEvents }} />);
  const thinking = screen.getByText('思考过程').closest('details')!;
  expect(thinking).not.toHaveAttribute('open');
  expect(thinking).toHaveTextContent('先读材料。再准备提案。');
  fireEvent.click(screen.getByText('正在回复', { selector: 'summary span' }));
  fireEvent.click(screen.getByText('思考过程'));
  expect(thinking).toHaveAttribute('open');
  view.rerender(<TaskMessage {...props} />);
  expect(screen.queryByText('思考过程')).not.toBeInTheDocument();
});
it.each([
  ['prepare_document_create', '生成文章候选'],
  ['read_capture', '读取收集条目'],
  ['list_connection_tools', '查看可用服务'],
  ['query_connection', '查询服务'],
  ['unknown_tool', '工具操作'],
])('renders the execution label for %s', (currentAction, label) => {
  render(<TaskMessage {...props} task={{ ...task, status: 'running', currentAction }} />);
  fireEvent.click(within(screen.getByRole('group', { name: '执行步骤' })).getByText(label, { exact: true }));
  expect(screen.getByText(label, { exact: true })).toBeVisible();
});

it.each([
  ['tavily_search', '搜索互联网'],
  ['tavily_extract', '提取网页'],
  ['tavily_crawl', '爬取站点'],
  ['tavily_research', '发起网络研究'],
  ['tavily_research_result', '查询研究结果'],
])('shows the readable action for %s', (currentAction, label) => {
  render(
    <TaskMessage
      {...props}
      task={{ ...task, kind: 'agent', status: 'running', currentAction, materials: [], answer: '' }}
    />,
  );
  fireEvent.click(within(screen.getByRole('group', { name: '执行步骤' })).getByText(label, { exact: true }));
  expect(screen.getByText(label, { exact: true })).toBeVisible();
});

it.each([
  ['get_document_capabilities', '了解文章格式'],
  ['read_document_blocks', '读取文章结构'],
  ['prepare_document_create', '生成文章候选'],
  ['prepare_document_edit', '生成修改候选'],
  ['inspect_document_candidate', '检查文章候选'],
  ['apply_document_candidate', '保存文章'],
])('shows the real candidate action %s as %s', (currentAction, label) => {
  render(
    <TaskMessage
      {...props}
      task={{ ...task, kind: 'agent', status: 'running', answer: '', materials: [], currentAction }}
    />,
  );
  fireEvent.click(within(screen.getByRole('group', { name: '执行步骤' })).getByText(label, { exact: true }));
  expect(screen.getByText(label, { exact: true })).toBeVisible();
});

it('shows thinking deltas immediately instead of still claiming it is waiting for the model', () => {
  const active: PersonalTask = {
    ...task,
    kind: 'agent',
    status: 'running',
    answer: '',

    materials: [],
    currentAction: 'model',
    activityEvents: [],
  };
  const view = render(<TaskMessage {...props} task={active} />);
  expect(screen.getByText('思考中')).toBeVisible();
  const first = {
    schemaVersion: 1 as const,
    eventId: 'first',
    conversationId: 'c',
    taskId: 't',
    sequence: 1,
    occurredAt: '',
    kind: 'thinking_delta' as const,
    payload: { text: '第一段正在到达。' },
  };
  view.rerender(<TaskMessage {...props} task={{ ...active, activityEvents: [first] }} />);
  fireEvent.click(screen.getByText('思考中'));
  fireEvent.click(screen.getByText('思考过程'));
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

it('keeps current response separate from earlier execution commentary', () => {
  const value = {
    ...task,
    status: 'running',
    currentAction: 'model',
    answer: null,

    currentText: '现在的正文。',
  } as unknown as PersonalTask;
  render(<TaskMessage {...props} task={value} />);
  expect(screen.getByLabelText('Agent 回答')).toHaveTextContent('现在的正文。');
  expect(screen.getByLabelText('Agent 回答')).not.toHaveTextContent('旧执行说明');
});
it('preserves the authoritative explanation when the goal was not satisfied', () => {
  render(
    <TaskMessage
      {...props}
      task={{
        ...task,
        status: 'completed',
        answer: '旧回答',
        outcome: { goalSatisfied: false, answer: '没有找到足够资料', blocker: 'no_progress' },
      }}
    />,
  );
  expect(screen.getByText('没有找到足够资料')).toBeVisible();
  expect(screen.getByText('这次还没有完成目标。')).toBeVisible();
  expect(screen.queryByText('旧回答')).not.toBeInTheDocument();
});
it('presents a blocked outcome without technical status language', () => {
  render(
    <TaskMessage
      {...props}
      task={{
        ...task,
        status: 'blocked',
        blocker: 'agent_budget_exhausted',
        outcome: { goalSatisfied: false, answer: '已整理现有资料' },
      }}
    />,
  );
  expect(screen.getByText('已整理现有资料')).toBeVisible();
  expect(screen.getByText('本次处理已达到执行上限，当前结果已保留。')).toBeVisible();
  expect(screen.queryByText(/执行预算|受阻|框架/)).not.toBeInTheDocument();
});
it('keeps the concrete interruption reason and one recovery action when an unsatisfied outcome exists', () => {
  const resume = vi.fn();
  render(
    <TaskMessage
      {...props}
      resume={resume}
      task={{
        ...task,
        materials: [],
        status: 'blocked',
        answer: '旧的成功回答',
        outcome: { goalSatisfied: false, answer: '已准备文章摘要。', blocker: 'model_output_incomplete' },
      }}
    />,
  );
  expect(screen.getByText('模型未能完整返回，本次处理已暂停。')).toBeVisible();
  expect(screen.getByText('已准备文章摘要。')).toBeVisible();
  expect(screen.queryByText('旧的成功回答')).not.toBeInTheDocument();
  expect(screen.getAllByRole('status').filter(node => node.textContent?.trim())).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: '继续任务' }));
  expect(resume).toHaveBeenCalledOnce();
});
it('does not present an old success answer when an unsatisfied outcome has no explanation', () => {
  render(
    <TaskMessage {...props} task={{ ...task, answer: '已经完成', outcome: { goalSatisfied: false, answer: null } }} />,
  );
  expect(screen.getByText('这次还没有完成目标。')).toBeVisible();
  expect(screen.queryByText('已经完成')).not.toBeInTheDocument();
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
