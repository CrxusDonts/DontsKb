import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { AgentComposer } from '../../../../../src/features/personal-agent/composer/agent-composer';

beforeEach(() => localStorage.clear());
const document = { id: 'page', title: '当前页面', revision: 7 };
const defaults = { scope: 'composer', running: false, available: true, busy: false };
const key = 'dontskb:personal-agent-draft:v1:composer';

it('keeps selected text in a removable chip and quotes every line before the user goal', async () => {
  const send = vi.fn().mockResolvedValue(false);
  const props = { ...defaults, onSend: send, currentDocument: document };
  const view = render(<AgentComposer {...props} />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '解释这段' } });
  view.rerender(<AgentComposer {...props} starter={{ id: 'selected', text: '第一行\n\n第三行', selection: true }} />);
  expect(screen.getByRole('textbox')).toHaveValue('解释这段');
  expect(screen.getByRole('button', { name: '移除选区' })).toBeVisible();
  expect(screen.getByRole('button', { name: '移除上下文 当前页面' })).toBeVisible();
  fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
  await waitFor(() => expect(send).toHaveBeenCalledOnce());
  expect(send.mock.calls[0]?.slice(1)).toEqual([
    '> 第一行\n> \n> 第三行\n\n解释这段',
    { contexts: [{ id: 'page', title: '当前页面' }] },
  ]);
  view.unmount();
  render(<AgentComposer {...props} />);
  expect(screen.getByRole('button', { name: '移除选区' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '核实并重试' }));
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
});

it('previews 40 selection characters and removes the quote when its source page is removed', () => {
  const text = '选'.repeat(45);
  const send = vi.fn();
  render(
    <AgentComposer
      {...defaults}
      onSend={send}
      currentDocument={document}
      starter={{ id: 's', text, selection: true }}
    />,
  );
  expect(screen.getByText(`选区 · ${'选'.repeat(40)}…`)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '移除上下文 当前页面' }));
  expect(screen.queryByRole('button', { name: '移除选区' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '发送' })).toBeDisabled();
});

it('keeps a selection pending at five combined attachments until capacity is available', async () => {
  const contexts = Array.from({ length: 4 }, (_, i) => ({ id: `p${i}`, title: `页面${i}` }));
  localStorage.setItem(
    key,
    JSON.stringify({ text: '用户草稿', options: { contexts, captures: [{ id: 'c', title: '卡片' }] } }),
  );
  const consumed = vi.fn();
  render(
    <AgentComposer
      {...defaults}
      onSend={vi.fn()}
      currentDocument={document}
      onStarterConsumed={consumed}
      starter={{ id: 's', text: '原文', selection: true }}
    />,
  );
  expect(screen.getByRole('alert')).toHaveTextContent('最多 5 个');
  expect(consumed).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '移除卡片 卡片' }));
  await waitFor(() => expect(screen.getByRole('button', { name: '移除选区' })).toBeVisible());
  expect(screen.getAllByRole('button', { name: /移除上下文/ })).toHaveLength(5);
  expect(screen.getByRole('textbox')).toHaveValue('用户草稿');
});

it('adds and removes pages and captures from the plus menu, disabling both at the combined limit', async () => {
  const contexts = Array.from({ length: 4 }, (_, i) => ({ id: `p${i}`, title: `页面${i}` }));
  localStorage.setItem(key, JSON.stringify({ text: '', options: { contexts } }));
  const search = vi.fn().mockResolvedValue([{ id: 'fifth', title: '搜索到的页面', snippet: '正文摘录' }]);
  const captures = vi.fn().mockResolvedValue([{ id: 'card', title: '搜索到的卡片', snippet: '卡片正文' }]);
  render(<AgentComposer {...defaults} onSend={vi.fn()} onSearch={search} onSearchCaptures={captures} />);
  fireEvent.pointerDown(screen.getByRole('button', { name: '添加附件' }), { button: 0, ctrlKey: false });
  fireEvent.click(await screen.findByRole('menuitem', { name: '添加页面' }));
  fireEvent.change(screen.getByRole('combobox', { name: '搜索页面' }), { target: { value: '正文' } });
  fireEvent.click(await screen.findByRole('option', { name: /搜索到的页面/ }));
  expect(screen.getByRole('button', { name: '移除上下文 搜索到的页面' })).toBeVisible();
  fireEvent.pointerDown(screen.getByRole('button', { name: '添加附件' }), { button: 0, ctrlKey: false });
  expect(await screen.findByRole('menuitem', { name: /添加页面/ })).toHaveAttribute('data-disabled');
  expect(screen.getByRole('menuitem', { name: /添加收集卡片/ })).toHaveAttribute('data-disabled');
  expect(screen.getAllByText('最多 5 个').length).toBeGreaterThan(0);
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  fireEvent.click(screen.getByRole('button', { name: '移除上下文 搜索到的页面' }));
  fireEvent.pointerDown(screen.getByRole('button', { name: '添加附件' }), { button: 0, ctrlKey: false });
  fireEvent.click(await screen.findByRole('menuitem', { name: '添加收集卡片' }));
  fireEvent.change(screen.getByRole('combobox', { name: '搜索收集卡片' }), { target: { value: '卡片' } });
  fireEvent.click(await screen.findByRole('option', { name: /搜索到的卡片/ }));
  expect(screen.getByRole('button', { name: '移除卡片 搜索到的卡片' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '移除卡片 搜索到的卡片' }));
  expect(screen.queryByRole('button', { name: '移除卡片 搜索到的卡片' })).not.toBeInTheDocument();
});

it('remembers steering mode after acknowledgement but binds each new instruction to the latest active revision', async () => {
  const send = vi.fn().mockResolvedValue(true);
  const props = {
    ...defaults,
    running: true,
    activeTask: { id: 'task', goalRevision: 2 },
    onSend: send,
    onStop: vi.fn(),
  };
  const view = render(<AgentComposer {...props} />);
  fireEvent.click(screen.getByRole('combobox', { name: '发送方式' }));
  fireEvent.click(await screen.findByRole('option', { name: '引导当前任务' }));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '先处理第一章' } });
  fireEvent.click(screen.getByRole('button', { name: '发送引导' }));
  await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue(''));
  view.unmount();
  render(<AgentComposer {...props} activeTask={{ id: 'task', goalRevision: 3 }} />);
  expect(screen.getByRole('combobox', { name: '发送方式' })).toHaveTextContent('引导当前任务');
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '再处理第二章' } });
  fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  expect(send.mock.calls[1]?.[2]?.steer).toEqual({ id: 'task', goalRevision: 3 });
});

it('stops explicitly, ignores composing and Shift Enter, and links the model to settings', async () => {
  const send = vi.fn().mockResolvedValue(true);
  const stop = vi.fn();
  render(<AgentComposer {...defaults} running onSend={send} onStop={stop} modelName="绑定模型" />);
  expect(screen.getByText('绑定模型').closest('[title]')).toHaveAttribute('title', '配置模型服务');
  expect(screen.queryByRole('combobox', { name: /模型/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '停止' }));
  expect(stop).toHaveBeenCalledOnce();
  const input = screen.getByRole('textbox');
  fireEvent.change(input, { target: { value: '待发消息' } });
  fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
  fireEvent.compositionStart(input);
  fireEvent.keyDown(input, { key: 'Enter' });
  fireEvent.compositionEnd(input);
  fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 });
  expect(send).not.toHaveBeenCalled();
  fireEvent.keyDown(input, { key: 'Enter' });
  await waitFor(() => expect(send).toHaveBeenCalledOnce());
});

it('does not clear a newer draft written while awaiting acknowledgement', async () => {
  let acknowledge!: (result: boolean) => void;
  const send = vi.fn(
    () =>
      new Promise<boolean>(resolve => {
        acknowledge = resolve;
      }),
  );
  render(<AgentComposer {...defaults} onSend={send} />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '旧草稿' } });
  fireEvent.click(screen.getByRole('button', { name: '发送' }));
  await waitFor(() => expect(send).toHaveBeenCalledOnce());
  const newer = { text: '另一窗口的新草稿', sendMode: 'queue' };
  localStorage.setItem(key, JSON.stringify(newer));
  acknowledge(true);
  await waitFor(() => expect(screen.getByRole('textbox')).not.toHaveAttribute('readonly'));
  expect(JSON.parse(localStorage.getItem(key)!)).toEqual(newer);
});

it('attaches the source captured with the selection when the current page changes before it can be consumed', async () => {
  const send = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  const props = { ...defaults, onSend: send, currentDocument: document };
  const view = render(<AgentComposer {...props} />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '原有任务' } });
  fireEvent.click(screen.getByRole('button', { name: '发送' }));
  await waitFor(() => expect(screen.getByRole('textbox')).toHaveAttribute('readonly'));
  const starter = { id: 'pending', text: '来自原页面', selection: true, document };
  view.rerender(<AgentComposer {...props} starter={starter} />);
  view.rerender(
    <AgentComposer {...props} currentDocument={{ id: 'other', title: '其他页面', revision: 1 }} starter={starter} />,
  );
  fireEvent.click(screen.getByRole('button', { name: '核实并重试' }));
  await waitFor(() => expect(screen.getByRole('button', { name: '移除选区' })).toBeVisible());
  expect(screen.getByRole('button', { name: '移除上下文 当前页面' })).toBeVisible();
  expect(screen.queryByRole('button', { name: '移除上下文 其他页面' })).not.toBeInTheDocument();
});

it('retains a selection after a storage failure and retries only on an explicit save', async () => {
  const original = Storage.prototype.setItem;
  const fail = () => {
    throw new DOMException('full', 'QuotaExceededError');
  };
  // A finite failure sequence makes the old effect loop fail deterministically instead of hanging the runner.
  const storage = vi
    .spyOn(Storage.prototype, 'setItem')
    .mockImplementationOnce(fail)
    .mockImplementationOnce(fail)
    .mockImplementationOnce(fail)
    .mockImplementation(original);
  const consumed = vi.fn();
  try {
    render(
      <AgentComposer
        {...defaults}
        onSend={vi.fn()}
        currentDocument={document}
        starter={{ id: 'selection', text: '保留选区', selection: true }}
        onStarterConsumed={consumed}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('草稿尚未保存');
    expect(screen.getByRole('button', { name: '移除选区' })).toBeVisible();
    expect(storage).toHaveBeenCalledTimes(1);
    expect(consumed).not.toHaveBeenCalled();
    storage.mockReset().mockImplementation(original);
    fireEvent.click(screen.getByRole('button', { name: '重试保存草稿' }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(JSON.parse(localStorage.getItem(key)!).selection.text).toBe('保留选区');
    expect(consumed).toHaveBeenCalledOnce();
  } finally {
    storage.mockRestore();
  }
});

it('does not silently discard newly attached materials when switching to steering', async () => {
  const send = vi.fn().mockResolvedValue(true);
  const contexts = [{ id: 'page', title: '当前页面' }];
  localStorage.setItem(key, JSON.stringify({ text: '参考这些材料', options: { contexts } }));
  render(
    <AgentComposer
      {...defaults}
      running
      activeTask={{ id: 'task', goalRevision: 1 }}
      onSend={send}
      onSearch={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole('combobox', { name: '发送方式' }));
  fireEvent.click(await screen.findByRole('option', { name: '引导当前任务' }));
  expect(screen.getByRole('button', { name: '添加附件' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '发送引导' })).toBeDisabled();
  expect(screen.getByRole('status')).toHaveTextContent('请切换为排队发送');
  fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
  expect(send).not.toHaveBeenCalled();
  expect(JSON.parse(localStorage.getItem(key)!).options.contexts).toEqual(contexts);
  fireEvent.click(screen.getByRole('combobox', { name: '发送方式' }));
  fireEvent.click(await screen.findByRole('option', { name: '排队发送' }));
  fireEvent.click(screen.getByRole('button', { name: '排队发送' }));
  await waitFor(() => expect(send).toHaveBeenCalledOnce());
  expect(send.mock.calls[0]?.[2]).toMatchObject({ contexts });
});

it('appends proposal adjustment to the current draft and focuses without sending', async () => {
  const props = { ...defaults, onSend: vi.fn().mockResolvedValue(true) };
  const view = render(<AgentComposer {...props} />);
  const input = screen.getByRole('textbox', { name: '给 Agent 发送消息' });
  fireEvent.change(input, { target: { value: '已有草稿' } });
  view.rerender(<AgentComposer {...props} starter={{ id: 'adjust', text: '请调整：', append: true }} />);
  expect(input).toHaveValue('已有草稿\n\n请调整：');
  expect(input).toHaveFocus();
  expect(props.onSend).not.toHaveBeenCalled();
});

it('retains a near-limit draft when adjustment would exceed storage limits', async () => {
  const props = { ...defaults, onSend: vi.fn().mockResolvedValue(true) };
  const original = '字'.repeat(17998);
  const view = render(<AgentComposer {...props} />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: original } });
  view.rerender(<AgentComposer {...props} starter={{ id: 'adjust-limit', text: '请调整：', append: true }} />);
  expect(screen.getByRole('textbox')).toHaveValue(original);
  expect(screen.getByRole('alert')).toHaveTextContent('请缩短草稿');
  view.unmount();
  render(<AgentComposer {...props} />);
  expect(screen.getByRole('textbox')).toHaveValue(original);
  expect(props.onSend).not.toHaveBeenCalled();
});

it('opens model service settings from the current model chip', () => {
  render(<AgentComposer {...defaults} onSend={vi.fn()} modelName="configured-model" />);
  expect(screen.getByRole('link', { name: '配置模型服务' })).toHaveAttribute(
    'href',
    '/settings?section=models&returnTo=/agent',
  );
});
