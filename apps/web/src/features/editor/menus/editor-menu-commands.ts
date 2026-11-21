import type { VirtualElement } from '@floating-ui/dom';
import type { Editor } from '@tiptap/react';
import type { AssetUploadKind } from '../../assets/asset-upload-controller';
import type { InternalLinkItem } from './internal-link-items';
import type { SlashItemId } from './slash-items';

export interface SlashSession {
  from: number;
  to: number;
}
export interface InternalLinkSession {
  from: number;
  to: number;
}
export function canStartSlash(editor: Editor, trigger: string): boolean {
  const { selection } = editor.state;
  const $from = selection.$from;
  if (!editor.isEditable || !$from.parent.isTextblock || $from.parent.type.spec.code) {
    return false;
  }
  if (trigger === '/' || trigger === '／') {
    return true;
  }
  if (trigger === '、') {
    return selection.empty && $from.parentOffset === 0;
  }
  return false;
}

export function slashTextInRange(editor: Editor, session: SlashSession): string | null {
  const { doc } = editor.state;
  if (!editor.isEditable || session.from < 0 || session.to <= session.from || session.to > doc.content.size) {
    return null;
  }

  const $from = doc.resolve(session.from);
  const $to = doc.resolve(session.to);
  if (!$from.parent.isTextblock || $from.parent !== $to.parent || $from.parent.type.spec.code) {
    return null;
  }
  const trigger = doc.textBetween(session.from, session.from + 1, '', '');
  if (trigger !== '/' && trigger !== '／' && !(trigger === '、' && $from.parentOffset === 0)) {
    return null;
  }

  return doc.textBetween(session.from + 1, session.to, '', '');
}

export function slashQuery(editor: Editor, session: SlashSession): string | null {
  const { selection } = editor.state;
  if (!selection.empty || selection.from < session.from + 1 || selection.from > session.to) {
    return null;
  }
  return slashTextInRange(editor, session);
}

export function internalLinkTextInRange(editor: Editor, session: InternalLinkSession): string | null {
  const { doc } = editor.state;
  if (!editor.isEditable || session.from < 0 || session.to < session.from + 2 || session.to > doc.content.size) {
    return null;
  }

  const $from = doc.resolve(session.from);
  const $to = doc.resolve(session.to);
  if (!$from.parent.isTextblock || $from.parent !== $to.parent || $from.parent.type.spec.code) {
    return null;
  }
  const prefix = doc.textBetween(session.from, session.from + 2, '', '');
  if (prefix !== '[[' && prefix !== '【【') {
    return null;
  }

  return doc.textBetween(session.from + 2, session.to, '', '');
}

export function internalLinkQuery(editor: Editor, session: InternalLinkSession): string | null {
  const { selection } = editor.state;
  if (!selection.empty || selection.from < session.from + 2 || selection.from > session.to) {
    return null;
  }
  return internalLinkTextInRange(editor, session);
}

export function canStartInternalLink(editor: Editor, trigger: '[' | '【' = '['): boolean {
  const { doc, selection } = editor.state;
  if (!selection.empty || selection.from <= 0 || selection.$from.parent.type.spec.code) {
    return false;
  }
  const previousPosition = selection.from - 1;
  const $previous = doc.resolve(previousPosition);
  if (!$previous.parent.isTextblock || $previous.parent !== selection.$from.parent) {
    return false;
  }
  return doc.textBetween(previousPosition, selection.from, '', '') === trigger;
}

export function detectComposedMenuTrigger(
  editor: Editor,
): { kind: 'slash'; session: SlashSession } | { kind: 'internalLink'; session: InternalLinkSession } | null {
  const { selection } = editor.state;
  const $from = selection.$from;
  if (!editor.isEditable || !selection.empty || !$from.parent.isTextblock || $from.parent.type.spec.code) {
    return null;
  }
  const textBefore = $from.parent.textBetween(0, $from.parentOffset, '', '');
  if (textBefore.endsWith('【【') || textBefore.endsWith('[[')) {
    return { kind: 'internalLink', session: { from: selection.from - 2, to: selection.from } };
  }
  if (textBefore.endsWith('／') || textBefore.endsWith('/')) {
    return { kind: 'slash', session: { from: selection.from - 1, to: selection.from } };
  }
  if (textBefore === '、') {
    return { kind: 'slash', session: { from: selection.from - 1, to: selection.from } };
  }
  return null;
}

function currentTextBlockId(editor: Editor): string | undefined {
  const { $from } = editor.state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth);
    if (node.isTextblock && typeof node.attrs.blockId === 'string') {
      return node.attrs.blockId;
    }
  }
  return undefined;
}

export function runSlashCommand(
  editor: Editor,
  itemId: SlashItemId,
  session: SlashSession,
  requestAsset: (kind: AssetUploadKind) => void,
  requestHtml?: (session: SlashSession) => void,
  requestAi?: () => void,
): boolean {
  if (!editor.isEditable || slashQuery(editor, session) === null) {
    return false;
  }

  if (itemId === 'html') {
    if (!requestHtml) return false;
    requestHtml(session);
    return true;
  }
  const blockId = currentTextBlockId(editor);
  const chain = editor.chain().focus().deleteRange({ from: session.from, to: session.to });
  const idAttributes = blockId === undefined ? {} : { blockId };

  switch (itemId) {
    case 'ask-ai':
      if (!requestAi) return false;
      if (!chain.run()) return false;
      requestAi();
      return true;
    case 'paragraph':
      return chain.setNode('paragraph', idAttributes).run();
    case 'heading-1':
    case 'heading-2':
    case 'heading-3':
      return chain.setNode('heading', { level: Number(itemId.at(-1)), ...idAttributes }).run();
    case 'bullet-list':
      return chain.toggleBulletList().run();
    case 'ordered-list':
      return chain.toggleOrderedList().run();
    case 'task-list':
      return chain.toggleTaskList().run();
    case 'quote':
      return chain.toggleBlockquote().run();
    case 'diagram':
      return chain.insertContent({ type: 'diagram' }).run();
    case 'columns-2':
      return chain.setColumns(2).run();
    case 'columns-3':
      return chain.setColumns(3).run();
    case 'details':
      return chain.setDetails().run();
    case 'table':
      return chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
    case 'callout':
      return chain.wrapIn('callout', { kind: 'note' }).run();
    case 'mermaid':
      return chain.setCodeBlock({ language: 'mermaid', ...idAttributes }).run();
    case 'code-block':
      return chain.setNode('codeBlock', idAttributes).run();
    case 'image':
    case 'attachment':
      if (!chain.run()) return false;
      requestAsset(itemId);
      return true;
    case 'divider':
      return chain.setHorizontalRule().run();
  }
}

export function insertInternalLink(editor: Editor, item: InternalLinkItem, session: InternalLinkSession): boolean {
  if (!editor.isEditable || internalLinkQuery(editor, session) === null) {
    return false;
  }
  return editor
    .chain()
    .focus()
    .deleteRange({ from: session.from, to: session.to })
    .insertInternalLink({
      targetDocumentId: item.documentId,
      targetBlockId: null,
      label: item.label,
    })
    .run();
}

export function menuAnchor(editor: Editor, session: SlashSession | InternalLinkSession): VirtualElement {
  return {
    contextElement: editor.view.dom,
    getBoundingClientRect() {
      try {
        const caret = editor.view.coordsAtPos(session.from);
        return new DOMRect(caret.left, caret.top, 0, caret.bottom - caret.top);
      } catch {
        return editor.view.dom.getBoundingClientRect();
      }
    },
  };
}
