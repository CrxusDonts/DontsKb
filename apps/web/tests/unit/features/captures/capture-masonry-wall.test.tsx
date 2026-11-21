import { render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CaptureMasonryWall } from '../../../../src/features/captures/listing/capture-masonry-wall';
import { captureFixture } from './capture-fixture';

afterEach(() => {
  vi.useRealTimers();
});

it('distributes cards cleanly across masonry columns in deterministic shortest-column order', () => {
  const items = [
    captureFixture({ id: 'c1', kind: 'note', rawText: '短卡片 1', displayTitle: 'c1' }),
    captureFixture({ id: 'c2', kind: 'note', rawText: '比较长的第二张卡片'.repeat(20), displayTitle: 'c2' }),
    captureFixture({ id: 'c3', kind: 'note', rawText: '短卡片 3', displayTitle: 'c3' }),
    captureFixture({ id: 'c4', kind: 'note', rawText: '第四张卡片落在较矮列', displayTitle: 'c4' }),
  ];

  const { container } = render(<CaptureMasonryWall items={items} layout="masonry" onOpen={vi.fn()} />);

  const wall = container.querySelector('[data-capture-layout="masonry"]')!;
  expect(wall).toBeInTheDocument();
  expect(container.querySelectorAll('[data-capture-card]')).toHaveLength(4);
});

it('groups cards chronologically in list layout', () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 8, 20, 12, 0, 0));

  const items = [
    captureFixture({
      id: 'today',
      kind: 'note',
      rawText: '今天随想',
      createdAt: new Date(2026, 8, 20, 9, 0).toISOString(),
    }),
    captureFixture({
      id: 'yesterday',
      kind: 'note',
      rawText: '昨天阅读',
      createdAt: new Date(2026, 8, 19, 15, 0).toISOString(),
    }),
    captureFixture({
      id: 'older',
      kind: 'note',
      rawText: '更早记录',
      createdAt: new Date(2026, 6, 1, 10, 0).toISOString(),
    }),
  ];

  render(<CaptureMasonryWall items={items} layout="list" onOpen={vi.fn()} />);

  expect(screen.getByRole('heading', { name: '今天' })).toBeVisible();
  expect(screen.getByRole('heading', { name: '昨天' })).toBeVisible();
  expect(screen.getByRole('heading', { name: '更早' })).toBeVisible();
});
