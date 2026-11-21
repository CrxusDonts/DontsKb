import { createEditorExtensions, type EditorDocument } from '@dontskb/editor';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Editor, EditorContent } from '@tiptap/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LinkHoverCard } from '../../../../src/features/editor/toolbars/link-hover-card';

let editor: Editor | undefined;

function renderLinkCard(href = 'https://example.test/docs/guide?tab=1', isComposing = () => false) {
  const content: EditorDocument = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: 'link-block' },
        content: [
          { type: 'text', text: '前文 ' },
          { type: 'text', text: '外部参考', marks: [{ type: 'link', attrs: { href } }] },
          { type: 'text', text: ' 后文' },
        ],
      },
    ],
  };
  editor = new Editor({ extensions: createEditorExtensions(), content });
  render(
    <>
      <EditorContent editor={editor} />
      <LinkHoverCard editor={editor} isComposing={isComposing} />
    </>,
  );
  return { editor, link: screen.getByRole('link', { name: '外部参考' }) };
}

afterEach(() => {
  editor?.destroy();
  editor = undefined;
  vi.restoreAllMocks();
});

describe('LinkHoverCard', () => {
  it('opens on clicking an external link, displays full URL, and exposes Open/Copy/Edit/Unlink', async () => {
    const url = 'https://example.test/very/long/path?query=1&mode=edit';
    const { link } = renderLinkCard(url);

    fireEvent.click(link);

    const dialog = await screen.findByRole('dialog', { name: '链接操作' });
    expect(dialog).toBeVisible();
    expect(dialog).toHaveTextContent(url);

    const openLink = screen.getByRole('link', { name: '打开' });
    expect(openLink).toHaveAttribute('href', url);
    expect(openLink).toHaveAttribute('target', '_blank');
    expect(openLink).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByRole('button', { name: '复制链接' })).toBeVisible();
    expect(screen.getByRole('button', { name: '编辑' })).toBeVisible();
    expect(screen.getByRole('button', { name: '取消链接' })).toBeVisible();
  });

  it('copies the full URL when clicking Copy', async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    const url = 'https://example.test/copy-me';
    const { link } = renderLinkCard(url);

    fireEvent.click(link);
    await screen.findByRole('dialog', { name: '链接操作' });

    await user.click(screen.getByRole('button', { name: '复制链接' }));

    expect(writeText).toHaveBeenCalledWith(url);
    expect(screen.getByRole('button', { name: '复制链接' })).toHaveTextContent('已复制');
  });

  it('edits the entire link URL in place without dragging a selection', async () => {
    const user = userEvent.setup();
    const { editor: current, link } = renderLinkCard('https://old.example.test');

    fireEvent.click(link);
    await screen.findByRole('dialog', { name: '链接操作' });

    await user.click(screen.getByRole('button', { name: '编辑' }));
    const input = screen.getByRole('textbox', { name: '链接地址' });
    expect(input).toHaveValue('https://old.example.test');

    await user.clear(input);
    await user.type(input, 'javascript:alert(1)');
    await user.click(screen.getByRole('button', { name: '保存' }));
    expect(screen.getByRole('alert')).toHaveTextContent('请输入有效的 HTTP、HTTPS 或邮件链接');

    await user.clear(input);
    await user.type(input, 'https://updated.example.test/page');
    await user.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: '链接操作' })).not.toBeInTheDocument());
    const updatedLink = screen.getByRole('link', { name: '外部参考' });
    expect(updatedLink).toHaveAttribute('href', 'https://updated.example.test/page');
    expect(current.isFocused).toBe(true);
  });

  it('removes the link mark across the whole link when clicking Unlink', async () => {
    const user = userEvent.setup();
    const { editor: current, link } = renderLinkCard('https://unlink.example.test');

    fireEvent.click(link);
    await screen.findByRole('dialog', { name: '链接操作' });

    await user.click(screen.getByRole('button', { name: '取消链接' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: '链接操作' })).not.toBeInTheDocument());
    expect(screen.queryByRole('link', { name: '外部参考' })).not.toBeInTheDocument();
    expect(current.getText()).toBe('前文 外部参考 后文');
    expect(current.isFocused).toBe(true);
  });

  it('does not open for internal links, modifier clicks, or during IME composition', () => {
    const composing = vi.fn(() => false);
    const content: EditorDocument = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'mix-block' },
          content: [
            {
              type: 'internalLink',
              attrs: {
                targetDocumentId: '11111111-1111-4111-8111-111111111111',
                targetBlockId: null,
                label: '站内页面',
              },
            },
            { type: 'text', text: ' ' },
            { type: 'text', text: '外链', marks: [{ type: 'link', attrs: { href: 'https://example.test' } }] },
          ],
        },
      ],
    };
    editor = new Editor({ extensions: createEditorExtensions(), content });
    render(
      <>
        <EditorContent editor={editor} />
        <LinkHoverCard editor={editor} isComposing={composing} />
      </>,
    );

    fireEvent.click(screen.getByRole('link', { name: '站内页面' }));
    expect(screen.queryByRole('dialog', { name: '链接操作' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('link', { name: '外链' }), { metaKey: true });
    expect(screen.queryByRole('dialog', { name: '链接操作' })).not.toBeInTheDocument();

    composing.mockReturnValue(true);
    fireEvent.click(screen.getByRole('link', { name: '外链' }));
    expect(screen.queryByRole('dialog', { name: '链接操作' })).not.toBeInTheDocument();
  });

  it('closes on Escape (non-IME) and when a non-empty text selection is made', async () => {
    const { editor: current, link } = renderLinkCard('https://escape.example.test');
    fireEvent.click(link);
    await screen.findByRole('dialog', { name: '链接操作' });

    fireEvent.keyDown(document, { key: 'Escape', keyCode: 229 });
    expect(screen.getByRole('dialog', { name: '链接操作' })).toBeVisible();

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '链接操作' })).not.toBeInTheDocument());

    fireEvent.click(link);
    await screen.findByRole('dialog', { name: '链接操作' });
    act(() => {
      current.commands.setTextSelection({ from: 4, to: 8 });
    });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '链接操作' })).not.toBeInTheDocument());
  });
});
