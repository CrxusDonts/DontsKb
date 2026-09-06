import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { BacklinksPanel } from '../../../../src/features/documents/backlinks-panel';
import type { BacklinksState } from '../../../../src/features/documents/use-backlinks';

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
  it('renders API titles and source-block context, then opens the source block', async () => {
    const onOpenDocument = vi.fn();
    render(
      <BacklinksPanel
        backlinks={backlinksState({ items: [backlink] })}
        onOpenDocument={onOpenDocument}
      />,
    );

    expect(screen.getByText('来自块 source-block')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Architecture notes' }));

    expect(onOpenDocument).toHaveBeenCalledWith(backlink.sourceDocumentId, 'source-block');
  });

  it('shows an accurate empty state only after the query completes', () => {
    const { rerender } = render(
      <BacklinksPanel backlinks={backlinksState({ isPending: true })} />,
    );

    expect(screen.getByRole('status')).toHaveTextContent('正在加载反向链接');
    expect(screen.queryByText('暂无反向链接。')).not.toBeInTheDocument();

    rerender(<BacklinksPanel backlinks={backlinksState()} />);
    expect(screen.getByText('暂无反向链接。')).toBeVisible();
  });

  it('offers a real query retry after a failure', async () => {
    const retry = vi.fn();
    render(
      <BacklinksPanel
        backlinks={backlinksState({ error: new Error('offline'), retry })}
      />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('无法加载反向链接');
    await userEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
