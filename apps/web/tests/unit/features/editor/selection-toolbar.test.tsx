import { createEditorExtensions, type EditorDocument } from '@dontskb/editor';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Editor, EditorContent } from '@tiptap/react';
import { afterEach, describe, expect, it } from 'vitest';

import { SelectionToolbar, selectionToolbarOptions } from '../../../../src/features/editor/selection-toolbar';

let editor: Editor | undefined;

function renderToolbar(content: EditorDocument, documentId?: string) {
  editor = new Editor({ extensions: createEditorExtensions(), content });
  render(
    <main className="workspace-main">
      <header className="workspace-topbar" />
      <button type="button">侧栏操作</button>
      <EditorContent editor={editor} />
      <SelectionToolbar editor={editor} documentId={documentId} isComposing={() => false} />
    </main>,
  );
  return editor;
}

afterEach(() => {
  editor?.destroy();
  editor = undefined;
});

describe('SelectionToolbar', () => {
  it('uses the visible workspace column for collision and available-width calculations', () => {
    const boundary = document.createElement('main');
    const topbar = document.createElement('header');
    topbar.className = 'workspace-topbar';
    topbar.getBoundingClientRect = () => ({ height: 48 }) as DOMRect;
    boundary.append(topbar);

    const options = selectionToolbarOptions(boundary, false);

    expect(options.strategy).toBe('fixed');
    expect(options.placement).toBe('top');
    expect(options.shift).toMatchObject({ boundary, padding: { top: 56, right: 8, bottom: 8, left: 8 } });
    expect(options.flip).toMatchObject({ boundary, padding: { top: 56, right: 8, bottom: 8, left: 8 } });
    const size = options.size;
    if (size === undefined || typeof size === 'boolean' || typeof size === 'function' || size.apply === undefined)
      throw new Error('Selection toolbar size middleware is missing.');
    const floating = document.createElement('div');
    size.apply({ availableWidth: 312, elements: { floating } } as unknown as Parameters<typeof size.apply>[0]);
    expect(floating.style.getPropertyValue('--selection-toolbar-available-width')).toBe('312px');
    expect(floating).toHaveAttribute('data-compact');

    size.apply({ availableWidth: 720, elements: { floating } } as unknown as Parameters<typeof size.apply>[0]);
    expect(floating.style.getPropertyValue('--selection-toolbar-available-width')).toBe('720px');
    expect(floating).not.toHaveAttribute('data-compact');
  });

  it('quotes selected text to the assistant without changing the selection', async () => {
    const currentEditor = renderToolbar(
      {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            attrs: { blockId: 'quoted-block' },
            content: [{ type: 'text', text: 'Selected text' }],
          },
        ],
      },
      'document-1',
    );
    const received: unknown[] = [];
    window.addEventListener('dontskb:agent-context', event => received.push((event as CustomEvent).detail), {
      once: true,
    });
    currentEditor.commands.focus();
    currentEditor.commands.setTextSelection({ from: 1, to: 9 });
    await waitFor(() => expect(screen.getByRole('button', { name: '引用到助手' })).toBeVisible());

    await userEvent.click(screen.getByRole('button', { name: '引用到助手' }));

    expect(received).toEqual([
      { kind: 'selection', documentId: 'document-1', text: 'Selected', blockIds: ['quoted-block'] },
    ]);
    expect(currentEditor.state.selection).toMatchObject({ from: 1, to: 9 });
  });

  it('closes the current selection toolbar with Escape and exposes a keyboard quote action', async () => {
    const currentEditor = renderToolbar(
      {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            attrs: { blockId: 'keyboard-block' },
            content: [{ type: 'text', text: 'Keyboard selection' }],
          },
        ],
      },
      'document-1',
    );
    const received: unknown[] = [];
    window.addEventListener('dontskb:agent-context', event => received.push((event as CustomEvent).detail), {
      once: true,
    });
    currentEditor.commands.focus();
    currentEditor.commands.setTextSelection({ from: 1, to: 9 });
    const quote = await screen.findByRole('button', { name: '引用到助手' });
    expect(quote).toHaveAttribute('aria-keyshortcuts', 'Control+Shift+A Meta+Shift+A');

    fireEvent.keyDown(document, { key: 'a', ctrlKey: true, shiftKey: true });
    expect(received).toEqual([
      { kind: 'selection', documentId: 'document-1', text: 'Keyboard', blockIds: ['keyboard-block'] },
    ]);

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('button', { name: '引用到助手' })).not.toBeInTheDocument());
  });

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
