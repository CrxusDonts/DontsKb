import { createEditorExtensions, type EditorDocument } from '@dontskb/editor';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Editor } from '@tiptap/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  BlockActionsMenu,
  blockControlGutter,
  blockSupportsTypeConversion,
  extractBlockAiText,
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

describe('block menu AI actions', () => {
  it('exposes polish, summarize and attach AI actions when onAskAgentBlock is provided', async () => {
    const user = userEvent.setup();
    const onAskAgentBlock = vi.fn();
    render(
      <BlockActionsMenu
        canConvert={false}
        onConvert={vi.fn()}
        onDuplicate={vi.fn()}
        onDelete={vi.fn()}
        onInsert={vi.fn()}
        onCopyLink={vi.fn()}
        onAskAgentBlock={onAskAgentBlock}
        onMove={vi.fn()}
        onIndent={vi.fn()}
        onOutdent={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByText('让 AI 处理此块')).toBeVisible();
    await user.click(screen.getByRole('menuitem', { name: '润色此块' }));
    await user.click(screen.getByRole('menuitem', { name: '总结解释' }));
    await user.click(screen.getByRole('menuitem', { name: '提取关键信息' }));
    await user.click(screen.getByRole('menuitem', { name: '转为表格或流程图' }));
    await user.click(screen.getByRole('menuitem', { name: '加入 Agent 上下文' }));
    expect(onAskAgentBlock).toHaveBeenNthCalledWith(1, 'polish');
    expect(onAskAgentBlock).toHaveBeenNthCalledWith(2, 'summarize');
    expect(onAskAgentBlock).toHaveBeenNthCalledWith(3, 'extract');
    expect(onAskAgentBlock).toHaveBeenNthCalledWith(4, 'diagram');
    expect(onAskAgentBlock).toHaveBeenNthCalledWith(5, 'attach');
  });

  it('extracts plain text for ordinary text/list/blockquote/callout blocks and ignores empty or divider blocks', () => {
    const doc: EditorDocument = {
      type: 'doc',
      content: [
        {
          type: 'blockquote',
          attrs: { blockId: 'quote-1' },
          content: [
            {
              type: 'paragraph',
              attrs: { blockId: 'qp-1' },
              content: [{ type: 'text', text: '引用的核心观点' }],
            },
          ],
        },
        {
          type: 'horizontalRule',
          attrs: { blockId: 'hr-1' },
        },
        {
          type: 'paragraph',
          attrs: { blockId: 'empty-1' },
        },
      ],
    };
    editor = new Editor({
      extensions: createEditorExtensions(),
      content: doc,
    });
    const quoteNode = editor.state.doc.child(0);
    const hrPos = quoteNode.nodeSize;
    const hrNode = editor.state.doc.child(1);
    const emptyPos = hrPos + hrNode.nodeSize;
    const emptyNode = editor.state.doc.child(2);

    expect(extractBlockAiText(editor, { node: quoteNode, pos: 0 })).toBe('引用的核心观点');
    expect(extractBlockAiText(editor, { node: hrNode, pos: hrPos })).toBe('');
    expect(extractBlockAiText(editor, { node: emptyNode, pos: emptyPos })).toBe('');
  });

  it('treats canonical non-text blocks (assetImage, attachment, htmlEmbed, diagram, horizontalRule) as non-AI-text', () => {
    const doc: EditorDocument = {
      type: 'doc',
      content: [
        {
          type: 'assetImage',
          attrs: {
            blockId: 'img-1',
            assetId: '11111111-1111-4111-8111-111111111111',
            filename: 'photo.png',
            mimeType: 'image/png',
            size: 100,
            alt: '配图',
          },
        },
        {
          type: 'attachment',
          attrs: {
            blockId: 'att-1',
            assetId: '22222222-2222-4222-8222-222222222222',
            filename: 'doc.pdf',
            mimeType: 'application/pdf',
            size: 200,
          },
        },
        {
          type: 'htmlEmbed',
          attrs: {
            blockId: 'html-1',
            assetId: '33333333-3333-4333-8333-333333333333',
            filename: 'demo.html',
            mimeType: 'text/html',
            size: 300,
            title: '互动演示',
            caption: null,
            height: 420,
            externalResources: false,
          },
        },
        {
          type: 'diagram',
          attrs: {
            blockId: 'dia-1',
            title: '流程图',
            sourceAssetId: null,
            previewAssetId: null,
          },
        },
      ],
    };
    editor = new Editor({
      extensions: createEditorExtensions(),
      content: doc,
    });
    let pos = 0;
    for (let index = 0; index < editor.state.doc.childCount; index += 1) {
      const node = editor.state.doc.child(index);
      expect(extractBlockAiText(editor, { node, pos })).toBe('');
      pos += node.nodeSize;
    }
  });
});
