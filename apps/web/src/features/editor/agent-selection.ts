import { parseEditorDocument, type EditorDocument } from '@dontskb/editor';
import type { Editor } from '@tiptap/react';

export interface AgentSelectionRange {
  blockId: string;
  from: number;
  to: number;
  selectedText: string;
}
export interface AgentSelectionSnapshot {
  content: EditorDocument;
  text: string;
  blockIds: string[];
  selectionRanges: AgentSelectionRange[];
  editError?: string;
}
export type AgentSelectionCommand = 'ask' | 'polish' | 'shorten';

/** ProseMirror text offsets are UTF16. Only text+marks have the same offsets as block.textContent. */
export function captureAgentSelection(editor: Editor): AgentSelectionSnapshot {
  const { from, to } = editor.state.selection;
  const ranges: AgentSelectionRange[] = [];
  const blockIds = new Set<string>();
  let unsupported = false;
  editor.state.doc.nodesBetween(from, to, (node, position) => {
    if (typeof node.attrs.blockId === 'string') blockIds.add(node.attrs.blockId);
    if (node.isAtom && !node.isText) {
      unsupported = true;
      return false;
    }
    if (!node.isTextblock) return;
    if (
      !['paragraph', 'heading'].includes(node.type.name) ||
      !node.content.content.every(child => child.isText) ||
      typeof node.attrs.blockId !== 'string'
    ) {
      unsupported = true;
      return false;
    }
    const start = Math.max(0, from - position - 1);
    const end = Math.min(node.textContent.length, to - position - 1);
    if (start < end)
      ranges.push({
        blockId: node.attrs.blockId,
        from: start,
        to: end,
        selectedText: node.textContent.slice(start, end),
      });
    return false;
  });
  return {
    content: parseEditorDocument(editor.state.doc.toJSON()),
    text: editor.state.doc.textBetween(from, to, '\n'),
    blockIds: [...blockIds],
    selectionRanges: unsupported ? [] : ranges,
    ...(unsupported || !ranges.length
      ? { editError: '这段选区包含非纯文字内容，暂时只能提问；请仅选择普通段落或标题中的文字。' }
      : {}),
  };
}
