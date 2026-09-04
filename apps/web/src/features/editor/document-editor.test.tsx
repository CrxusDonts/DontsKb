import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createEmptyDocument, type EditorDocument } from '@dontskb/editor';
import { Editor } from '@tiptap/react';
import { StrictMode } from 'react';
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

function selectText(editor: HTMLElement, from: number, to = from): void {
  const text = editor.querySelector('p')?.firstChild;
  if (text === undefined || text === null) {
    throw new Error('Expected an editable paragraph text node');
  }
  const range = document.createRange();
  range.setStart(text, from);
  range.setEnd(text, to);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  fireEvent(document, new Event('selectionchange'));
}

function placeCursor(editor: HTMLElement, offset: number): void {
  selectText(editor, offset);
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

  it('derives the slash query after Chinese IME composition before applying Enter', async () => {
    const user = userEvent.setup();
    render(<DocumentEditor content={createEmptyDocument('block-1')} onChange={vi.fn()} />);
    const editor = screen.getByRole('textbox');

    await user.click(editor);
    await user.keyboard('/');
    fireEvent.compositionStart(editor);
    const paragraph = editor.querySelector('p');
    if (paragraph === null) {
      throw new Error('Expected an editable paragraph');
    }
    paragraph.textContent = '/代办';
    fireEvent.input(editor, { data: '代办', inputType: 'insertCompositionText', isComposing: true });
    placeCursor(editor, 3);
    fireEvent.compositionEnd(editor, { data: '代办' });

    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(1));
    expect(screen.getByRole('option', { name: /Task list/ })).toBeVisible();

    // ProseMirror ignores the keydown paired with compositionend; the next Enter is the command.
    fireEvent.keyDown(editor, { key: 'Enter' });
    fireEvent.keyDown(editor, { key: 'Enter' });
    expect(editor.querySelector("ul[data-type='taskList']")).not.toBeNull();
  });

  it('derives the slash query from pasted text', async () => {
    const user = userEvent.setup();
    render(<DocumentEditor content={createEmptyDocument('block-1')} onChange={vi.fn()} />);
    const editor = screen.getByRole('textbox');

    await user.click(editor);
    await user.keyboard('/');
    fireEvent.paste(editor, {
      clipboardData: {
        files: [],
        getData: (type: string) => type === 'text/plain' ? 'code' : '',
        items: [],
        types: ['text/plain'],
      },
    });

    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(1));
    expect(screen.getByRole('option', { name: /Code block/ })).toBeVisible();
    expect(editor).toHaveTextContent('/code');
  });

  it('derives the slash query after editing inside its mapped range', async () => {
    const user = userEvent.setup();
    render(<DocumentEditor content={createEmptyDocument('block-1')} onChange={vi.fn()} />);
    const editor = screen.getByRole('textbox');

    await user.click(editor);
    await user.keyboard('/head');
    placeCursor(editor, 2);
    await user.keyboard('3');

    expect(editor).toHaveTextContent('/h3ead');
    expect(screen.getByRole('status')).toHaveTextContent('No matching blocks');
  });

  it('closes the slash session when the external document replaces its range', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <DocumentEditor content={createEmptyDocument('block-1')} onChange={vi.fn()} />,
    );
    const editor = screen.getByRole('textbox');
    await user.click(editor);
    await user.keyboard('/head');
    expect(screen.getByRole('listbox', { name: 'Insert block' })).toBeVisible();

    rerender(
      <DocumentEditor content={createEmptyDocument('replacement-block')} onChange={vi.fn()} />,
    );

    await waitFor(() => {
      expect(screen.queryByRole('listbox', { name: 'Insert block' })).not.toBeInTheDocument();
    });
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

  it('repairs missing ids once in StrictMode and reports the normalized initial document once', async () => {
    const user = userEvent.setup();
    const generatedId = '11111111-1111-4111-8111-111111111111';
    const randomUUID = vi.spyOn(globalThis.crypto, 'randomUUID').mockReturnValue(generatedId);
    const onChange = vi.fn();
    const missingIdDocument = {
      type: 'doc',
      content: [{ type: 'paragraph' }],
    } as EditorDocument;

    render(
      <StrictMode>
        <DocumentEditor content={missingIdDocument} onChange={onChange} />
      </StrictMode>,
    );

    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    expect(lastDocument(onChange).content?.[0]?.attrs?.blockId).toBe(generatedId);
    expect(screen.getByRole('textbox').querySelector('p')).toHaveAttribute('data-blockid', generatedId);
    expect(randomUUID).toHaveBeenCalledTimes(1);

    const editor = screen.getByRole('textbox');
    await user.click(editor);
    await user.keyboard('x');
    await user.keyboard('{Control>}z{/Control}');
    expect(editor).not.toHaveTextContent('x');
    expect(editor.querySelector('p')).toHaveAttribute('data-blockid', generatedId);
    expect(lastDocument(onChange).content?.[0]?.attrs?.blockId).toBe(generatedId);
  });

  it('keeps external synchronization out of undo history', async () => {
    const user = userEvent.setup();
    const before: EditorDocument = {
      type: 'doc',
      content: [{
        type: 'paragraph',
        attrs: { blockId: 'before-block' },
        content: [{ type: 'text', text: 'Before sync' }],
      }],
    };
    const after: EditorDocument = {
      type: 'doc',
      content: [{
        type: 'paragraph',
        attrs: { blockId: 'after-block' },
        content: [{ type: 'text', text: 'After sync' }],
      }],
    };
    const { rerender } = render(<DocumentEditor content={before} onChange={vi.fn()} />);
    const editor = screen.getByRole('textbox');

    rerender(<DocumentEditor content={after} onChange={vi.fn()} />);
    await waitFor(() => expect(editor).toHaveTextContent('After sync'));
    await user.click(editor);
    await user.keyboard('{Control>}z{/Control}');

    expect(editor).toHaveTextContent('After sync');
    expect(editor).not.toHaveTextContent('Before sync');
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

  it('removes open command UI and formatting entry points when switched to read only', async () => {
    const user = userEvent.setup();
    const content = createEmptyDocument('block-1');
    const onChange = vi.fn();
    const { rerender } = render(
      <DocumentEditor content={content} onChange={onChange} />,
    );
    const editor = screen.getByRole('textbox');
    await user.click(editor);
    await user.keyboard('/');
    expect(screen.getByRole('listbox', { name: 'Insert block' })).toBeVisible();

    rerender(<DocumentEditor content={content} onChange={onChange} editable={false} />);

    expect(editor).toHaveAttribute('contenteditable', 'false');
    expect(screen.queryByRole('listbox', { name: 'Insert block' })).not.toBeInTheDocument();
    expect(document.querySelector('.selection-toolbar')).toBeNull();
    expect(screen.queryByLabelText('Block actions')).not.toBeInTheDocument();
  });

  it('closes an active formatting menu and rejects formatting after switching to read only', async () => {
    const content: EditorDocument = {
      type: 'doc',
      content: [{
        type: 'paragraph',
        attrs: { blockId: 'block-1' },
        content: [{ type: 'text', text: 'Read only text' }],
      }],
    };
    const onChange = vi.fn();
    const { rerender } = render(
      <DocumentEditor content={content} onChange={onChange} />,
    );
    const editor = screen.getByRole('textbox');
    await userEvent.setup().click(editor);
    selectText(editor, 0, 9);
    await waitFor(() => expect(document.querySelector('.selection-toolbar')).not.toBeNull());

    rerender(<DocumentEditor content={content} onChange={onChange} editable={false} />);
    fireEvent.keyDown(editor, { key: 'b', metaKey: true });
    fireEvent.keyDown(editor, { key: 'b', ctrlKey: true });

    expect(document.querySelector('.selection-toolbar')).toBeNull();
    expect(editor.querySelector('strong')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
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
