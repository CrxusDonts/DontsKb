import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createEditorExtensions, type EditorDocument } from '@dontskb/editor';
import { Editor } from '@tiptap/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { BlockActionsMenu, blockSupportsTypeConversion } from '../../../../src/features/editor/block-controls';

const nestedListDocument: EditorDocument = {
  type: 'doc',
  content: [{
    type: 'bulletList',
    attrs: { blockId: 'list-1' },
    content: [{
      type: 'listItem',
      attrs: { blockId: 'item-1' },
      content: [{
        type: 'paragraph',
        attrs: { blockId: 'paragraph-1' },
        content: [{ type: 'text', text: 'Nested item' }],
      }],
    }],
  }],
};

let editor: Editor | undefined;

afterEach(() => {
  editor?.destroy();
  editor = undefined;
});

describe('nested block actions', () => {
  it('does not offer type conversion for a nested list-item container', async () => {
    const user = userEvent.setup();
    editor = new Editor({
      extensions: createEditorExtensions(),
      content: nestedListDocument,
    });
    let listItem = editor.state.doc;
    editor.state.doc.descendants((node) => {
      if (node.type.name === 'listItem') {
        listItem = node;
        return false;
      }
      return true;
    });

    const onDuplicate = vi.fn();
    const onDelete = vi.fn();
    render(
      <BlockActionsMenu
        canConvert={blockSupportsTypeConversion(listItem)}
        onInsert={vi.fn()} onCopyLink={vi.fn()} onMove={vi.fn()} onIndent={vi.fn()} onOutdent={vi.fn()} onClose={vi.fn()}
        onConvert={vi.fn()}
        onDuplicate={onDuplicate}
        onDelete={onDelete}
      />,
    );

    expect(screen.queryByRole('menuitem', { name: 'Heading 2' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('menuitem', { name: 'Duplicate block' }));
    await user.click(screen.getByRole('menuitem', { name: 'Delete block' }));
    expect(onDuplicate).toHaveBeenCalledOnce();
    expect(onDelete).toHaveBeenCalledOnce();
  });
});

describe('block menu navigation', () => {
  it('focuses the first action, roves with arrows/Home/End and closes on Escape', async () => {
    const user = userEvent.setup();
    const close = vi.fn();
    render(<BlockActionsMenu canConvert={false} onConvert={vi.fn()} onDuplicate={vi.fn()} onDelete={vi.fn()} onInsert={vi.fn()} onCopyLink={vi.fn()} onMove={vi.fn()} onIndent={vi.fn()} onOutdent={vi.fn()} onClose={close} />);
    expect(screen.getByRole('menuitem', { name: 'Insert block before' })).toHaveFocus();
    await user.keyboard('{ArrowDown}'); expect(screen.getByRole('menuitem', { name: 'Insert block after' })).toHaveFocus();
    await user.keyboard('{End}'); expect(screen.getByRole('menuitem', { name: 'Delete block' })).toHaveFocus();
    await user.keyboard('{ArrowDown}'); expect(screen.getByRole('menuitem', { name: 'Insert block before' })).toHaveFocus();
    await user.keyboard('{Escape}'); expect(close).toHaveBeenCalledOnce();
  });
});
