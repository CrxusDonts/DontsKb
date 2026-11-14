import { createEditorExtensions, type EditorDocument } from '@dontskb/editor';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Editor } from '@tiptap/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  BlockActionsMenu,
  blockControlGutter,
  blockSupportsTypeConversion,
} from '../../../../src/features/editor/selection/block-controls';

const nestedListDocument: EditorDocument = {
  type: 'doc',
  content: [
    {
      type: 'bulletList',
      attrs: { blockId: 'list-1' },
      content: [
        {
          type: 'listItem',
          attrs: { blockId: 'item-1' },
          content: [
            {
              type: 'paragraph',
              attrs: { blockId: 'paragraph-1' },
              content: [{ type: 'text', text: 'Nested item' }],
            },
          ],
        },
      ],
    },
  ],
};

let editor: Editor | undefined;

afterEach(() => {
  editor?.destroy();
  editor = undefined;
});

describe('nested block actions', () => {
  it('moves controls outside the nearest list boundary and caps deeply nested offsets', () => {
    expect(blockControlGutter(180)).toBe(12);
    expect(blockControlGutter(180, 156)).toBe(36);
    expect(blockControlGutter(260, 120)).toBe(72);
    expect(blockControlGutter(120, 140)).toBe(12);
  });

  it('offers type conversion for a nested list-item container', async () => {
    const user = userEvent.setup();
    editor = new Editor({
      extensions: createEditorExtensions(),
      content: nestedListDocument,
    });
    let listItem = editor.state.doc;
    editor.state.doc.descendants(node => {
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
        onInsert={vi.fn()}
        onCopyLink={vi.fn()}
        onMove={vi.fn()}
        onIndent={vi.fn()}
        onOutdent={vi.fn()}
        onClose={vi.fn()}
        onConvert={vi.fn()}
        onDuplicate={onDuplicate}
        onDelete={onDelete}
      />,
    );

    expect(screen.getByRole('menuitem', { name: '二级标题' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: '待办列表' })).toBeInTheDocument();
    await user.click(screen.getByRole('menuitem', { name: '复制块' }));
    await user.click(screen.getByRole('menuitem', { name: '删除块' }));
    expect(onDuplicate).toHaveBeenCalledOnce();
    expect(onDelete).toHaveBeenCalledOnce();
  });
});

describe('block menu navigation', () => {
  it('focuses the first action, roves with arrows/Home/End and closes on Escape', async () => {
    const user = userEvent.setup();
    const close = vi.fn();
    render(
      <BlockActionsMenu
        canConvert={false}
        onConvert={vi.fn()}
        onDuplicate={vi.fn()}
        onDelete={vi.fn()}
        onInsert={vi.fn()}
        onCopyLink={vi.fn()}
        onMove={vi.fn()}
        onIndent={vi.fn()}
        onOutdent={vi.fn()}
        onClose={close}
      />,
    );
    expect(screen.getByRole('menuitem', { name: '在上方插入块' })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('menu', { name: '块操作菜单' }), { key: 'ArrowDown', isComposing: true });
    expect(screen.getByRole('menuitem', { name: '在上方插入块' })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('menu', { name: '块操作菜单' }), { key: 'Escape', keyCode: 229 });
    expect(close).not.toHaveBeenCalled();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: '在下方插入块' })).toHaveFocus();
    await user.keyboard('{End}');
    expect(screen.getByRole('menuitem', { name: '删除块' })).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: '在上方插入块' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(close).toHaveBeenCalledOnce();
  });
});
