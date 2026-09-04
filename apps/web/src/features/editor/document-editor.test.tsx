import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createEmptyDocument, type EditorDocument } from '@dontskb/editor';
import { Editor } from '@tiptap/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DocumentEditor } from './document-editor';

function lastDocument(onChange: ReturnType<typeof vi.fn>): EditorDocument {
  const lastCall = onChange.mock.calls.at(-1) as [EditorDocument] | undefined;
  if (lastCall === undefined) {
    throw new Error('Expected the editor to emit a document');
  }
  return lastCall[0];
}

function visibleBlockActions(): HTMLButtonElement {
  const button = screen.getByLabelText<HTMLButtonElement>('Block actions', { selector: 'button' });
  const dragHandle = button.closest<HTMLElement>('.block-drag-handle');
  if (dragHandle === null) {
    throw new Error('Expected the block controls to be rendered by DragHandle');
  }
  dragHandle.style.visibility = 'visible';
  return button;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('DocumentEditor', () => {
  it('opens slash commands and applies the highlighted block type from the keyboard', async () => {
    const user = userEvent.setup();
    render(<DocumentEditor content={createEmptyDocument('block-1')} onChange={vi.fn()} />);
    const editor = screen.getByRole('textbox');

    await user.click(editor);
    await user.keyboard('/head{ArrowDown}{Enter}');

    expect(screen.queryByRole('listbox', { name: 'Insert block' })).not.toBeInTheDocument();
    expect(editor.querySelector('h2')).not.toBeNull();
  });

  it('keeps editor focus while exposing the highlighted slash option to assistive technology', async () => {
    const user = userEvent.setup();
    render(<DocumentEditor content={createEmptyDocument('block-1')} onChange={vi.fn()} />);
    const editor = screen.getByRole('textbox');

    await user.click(editor);
    await user.keyboard('/h1');

    expect(editor).toHaveFocus();
    expect(editor).toHaveAttribute('aria-controls', 'slash-menu');
    expect(editor).toHaveAttribute('aria-activedescendant', 'slash-item-heading-1');
  });

  it('keeps a block id when converting a paragraph to a heading from block actions', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<DocumentEditor content={createEmptyDocument('block-1')} onChange={onChange} />);

    await user.click(visibleBlockActions());
    await user.click(screen.getByRole('menuitem', { name: 'Heading 2' }));

    await waitFor(() => expect(lastDocument(onChange).content?.[0]?.type).toBe('heading'));
    expect(lastDocument(onChange).content?.[0]?.attrs?.blockId).toBe('block-1');
  });

  it('does not emit an update when external content is synchronized', async () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <DocumentEditor content={createEmptyDocument('block-1')} onChange={onChange} />,
    );
    const replacement: EditorDocument = {
      type: 'doc',
      content: [{
        type: 'paragraph',
        attrs: { blockId: 'block-2' },
        content: [{ type: 'text', text: 'Synced from server' }],
      }],
    };

    rerender(<DocumentEditor content={replacement} onChange={onChange} />);

    await waitFor(() => expect(screen.getByRole('textbox')).toHaveTextContent('Synced from server'));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('does not replace the rendered block for semantically identical external content', () => {
    const content: EditorDocument = {
      type: 'doc',
      content: [{
        type: 'heading',
        attrs: { blockId: 'block-1', level: 2 },
        content: [{ type: 'text', text: 'Stable selection surface' }],
      }],
    };
    const { rerender } = render(<DocumentEditor content={content} onChange={vi.fn()} />);
    const heading = screen.getByRole('heading', { level: 2 });

    rerender(<DocumentEditor content={{ ...content }} onChange={vi.fn()} />);

    expect(screen.getByRole('heading', { level: 2 })).toBe(heading);
  });

  it('does not intercept slash commands during IME composition', () => {
    const onCompositionChange = vi.fn();
    render(
      <DocumentEditor
        content={createEmptyDocument('block-1')}
        onChange={vi.fn()}
        onCompositionChange={onCompositionChange}
      />,
    );
    const editor = screen.getByRole('textbox');

    fireEvent.compositionStart(editor);
    fireEvent.keyDown(editor, { key: '/', isComposing: true });

    expect(screen.queryByRole('listbox', { name: 'Insert block' })).not.toBeInTheDocument();
    expect(onCompositionChange).toHaveBeenLastCalledWith(true);

    fireEvent.compositionEnd(editor);
    expect(onCompositionChange).toHaveBeenLastCalledWith(false);
  });

  it('duplicates a block with a fresh id and deletes the duplicate through block actions', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<DocumentEditor content={createEmptyDocument('block-1')} onChange={onChange} />);

    await user.click(visibleBlockActions());
    await user.click(screen.getByRole('menuitem', { name: 'Duplicate block' }));

    await waitFor(() => expect(lastDocument(onChange).content).toHaveLength(2));
    const duplicatedId = lastDocument(onChange).content?.[1]?.attrs?.blockId;
    expect(duplicatedId).toEqual(expect.any(String));
    expect(duplicatedId).not.toBe('block-1');

    await user.click(visibleBlockActions());
    await user.click(screen.getByRole('menuitem', { name: 'Delete block' }));

    await waitFor(() => expect(lastDocument(onChange).content).toHaveLength(1));
  });

  it('destroys its Tiptap editor when unmounted', async () => {
    const destroy = vi.spyOn(Editor.prototype, 'destroy');
    const { unmount } = render(
      <DocumentEditor content={createEmptyDocument('block-1')} onChange={vi.fn()} />,
    );

    unmount();

    await waitFor(() => expect(destroy).toHaveBeenCalledTimes(1));
  });
});
