import { render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { CaptureCard, captureCardCopy } from '../../../../src/features/captures/capture-card';
import { captureFixture } from './capture-fixture';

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

it('keeps the same media slot through pending, ready and unavailable without an error badge', () => {
  const { rerender } = render(<CaptureCard capture={captureFixture({ previewStatus: 'pending' })} />);
  const media = screen.getByTestId('capture-media');
  expect(screen.getByText('正在补齐预览')).toBeInTheDocument();
  rerender(<CaptureCard capture={captureFixture()} />);
  expect(screen.getByTestId('capture-media')).toBe(media);
  rerender(<CaptureCard capture={captureFixture({ previewStatus: 'unavailable', previewDescription: null })} />);
  expect(screen.getByTestId('capture-media')).toBe(media);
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
