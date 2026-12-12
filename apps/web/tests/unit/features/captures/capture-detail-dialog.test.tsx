import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { AssetContentProvider, createAssetContent } from '../../../../src/features/assets/asset-content';
import { queryKeys } from '../../../../src/app/query-keys';
import { CaptureDetailDialog } from '../../../../src/features/captures/detail/capture-detail-dialog';
import { buildCaptureExportMarkdown } from '../../../../src/features/captures/detail/capture-markdown-reader';
import { CaptureInlineTitleField } from '../../../../src/features/captures/detail/capture-detail-sections';
import { deferred } from '../../../support/deferred';
import { captureApiMock, captureDetailFixture, captureFixture } from './capture-fixture';

it('renders link readable markdown reader, inline auto-save title, tags, AI card and flomo entries CRUD', async () => {
  let detail = captureDetailFixture({
    id: 'cap-1',
    title: null,
    displayTitle: '默认网页标题',
    revision: 2,
    tags: [
      { name: '手打标签', origin: 'user' },
      { name: 'AI归类', origin: 'ai' },
    ],
    entryCount: 1,
    entries: [
      {
        id: 'entry-1',
        body: '初始追记内容',
        createdAt: '2026-09-13T01:00:00Z',
        updatedAt: '2026-09-13T01:00:00Z',
      },
    ],
  });

  function saveEdit(fields: Partial<typeof detail>) {
    detail = { ...detail, ...fields, revision: detail.revision + 1 };
    return detail;
  }

  const api = captureApiMock({
    get: vi.fn(async () => {
      if (detail.enrichment?.status === 'pending') {
        detail = {
          ...detail,
          enrichment: {
            ...detail.enrichment,
            status: 'ready',
            summary: '更新后的 AI 摘要',
            modelName: 'gpt-v2',
            enrichedAt: '2026-09-13T03:00:00Z',
          },
        };
      }
      return detail;
    }),
    patch: vi.fn(async (_id, input) =>
      saveEdit({ title: input.title ?? null, displayTitle: input.title ?? '默认网页标题' }),
    ),
    addTag: vi.fn(async (_id, name) => saveEdit({ tags: [...detail.tags, { name, origin: 'user' }] })),
    removeTag: vi.fn(async (_id, name) => saveEdit({ tags: detail.tags.filter(tag => tag.name !== name) })),
    addEntry: vi.fn(async (_id, body) =>
      saveEdit({
        entries: [
          ...detail.entries,
          { id: 'entry-2', body, createdAt: '2026-09-13T02:00:00Z', updatedAt: '2026-09-13T02:00:00Z' },
        ],
        entryCount: detail.entries.length + 1,
      }),
    ),
    updateEntry: vi.fn(async (_id, entryId, body) =>
      saveEdit({
        entries: detail.entries.map(entry => (entry.id === entryId ? { ...entry, body } : entry)),
      }),
    ),
    deleteEntry: vi.fn(async (_id, entryId) => {
      const entries = detail.entries.filter(entry => entry.id !== entryId);
      return saveEdit({ entries, entryCount: entries.length });
    }),
    reEnrich: vi.fn(async () => {
      detail = { ...detail, enrichment: { ...detail.enrichment!, status: 'pending' } };
      return detail;
    }),
  });

  const onAskAgent = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  render(
    <QueryClientProvider client={client}>
      <CaptureDetailDialog api={api} captureId="cap-1" onClose={vi.fn()} onAskAgent={onAskAgent} />
    </QueryClientProvider>,
  );

  // 左栏阅读正文与 AI 摘要可见
  expect(await screen.findByText('这是提取后的站内纯净正文内容。')).toBeVisible();
  expect(screen.getByText('AI 提取的核心摘要')).toBeVisible();

  // 切换到“原始输入 / 快照”再切回
  fireEvent.click(screen.getByRole('radio', { name: '原始输入 / 快照' }));
  expect(screen.getByText('文章摘要')).toBeVisible();

  // 标题失焦自动 PATCH
  const titleInput = screen.getByRole('textbox', { name: '卡片标题' });
  fireEvent.change(titleInput, { target: { value: '我的自定义标题' } });
  fireEvent.blur(titleInput);
  await waitFor(() => expect(api.patch).toHaveBeenCalledWith('cap-1', { title: '我的自定义标题', baseRevision: 2 }));

  // 标签增删
  fireEvent.click(screen.getByRole('button', { name: '删除标签 AI归类' }));
  await waitFor(() => expect(api.removeTag).toHaveBeenCalledWith('cap-1', 'AI归类'));

  const tagInput = screen.getByRole('textbox', { name: '添加标签' });
  fireEvent.change(tagInput, { target: { value: '#系统设计' } });
  fireEvent.keyDown(tagInput, { key: 'Enter' });
  await waitFor(() => expect(api.addTag).toHaveBeenCalledWith('cap-1', '系统设计'));

  // 重新 AI 理解
  fireEvent.click(screen.getByRole('button', { name: '重新生成 AI 摘要' }));
  await waitFor(() => expect(api.reEnrich).toHaveBeenCalledWith('cap-1'));
  expect(await screen.findByText('正在分析内容并生成摘要与标签…')).toBeVisible();
  expect(await screen.findByText('更新后的 AI 摘要', {}, { timeout: 4000 })).toBeVisible();
  expect(titleInput).toHaveValue('我的自定义标题');
  expect(screen.getByRole('button', { name: '删除标签 系统设计' })).toBeVisible();
  expect(screen.queryByRole('button', { name: '删除标签 AI归类' })).toBeNull();

  // flomo 追记：IME 与 Shift+Enter 不发送，Enter 直接发送
  const entryComposer = screen.getByRole('textbox', { name: '添加追记' });
  fireEvent.change(entryComposer, { target: { value: '新增一条灵感' } });
  fireEvent.keyDown(entryComposer, { key: 'Enter', shiftKey: true });
  fireEvent.keyDown(entryComposer, { key: 'Enter', isComposing: true });
  expect(api.addEntry).not.toHaveBeenCalled();

  fireEvent.keyDown(entryComposer, { key: 'Enter' });
  await waitFor(() => expect(api.addEntry).toHaveBeenCalledWith('cap-1', '新增一条灵感'));

  // 编辑与删除追记
  fireEvent.click(screen.getAllByRole('button', { name: '编辑追记' })[0]!);
  const editBox = document.querySelector<HTMLTextAreaElement>('li[data-capture-entry="entry-1"] textarea')!;
  fireEvent.change(editBox, { target: { value: '修改后的追记' } });
  fireEvent.keyDown(editBox, { key: 'Enter' });
  await waitFor(() => expect(api.updateEntry).toHaveBeenCalledWith('cap-1', 'entry-1', '修改后的追记'));

  fireEvent.click(screen.getAllByRole('button', { name: '删除追记' })[0]!);
  await waitFor(() => expect(api.deleteEntry).toHaveBeenCalledWith('cap-1', 'entry-1'));

  // 问问 Agent + ⌘J 提示
  const askButton = screen.getByRole('button', { name: '问问 Agent' });
  expect(askButton).toHaveTextContent('⌘J');
  fireEvent.click(askButton);
  expect(onAskAgent).toHaveBeenCalledWith(expect.objectContaining({ id: 'cap-1' }));
});

it('supports J/K keyboard card navigation and promote-to-document redirect via more menu', async () => {
  const c1 = captureFixture({ id: 'cap-1', displayTitle: '第一张' });
  const c2 = captureFixture({ id: 'cap-2', displayTitle: '第二张' });
  const api = captureApiMock({
    get: vi.fn(async id => captureDetailFixture({ id, displayTitle: id === 'cap-1' ? '第一张' : '第二张' })),
    promoteToDocument: vi.fn(async () => ({ documentId: 'doc-new', title: '第一张' })),
  });
  const onSelectId = vi.fn();
  const onPromotedDocument = vi.fn();
  const onClose = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  render(
    <QueryClientProvider client={client}>
      <CaptureDetailDialog
        api={api}
        captureId="cap-1"
        items={[c1, c2]}
        onSelectId={onSelectId}
        onPromotedDocument={onPromotedDocument}
        onClose={onClose}
      />
    </QueryClientProvider>,
  );

  await screen.findByText('这是提取后的站内纯净正文内容。');

  const user = userEvent.setup();
  // 打开菜单时 J/K 导航应被屏蔽
  await user.click(screen.getByRole('button', { name: '更多操作' }));
  await screen.findByRole('menuitem', { name: '一键转为知识库文章' });
  fireEvent.keyDown(window, { key: 'j' });
  expect(onSelectId).not.toHaveBeenCalled();

  await user.keyboard('{Escape}');
  fireEvent.keyDown(window, { key: 'j' });
  expect(onSelectId).toHaveBeenCalledWith('cap-2');

  await user.click(screen.getByRole('button', { name: '更多操作' }));
  await user.click(await screen.findByRole('menuitem', { name: '一键转为知识库文章' }));
  await waitFor(() => expect(api.promoteToDocument).toHaveBeenCalledWith('cap-1', expect.any(Object)));
  await waitFor(() => expect(onPromotedDocument).toHaveBeenCalledWith('doc-new'));
});

it('keeps unsent annotations and a failed title in the card before promotion', async () => {
  const api = captureApiMock({
    get: vi.fn(async id => captureDetailFixture({ id, title: '初稿' })),
    patch: vi.fn(async () => {
      throw new Error('保存失败');
    }),
    promoteToDocument: vi.fn(),
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <CaptureDetailDialog api={api} captureId="first" onClose={onClose} onPromotedDocument={vi.fn()} />
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  const promote = async () => {
    await user.click(await screen.findByRole('button', { name: '更多操作' }));
    await user.click(await screen.findByRole('menuitem', { name: '一键转为知识库文章' }));
  };
  const tag = await screen.findByRole('textbox', { name: '添加标签' });
  await user.type(tag, '新标签');
  await promote();
  expect(await screen.findByRole('alert')).toHaveTextContent('请先添加或清空标签');
  expect(tag).toHaveValue('新标签');
  await user.clear(tag);
  const title = screen.getByRole('textbox', { name: '卡片标题' });
  await user.type(title, '二版');
  await promote();
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('请先保存卡片标题'));
  expect(title).toHaveValue('初稿二版');
  expect(api.patch).toHaveBeenCalledTimes(1);
  expect(api.promoteToDocument).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
});

it.each(['success', 'failure'])('ignores a late promotion %s after changing cards', async outcome => {
  const pending = deferred<{ documentId: string; title: string }>();
  const api = captureApiMock({
    get: vi.fn(async id => captureDetailFixture({ id, title: id })),
    promoteToDocument: vi.fn(() => pending.promise),
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const onClose = vi.fn();
  const onPromotedDocument = vi.fn();
  const dialog = (id: string) => (
    <QueryClientProvider client={client}>
      <CaptureDetailDialog api={api} captureId={id} onClose={onClose} onPromotedDocument={onPromotedDocument} />
    </QueryClientProvider>
  );
  const user = userEvent.setup();
  const { rerender } = render(dialog('first'));
  await user.click(await screen.findByRole('button', { name: '更多操作' }));
  await user.click(await screen.findByRole('menuitem', { name: '一键转为知识库文章' }));
  await waitFor(() => expect(api.promoteToDocument).toHaveBeenCalledWith('first', expect.any(Object)));
  rerender(dialog('second'));
  await screen.findByDisplayValue('second');
  await act(async () => {
    if (outcome === 'success') pending.resolve({ documentId: 'doc-first', title: 'first' });
    else pending.reject(new Error('第一张转正失败'));
  });
  if (outcome === 'success') expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.documents.tree });
  expect(onPromotedDocument).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.queryByText('第一张转正失败')).toBeNull();
  expect(screen.getByDisplayValue('second')).toBeInTheDocument();
});

it('serializes detail mutations against latest revision, flushes dirty title before close/switch, and reuses promoteOperationId', async () => {
  const initial = captureDetailFixture({ id: 'cap-s', title: null, pinned: false, revision: 2 });
  let releaseTitle!: (value: typeof initial) => void;
  const patchCalls: { title?: string; pinned?: boolean; baseRevision?: number }[] = [];
  const promoteOps: string[] = [];

  const api = captureApiMock({
    get: vi.fn(async () => initial),
    patch: vi.fn(async (_id, input) => {
      patchCalls.push({
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.pinned !== undefined ? { pinned: input.pinned } : {}),
        ...(input.baseRevision !== undefined ? { baseRevision: input.baseRevision } : {}),
      });
      if (input.title !== undefined && patchCalls.length === 1) {
        return new Promise<typeof initial>(resolve => {
          releaseTitle = resolve;
        });
      }
      return {
        ...initial,
        title: input.title ?? '同步标题',
        pinned: input.pinned ?? initial.pinned,
        revision: (input.baseRevision ?? 2) + 1,
      };
    }),
    promoteToDocument: vi.fn(async (_id, input) => {
      if (input?.clientOperationId) promoteOps.push(input.clientOperationId);
      if (promoteOps.length === 1) throw new Error('网络超时');
      return { documentId: 'doc-promoted', title: '同步标题' };
    }),
  });

  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidateSpy = vi.spyOn(client, 'invalidateQueries');
  const onClose = vi.fn();

  render(
    <QueryClientProvider client={client}>
      <CaptureDetailDialog api={api} captureId="cap-s" onClose={onClose} onPromotedDocument={vi.fn()} />
    </QueryClientProvider>,
  );

  const titleInput = await screen.findByRole('textbox', { name: '卡片标题' });
  fireEvent.change(titleInput, { target: { value: '同步标题' } });
  fireEvent.blur(titleInput);
  fireEvent.click(screen.getByRole('button', { name: '星标' }));

  await waitFor(() => expect(patchCalls).toHaveLength(1));
  expect(patchCalls[0]).toEqual({ title: '同步标题', baseRevision: 2 });
  expect(patchCalls).toHaveLength(1);

  await act(async () => {
    releaseTitle({ ...initial, title: '同步标题', revision: 3 });
  });

  await waitFor(() => expect(patchCalls).toHaveLength(2));
  expect(patchCalls[1]).toEqual({ pinned: true, baseRevision: 3 });

  // 失败后重试转正沿用同一 clientOperationId，并失效 documents.tree
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: '更多操作' }));
  await user.click(await screen.findByRole('menuitem', { name: '一键转为知识库文章' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('网络超时');

  await user.click(screen.getByRole('button', { name: '更多操作' }));
  await user.click(await screen.findByRole('menuitem', { name: '一键转为知识库文章' }));
  await waitFor(() => expect(promoteOps).toHaveLength(2));
  expect(promoteOps[1]).toBe(promoteOps[0]);
  expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.documents.tree });

  // 未失焦直接点关闭应先保存脏标题再关闭
  fireEvent.change(titleInput, { target: { value: '关闭前标题' } });
  fireEvent.click(screen.getByRole('button', { name: '关闭' }));
  await waitFor(() => expect(patchCalls[2]).toEqual({ title: '关闭前标题', baseRevision: 4 }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
});

it('awaits onTrashed before closing, keeps raw link view across background snapshot updates, and toggles agent with Mod+J', async () => {
  let resolveTrash!: () => void;
  const onTrashed = vi.fn(
    () =>
      new Promise<void>(resolve => {
        resolveTrash = resolve;
      }),
  );
  const onClose = vi.fn();
  const onToggleAgent = vi.fn();
  const pendingSnap = captureDetailFixture({
    id: 'cap-poll',
    revision: 1,
    snapshot: {
      status: 'pending',
      origin: 'server',
      title: null,
      description: null,
      siteName: null,
      author: null,
      coverAssetId: null,
      coverWidth: null,
      coverHeight: null,
      hasReadableContent: false,
      readableMarkdown: null,
      errorCode: null,
      fetchedAt: null,
    },
    enrichment: null,
  });
  const readySnap = captureDetailFixture({
    id: 'cap-poll',
    revision: 2,
    snapshot: {
      status: 'ready',
      origin: 'server',
      title: '已完成',
      description: '描述',
      siteName: null,
      author: null,
      coverAssetId: null,
      coverWidth: null,
      coverHeight: null,
      hasReadableContent: true,
      readableMarkdown: '# 新正文',
      errorCode: null,
      fetchedAt: '2026-09-14T00:00:00Z',
    },
    enrichment: null,
  });

  const pollSignals: (AbortSignal | undefined)[] = [];
  const api = captureApiMock({
    get: vi.fn(async (_id, signal) => {
      pollSignals.push(signal);
      return pollSignals.length === 1 ? pendingSnap : readySnap;
    }),
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const randomKey = queryKeys.captures.list({ view: 'random' });
  client.setQueryData(randomKey, {
    pages: [{ items: [captureFixture({ id: 'cap-poll' })], nextCursor: null }],
    pageParams: [undefined],
  });

  render(
    <QueryClientProvider client={client}>
      <CaptureDetailDialog
        api={api}
        captureId="cap-poll"
        onClose={onClose}
        onTrashed={onTrashed}
        onToggleAgent={onToggleAgent}
        agentPanel={<aside aria-label="内嵌 Agent">Agent</aside>}
        agentOpen={false}
      />
    </QueryClientProvider>,
  );

  expect(await screen.findByRole('link', { name: '打开原网页' })).toHaveAttribute(
    'href',
    'https://example.com/article',
  );
  expect(screen.getByRole('radio', { name: '书签' })).toHaveAttribute('aria-checked', 'true');
  fireEvent.click(screen.getByRole('radio', { name: '原始输入 / 快照' }));
  expect(screen.getByRole('radio', { name: '原始输入 / 快照' })).toHaveAttribute('aria-checked', 'true');

  // 后台快照轮询就绪后，仍停留在用户所选的 raw 视图，不会被强行切回 reader
  await waitFor(() => expect(pollSignals.length).toBeGreaterThanOrEqual(2), { timeout: 4000 });
  expect(screen.getByRole('radio', { name: '原始输入 / 快照' })).toHaveAttribute('aria-checked', 'true');
  expect(screen.queryByText('新正文')).not.toBeInTheDocument();

  // Cmd+J / Ctrl+J 触发切换内嵌 Agent
  fireEvent.keyDown(window, { key: 'j', metaKey: true });
  expect(onToggleAgent).toHaveBeenCalledWith(expect.objectContaining({ id: 'cap-poll' }));

  // 移入回收站必须等待 onTrashed 完成后才关闭弹窗
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: '更多操作' }));
  await user.click(await screen.findByRole('menuitem', { name: '移入回收站' }));
  await waitFor(() => expect(onTrashed).toHaveBeenCalledOnce());
  expect(onClose).not.toHaveBeenCalled();

  await act(async () => resolveTrash());
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
});

it('handles trashed permanent delete safely without invalidating random lists, checks a11y labels, and flushes dirty title on J/K', async () => {
  const c1 = captureFixture({ id: 'cap-1', displayTitle: '第一张', revision: 1 });
  const c2 = captureFixture({ id: 'cap-2', displayTitle: '第二张', revision: 1 });
  const detail1 = captureDetailFixture({ ...c1, title: null, tags: [{ name: 'Design', origin: 'user' }] });
  const patch = vi.fn(async () => ({ ...detail1, title: '切卡前保存', revision: 2 }));
  const onSelectId = vi.fn();

  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const api = captureApiMock({
    get: vi.fn(async () => detail1),
    patch,
  });

  const view = render(
    <QueryClientProvider client={client}>
      <CaptureDetailDialog
        api={api}
        captureId="cap-1"
        items={[c1, c2]}
        existingTags={['design', 'Architecture']}
        onSelectId={onSelectId}
        onClose={vi.fn()}
      />
    </QueryClientProvider>,
  );

  const titleInput = await screen.findByRole('textbox', { name: '卡片标题' });
  const tagInput = screen.getByRole('textbox', { name: '添加标签' });
  fireEvent.focus(tagInput);
  const suggestionsBox = await screen.findByRole('listbox', { name: '已有标签建议' });
  const options = Array.from(suggestionsBox.querySelectorAll('[role="option"]')).map(el => el.textContent?.trim());
  expect(options).toEqual(['Architecture']);
  fireEvent.blur(tagInput);

  fireEvent.change(titleInput, { target: { value: '切卡前保存' } });
  fireEvent.keyDown(window, { key: 'j' });
  expect(onSelectId).not.toHaveBeenCalled();
  await waitFor(() => expect(patch).toHaveBeenCalledWith('cap-1', { title: '切卡前保存', baseRevision: 1 }));
  await waitFor(() => expect(onSelectId).toHaveBeenCalledWith('cap-2'));
  view.unmount();

  // 回收站卡片永久删除：禁用取消按钮，不重抽 random 视图
  const trashedDetail = captureDetailFixture({
    id: 'cap-trash',
    title: null,
    displayTitle: '',
    trashedAt: '2026-09-14T00:00:00Z',
    snapshot: null,
    enrichment: null,
  });
  let resolveDelete!: () => void;
  const deleteApi = captureApiMock({
    get: vi.fn(async () => trashedDetail),
    deletePermanently: vi.fn(
      () =>
        new Promise<void>(resolve => {
          resolveDelete = resolve;
        }),
    ),
  });
  const trashClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const randomKey = queryKeys.captures.list({ view: 'random' });
  const trashedKey = queryKeys.captures.list({ view: 'trashed' });
  trashClient.setQueryData(randomKey, {
    pages: [{ items: [captureFixture({ id: 'keep' })], nextCursor: null }],
    pageParams: [undefined],
  });
  trashClient.setQueryData(trashedKey, {
    pages: [{ items: [captureFixture({ id: 'cap-trash' })], nextCursor: null }],
    pageParams: [undefined],
  });

  const onTrashClose = vi.fn();
  render(
    <QueryClientProvider client={trashClient}>
      <CaptureDetailDialog api={deleteApi} captureId="cap-trash" onClose={onTrashClose} />
    </QueryClientProvider>,
  );

  const trashedTitle = await screen.findByRole('textbox', { name: '卡片标题' });
  expect(trashedTitle).toHaveAttribute('readonly');
  expect(trashedTitle).not.toHaveAttribute('placeholder', '添加标题…');

  fireEvent.click(screen.getByRole('button', { name: '永久删除' }));
  const confirmBtn = await screen.findByRole('button', { name: '确认永久删除' });
  const cancelBtn = screen.getByRole('button', { name: '取消' });
  fireEvent.click(confirmBtn);
  expect(cancelBtn).toBeDisabled();
  await waitFor(() => expect(deleteApi.deletePermanently).toHaveBeenCalledOnce());

  await act(async () => resolveDelete());
  await waitFor(() => expect(onTrashClose).toHaveBeenCalledOnce());
  expect(trashClient.getQueryState(randomKey)?.isInvalidated).toBe(false);
  expect(trashClient.getQueryData<{ pages: { items: unknown[] }[] }>(trashedKey)?.pages[0]?.items).toEqual([]);
});

it('clears edited title without echoing old title as placeholder while preserving untitled display when blurred', async () => {
  const initialDetail = captureDetailFixture({
    id: 'cap-title-clear',
    title: 'Diagram Design SKILL',
    displayTitle: 'Diagram Design SKILL',
    revision: 2,
  });
  const api = captureApiMock({
    get: vi.fn(async () => initialDetail),
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  const view = render(
    <QueryClientProvider client={client}>
      <CaptureDetailDialog api={api} captureId="cap-title-clear" onClose={vi.fn()} />
    </QueryClientProvider>,
  );

  const input = (await screen.findByRole('textbox', { name: '卡片标题' })) as HTMLInputElement;
  expect(input.value).toBe('Diagram Design SKILL');

  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: '' } });
  expect(input.value).toBe('');
  expect(input).toHaveAttribute('placeholder', '添加标题…');

  fireEvent.change(input, { target: { value: '新标题' } });
  expect(input.value).toBe('新标题');
  view.unmount();
  cleanup();

  // 分栏 compact 模式：未聚焦无自定义标题时正常展示 copyTitle；聚焦编辑后切换为浅色「添加标题…」
  render(
    <CaptureInlineTitleField
      compact
      trashed={false}
      copyTitle="github.com"
      createdAt="2026-11-22T00:18:00Z"
      titleDraft=""
      titleStatus="idle"
      onTitleChange={vi.fn()}
      onTitleBlur={vi.fn()}
    />,
  );

  const compactInput = screen.getByRole('textbox', { name: '卡片标题' });
  expect(compactInput).toHaveAttribute('placeholder', 'github.com');
  expect(compactInput.className).toContain('placeholder:text-kb-fg');
  expect(compactInput.className).not.toContain('placeholder:text-kb-fg-faint');

  fireEvent.focus(compactInput);
  expect(compactInput).toHaveAttribute('placeholder', '添加标题…');
  expect(compactInput.className).toContain('placeholder:text-kb-fg-faint');

  fireEvent.blur(compactInput);
  expect(compactInput).toHaveAttribute('placeholder', 'github.com');
  expect(compactInput.className).toContain('placeholder:text-kb-fg');
});

it('lets the reader retry a failed image without reopening the card', async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(new Response('image'));
  const content = createAssetContent({
    fetch,
    subscribe: () => () => {},
    createObjectURL: () => 'blob:recovered-image',
    revokeObjectURL: vi.fn(),
  });
  const detail = captureDetailFixture({
    kind: 'image',
    title: '照片',
    displayTitle: '照片',
    assets: [{ assetId: 'photo', position: 0, width: 800, height: 600 }],
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AssetContentProvider value={content}>
        <CaptureDetailDialog
          api={captureApiMock({ get: async () => detail })}
          captureId={detail.id}
          onClose={vi.fn()}
        />
      </AssetContentProvider>
    </QueryClientProvider>,
  );
  expect(await screen.findByText('无法加载图片，请重试。')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '重试' }));
  expect(await screen.findByRole('img', { name: '照片' })).toHaveAttribute('src', 'blob:recovered-image');
});

it('honors the last close or switch while saving a card title', async () => {
  const first = captureDetailFixture({ id: 'first', title: '改前', revision: 1 });
  const second = captureFixture({ id: 'second' });
  const saved = deferred<typeof first>();
  const patch = vi.fn(() => saved.promise);
  const onSelectId = vi.fn();
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CaptureDetailDialog
        api={captureApiMock({ get: async () => first, patch })}
        captureId={first.id}
        items={[captureFixture({ id: first.id }), second]}
        onClose={onClose}
        onSelectId={onSelectId}
      />
    </QueryClientProvider>,
  );
  const title = await screen.findByRole('textbox', { name: '卡片标题' });
  fireEvent.change(title, { target: { value: '改后' } });
  fireEvent.click(screen.getByRole('button', { name: '下一张卡片 (J)' }));
  await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByRole('button', { name: /^关闭$/ }));
  await act(async () => saved.resolve({ ...first, title: '改后', revision: 2 }));
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onSelectId).not.toHaveBeenCalled();
  expect(patch).toHaveBeenCalledTimes(1);
});

it('opens a directory as a bookmark and keeps the extracted snapshot and URL out of its default text', async () => {
  const fixture = captureDetailFixture();
  const detail = captureDetailFixture({
    ...fixture,
    snapshot: {
      ...fixture.snapshot!,
      description: '设计灵感目录',
      hasReadableContent: false,
      readableMarkdown: 'Shots\n\nApps\n\nApp Sites\n\nMotion',
    },
    enrichment: { ...fixture.enrichment!, status: 'skipped', summary: null, errorCode: 'insufficient_material' },
  });
  const api = captureApiMock({ get: vi.fn(async () => detail) });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  render(
    <QueryClientProvider client={client}>
      <CaptureDetailDialog api={api} captureId={detail.id} onClose={vi.fn()} />
    </QueryClientProvider>,
  );

  expect(await screen.findByText('设计灵感目录')).toBeVisible();
  expect(screen.getByRole('radio', { name: '书签' })).toHaveAttribute('aria-checked', 'true');
  expect(screen.getByRole('link', { name: '打开原网页' })).toHaveAttribute('href', detail.sourceUrl);
  expect(screen.queryByText(detail.sourceUrl!)).not.toBeInTheDocument();
  expect(screen.queryByText('Motion')).not.toBeInTheDocument();
  expect(screen.getByText('材料不足，暂无摘要')).toBeVisible();

  fireEvent.click(screen.getByRole('radio', { name: '原始输入 / 快照' }));
  expect(screen.getByText(/Shots.*Apps.*Motion/)).toBeVisible();
  expect(screen.getAllByText(detail.sourceUrl!)).toHaveLength(1);

  const exported = buildCaptureExportMarkdown(detail);
  expect(exported).toContain('设计灵感目录');
  expect(exported).not.toContain('Motion');
  expect(exported.match(/https:\/\/example.com\/article/g)).toHaveLength(1);
});

it('shows a known AI summary basis for a generated bookmark summary', async () => {
  const fixture = captureDetailFixture();
  const enrichment = { ...fixture.enrichment!, basis: 'web_lookup' as const };
  const detail = captureDetailFixture({
    ...fixture,
    snapshot: { ...fixture.snapshot!, hasReadableContent: false, readableMarkdown: null },
    enrichment,
  });
  const api = captureApiMock({ get: vi.fn(async () => detail) });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  render(
    <QueryClientProvider client={client}>
      <CaptureDetailDialog api={api} captureId={detail.id} onClose={vi.fn()} />
    </QueryClientProvider>,
  );

  expect(await screen.findByText('依据：联网资料')).toBeVisible();
  expect(screen.getByRole('radio', { name: '书签' })).toHaveAttribute('aria-checked', 'true');
  expect(screen.queryByText('已理解')).not.toBeInTheDocument();
});
