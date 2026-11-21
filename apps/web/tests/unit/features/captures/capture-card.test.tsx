import { render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { activeCaptureDocumentCount, CaptureCard } from '../../../../src/features/captures/listing/capture-card';
import * as captureCopy from '../../../../src/features/captures/listing/capture-copy';
import { captureFixture } from './capture-fixture';

const { captureCardCopy } = captureCopy;

it('uses domain and path for a URL-only card without repeating the raw URL', () => {
  const capture = captureFixture({
    displayTitle: 'https://example.com/articles/design?from=inbox',
    previewTitle: null,
    previewDescription: null,
    rawText: 'https://example.com/articles/design?from=inbox',
    sourceUrl: 'https://example.com/articles/design?from=inbox',
  });

  expect(captureCardCopy(capture)).toEqual({
    title: 'example.com',
    summary: '/articles/design?from=inbox',
  });
});

it('opens internal detail separately from the source link without nested controls', () => {
  render(<CaptureCard capture={captureFixture()} />);
  const article = screen.getByRole('article');
  const detail = within(article).getByRole('link', { name: '打开卡片：站点标题' });
  const source = within(article).getByRole('link', { name: '访问来源：example.com' });
  expect(detail).toHaveAttribute('href', '/captures/capture-1');
  expect(source).toHaveAttribute('href', 'https://example.com/article');
  expect(source).toHaveAttribute('rel', 'noopener noreferrer');
  expect(detail.contains(source)).toBe(false);
});

it('keeps text-only previews compact without an empty media placeholder', () => {
  const { rerender } = render(<CaptureCard capture={captureFixture({ previewStatus: 'pending' })} />);
  expect(screen.queryByTestId('capture-media')).not.toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  rerender(<CaptureCard capture={captureFixture()} />);
  expect(screen.queryByTestId('capture-media')).not.toBeInTheDocument();
  rerender(<CaptureCard capture={captureFixture({ previewStatus: 'unavailable', previewDescription: null })} />);
  expect(screen.queryByTestId('capture-media')).not.toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.queryByText('正在补齐预览')).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: '访问来源：example.com' })).toBeInTheDocument();
});

it('shows text cards without a source link and exposes full content to their detail link', () => {
  render(
    <CaptureCard
      capture={captureFixture({
        kind: 'note',
        sourceUrl: null,
        displayTitle: '临时想法',
        rawText: '明天研究卡片系统',
        previewDescription: null,
      })}
    />,
  );
  expect(screen.getAllByRole('link')).toHaveLength(1);
  expect(screen.getByText('明天研究卡片系统')).toBeInTheDocument();
});

it('fades only newly completed previews and cancels the local animation when interrupted', () => {
  const cancel = vi.fn();
  const animate = vi.fn(() => ({ cancel }));
  const originalAnimate = HTMLElement.prototype.animate;
  HTMLElement.prototype.animate = animate as unknown as typeof HTMLElement.prototype.animate;
  try {
    const { rerender, unmount } = render(<CaptureCard capture={captureFixture({ previewStatus: 'pending' })} />);
    expect(animate).not.toHaveBeenCalled();
    rerender(<CaptureCard capture={captureFixture()} />);
    expect(animate).toHaveBeenCalledWith(
      [{ opacity: 0.55 }, { opacity: 1 }],
      expect.objectContaining({ duration: 180 }),
    );
    rerender(<CaptureCard capture={captureFixture({ previewStatus: 'unavailable' })} />);
    expect(cancel).toHaveBeenCalledOnce();
    unmount();
  } finally {
    HTMLElement.prototype.animate = originalAnimate;
  }
});

it('does not decorate ready previews with animation when reduced motion is requested', () => {
  const animate = vi.fn();
  const originalAnimate = HTMLElement.prototype.animate;
  const originalMatchMedia = window.matchMedia;
  HTMLElement.prototype.animate = animate;
  window.matchMedia = vi.fn(() => ({ matches: true })) as unknown as typeof window.matchMedia;
  try {
    const { rerender } = render(<CaptureCard capture={captureFixture({ previewStatus: 'pending' })} />);
    rerender(<CaptureCard capture={captureFixture()} />);
    expect(animate).not.toHaveBeenCalled();
  } finally {
    HTMLElement.prototype.animate = originalAnimate;
    window.matchMedia = originalMatchMedia;
  }
});

it('leaves organization state to the sidebar and identifies the opened card', () => {
  const { rerender } = render(<CaptureCard capture={captureFixture()} current />);
  expect(screen.getByRole('article')).toHaveAttribute('aria-current', 'true');
  expect(screen.queryByRole('link', { name: /整理卡片/ })).not.toBeInTheDocument();
  expect(screen.queryByText('整理状态待确认')).not.toBeInTheDocument();
  rerender(<CaptureCard capture={captureFixture({ trashedAt: '2026-11-08T00:00:00Z' })} />);
  expect(screen.getByText(/已移入回收站/)).toBeInTheDocument();
});
it('reveals selection controls on hover or focus and keeps all visible after a selection', () => {
  const selection = { checked: false, anyChecked: false, disabled: false, onToggle: vi.fn() };
  const { rerender } = render(<CaptureCard capture={captureFixture()} selection={selection} />);
  const checkbox = screen.getByRole('checkbox', { name: '选择：站点标题' });
  expect(checkbox).toHaveClass(
    'opacity-0',
    'group-hover:opacity-100',
    'group-focus-within:opacity-100',
    'pointer-coarse:opacity-100',
  );
  rerender(<CaptureCard capture={captureFixture()} selection={{ ...selection, anyChecked: true }} />);
  expect(checkbox).not.toHaveClass('opacity-0');
  rerender(<CaptureCard capture={captureFixture()} selection={{ ...selection, disabled: true, limitReached: true }} />);
  expect(checkbox).toBeDisabled();
  expect(checkbox).toHaveAccessibleDescription('最多选择 50 张卡片');
});

it('keeps authoritative document counts available without decorating cards with generation status', () => {
  const generated = captureFixture({
    organization: { linkedDocumentCount: 2, generatedDocumentCount: 1, trashedDocumentCount: 0 },
  });
  const view = render(<CaptureCard capture={generated} />);
  expect(activeCaptureDocumentCount(generated)).toBe(2);
  expect(screen.queryByText(/已生成/)).not.toBeInTheDocument();
  const linked = captureFixture({
    organization: { linkedDocumentCount: 2, generatedDocumentCount: 0, trashedDocumentCount: 0 },
  });
  view.rerender(<CaptureCard capture={linked} />);
  expect(activeCaptureDocumentCount(linked)).toBe(2);
  expect(screen.queryByText(/已生成/)).not.toBeInTheDocument();
});

it('skips re-rendering memoized cards when selection fields and callbacks remain equivalent', () => {
  const copySpy = vi.spyOn(captureCopy, 'captureCardCopy');
  try {
    const capture = captureFixture();
    const filters = {};
    const onToggle = vi.fn();
    const onOpen = vi.fn();
    const onInspect = vi.fn();
    const onTagClick = vi.fn();
    const quickActions = { disabled: false, onArchive: vi.fn() };
    const renderCard = (checked: boolean, anyChecked: boolean) => (
      <CaptureCard
        capture={capture}
        current={false}
        filters={filters}
        onOpen={onOpen}
        onInspect={onInspect}
        onTagClick={onTagClick}
        quickActions={quickActions}
        selection={{ checked, anyChecked, disabled: false, limitReached: false, onToggle }}
      />
    );

    const view = render(renderCard(false, true));
    expect(copySpy).toHaveBeenCalledTimes(1);

    // New selection wrapper object with identical field values and stable callbacks should not trigger re-render.
    view.rerender(renderCard(false, true));
    expect(copySpy).toHaveBeenCalledTimes(1);

    // Changing an actual selection flag should re-render the card.
    view.rerender(renderCard(true, true));
    expect(copySpy).toHaveBeenCalledTimes(2);
  } finally {
    copySpy.mockRestore();
  }
});
