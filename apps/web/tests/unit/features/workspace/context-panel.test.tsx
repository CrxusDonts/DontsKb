import type { EditorDocument } from '@dontskb/editor';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ContextPanel } from '../../../../src/features/workspace/panels/context-panel';
import { DocumentOutlinePanel } from '../../../../src/features/workspace/panels/document-outline-panel';

const content: EditorDocument = {
  type: 'doc',
  content: [
    {
      type: 'heading',
      attrs: { blockId: 'stable-heading', level: 2 },
      content: [{ type: 'text', text: 'Live notes' }],
    },
  ],
};

describe('ContextPanel outline and history', () => {
  it('uses one tab stop, arrow/Home/End navigation, and connects the selected tab to its panel', async () => {
    const user = userEvent.setup();
    render(<ContextPanel onCollapse={() => undefined} />);
    const first = screen.getByRole('tab', { name: '目录' });
    const outline = screen.getByRole('tab', { name: '反向链接' });
    await user.click(outline);
    await user.keyboard('{ArrowRight}');
    const backlinks = screen.getByRole('tab', { name: '属性' });
    expect(backlinks).toHaveFocus();
    expect(backlinks).toHaveAttribute('aria-selected', 'true');
    expect(outline).toHaveAttribute('tabindex', '-1');
    const panel = screen.getByRole('tabpanel', { name: '属性' });
    expect(backlinks).toHaveAttribute('aria-controls', panel.id);
    expect(panel).toHaveAttribute('aria-labelledby', backlinks.id);
    await user.keyboard('{End}');
    expect(screen.getByRole('tab', { name: '历史' })).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(first).toHaveFocus();
    await user.keyboard('{ArrowLeft}');
    expect(screen.getByRole('tab', { name: '历史' })).toHaveFocus();
    await user.keyboard('{Home}{Tab}');
    expect(screen.getByRole('tabpanel', { name: '目录' })).toHaveFocus();
  });
  it('navigates to a live heading by its stable block identity', async () => {
    const open = vi.fn();
    render(<DocumentOutlinePanel editorRoot={createRef()} documentId="doc-1" content={content} onOpen={open} />);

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
    expect(screen.queryByRole('tab', { name: '大纲' })).toBeNull();

    await userEvent.click(screen.getByRole('tab', { name: '历史' }));
    expect(screen.getByText('Historical snapshots')).toBeVisible();
  });
});

it('uses underline tabs without explanatory paragraphs and honors a controlled tab', async () => {
  const change = vi.fn();
  const view = render(<ContextPanel onCollapse={() => {}} activeTab="Backlinks" onActiveTabChange={change} />);
  expect(screen.getByRole('tab', { name: '反向链接' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByRole('tablist', { name: '页面详情分类' })).toHaveAttribute('data-variant', 'underline');
  expect(screen.queryByText('从其他文章回到这里的引用。')).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('tab', { name: '历史' }));
  expect(change).toHaveBeenCalledWith('History');
  expect(screen.getByRole('tab', { name: '反向链接' })).toHaveAttribute('aria-selected', 'true');
  view.rerender(<ContextPanel onCollapse={() => {}} activeTab="History" onActiveTabChange={change} />);
  expect(screen.getByRole('tab', { name: '历史' })).toHaveAttribute('aria-selected', 'true');
});

it('lazily mounts visited tabs and preserves History state across Outline <-> History switches', async () => {
  const user = userEvent.setup();
  let mountCount = 0;
  function StatefulHistory() {
    const [note, setNote] = useState(() => {
      mountCount += 1;
      return 'initial';
    });
    return (
      <div>
        <span data-testid="history-note">{note}</span>
        <button type="button" onClick={() => setNote('selected-v2')}>
          选中历史版本
        </button>
      </div>
    );
  }

  render(<ContextPanel onCollapse={() => {}} documentId="doc-1" history={<StatefulHistory />} />);
  // Lazy: History tab is not mounted before the user opens it.
  expect(mountCount).toBe(0);

  await user.click(screen.getByRole('tab', { name: '历史' }));
  expect(mountCount).toBe(1);
  await user.click(screen.getByRole('button', { name: '选中历史版本' }));
  expect(screen.getByTestId('history-note')).toHaveTextContent('selected-v2');

  // Switch back to Outline and return to History: History stays mounted with its state intact.
  await user.click(screen.getByRole('tab', { name: '目录' }));
  await user.click(screen.getByRole('tab', { name: '历史' }));
  expect(mountCount).toBe(1);
  expect(screen.getByTestId('history-note')).toHaveTextContent('selected-v2');
});
