import type { EditorDocument } from '@dontskb/editor';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { ContextPanel } from '../../../../src/features/workspace/context-panel';

const content: EditorDocument = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { blockId: 'stable-heading', level: 2 }, content: [{ type: 'text', text: 'Live notes' }] },
  ],
};

describe('ContextPanel outline and history', () => {
  it('navigates to a live heading by its stable block identity', async () => {
    const open = vi.fn();
    render(<ContextPanel onCollapse={() => undefined} documentId="doc-1" content={content} onOpenDocument={open} />);

    await userEvent.click(screen.getByRole('button', { name: 'Live notes' }));

    expect(open).toHaveBeenCalledWith('doc-1', 'stable-heading');
    expect(screen.queryByText('Notes')).not.toBeInTheDocument();
  });

  it('shows an honest empty outline and exposes the history tab', async () => {
    render(
      <ContextPanel
        onCollapse={() => undefined}
        documentId="doc-1"
        content={{ type: 'doc', content: [] }}
        history={<div>Historical snapshots</div>}
      />,
    );
    expect(screen.getByText('此页面还没有标题。')).toBeVisible();

    await userEvent.click(screen.getByRole('tab', { name: 'Show history' }));
    expect(screen.getByText('Historical snapshots')).toBeVisible();
  });
});
