import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import {
  AgentComposer,
  DONTSKB_DOCUMENT_DRAG_MIME,
} from '../../../../../src/features/personal-agent/composer/agent-composer';

beforeEach(() => localStorage.clear());
const document = { id: 'page', title: '当前页面', revision: 7 };
const defaults = { scope: 'composer', running: false, available: true, busy: false };
const key = 'dontskb:personal-agent-draft:v2:composer';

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
    { contexts: [{ id: 'page', title: '当前页面', revision: 7 }] },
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

it('discards a legacy draft mode while an explicit supplement binds to the latest task revision', async () => {
  const send = vi.fn().mockResolvedValue(true);
  const props = {
    ...defaults,
    running: true,
    activeTask: { id: 'task', goalRevision: 2 },
    onSend: send,
    onStop: vi.fn(),
  };
  const view = render(<AgentComposer {...props} />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '先处理第一章' } });
  fireEvent.click(screen.getByRole('button', { name: '补充到当前任务' }));
  await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue(''));
  view.unmount();
  localStorage.setItem(key, JSON.stringify({ text: '再处理第二章', sendMode: 'steer' }));
  render(<AgentComposer {...props} activeTask={{ id: 'task', goalRevision: 3 }} />);
  fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  expect(send.mock.calls[1]?.[2]?.steer).toBeUndefined();
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '很紧急，请现在处理' } });
  fireEvent.click(screen.getByRole('button', { name: '补充到当前任务' }));
  await waitFor(() => expect(send).toHaveBeenCalledTimes(3));
  expect(send.mock.calls[2]?.[2]?.steer).toEqual({ id: 'task', goalRevision: 3 });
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
  // 限定失败次数，验证旧 effect 循环时避免测试一直挂起。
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

it('queues drafts with materials and keeps attachment controls available', async () => {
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
  expect(screen.getByRole('button', { name: '添加附件' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: '补充到当前任务' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '排队为新任务' }));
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

it('opens model service settings from the current model chip with dynamic returnTo', () => {
  const originalPath = window.location.pathname;
  try {
    window.history.replaceState(null, '', '/');
    const view = render(<AgentComposer {...defaults} onSend={vi.fn()} modelName="configured-model" />);
    expect(screen.getByRole('link', { name: '配置模型服务' })).toHaveAttribute(
      'href',
      '/settings?section=models&returnTo=%2Fagent',
    );
    view.unmount();

    window.history.replaceState(null, '', '/documents/doc-42');
    render(<AgentComposer {...defaults} onSend={vi.fn()} modelName="configured-model" />);
    expect(screen.getByRole('link', { name: '配置模型服务' })).toHaveAttribute(
      'href',
      '/settings?section=models&returnTo=%2Fdocuments%2Fdoc-42',
    );
  } finally {
    window.history.replaceState(null, '', originalPath);
  }
});

it('auto-sends a selection starter with preset prompt without clobbering an existing unsent draft', async () => {
  const send = vi.fn().mockResolvedValue(true);
  const consumed = vi.fn();
  const { unmount } = render(
    <AgentComposer
      {...defaults}
      onSend={send}
      currentDocument={document}
      onStarterConsumed={consumed}
      starter={{
        id: 'inline-ai-1',
        text: '原文片段',
        selection: true,
        prompt: '请润色这段表达。',
        autoSend: true,
      }}
    />,
  );
  await waitFor(() => expect(send).toHaveBeenCalledOnce());
  expect(send.mock.calls[0]?.slice(1)).toEqual([
    '> 原文片段\n\n请润色这段表达。',
    { contexts: [{ id: 'page', title: '当前页面', revision: 7 }] },
  ]);
  expect(consumed).toHaveBeenCalledOnce();
  unmount();

  // Existing unsent user draft must not be overwritten or auto-sent
  localStorage.setItem(key, JSON.stringify({ text: '我写到一半的草稿' }));
  const sendWithDraft = vi.fn().mockResolvedValue(true);
  render(
    <AgentComposer
      {...defaults}
      onSend={sendWithDraft}
      currentDocument={document}
      starter={{
        id: 'inline-ai-2',
        text: '另一段原文',
        selection: true,
        prompt: '请精简缩写。',
        autoSend: true,
      }}
    />,
  );
  expect(screen.getByRole('textbox')).toHaveValue('我写到一半的草稿');
  expect(screen.getByRole('button', { name: '移除选区' })).toBeVisible();
  expect(sendWithDraft).not.toHaveBeenCalled();
});

it('mounts a dragged application/x-dontskb-document page directly as context', () => {
  render(<AgentComposer {...defaults} onSend={vi.fn()} />);
  const form = screen.getByRole('textbox', { name: '给 Agent 发送消息' }).closest('form')!;
  const payload = JSON.stringify({ id: 'dragged-doc', title: '拖拽进来的页面' });
  const dataTransfer = {
    types: [DONTSKB_DOCUMENT_DRAG_MIME],
    files: [],
    dropEffect: 'none',
    getData: (mime: string) => (mime === DONTSKB_DOCUMENT_DRAG_MIME ? payload : ''),
  };

  fireEvent.dragEnter(form, { dataTransfer });
  expect(screen.getByText('松开以挂载页面为上下文')).toBeVisible();

  fireEvent.drop(form, { dataTransfer });
  expect(screen.queryByText('松开以挂载页面为上下文')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '移除上下文 拖拽进来的页面' })).toBeVisible();
});

it('clears stale selection when starter selection text is empty and preserves text across concurrent upload completion', async () => {
  const view = render(<AgentComposer {...defaults} onSend={vi.fn()} currentDocument={document} />);
  view.rerender(
    <AgentComposer
      {...defaults}
      onSend={vi.fn()}
      currentDocument={document}
      starter={{ id: 's1', text: '旧选区', selection: true }}
    />,
  );
  expect(screen.getByRole('button', { name: '移除选区' })).toBeVisible();

  view.rerender(
    <AgentComposer
      {...defaults}
      onSend={vi.fn()}
      currentDocument={document}
      starter={{ id: 's2', text: '', selection: true }}
    />,
  );
  expect(screen.queryByRole('button', { name: '移除选区' })).not.toBeInTheDocument();
  view.unmount();

  let resolveUpload!: (asset: { id: string; filename: string; mimeType: string; size: number; sha256: string }) => void;
  const assetApi = {
    upload: vi.fn(
      () =>
        new Promise(resolve => {
          resolveUpload = resolve as typeof resolveUpload;
        }),
    ),
  };
  const { container } = render(
    <AgentComposer {...defaults} onSend={vi.fn()} assetApi={assetApi as never} currentDocument={document} />,
  );
  const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!;
  const file = new File(['hello'], 'notes.txt', { type: 'text/plain' });
  fireEvent.change(fileInput, { target: { files: [file] } });
  const textbox = screen.getByRole('textbox', { name: '给 Agent 发送消息' });
  fireEvent.change(textbox, { target: { value: '同步输入的正文' } });

  resolveUpload({ id: 'asset-1', filename: 'notes.txt', mimeType: 'text/plain', size: 5, sha256: 'a'.repeat(64) });
  await waitFor(() => expect(screen.getByRole('button', { name: '移除文件 notes.txt' })).toBeVisible());
  expect(textbox).toHaveValue('同步输入的正文');
});

it('handles Enter on a disabled quick-menu item at capacity without sending', async () => {
  localStorage.setItem(
    key,
    JSON.stringify({
      text: '',
      options: {
        contexts: [
          { id: 'd1', title: 'D1' },
          { id: 'd2', title: 'D2' },
          { id: 'd3', title: 'D3' },
          { id: 'd4', title: 'D4' },
          { id: 'd5', title: 'D5' },
        ],
      },
    }),
  );
  const onSend = vi.fn(async () => true as const);
  render(
    <AgentComposer
      {...defaults}
      onSend={onSend}
      onSearch={async () => [{ id: 'd6', title: '第六篇文章', snippet: '' }]}
    />,
  );
  const textbox = screen.getByRole('textbox', { name: '给 Agent 发送消息' }) as HTMLTextAreaElement;
  fireEvent.change(textbox, { target: { value: '@第六', selectionStart: 3 } });
  expect(await screen.findByRole('option', { name: /第六篇文章/ })).toBeVisible();
  fireEvent.keyDown(textbox, { key: 'Enter' });
  expect(onSend).not.toHaveBeenCalled();
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent('最多挂载 5 个页面或收集卡片');
});

it('shows versioned targetRef chip, toggles rework mode, and forwards targetRef + rework on submit', async () => {
  const send = vi.fn().mockResolvedValue(true);
  const view = render(<AgentComposer {...defaults} onSend={send} />);
  view.rerender(
    <AgentComposer
      {...defaults}
      onSend={send}
      starter={{
        id: 'modify-v2',
        text: '请补充对比表',
        targetRef: { refType: 'output', sourceTaskId: 'task-1', outputId: 'out-2', version: 2 },
        targetRefMeta: { title: '季度报告.md', versionLabel: 'v2' },
        rework: false,
      }}
    />,
  );

  expect(screen.getByText(/正在修改《季度报告\.md》v2/)).toBeVisible();
  expect(screen.getByRole('textbox')).toHaveValue('请补充对比表');

  fireEvent.click(screen.getByRole('button', { name: '标记返工' }));
  expect(screen.getByText(/返工《季度报告\.md》v2/)).toBeVisible();

  fireEvent.click(screen.getByRole('button', { name: '发送' }));
  await waitFor(() => expect(send).toHaveBeenCalledOnce());
  expect(send.mock.calls[0]?.[1]).toBe('请补充对比表');
  expect(send.mock.calls[0]?.[2]).toMatchObject({
    targetRef: { refType: 'output', sourceTaskId: 'task-1', outputId: 'out-2', version: 2 },
    rework: true,
  });
});

it('syncs scope from __new__ to createdId without remounting, preserving focus and in-flight uploads, while resetting transient state on unrelated scope switch', async () => {
  let resolveUpload!: (asset: { id: string; filename: string; mimeType: string; size: number; sha256: string }) => void;
  const assetApi = {
    upload: vi.fn(
      () =>
        new Promise(resolve => {
          resolveUpload = resolve as typeof resolveUpload;
        }),
    ),
  };
  const newScope = JSON.stringify(['https://example.test', 'owner', '__new__']);
  const createdScope = JSON.stringify(['https://example.test', 'owner', 'conv-created']);
  const unrelatedScope = JSON.stringify(['https://example.test', 'owner', 'conv-other']);
  localStorage.setItem(`dontskb:personal-agent-draft:v2:${createdScope}`, JSON.stringify({ text: '续写内容' }));
  localStorage.setItem(`dontskb:personal-agent-draft:v2:${unrelatedScope}`, JSON.stringify({ text: '另一个会话草稿' }));

  const { container, rerender } = render(
    <AgentComposer
      scope={newScope}
      running={false}
      available
      busy={false}
      onSend={vi.fn()}
      assetApi={assetApi as never}
    />,
  );

  const textbox = screen.getByRole('textbox', { name: '给 Agent 发送消息' });
  textbox.focus();
  expect(textbox).toHaveFocus();

  const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!;
  fireEvent.change(fileInput, { target: { files: [new File(['abc'], 'draft.txt', { type: 'text/plain' })] } });
  expect(await screen.findByText('draft.txt')).toBeVisible();

  // Transition __new__ -> createdId without changing React key: DOM node, focus, and upload survive.
  rerender(
    <AgentComposer scope={createdScope} running available busy={false} onSend={vi.fn()} assetApi={assetApi as never} />,
  );
  const textboxAfter = screen.getByRole('textbox', { name: '给 Agent 发送消息' });
  expect(textboxAfter).toBe(textbox);
  expect(textboxAfter).toHaveFocus();
  expect(textboxAfter).toHaveValue('续写内容');
  expect(screen.getByText('draft.txt')).toBeVisible();

  // In-flight upload completes and persists into the newly created scope.
  resolveUpload({ id: 'asset-new', filename: 'draft.txt', mimeType: 'text/plain', size: 3, sha256: 'b'.repeat(64) });
  await waitFor(() => expect(screen.getByRole('button', { name: '移除文件 draft.txt' })).toBeVisible());
  expect(JSON.parse(localStorage.getItem(`dontskb:personal-agent-draft:v2:${createdScope}`)!).inputAssets).toHaveLength(
    1,
  );

  // Trigger a transient upload error, then switch to an unrelated scope: transient error clears and new draft loads.
  fireEvent.change(fileInput, { target: { files: [new File([], 'empty.txt', { type: 'text/plain' })] } });
  expect(await screen.findByRole('alert')).toHaveTextContent('为空文件');

  rerender(
    <AgentComposer
      scope={unrelatedScope}
      running={false}
      available
      busy={false}
      onSend={vi.fn()}
      assetApi={assetApi as never}
    />,
  );
  expect(screen.getByRole('textbox', { name: '给 Agent 发送消息' })).toHaveValue('另一个会话草稿');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('offers Stop as the only task action while the running composer is empty', () => {
  render(
    <AgentComposer
      scope="empty-running-composer"
      running
      activeTask={{ id: 'task-1', goalRevision: 1 }}
      available
      busy={false}
      onSend={vi.fn()}
      onStop={vi.fn()}
    />,
  );

  expect(screen.getByRole('button', { name: '停止' })).toBeVisible();
  expect(screen.queryByRole('button', { name: '排队为新任务' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '补充到当前任务' })).not.toBeInTheDocument();
});

it('auto-submits immediately when composer is empty on create articleAction and preserves existing draft text otherwise', async () => {
  localStorage.clear();
  const onSend = vi.fn().mockResolvedValue(true);
  const starterBase = {
    id: 'starter-create-1',
    text: '',
    articleAction: {
      kind: 'create' as const,
      autoSend: true,
      source: {
        ref: {
          refType: 'output' as const,
          sourceTaskId: 'task-1',
          outputId: 'out-1',
          version: 1,
          sha256: 'a'.repeat(64),
          relativePath: 'outputs/report.md',
        },
        title: 'report.md',
      },
    },
  };

  // Bypass mode + empty composer -> sends immediately with direct-write prompt
  const view = render(
    <AgentComposer
      scope="auto-article-empty"
      running={false}
      available
      busy={false}
      starter={starterBase}
      approvalControl={{ mode: 'bypass', onChange: vi.fn() }}
      onSend={onSend}
    />,
  );
  await waitFor(() => expect(onSend).toHaveBeenCalledTimes(1));
  expect(onSend).toHaveBeenCalledWith(
    expect.any(String),
    '请根据所附产物直接撰写并写入一篇新文章。',
    expect.objectContaining({
      documentDraft: { request: { kind: 'create' } },
      outputContext: expect.objectContaining({
        ref: expect.objectContaining({ outputId: 'out-1' }),
      }),
    }),
  );

  // Non-empty composer -> stages draft without auto-sending and keeps user text intact
  const onSendDraft = vi.fn().mockResolvedValue(true);
  view.rerender(
    <AgentComposer scope="auto-article-nonempty" running={false} available busy={false} onSend={onSendDraft} />,
  );
  const input = screen.getByRole('textbox', { name: '给 Agent 发送消息' });
  fireEvent.change(input, { target: { value: '请重点写结论部分。' } });
  view.rerender(
    <AgentComposer
      scope="auto-article-nonempty"
      running={false}
      available
      busy={false}
      starter={{ ...starterBase, id: 'starter-create-2' }}
      onSend={onSendDraft}
    />,
  );
  expect(screen.getByRole('textbox', { name: '给 Agent 发送消息' })).toHaveValue('请重点写结论部分。');
  expect(await screen.findByText('新建文章')).toBeVisible();
  expect(onSendDraft).not.toHaveBeenCalled();
});

it('keeps a read-only draft across remount, narrows a steer and resets for the next send', async () => {
  const send = vi.fn().mockResolvedValue(true);
  const props = {
    ...defaults,
    running: true,
    activeTask: { id: 't1', goalRevision: 4 },
    onSend: send,
    onStop: vi.fn(),
  };
  const view = render(<AgentComposer {...props} />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '只看当前状态' } });
  fireEvent.pointerDown(screen.getByRole('button', { name: '添加附件' }), { button: 0, ctrlKey: false });
  fireEvent.click(await screen.findByText('本次只读'));
  expect(await screen.findByRole('button', { name: '取消本次只读' })).toBeEnabled();
  view.unmount();
  render(<AgentComposer {...props} />);
  fireEvent.click(await screen.findByRole('button', { name: '补充并将当前任务改为只读' }));
  await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  expect(send.mock.calls[0]?.[2]).toMatchObject({
    executionInputs: { readOnly: true },
    steer: { id: 't1', goalRevision: 4 },
  });
  await waitFor(() => expect(screen.queryByRole('button', { name: '取消本次只读' })).toBeNull());
});
