import { DotsSixVertical, Plus, Trash } from '@phosphor-icons/react';
import { DragHandle } from '@tiptap/extension-drag-handle-react';
import type { Editor } from '@tiptap/react';
import { useCallback, useEffect, useRef, useState } from 'react';

import { blockLink, duplicateBlockWithFreshIds, isNodeRangeSelection, NodeRangeSelection, type BlockDirection } from '@dontskb/editor';
import { blockMenuIndex } from './block-menu-keyboard';
import { useBlockDrag } from './block-drag';

type ProseMirrorNode = Editor['state']['doc'];

interface BlockTarget {
  node: ProseMirrorNode;
  pos: number;
}

interface BlockControlsProps {
  editor: Editor;
  documentId?: string | undefined;
  isComposing: () => boolean;
}

interface BlockActionsMenuProps {
  canConvert: boolean;
  onInsert: (side: 'before' | 'after') => void;
  onCopyLink: (() => void) | undefined;
  onMove: (direction: BlockDirection) => void;
  onIndent: () => void;
  onOutdent: () => void;
  onClose: () => void;
  onConvert: (type: 'paragraph' | 'heading', level?: 1 | 2 | 3) => void;
  onDuplicate: () => void;
  onDelete: () => void;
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

export function blockSupportsTypeConversion(node: ProseMirrorNode): boolean {
  return node.isTextblock;
}

export function BlockActionsMenu({
  canConvert,
  onInsert, onCopyLink, onMove, onIndent, onOutdent, onClose,
  onConvert,
  onDuplicate,
  onDelete,
}: BlockActionsMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const items = ref.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]');
    items?.forEach((item, index) => { item.tabIndex = index === 0 ? 0 : -1; });
    items?.[0]?.focus();
  }, []);
  return (
    <div ref={ref} className="block-menu" role="menu" aria-label="Block actions menu" onKeyDown={event => {
      if (event.key === 'Escape' || event.key === 'Tab') { event.preventDefault(); event.stopPropagation(); onClose(); return; }
      const items = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);
      const next = blockMenuIndex(event.key, items.indexOf(document.activeElement as HTMLButtonElement), items.length);
      if (next !== null) { event.preventDefault(); items.forEach((item, index) => { item.tabIndex = index === next ? 0 : -1; }); items[next]?.focus(); }
    }}>
      <button type="button" role="menuitem" onClick={() => onInsert('before')}>Insert block before</button>
      <button type="button" role="menuitem" onClick={() => onInsert('after')}>Insert block after</button>
      {onCopyLink ? <button type="button" role="menuitem" onClick={onCopyLink}>Copy block link</button> : null}
      <button type="button" role="menuitem" onClick={() => onMove('up')}>Move blocks up</button>
      <button type="button" role="menuitem" onClick={() => onMove('down')}>Move blocks down</button>
      <button type="button" role="menuitem" onClick={onIndent}>Indent blocks</button>
      <button type="button" role="menuitem" onClick={onOutdent}>Outdent blocks</button>
      {canConvert ? (
        <>
          <div className="block-menu-label">Turn into</div>
          <button type="button" role="menuitem" onClick={() => onConvert('paragraph')}>Text</button>
          <button type="button" role="menuitem" onClick={() => onConvert('heading', 1)}>Heading 1</button>
          <button type="button" role="menuitem" onClick={() => onConvert('heading', 2)}>Heading 2</button>
          <button type="button" role="menuitem" onClick={() => onConvert('heading', 3)}>Heading 3</button>
          <div className="block-menu-separator" role="separator" />
        </>
      ) : null}
      <button type="button" role="menuitem" onClick={onDuplicate}>Duplicate block</button>
      <button className="block-menu-danger" type="button" role="menuitem" onClick={onDelete}>
        <Trash aria-hidden size={15} />
        Delete block
      </button>
    </div>
  );
}

export function BlockControls({ editor, documentId, isComposing }: BlockControlsProps) {
  const targetRef = useRef<BlockTarget | null>(null);
  const gripRef = useRef<HTMLButtonElement>(null);
  const [message, setMessage] = useState('');
  const startDrag = useBlockDrag(editor, targetRef, isComposing);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuTarget, setMenuTarget] = useState<BlockTarget | null>(null);

  const closeMenu = useCallback(() => {
    if (menuOpen) editor.view.dispatch(editor.state.tr.setMeta('lockDragHandle', false));
    setMenuOpen(false);
    setMenuTarget(null);
  }, [editor, menuOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    const dismissOutside = (event: PointerEvent) => {
      const controls = gripRef.current?.closest('.block-controls');
      if (event.target instanceof Node && !controls?.contains(event.target)) closeMenu();
    };
    document.addEventListener('pointerdown', dismissOutside, true);
    return () => document.removeEventListener('pointerdown', dismissOutside, true);
  }, [closeMenu, menuOpen]);

  const selectTarget = (): BlockTarget | null => {
    const target = currentTarget(editor, targetRef.current);
    if (target === null) {
      return null;
    }
    if (target.node.isTextblock) {
      editor.commands.setTextSelection(target.pos + 1);
    } else {
      editor.commands.setNodeSelection(target.pos);
    }
    return target;
  };

  const convertTo = (type: 'paragraph' | 'heading', level?: 1 | 2 | 3) => {
    if (!editor.isEditable || isComposing()) {
      return;
    }
    const target = selectTarget();
    if (target === null || !blockSupportsTypeConversion(target.node)) {
      return;
    }
    const blockId = target.node.attrs.blockId;
    editor.chain().focus().setNode(type, {
      ...(type === 'heading' ? { level } : {}),
      ...(blockId === undefined ? {} : { blockId }),
    }).run();
    targetRef.current = null;
    closeMenu();
  };

  const selectRange = () => {
    const target = currentTarget(editor, targetRef.current);
    if (!target) return false;
    const selection = editor.state.selection;
    if (!(isNodeRangeSelection(selection) && target.pos >= selection.from && target.pos < selection.to)) {
      editor.view.dispatch(editor.state.tr.setSelection(NodeRangeSelection.create(editor.state.doc, target.pos, target.pos + target.node.nodeSize, editor.state.doc.resolve(target.pos).depth)));
    }
    return true;
  };

  const runAction = (action: () => boolean) => {
    if (!editor.isEditable || isComposing() || !selectRange()) return;
    const changed = action();
    closeMenu();
    editor.view.focus();
    setMessage(changed ? '' : '此位置无法执行该操作');
    targetRef.current = null;
  };
  const addBlock = () => runAction(() => editor.commands.insertSiblingBlock('after'));
  const copyLink = async () => {
    const target = currentTarget(editor, targetRef.current);
    if (!target || !documentId) return;
    try {
      await navigator.clipboard.writeText(blockLink(documentId, target.node.attrs.blockId as string, window.location.origin));
      closeMenu();
      gripRef.current?.focus();
      setMessage('块链接已复制');
    } catch { setMessage('无法复制链接，请检查浏览器剪贴板权限'); }
  };

  const duplicateBlock = () => {
    if (!editor.isEditable || isComposing()) {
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
    if (!editor.isEditable || isComposing()) {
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

  const toggleMenu = () => {
    if (!editor.isEditable || isComposing()) {
      return;
    }
    if (menuOpen) {
      closeMenu();
      return;
    }

    const target = currentTarget(editor, targetRef.current);
    if (target === null) {
      return;
    }
    targetRef.current = target;
    setMenuTarget(target);
    editor.view.dispatch(editor.state.tr.setMeta('lockDragHandle', true));
    setMenuOpen(true);
  };

  return (
    <DragHandle
      editor={editor}
      className="block-drag-handle"
      nested
      onElementDragStart={startDrag}
      onNodeChange={({ node, pos }) => {
        targetRef.current = node === null ? null : { node, pos };
        if (node === null) {
          closeMenu();
        }
      }}
    >
      <div className="block-controls">
        <button className="block-control-button" type="button" aria-label="Add block" onClick={addBlock}>
          <Plus aria-hidden size={16} weight="bold" />
        </button>
        <button
          ref={gripRef}
          className="block-control-button block-grip"
          type="button"
          aria-label="Block actions"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={toggleMenu}
        >
          <DotsSixVertical aria-hidden size={18} weight="bold" />
        </button>
        {message ? <span className="block-action-status" role="status">{message}</span> : null}
        {menuOpen ? (
          <BlockActionsMenu
            onInsert={side => runAction(() => editor.commands.insertSiblingBlock(side))}
            onCopyLink={documentId ? () => void copyLink() : undefined}
            onMove={direction => runAction(() => editor.commands.moveSelectedBlocks(direction))}
            onIndent={() => runAction(() => editor.commands.indentSelectedBlocks())}
            onOutdent={() => runAction(() => editor.commands.outdentSelectedBlocks())}
            onClose={() => { closeMenu(); gripRef.current?.focus(); }}
            canConvert={menuTarget !== null && blockSupportsTypeConversion(menuTarget.node)}
            onConvert={convertTo}
            onDuplicate={duplicateBlock}
            onDelete={deleteBlock}
          />
        ) : null}
      </div>
    </DragHandle>
  );
}
