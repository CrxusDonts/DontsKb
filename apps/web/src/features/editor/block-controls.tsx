import { DotsSixVertical, Plus, Trash } from '@phosphor-icons/react';
import { DragHandle } from '@tiptap/extension-drag-handle-react';
import type { Editor } from '@tiptap/react';
import { useRef, useState } from 'react';

import { createBlockId, duplicateBlockWithFreshIds } from '@dontskb/editor';

type ProseMirrorNode = Editor['state']['doc'];

interface BlockTarget {
  node: ProseMirrorNode;
  pos: number;
}

interface BlockControlsProps {
  editor: Editor;
  isComposing: () => boolean;
}

function currentBlockTarget(editor: Editor): BlockTarget | null {
  const { selection } = editor.state;
  const selectedNode = (selection as typeof selection & { node?: ProseMirrorNode }).node;
  if (selectedNode?.attrs.blockId !== undefined) {
    return { node: selectedNode, pos: selection.from };
  }

  const { $from } = selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth);
    if (node.attrs.blockId !== undefined) {
      return { node, pos: $from.before(depth) };
    }
  }
  return null;
}

function currentTarget(editor: Editor, target: BlockTarget | null): BlockTarget | null {
  if (target !== null) {
    const currentNode = editor.state.doc.nodeAt(target.pos);
    if (currentNode !== null && currentNode.attrs.blockId === target.node.attrs.blockId) {
      return { node: currentNode, pos: target.pos };
    }
  }
  return currentBlockTarget(editor);
}

function textBlockTarget(target: BlockTarget): BlockTarget | null {
  if (target.node.isTextblock) {
    return target;
  }

  let nestedTarget: BlockTarget | null = null;
  target.node.descendants((node, relativePos) => {
    if (!node.isTextblock) {
      return nestedTarget === null;
    }
    nestedTarget = { node, pos: target.pos + relativePos + 1 };
    return false;
  });
  return nestedTarget;
}

function createSiblingNode(editor: Editor, target: BlockTarget): ProseMirrorNode | null {
  if (target.node.type.name === 'listItem') {
    const paragraph = editor.schema.nodes.paragraph?.create({ blockId: createBlockId() });
    return paragraph === undefined
      ? null
      : editor.schema.nodes.listItem?.create({ blockId: createBlockId() }, paragraph) ?? null;
  }
  if (target.node.type.name === 'taskItem') {
    const paragraph = editor.schema.nodes.paragraph?.create({ blockId: createBlockId() });
    return paragraph === undefined
      ? null
      : editor.schema.nodes.taskItem?.create({ checked: false, blockId: createBlockId() }, paragraph) ?? null;
  }
  return editor.schema.nodes.paragraph?.create({ blockId: createBlockId() }) ?? null;
}

export function BlockControls({ editor, isComposing }: BlockControlsProps) {
  const targetRef = useRef<BlockTarget | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const closeMenu = () => setMenuOpen(false);

  const selectTarget = (): BlockTarget | null => {
    const target = currentTarget(editor, targetRef.current);
    if (target === null) {
      return null;
    }
    const selectable = textBlockTarget(target);
    if (selectable !== null) {
      editor.commands.setTextSelection(selectable.pos + 1);
    } else {
      editor.commands.setNodeSelection(target.pos);
    }
    return target;
  };

  const convertTo = (type: 'paragraph' | 'heading', level?: 1 | 2 | 3) => {
    if (isComposing()) {
      return;
    }
    const target = selectTarget();
    if (target === null) {
      return;
    }
    const textTarget = textBlockTarget(target);
    const blockId = textTarget?.node.attrs.blockId;
    editor.chain().focus().setNode(type, {
      ...(type === 'heading' ? { level } : {}),
      ...(blockId === undefined ? {} : { blockId }),
    }).run();
    targetRef.current = null;
    closeMenu();
  };

  const addBlock = () => {
    if (isComposing()) {
      return;
    }
    const target = currentTarget(editor, targetRef.current);
    if (target === null) {
      return;
    }
    const sibling = createSiblingNode(editor, target);
    if (sibling === null) {
      return;
    }
    const insertAt = target.pos + target.node.nodeSize;
    editor.view.dispatch(editor.state.tr.insert(insertAt, sibling));
    editor.commands.setTextSelection(insertAt + (sibling.isTextblock ? 1 : 2));
    editor.commands.focus();
    targetRef.current = null;
  };

  const duplicateBlock = () => {
    if (isComposing()) {
      return;
    }
    const target = currentTarget(editor, targetRef.current);
    if (target === null) {
      return;
    }
    const duplicateJson = duplicateBlockWithFreshIds(target.node.toJSON());
    const duplicate = editor.schema.nodeFromJSON(duplicateJson);
    const insertAt = target.pos + target.node.nodeSize;
    editor.view.dispatch(editor.state.tr.insert(insertAt, duplicate));
    editor.commands.setTextSelection(insertAt + (duplicate.isTextblock ? 1 : 2));
    editor.commands.focus();
    targetRef.current = null;
    closeMenu();
  };

  const deleteBlock = () => {
    if (isComposing()) {
      return;
    }
    const target = currentTarget(editor, targetRef.current);
    if (target === null) {
      return;
    }
    editor.view.dispatch(editor.state.tr.delete(target.pos, target.pos + target.node.nodeSize));
    editor.commands.focus();
    targetRef.current = null;
    closeMenu();
  };

  return (
    <DragHandle
      editor={editor}
      className="block-drag-handle"
      nested
      onNodeChange={({ node, pos }) => {
        targetRef.current = node === null ? null : { node, pos };
        if (node === null) {
          closeMenu();
        }
      }}
    >
      <div className="block-controls" onPointerDown={(event) => event.preventDefault()}>
        <button className="block-control-button" type="button" aria-label="Add block" onClick={addBlock}>
          <Plus aria-hidden size={16} weight="bold" />
        </button>
        <button
          className="block-control-button block-grip"
          type="button"
          aria-label="Block actions"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((open) => !open)}
        >
          <DotsSixVertical aria-hidden size={18} weight="bold" />
        </button>
        {menuOpen ? (
          <div className="block-menu" role="menu" aria-label="Block actions menu">
            <div className="block-menu-label">Turn into</div>
            <button type="button" role="menuitem" onClick={() => convertTo('paragraph')}>Text</button>
            <button type="button" role="menuitem" onClick={() => convertTo('heading', 1)}>Heading 1</button>
            <button type="button" role="menuitem" onClick={() => convertTo('heading', 2)}>Heading 2</button>
            <button type="button" role="menuitem" onClick={() => convertTo('heading', 3)}>Heading 3</button>
            <div className="block-menu-separator" role="separator" />
            <button type="button" role="menuitem" onClick={duplicateBlock}>Duplicate block</button>
            <button className="block-menu-danger" type="button" role="menuitem" onClick={deleteBlock}>
              <Trash aria-hidden size={15} />
              Delete block
            </button>
          </div>
        ) : null}
      </div>
    </DragHandle>
  );
}
