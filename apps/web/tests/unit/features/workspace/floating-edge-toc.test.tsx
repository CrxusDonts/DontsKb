import type { EditorDocument } from '@dontskb/editor';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { FloatingEdgeToc } from '../../../../src/features/workspace/panels/floating-edge-toc';

const outlineDoc: EditorDocument = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { blockId: 'h-1', level: 1 }, content: [{ type: 'text', text: '第一章' }] },
    { type: 'heading', attrs: { blockId: 'h-2', level: 2 }, content: [{ type: 'text', text: '设计原则' }] },
    { type: 'heading', attrs: { blockId: 'h-3', level: 3 }, content: [{ type: 'text', text: '细节打磨' }] },
  ],
};

describe('FloatingEdgeToc', () => {
  it('omits itself when the document has no headings', () => {
    const { container } = render(
      <FloatingEdgeToc documentId="doc-1" content={{ type: 'doc', content: [] }} editorRoot={createRef()} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it('renders layered depth bars and unfolds a frosted TOC card on hover or focus', async () => {
    const open = vi.fn();
    const { container } = render(
      <FloatingEdgeToc documentId="doc-1" content={outlineDoc} editorRoot={createRef()} onOpen={open} />,
    );

    const bars = container.querySelectorAll('[data-toc-bar]');
    expect(bars).toHaveLength(3);
    expect(bars[0]).toHaveAttribute('data-depth', '0');
    expect(bars[1]).toHaveAttribute('data-depth', '1');
    expect(bars[2]).toHaveAttribute('data-depth', '2');

    expect(screen.queryByRole('navigation', { name: '悬浮大纲目录' })).not.toBeInTheDocument();

    const trigger = screen.getByRole('button', { name: '展开悬浮大纲' });
    fireEvent.mouseEnter(trigger.parentElement!);

    const nav = screen.getByRole('navigation', { name: '悬浮大纲目录' });
    expect(nav).toBeVisible();
    expect(screen.getByRole('button', { name: '第一章' })).toBeVisible();
    expect(screen.getByRole('button', { name: '设计原则' })).toBeVisible();
    expect(screen.getByRole('button', { name: '细节打磨' })).toBeVisible();

    await userEvent.click(screen.getByRole('button', { name: '设计原则' }));
    expect(open).toHaveBeenCalledWith('doc-1', 'h-2');

    fireEvent.keyDown(nav, { key: 'Escape' });
    expect(screen.queryByRole('navigation', { name: '悬浮大纲目录' })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('skips redundant DOM scrollIntoView when onOpen owns block navigation', async () => {
    const scrollIntoView = vi.fn();
    const root = document.createElement('div');
    const contentEl = document.createElement('div');
    contentEl.className = 'document-editor-content';
    const heading = document.createElement('h2');
    heading.setAttribute('data-blockid', 'h-2');
    heading.scrollIntoView = scrollIntoView;
    contentEl.appendChild(heading);
    root.appendChild(contentEl);

    const open = vi.fn();
    render(<FloatingEdgeToc documentId="doc-1" content={outlineDoc} editorRoot={{ current: root }} onOpen={open} />);
    fireEvent.mouseEnter(screen.getByRole('button', { name: '展开悬浮大纲' }).parentElement!);
    await userEvent.click(screen.getByRole('button', { name: '设计原则' }));
    expect(open).toHaveBeenCalledWith('doc-1', 'h-2');
    expect(scrollIntoView).not.toHaveBeenCalled();
  });
});
