import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { AgentComposer } from '../../../../src/features/personal-agent/agent-composer';

beforeEach(() => localStorage.clear());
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
  fireEvent.click(screen.getByRole('button', { name: '排队发送' }));
  await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue(''));
  expect(send).toHaveBeenCalledWith(expect.any(String), '下一个问题');
});
it('allows correcting an input after a definite server rejection while retaining unknown intents', async () => {
  const send = vi.fn().mockResolvedValue('rejected');
  render(<AgentComposer scope="known-rejection" running={false} available busy={false} onSend={send} />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '原始输入' } });
  fireEvent.click(screen.getByRole('button', { name: '发送' }));
  await waitFor(() => expect(screen.getByRole('textbox')).not.toHaveAttribute('readonly'));
  expect(screen.getByRole('textbox')).toHaveValue('原始输入');
});
it('persists explicit research mode and never turns queued text into steering implicitly', async () => {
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
  fireEvent.click(screen.getByRole('combobox', { name: '任务类型' }));
  fireEvent.click(await screen.findByRole('option', { name: '知识研究' }));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '比较资料中的结论' } });
  fireEvent.click(screen.getByRole('button', { name: '排队发送' }));
  await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  expect(send.mock.calls[0]?.[2]).toMatchObject({ kind: 'research' });
  expect(send.mock.calls[0]?.[2]).not.toHaveProperty('steer');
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
  fireEvent.click(screen.getByRole('combobox', { name: '发送方式' }));
  fireEvent.click(await screen.findByRole('option', { name: '引导当前任务' }));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '只分析风险' } });
  fireEvent.click(screen.getByRole('button', { name: '发送引导' }));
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
  expect(send.mock.calls[0]?.[2]).toMatchObject({ kind: 'research', contexts: [{ id: 'article', title: '当前文章' }] });
  expect(send.mock.calls[0]?.[2]?.contexts[0]).not.toHaveProperty('content');
});
it('attaches a saved capture identity explicitly and freezes collect mode for replay', async () => {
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
    kind: 'collect',
    captures: [{ id: 'capture-id', title: '收集卡片' }],
  });
});

it('keeps steering an explicit send-mode choice while selecting a task type through the compact control', async () => {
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
  fireEvent.click(screen.getByRole('combobox', { name: '任务类型' }));
  fireEvent.click(await screen.findByRole('option', { name: '知识研究' }));
  expect(screen.queryByRole('button', { name: '引导当前任务' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('combobox', { name: '发送方式' }));
  fireEvent.click(await screen.findByRole('option', { name: '引导当前任务' }));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '聚焦当前目标的风险' } });
  fireEvent.click(screen.getByRole('button', { name: '发送引导' }));
  await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  expect(send.mock.calls[0]?.[2]).toMatchObject({ kind: 'research', steer: { id: 'active', goalRevision: 4 } });
});

it('prefills a chosen task without sending and preserves an existing local draft', async () => {
  const onSend = vi.fn();
  const consumed = vi.fn();
  const props = { scope: 'starter', running: false, available: true, busy: false, onSend, onStarterConsumed: consumed };
  const view = render(<AgentComposer {...props} starter={{ id: 'one', kind: 'research', text: '比较这些资料' }} />);
  await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue('比较这些资料'));
  expect(consumed).toHaveBeenCalledTimes(1);
  expect(onSend).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '我的未发送草稿' } });
  view.rerender(<AgentComposer {...props} starter={{ id: 'two', kind: 'edit', text: '修改文章' }} />);
  expect(screen.getByRole('textbox')).toHaveValue('我的未发送草稿');
  expect(consumed).toHaveBeenCalledTimes(2);
  expect(JSON.parse(localStorage.getItem('dontskb:personal-agent-draft:v1:starter')!).text).toBe('我的未发送草稿');
});
