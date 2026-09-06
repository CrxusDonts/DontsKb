import { createEditorExtensions, type EditorDocument } from '@dontskb/editor';
import { Editor, EditorContent } from '@tiptap/react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';

import { createAssetNodeViewExtensions } from '../../../../src/features/assets/asset-node-view';

function extensions() {
  return [
    ...createEditorExtensions().filter((extension) => (
      extension.name !== 'assetImage' && extension.name !== 'attachment'
    )),
    ...createAssetNodeViewExtensions(),
  ];
}

let editor: Editor | undefined;

afterEach(() => {
  editor?.destroy();
  editor = undefined;
});

describe('asset node views', () => {
  it('renders a protected image with its block id and persists the editable description as alt', async () => {
    const content: EditorDocument = {
      type: 'doc',
      content: [{
        type: 'assetImage',
        attrs: {
          blockId: 'image-block',
          assetId: '11111111-1111-4111-8111-111111111111',
          filename: 'diagram.png',
          mimeType: 'image/png',
          size: 2048,
          alt: '',
        },
      }],
    };
    editor = new Editor({ extensions: extensions(), content });
    render(<EditorContent editor={editor} />);

    const figure = screen.getByRole('figure');
    expect(figure).toHaveAttribute('data-blockid', 'image-block');
    expect(screen.getByRole('img')).toHaveAttribute(
      'src',
      '/api/v1/assets/11111111-1111-4111-8111-111111111111/content',
    );

    await userEvent.type(screen.getByRole('textbox', { name: '图片说明' }), '系统结构图');

    expect(editor.getJSON().content?.[0]?.attrs?.alt).toBe('系统结构图');
    expect(screen.getByRole('img')).toHaveAttribute('alt', '系统结构图');
  });

  it('renders attachment metadata and an explicit download action without exposing storage paths', () => {
    const content: EditorDocument = {
      type: 'doc',
      content: [{
        type: 'attachment',
        attrs: {
          blockId: 'attachment-block',
          assetId: '22222222-2222-4222-8222-222222222222',
          filename: 'notes.txt',
          mimeType: 'text/plain',
          size: 2048,
          alt: null,
        },
      }],
    };
    editor = new Editor({ extensions: extensions(), content });
    render(<EditorContent editor={editor} />);

    const attachment = screen.getByRole('group', { name: '附件 notes.txt' });
    expect(attachment).toHaveAttribute('data-blockid', 'attachment-block');
    expect(attachment).toHaveTextContent('2 KB');
    expect(screen.getByRole('link', { name: '下载 notes.txt' })).toHaveAttribute(
      'href',
      '/api/v1/assets/22222222-2222-4222-8222-222222222222/content',
    );
    expect(attachment.textContent).not.toContain('/var/');
  });
});
