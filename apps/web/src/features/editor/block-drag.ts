import { moveSelectedBlocksTo, NodeRangeSelection, isNodeRangeSelection } from '@dontskb/editor';
import type { Editor } from '@tiptap/react';
import { useEffect, useRef, type RefObject } from 'react';

type BlockTarget = { pos: number; node: Editor['state']['doc'] };
type DragRange = { first: string; last: string };

export function blockDropLabel(ancestors: readonly string[]): string {
  const names: Record<string, string> = {
    doc: '页面',
    bulletList: '无序列表',
    orderedList: '有序列表',
    taskList: '任务列表',
    callout: '提示块',
    blockquote: '引用',
  };
  const parent = ancestors.at(-1) ?? 'doc';
  const listLevels = ancestors.filter(name => ['bulletList', 'orderedList', 'taskList'].includes(name)).length;
  const label = `${names[parent] ?? '内容块'}内`;
  return listLevels > 1 && parent.endsWith('List') ? `${label}（第 ${listLevels} 级列表）` : label;
}

// The upstream nested handle intentionally selects one node. Preserve the
// user's exact range before its dragstart runs and apply schema-checked drops.
export function useBlockDrag(editor: Editor, target: RefObject<BlockTarget | null>, isComposing: () => boolean) {
  const active = useRef<DragRange | null>(null);
  const composition = useRef(isComposing);
  composition.current = isComposing;

  const dragState = () => {
    if (!active.current) return null;
    let from = -1;
    let to = -1;
    editor.state.doc.descendants((node, pos) => {
      if (node.attrs.blockId === active.current?.first) from = pos;
      if (node.attrs.blockId === active.current?.last) to = pos + node.nodeSize;
    });
    if (from < 0 || to <= from) return null;
    const selection = NodeRangeSelection.create(editor.state.doc, from, to, editor.state.doc.resolve(from).depth);
    return editor.state.apply(editor.state.tr.setSelection(selection));
  };

  useEffect(() => {
    const content = editor.view.dom;
    const marker = document.createElement('div');
    marker.className = 'block-drop-indicator';
    marker.setAttribute('role', 'status');
    marker.setAttribute('aria-label', '块放置位置');
    marker.hidden = true;
    document.body.append(marker);
    const clear = () => {
      active.current = null;
      marker.hidden = true;
    };
    const destination = (event: DragEvent) => {
      const state = dragState();
      if (!state) return null;
      const source = state.doc.nodeAt(state.selection.from);
      let element = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-blockid]') : null;
      while (element && content.contains(element)) {
        const id = element.getAttribute('data-blockid');
        let pos = -1;
        state.doc.descendants((node, at) => {
          if (node.attrs.blockId === id) pos = at;
        });
        const node = pos < 0 ? null : state.doc.nodeAt(pos);
        const box = element.getBoundingClientRect();
        if (
          node &&
          ((source?.type.name !== 'listItem' && source?.type.name !== 'taskItem') || node.type === source.type)
        ) {
          const before = event.clientY < box.top + box.height / 2;
          const at = pos + (before ? 0 : node.nodeSize);
          const tr = moveSelectedBlocksTo(state, at);
          if (tr) {
            const $at = state.doc.resolve(at);
            const ancestors = Array.from({ length: $at.depth + 1 }, (_, depth) => $at.node(depth).type.name);
            return { tr, box, before, label: blockDropLabel(ancestors) };
          }
        }
        element = element.parentElement?.closest<HTMLElement>('[data-blockid]') ?? null;
      }
      return null;
    };
    const over = (event: DragEvent) => {
      if (!active.current) return;
      event.preventDefault();
      const drop = destination(event);
      marker.hidden = !drop;
      if (!drop) {
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'none';
        return;
      }
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
      Object.assign(marker.style, {
        left: `${drop.box.left}px`,
        top: `${drop.before ? drop.box.top : drop.box.bottom}px`,
        width: `${drop.box.width}px`,
      });
      marker.textContent = drop.label;
    };
    const drop = (event: DragEvent) => {
      if (!active.current) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const result = editor.isEditable && !composition.current() ? destination(event) : null;
      editor.view.dragging = null;
      clear();
      if (result) {
        editor.view.dispatch(result.tr.scrollIntoView());
        editor.view.focus();
      }
    };
    content.addEventListener('dragover', over, true);
    content.addEventListener('drop', drop, true);
    document.addEventListener('dragend', clear);
    document.addEventListener('drop', clear);
    return () => {
      content.removeEventListener('dragover', over, true);
      content.removeEventListener('drop', drop, true);
      document.removeEventListener('dragend', clear);
      document.removeEventListener('drop', clear);
      marker.remove();
      active.current = null;
    };
  }, [editor]);

  return (event: DragEvent) => {
    const hovered = target.current;
    if (!editor.isEditable || composition.current() || !hovered) {
      event.preventDefault();
      return;
    }
    const current = editor.state.selection;
    const range =
      isNodeRangeSelection(current) && hovered.pos >= current.from && hovered.pos < current.to
        ? current
        : NodeRangeSelection.create(
            editor.state.doc,
            hovered.pos,
            hovered.pos + hovered.node.nodeSize,
            editor.state.doc.resolve(hovered.pos).depth,
          );
    active.current = {
      first: editor.state.doc.nodeAt(range.from)!.attrs.blockId as string,
      last: editor.state.doc.nodeAt(range.ranges.at(-1)!.$from.pos)!.attrs.blockId as string,
    };
    queueMicrotask(() => {
      if (editor.isDestroyed) return;
      const state = dragState();
      if (!state) return;
      editor.view.dispatch(editor.state.tr.setSelection(state.selection));
      editor.view.dragging = { slice: state.selection.content(), move: true };
    });
  };
}
