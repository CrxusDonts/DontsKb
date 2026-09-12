import { render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { CaptureCard } from '../../../../src/features/captures/capture-card';
import { captureFixture } from './capture-fixture';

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
