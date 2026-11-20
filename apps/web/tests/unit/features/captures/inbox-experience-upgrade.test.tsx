import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import type { AssetApi } from '../../../../src/features/assets/asset-api';
import type { CaptureDetailApi, CaptureWriterApi } from '../../../../src/features/captures/capture-api';
import { CaptureStore } from '../../../../src/features/captures/composing/capture-store';
import { extractInlineTags, mergeCaptureTags } from '../../../../src/features/captures/composing/capture-tags';
import { QuickCaptureBar } from '../../../../src/features/captures/composing/quick-capture-bar';
import { CaptureDetail } from '../../../../src/features/captures/detail/capture-detail';
import { CaptureCard } from '../../../../src/features/captures/listing/capture-card';
import { CaptureBatchBar, MAX_AGENT_BATCH_CAPTURES } from '../../../../src/features/captures/workflow/capture-batch-bar';
import { captureFixture } from './capture-fixture';

const stores: CaptureStore[] = [];
afterEach(() => {
  for (const store of stores.splice(0)) store.close();
});

it('extracts inline #tags non-destructively while skipping URL fragments, hex colors, and numbers', () => {
  const text =
    '看看 https://example.com/doc#section-1 的颜色 #3f7a5e 和编号 #123，记一下 #PostgreSQL、#架构！#postgresql';
  const inline = extractInlineTags(text);
  expect(inline).toEqual(['PostgreSQL', '架构']);
  expect(mergeCaptureTags(inline, ['postgresql'], ['设计灵感'])).toEqual(['设计灵感', '架构']);
});

it('renders linked count badge, clickable tags, and hover quick actions on CaptureCard', () => {
  const onTagClick = vi.fn();
  const onArchive = vi.fn();
  const onLink = vi.fn();
  const onTrash = vi.fn();
  render(
    <CaptureCard
      capture={captureFixture({
        kind: 'quote',
        rawText: '好的收集箱不是仓库，而是顺手的分拣台。',
        note: '很准确的产品判断',
        tags: ['设计灵感', '收集箱', '架构', '更多'],
        documentLinks: [{ documentId: 'doc-1', title: '知识库规划', status: 'active' }],
      })}
      onTagClick={onTagClick}
      quickActions={{ onArchive, onLink, onTrash }}
    />,
  );
  expect(screen.getByTestId('capture-linked-badge')).toHaveTextContent('知识库规划');
  expect(screen.getByText('+1')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '#设计灵感' }));
  expect(onTagClick).toHaveBeenCalledWith('设计灵感');
  fireEvent.click(screen.getByRole('button', { name: '归档' }));
  expect(onArchive).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: '关联页面' }));
  expect(onLink).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: '移入回收站' }));
  expect(onTrash).toHaveBeenCalledOnce();
});

it('uploads pasted screenshots inline and submits extracted tags without mutating rawText', async () => {
  const store = new CaptureStore(`quick-paste-${crypto.randomUUID()}`, { userId: 'paste-user' });
  stores.push(store);
  const api: CaptureWriterApi = {
    create: vi.fn(async () => ({ captureId: 'c-1', revision: 1, previewStatus: null })),
    get: vi.fn(async () => captureFixture()),
  };
  const assetApi: AssetApi = {
    upload: vi.fn(async () => ({
      id: 'asset-pasted-1',
      filename: 'shot.png',
      mimeType: 'image/png',
      size: 128,
      sha256: 'abc',
      createdAt: '2026-11-21T00:00:00Z',
    })),
    readUrl: vi.fn(),
  } as unknown as AssetApi;
  const onExpand = vi.fn();
  render(
    <QuickCaptureBar
      store={store}
      api={api}
      assetApi={assetApi}
      existingTags={['PostgreSQL', '架构']}
      onExpand={onExpand}
    />,
  );
  const input = await screen.findByRole('textbox', { name: '快速收集' });
  await waitFor(() => expect(input).not.toBeDisabled());
  const file = new File(['png-bytes'], 'shot.png', { type: 'image/png' });
  fireEvent.paste(input, {
    clipboardData: {
      items: [{ kind: 'file', type: 'image/png', getAsFile: () => file }],
      getData: () => '',
    },
  });
  await waitFor(() => expect(assetApi.upload).toHaveBeenCalledOnce());
  expect(onExpand).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: '锁等待截图 #PostgreSQL #架构' } });
  expect(screen.getByText('#PostgreSQL')).toBeInTheDocument();
  expect(screen.getByText('#架构')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '移除标签：架构' }));
  expect(screen.queryByText('#架构')).not.toBeInTheDocument();
  expect(input).toHaveValue('锁等待截图 #PostgreSQL #架构');
  fireEvent.keyDown(input, { key: 'Enter' });
  await screen.findByText('已收集');
  expect(api.create).toHaveBeenCalledWith(
    expect.objectContaining({
      rawText: '锁等待截图 #PostgreSQL #架构',
      assetIds: ['asset-pasted-1'],
      tags: ['PostgreSQL'],
    }),
  );
});

it('enables batch Agent handoff for 1..5 captures and disables above limit', () => {
  const onAgent = vi.fn();
  const base = {
    archived: false,
    frozen: false,
    append: true,
    onAgent,
    onMode: vi.fn(),
    onBatch: vi.fn(),
    onSelectLoaded: vi.fn(),
    onClear: vi.fn(),
  };
  const { rerender } = render(<CaptureBatchBar {...base} count={3} />);
  const btn = screen.getByRole('button', { name: '用 Agent 整理' });
  expect(btn).toBeEnabled();
  fireEvent.click(btn);
  expect(onAgent).toHaveBeenCalledOnce();

  rerender(<CaptureBatchBar {...base} count={MAX_AGENT_BATCH_CAPTURES + 1} />);
  expect(screen.getByRole('button', { name: '用 Agent 整理' })).toBeDisabled();
});

it('shows duplicate link notice, related page suggestions, and edits capture tags in CaptureDetail', async () => {
  const onInspectCapture = vi.fn();
  const capture = captureFixture({ tags: ['postgresql'] });
  const api: CaptureDetailApi = {
    get: vi.fn().mockResolvedValue(capture),
    update: vi.fn().mockResolvedValue({ captureId: capture.id, revision: 2 }),
    trash: vi.fn(),
    restore: vi.fn(),
    relatedDocuments: vi.fn().mockResolvedValue({
      items: [
        {
          documentId: 'doc-rec-1',
          title: 'PostgreSQL 锁排查清单',
          matchedBy: 'tag',
          reason: '匹配标签 #postgresql',
        },
      ],
      duplicateCaptures: [
        {
          id: 'dup-1',
          displayTitle: '早前存的同一文章',
          organizationState: 'pending',
          createdAt: '2026-11-20T00:00:00Z',
        },
      ],
    }),
  };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <CaptureDetail
        id={capture.id}
        api={api}
        compact
        onBack={vi.fn()}
        onAgent={vi.fn()}
        onArchive={vi.fn()}
        onInspectCapture={onInspectCapture}
      />
    </QueryClientProvider>,
  );
  await screen.findByText('收集箱中还有 1 张相同链接的卡片');
  fireEvent.click(screen.getByRole('button', { name: '查看' }));
  expect(onInspectCapture).toHaveBeenCalledWith('dup-1');
  expect(await screen.findByRole('button', { name: 'PostgreSQL 锁排查清单' })).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: '移除标签：postgresql' }));
  await waitFor(() =>
    expect(api.update).toHaveBeenCalledWith(capture.id, { baseRevision: 1, tags: [] }),
  );
});
