import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { BacklinksPanel } from '../../../../src/features/documents/references/backlinks-panel';
import type { BacklinksState } from '../../../../src/features/documents/references/use-backlinks';

const backlink = {
  sourceDocumentId: '11111111-1111-4111-8111-111111111111',
  sourceTitle: 'Architecture notes',
  sourceBlockId: 'source-block',
  targetBlockId: null,
} as const;

function backlinksState(overrides: Partial<BacklinksState> = {}): BacklinksState {
  return {
    items: [],
    isPending: false,
    error: null,
    retry: vi.fn(),
    ...overrides,
  };
}

describe('BacklinksPanel', () => {
  it('groups source pages and separates opening the page from locating each reference', async () => {
    const onOpenDocument = vi.fn();
    render(
      <BacklinksPanel
        backlinks={backlinksState({
          items: [
            { ...backlink, sourceExcerpt: 'First contextual paragraph' },
            { ...backlink, sourceBlockId: 'second-block', sourceExcerpt: 'Second contextual paragraph' },
          ],
        })}
        onOpenDocument={onOpenDocument}
      />,
    );
    expect(screen.getAllByRole('button', { name: 'Architecture notes' })).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Architecture notes' }));
    expect(onOpenDocument).toHaveBeenLastCalledWith(backlink.sourceDocumentId);
    await userEvent.click(screen.getByRole('button', { name: '展开 2 处引用' }));
    expect(screen.getByText('Second contextual paragraph')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: '定位引用 2' }));
    expect(onOpenDocument).toHaveBeenLastCalledWith(backlink.sourceDocumentId, 'second-block');
  });

  it('shows an accurate empty state only after the query completes', () => {
    const { rerender } = render(<BacklinksPanel backlinks={backlinksState({ isPending: true })} />);

    expect(screen.getByRole('status')).toHaveTextContent('正在加载反向链接');
    expect(screen.queryByText('还没有其他页面引用此页。')).not.toBeInTheDocument();

    rerender(<BacklinksPanel backlinks={backlinksState()} />);
    expect(screen.getByText('还没有其他页面引用此页。')).toBeVisible();
  });

  it('offers a real query retry after a failure', async () => {
    const retry = vi.fn();
    render(<BacklinksPanel backlinks={backlinksState({ error: new Error('offline'), retry })} />);

    expect(screen.getByRole('alert')).toHaveTextContent('无法加载反向链接');
    await userEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
