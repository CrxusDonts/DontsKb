import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

vi.mock('../../../../src/features/assets/asset-content', () => ({
  useProtectedImage: (assetId: string) => ({
    url: `blob:mock/${assetId}`,
    version: 1,
    onError: vi.fn(),
  }),
}));

import { CaptureCardView } from '../../../../src/features/captures/listing/capture-card';
import { captureCardCopy } from '../../../../src/features/captures/listing/capture-copy';
import { captureFixture } from './capture-fixture';

it('renders image card with aspect-ratio media from server asset dimensions and caption', () => {
  const card = captureFixture({
    id: 'img-1',
    kind: 'image',
    rawText: '白板设计草图',
    assets: [{ assetId: 'asset-img-1', position: 0, width: 1600, height: 900 }],
  });
  render(<CaptureCardView capture={card} onOpen={vi.fn()} />);
  const img = screen.getByRole('img', { name: /白板设计草图|站点标题/ });
  expect(img).toHaveAttribute('src', 'blob:mock/asset-img-1');
  expect(img.parentElement).toHaveStyle({ aspectRatio: String(1600 / 900) });
});

it('renders link card with cached cover asset ratio, readable badge and AI summary', () => {
  const card = captureFixture({
    id: 'link-1',
    kind: 'link',
    snapshot: {
      status: 'ready',
      origin: 'server',
      title: '深入理解浏览器架构',
      description: '原生描述',
      siteName: 'Engineering Blog',
      author: null,
      coverAssetId: 'cover-1',
      coverWidth: 1200,
      coverHeight: 600,
      hasReadableContent: true,
      errorCode: null,
      fetchedAt: '2026-09-13T00:05:00Z',
    },
    enrichment: {
      status: 'ready',
      summary: 'AI 一句话精炼摘要',
      imageCaption: null,
      modelName: 'gpt',
      errorCode: null,
      enrichedAt: '2026-09-13T00:06:00Z',
    },
  });
  render(<CaptureCardView capture={card} onOpen={vi.fn()} />);
  expect(screen.getByText('站内可读')).toBeVisible();
  expect(screen.getByText('AI 一句话精炼摘要')).toBeVisible();
  expect(screen.getByRole('img', { name: '站点标题' })).toHaveAttribute('src', 'blob:mock/cover-1');
});

it('uses the source description for bookmarks instead of an older generated summary', () => {
  const fixture = captureFixture();
  const bookmark = captureFixture({
    ...fixture,
    snapshot: { ...fixture.snapshot!, description: '网页的原始简介', hasReadableContent: false },
  });

  render(<CaptureCardView capture={bookmark} onOpen={vi.fn()} />);
  expect(screen.getByText('网页的原始简介')).toBeVisible();
  expect(screen.queryByText('站内可读')).not.toBeInTheDocument();
  expect(screen.queryByText(fixture.enrichment!.summary!)).not.toBeInTheDocument();
});

it('renders quote card with editorial blockquote and source hostname', () => {
  const card = captureFixture({
    id: 'quote-1',
    kind: 'quote',
    rawText: '简单是可靠的先决条件。',
    sourceUrl: 'https://example.org/essay',
    sourceHostname: 'example.org',
    snapshot: null,
    enrichment: null,
  });
  render(<CaptureCardView capture={card} onOpen={vi.fn()} />);
  expect(screen.getByText('简单是可靠的先决条件。').tagName).toBe('BLOCKQUOTE');
  expect(screen.getByText('example.org')).toBeVisible();
});

it('renders note card with latest entry, user vs ai tags, one-click tag removal and 3 instant actions', () => {
  const onOpen = vi.fn();
  const onPinToggle = vi.fn();
  const onArchiveToggle = vi.fn();
  const onTrash = vi.fn();
  const onRemoveTag = vi.fn();

  const card = captureFixture({
    id: 'note-1',
    kind: 'note',
    rawText: '尝试将收集箱与随机回顾打通。',
    sourceUrl: null,
    sourceHostname: null,
    title: '产品思考',
    displayTitle: '产品思考',
    snapshot: null,
    entryCount: 2,
    latestEntry: {
      id: 'entry-2',
      body: '昨晚睡前补充：卡片默认用瀑布流展示。',
      createdAt: '2026-09-14T00:00:00Z',
      updatedAt: '2026-09-14T00:00:00Z',
    },
    tags: [
      { name: '想法', origin: 'user' },
      { name: '产品设计', origin: 'ai' },
    ],
  });

  render(
    <CaptureCardView capture={card} onOpen={onOpen} actions={{ onPinToggle, onArchiveToggle, onTrash, onRemoveTag }} />,
  );

  expect(screen.getByText('昨晚睡前补充：卡片默认用瀑布流展示。')).toBeVisible();
  expect(screen.getByText('共 2 条追记')).toBeVisible();
  expect(screen.getByLabelText('AI 标签')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: '移除标签 产品设计' }));
  expect(onRemoveTag).toHaveBeenCalledWith(card, '产品设计');

  fireEvent.click(screen.getByRole('button', { name: '星标置顶' }));
  expect(onPinToggle).toHaveBeenCalledWith(card);

  fireEvent.click(screen.getByRole('button', { name: '归档' }));
  expect(onArchiveToggle).toHaveBeenCalledWith(card);

  fireEvent.click(screen.getByRole('button', { name: '移入回收站' }));
  expect(onTrash).toHaveBeenCalledWith(card);

  fireEvent.click(screen.getByRole('button', { name: '打开收集：产品思考' }));
  expect(onOpen).toHaveBeenCalledWith(card);
});

it('renders custom title on image cards and falls back to hostname on URL-first notes without sourceUrl', () => {
  const imageCard = captureFixture({
    id: 'img-titled',
    kind: 'image',
    title: '架构白板照片',
    displayTitle: '架构白板照片',
    rawText: '',
    sourceUrl: null,
    sourceHostname: null,
    snapshot: null,
    enrichment: null,
    assets: [{ assetId: 'asset-titled', position: 0, width: 800, height: 600 }],
  });
  render(<CaptureCardView capture={imageCard} onOpen={vi.fn()} />);
  expect(screen.getByRole('heading', { name: '架构白板照片' })).toBeVisible();

  const urlFirstNote = captureFixture({
    id: 'note-url',
    kind: 'note',
    title: null,
    displayTitle: 'https://notes.example.org/post',
    rawText: 'https://notes.example.org/post\n第一段想法',
    sourceUrl: null,
    sourceHostname: null,
    snapshot: null,
    enrichment: null,
  });
  expect(captureCardCopy(urlFirstNote).title).toBe('notes.example.org');
});

it('renders pinned badge inline on media-less cards and keeps absolute overlay on image cards', () => {
  const quoteCard = captureFixture({
    id: 'quote-pinned',
    kind: 'quote',
    pinned: true,
    rawText: '置顶摘录不应与元数据重叠。',
    sourceUrl: 'https://notes.example.test/post',
    sourceHostname: 'notes.example.test',
    snapshot: null,
  });
  const quoteView = render(<CaptureCardView capture={quoteCard} onOpen={vi.fn()} />);
  const quoteBadge = screen.getByLabelText('已星标置顶');
  expect(quoteBadge).not.toHaveClass('absolute');
  quoteView.unmount();

  const imageCard = captureFixture({
    id: 'img-pinned',
    kind: 'image',
    pinned: true,
    rawText: '图片置顶保留左上角浮标',
    assets: [{ assetId: 'asset-img-pin', position: 0, width: 1200, height: 900 }],
  });
  render(<CaptureCardView capture={imageCard} onOpen={vi.fn()} />);
  expect(screen.getByLabelText('已星标置顶')).toHaveClass('absolute');
});
