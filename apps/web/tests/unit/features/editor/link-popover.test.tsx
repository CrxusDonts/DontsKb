import { createEditorExtensions, type EditorDocument } from '@dontskb/editor';
import { Editor, EditorContent } from '@tiptap/react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LinkPopover } from '../../../../src/features/editor/toolbars/link-popover';

const content: EditorDocument = {
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      attrs: { blockId: 'paragraph-link' },
      content: [{ type: 'text', text: 'Selected text' }],
    },
  ],
};

let editor: Editor | undefined;

function renderPopover(document: EditorDocument = content) {
  editor = new Editor({ extensions: createEditorExtensions(), content: document });
  editor.view.focus();
  editor.commands.setTextSelection({ from: 1, to: 9 });
  const onOpenChange = vi.fn();
  render(
    <>
      <EditorContent editor={editor} />
      <LinkPopover editor={editor} open onOpenChange={onOpenChange} />
    </>,
  );
  return { editor, onOpenChange };
}

afterEach(() => {
  editor?.destroy();
  editor = undefined;
});

describe('LinkPopover', () => {
  it('applies a normalized link to the bookmarked selection and preserves its block id', async () => {
    const { editor: currentEditor, onOpenChange } = renderPopover();
    const input = screen.getByRole('textbox', { name: '链接地址' });
    await waitFor(() => expect(input).toHaveFocus());

    await userEvent.type(input, 'example.test/notes');
    await userEvent.click(screen.getByRole('button', { name: '应用链接' }));

    expect(currentEditor.getAttributes('link').href).toBe('https://example.test/notes');
    expect(currentEditor.isFocused).toBe(true);
    expect(currentEditor.getJSON().content?.[0]?.attrs?.blockId).toBe('paragraph-link');
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  });

  it('maps its bookmark through intervening document transactions instead of applying a stale range', async () => {
    const { editor: currentEditor } = renderPopover();
    await waitFor(() => expect(screen.getByRole('textbox', { name: '链接地址' })).toHaveFocus());
    currentEditor.commands.insertContentAt(1, 'X');

    await userEvent.type(screen.getByRole('textbox', { name: '链接地址' }), 'https://example.test');
    await userEvent.keyboard('{Enter}');

    expect(currentEditor.getHTML()).toContain(
      'X<a target="_blank" rel="noopener noreferrer nofollow" href="https://example.test">Selected</a> text',
    );
  });

  it('shows validation without changing content or abandoning input focus', async () => {
    const { editor: currentEditor, onOpenChange } = renderPopover();
    const before = currentEditor.getJSON();
    const input = screen.getByRole('textbox', { name: '链接地址' });
    await waitFor(() => expect(input).toHaveFocus());

    await userEvent.type(input, 'javascript:alert(1)');
    await userEvent.keyboard('{Enter}');

    expect(screen.getByRole('alert')).toHaveTextContent('请输入有效的 HTTP、HTTPS 或邮件链接');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveFocus();
    expect(currentEditor.getJSON()).toEqual(before);
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('cancels on Escape, restores editor focus and leaves content unchanged', async () => {
    const { editor: currentEditor, onOpenChange } = renderPopover();
    const before = currentEditor.getJSON();
    await waitFor(() => expect(screen.getByRole('textbox', { name: '链接地址' })).toHaveFocus());

    await userEvent.keyboard('{Escape}');

    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    expect(currentEditor.isFocused).toBe(true);
    expect(currentEditor.getJSON()).toEqual(before);
  });

  it('replaces an existing link on Enter without changing its text or block id', async () => {
    const linked: EditorDocument = {
      ...content,
      content: [
        {
          ...content.content![0]!,
          content: [
            {
              type: 'text',
              text: 'Selected text',
              marks: [{ type: 'link', attrs: { href: 'https://old.example' } }],
            },
          ],
        },
      ],
    };
    editor = new Editor({ extensions: createEditorExtensions(), content: linked });
    editor.view.focus();
    editor.commands.setTextSelection({ from: 1, to: 9 });
    const onOpenChange = vi.fn();

    function ControlledPopover() {
      const [open, setOpen] = useState(true);
      return (
        <>
          <EditorContent editor={editor!} />
          <LinkPopover
            editor={editor!}
            open={open}
            onOpenChange={nextOpen => {
              onOpenChange(nextOpen);
              setOpen(nextOpen);
            }}
          />
        </>
      );
    }

    render(<ControlledPopover />);
    const input = screen.getByRole('textbox', { name: '链接地址' });
    await waitFor(() => expect(input).toHaveFocus());
    expect(input).toHaveValue('https://old.example');

    await userEvent.clear(input);
    await userEvent.type(input, 'new.example/updated{Enter}');

    expect(editor.getAttributes('link').href).toBe('https://new.example/updated');
    expect(editor.getText()).toBe('Selected text');
    expect(editor.getJSON().content?.[0]?.attrs?.blockId).toBe('paragraph-link');
    expect(screen.queryByRole('dialog', { name: '编辑链接' })).not.toBeInTheDocument();
    expect(editor.isFocused).toBe(true);
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  });

  it('prefills and removes an existing link without changing the selected text', async () => {
    const linked: EditorDocument = {
      ...content,
      content: [
        {
          ...content.content![0]!,
          content: [
            {
              type: 'text',
              text: 'Selected text',
              marks: [{ type: 'link', attrs: { href: 'https://old.example' } }],
            },
          ],
        },
      ],
    };
    const { editor: currentEditor } = renderPopover(linked);
    const input = screen.getByRole('textbox', { name: '链接地址' });
    expect(input).toHaveValue('https://old.example');

    await userEvent.click(screen.getByRole('button', { name: '移除链接' }));

    expect(currentEditor.getText()).toBe('Selected text');
    expect(currentEditor.isActive('link')).toBe(false);
    expect(currentEditor.isFocused).toBe(true);
  });
});
