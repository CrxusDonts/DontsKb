import { parseHtmlEmbedAttributes, type HtmlEmbedAttributes } from '@dontskb/editor';
import { closeHistory } from '@tiptap/pm/history';
import { Selection, type SelectionBookmark, type Transaction } from '@tiptap/pm/state';
import type { Editor } from '@tiptap/react';
import { type SlashSession, slashTextInRange } from '../menus/editor-menu-commands';

export interface HtmlInsertionTarget {
  bookmark: SelectionBookmark;
  anchorBlockId: string;
  valid: boolean;
  slash?: SlashSession & { text: string };
}
function anchorId(selection: Selection): string | null {
  for (let depth = selection.$from.depth; depth > 0; depth -= 1) {
    const id = selection.$from.node(depth).attrs.blockId;
    if (typeof id === 'string' && id) return id;
  }
  const id = selection.$from.nodeAfter?.attrs.blockId;
  return typeof id === 'string' && id ? id : null;
}
export function captureHtmlInsertionTarget(
  editor: Editor,
  slash?: SlashSession,
  position?: number,
): HtmlInsertionTarget {
  const selection =
    position === undefined ? editor.state.selection : Selection.near(editor.state.doc.resolve(position));
  const id = anchorId(selection);
  if (!id) throw new Error('无法确定插入位置，请先在正文选择位置。');
  return {
    bookmark: selection.getBookmark(),
    anchorBlockId: id,
    valid: true,
    ...(slash ? { slash: { ...slash, text: editor.state.doc.textBetween(slash.from, slash.to, '', '') } } : {}),
  };
}
export function mapHtmlInsertionTarget(target: HtmlInsertionTarget, transaction: Transaction): void {
  if (!target.valid) return;
  try {
    const selection = target.bookmark.resolve(transaction.before);
    if (
      transaction.mapping.mapResult(selection.from, 1).deletedAcross ||
      transaction.mapping.mapResult(selection.to, -1).deletedAcross
    )
      target.valid = false;
    target.bookmark = target.bookmark.map(transaction.mapping);
    if (target.slash) {
      target.slash.from = transaction.mapping.map(target.slash.from, -1);
      target.slash.to = transaction.mapping.map(target.slash.to, 1);
    }
  } catch {
    target.valid = false;
  }
}
export function insertHtmlAtTarget(editor: Editor, target: HtmlInsertionTarget, input: HtmlEmbedAttributes): void {
  if (!target.valid || !editor.isEditable || editor.isDestroyed)
    throw new Error('插入位置已失效，请关闭后重新选择位置；HTML 草稿已保留。');
  const selection = target.bookmark.resolve(editor.state.doc);
  if (anchorId(selection) !== target.anchorBlockId)
    throw new Error('插入位置已失效，请关闭后重新选择位置；HTML 草稿已保留。');
  const tr = closeHistory(editor.state.tr);
  if (target.slash) {
    const slash = target.slash;
    if (`/${slashTextInRange(editor, slash) ?? ''}` !== slash.text)
      throw new Error('插入位置已失效，原命令已改变；HTML 草稿已保留。');
    tr.delete(slash.from, slash.to);
    tr.setSelection(target.bookmark.map(tr.mapping).resolve(tr.doc));
  } else tr.setSelection(selection);
  tr.replaceSelectionWith(editor.schema.nodes.htmlEmbed!.create(parseHtmlEmbedAttributes(input)));
  tr.doc.check();
  editor.view.dispatch(tr.setMeta('blockTransform', true).scrollIntoView());
}
