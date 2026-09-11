import { createEditorExtensions, type EditorDocument } from '@dontskb/editor';
import { Editor, EditorContent } from '@tiptap/react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';

import { SelectionToolbar } from '../../../../src/features/editor/selection-toolbar';

let editor: Editor | undefined;

function renderToolbar(content: EditorDocument) {
  editor = new Editor({ extensions: createEditorExtensions(), content });
  render(
    <div>
      <button type="button">侧栏操作</button>
      <EditorContent editor={editor} />
      <SelectionToolbar editor={editor} isComposing={() => false} />
    </div>,
  );
  return editor;
}

afterEach(() => {
  editor?.destroy();
  editor = undefined;
});

describe('SelectionToolbar', () => {
  it('does not show text formatting for a selected image node', async () => {
    const currentEditor = renderToolbar({
      type: 'doc',
      content: [
        {
          type: 'assetImage',
          attrs: {
            blockId: 'image-block',
            assetId: '11111111-1111-4111-8111-111111111111',
            filename: 'diagram.png',
            mimeType: 'image/png',
            size: 8,
            alt: '',
          },
        },
      ],
    });

    currentEditor.commands.focus();
    currentEditor.commands.setNodeSelection(0);

    await waitFor(() => expect(screen.queryByLabelText('文字格式')).not.toBeInTheDocument());
  });

  it('does not show a stale text toolbar while focus remains in the sidebar', async () => {
    const currentEditor = renderToolbar({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'paragraph-block' },
          content: [{ type: 'text', text: 'Selected text' }],
        },
      ],
    });
    screen.getByRole('button', { name: '侧栏操作' }).focus();

    currentEditor.commands.setTextSelection({ from: 1, to: 9 });

    await waitFor(() => expect(screen.queryByLabelText('文字格式')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: '侧栏操作' })).toHaveFocus();
  });

  it('keeps a valid text selection and editor focus when applying bold', async () => {
    const currentEditor = renderToolbar({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'paragraph-block' },
          content: [{ type: 'text', text: 'Selected text' }],
        },
      ],
    });
    currentEditor.commands.focus();
    currentEditor.commands.setTextSelection({ from: 1, to: 9 });
    await waitFor(() => expect(screen.getByLabelText('文字格式')).toBeVisible());

    await userEvent.click(screen.getByRole('button', { name: '加粗' }));

    expect(currentEditor.isFocused).toBe(true);
    expect(currentEditor.state.selection.from).toBe(1);
    expect(currentEditor.state.selection.to).toBe(9);
    expect(currentEditor.getHTML()).toContain('<strong>Selected</strong>');
  });

  it('opens the accessible link editor for selected text and applies without changing block identity', async () => {
    const currentEditor = renderToolbar({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'link-paragraph' },
          content: [{ type: 'text', text: 'Selected text' }],
        },
      ],
    });
    currentEditor.view.focus();
    currentEditor.commands.setTextSelection({ from: 1, to: 9 });
    await waitFor(() => expect(screen.getByLabelText('文字格式')).toBeVisible());

    await userEvent.click(screen.getByRole('button', { name: '添加链接' }));
    const input = screen.getByRole('textbox', { name: '链接地址' });
    await waitFor(() => expect(input).toHaveFocus());
    await userEvent.type(input, 'https://example.test');
    await userEvent.click(screen.getByRole('button', { name: '应用链接' }));

    expect(currentEditor.getAttributes('link').href).toBe('https://example.test');
    expect(currentEditor.isFocused).toBe(true);
    expect(currentEditor.getJSON().content?.[0]?.attrs?.blockId).toBe('link-paragraph');
  });

  it('highlights selected text while preserving focus, selection and block identity', async () => {
    const currentEditor = renderToolbar({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'highlight-paragraph' },
          content: [{ type: 'text', text: 'Selected text' }],
        },
      ],
    });
    currentEditor.commands.focus();
    currentEditor.commands.setTextSelection({ from: 1, to: 9 });
    await waitFor(() => expect(screen.getByLabelText('文字格式')).toBeVisible());

    await userEvent.click(screen.getByRole('button', { name: '高亮' }));

    expect(currentEditor.isFocused).toBe(true);
    expect(currentEditor.state.selection).toMatchObject({ from: 1, to: 9 });
    expect(currentEditor.getJSON().content?.[0]).toMatchObject({
      attrs: { blockId: 'highlight-paragraph' },
      content: [{ text: 'Selected', marks: [{ type: 'highlight' }] }, { text: ' text' }],
    });
  });
});
