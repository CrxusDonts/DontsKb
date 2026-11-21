import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { CaptureDetailDialog } from '../../../../src/features/captures/detail/capture-detail-dialog';
import { captureApiMock, captureDetailFixture, captureFixture } from './capture-fixture';

it('renders link readable markdown reader, inline auto-save title, tags, AI card and flomo entries CRUD', async () => {
  const initialDetail = captureDetailFixture({
    id: 'cap-1',
    title: null,
    displayTitle: '默认网页标题',
    revision: 2,
    tags: [
      { name: '手打标签', origin: 'user' },
      { name: 'AI归类', origin: 'ai' },
    ],
    entries: [
      {
        id: 'entry-1',
        body: '初始追记内容',
        createdAt: '2026-09-13T01:00:00Z',
        updatedAt: '2026-09-13T01:00:00Z',
      },
    ],
  });

  const api = captureApiMock({
    get: vi.fn(async () => initialDetail),
    patch: vi.fn(async (_id, input) => ({
      ...initialDetail,
      title: input.title ?? initialDetail.title,
      revision: 3,
    })),
    addTag: vi.fn(async (_id, name) => ({
      ...initialDetail,
      tags: [...initialDetail.tags, { name, origin: 'user' as const }],
    })),
    removeTag: vi.fn(async (_id, name) => ({
      ...initialDetail,
      tags: initialDetail.tags.filter(t => t.name !== name),
    })),
    addEntry: vi.fn(async (_id, body) => ({
      ...initialDetail,
      entries: [
        ...initialDetail.entries,
        { id: 'entry-2', body, createdAt: '2026-09-13T02:00:00Z', updatedAt: '2026-09-13T02:00:00Z' },
      ],
    })),
    updateEntry: vi.fn(async (_id, entryId, body) => ({
      ...initialDetail,
      entries: initialDetail.entries.map(e => (e.id === entryId ? { ...e, body } : e)),
    })),
    deleteEntry: vi.fn(async (_id, entryId) => ({
      ...initialDetail,
      entries: initialDetail.entries.filter(e => e.id !== entryId),
    })),
    reEnrich: vi.fn(async () => ({
      ...initialDetail,
      enrichment: {
        status: 'ready' as const,
        summary: '更新后的 AI 摘要',
        imageCaption: null,
        modelName: 'gpt-v2',
        errorCode: null,
        enrichedAt: '2026-09-13T03:00:00Z',
      },
    })),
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
  fireEvent.click(screen.getByRole('button', { name: '重新理解' }));
  await waitFor(() => expect(api.reEnrich).toHaveBeenCalledWith('cap-1'));
  expect(await screen.findByText('更新后的 AI 摘要')).toBeVisible();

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

  // 问问 Agent
  fireEvent.click(screen.getByRole('button', { name: '问问 Agent' }));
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

  fireEvent.keyDown(window, { key: 'j' });
  expect(onSelectId).toHaveBeenCalledWith('cap-2');

  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: '更多操作' }));
  await user.click(await screen.findByRole('menuitem', { name: '一键转为知识库文章' }));
  await waitFor(() => expect(api.promoteToDocument).toHaveBeenCalledWith('cap-1', expect.any(Object)));
  await waitFor(() => expect(onPromotedDocument).toHaveBeenCalledWith('doc-new'));
});
