import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { BlogPreview } from '../../../../src/features/blog/blog-api';
import { PreviewFrame } from '../../../../src/features/blog/preview-frame';

it('shows the pending preview until the frame renders and retries a timed-out frame in place', () => {
  vi.useFakeTimers();
  try {
    const ready = vi.fn();
    const preview: BlogPreview = {
      id: 'example',
      resources: [],
      warnings: [],
      html: '<p>内容</p>',
      preview: {
        id: 'example',
        kind: 'site',
        ownerId: 'owner',
        siteId: 'site',
        baseRevision: 1,
        siteRevision: 1,
        projection: { html: '<p>内容</p>', text: '内容', headings: [], warnings: [] },
        resources: [],
        version: 1,
        expiresAt: '2030-01-01T00:00:00Z',
      },
    };
    render(<PreviewFrame origin="https://blog.example.test" preview={preview} onReady={ready} />);
    expect(screen.getByText('正在加载博客预览…')).toBeInTheDocument();
    const previousFrame = screen.getByTitle('博客发布预览');
    act(() => vi.advanceTimersByTime(15000));
    expect(screen.getByRole('alert')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '重新加载预览' }));
    const frame = screen.getByTitle<HTMLIFrameElement>('博客发布预览');
    expect(frame).not.toBe(previousFrame);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('正在加载博客预览…')).toBeInTheDocument();
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          source: frame.contentWindow,
          origin: 'null',
          data: { type: 'blog-preview-rendered', nonce: new URL(frame.src).hash.slice(1) },
        }),
      );
    });
    expect(ready).toHaveBeenLastCalledWith(true);
    expect(screen.queryByText('正在加载博客预览…')).not.toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});
