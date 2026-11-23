import { fromMarkdown } from '@dontskb/editor';
import { type Editor, isTextSelection } from '@tiptap/core';
import { Fragment, Slice } from '@tiptap/pm/model';
import { type SelectionBookmark, TextSelection, type Transaction } from '@tiptap/pm/state';

export type AgentInsertMode = 'cursor' | 'append' | 'replace';
type InsertResult = 'inserted' | 'staleSelection' | 'invalid';

export class AgentAnswerBridge {
  private excerptId = 0;
  private readonly excerpts = new Map<number, { bookmark: SelectionBookmark; expectedText: string }>();
  private readonly operations = new Map<number, InsertResult>();

  reset() {
    this.excerpts.clear();
    this.operations.clear();
  }

  remember(editor: Editor, from: number, to: number): number | undefined {
    const doc = editor.state.doc;
    const selection = TextSelection.between(doc.resolve(from), doc.resolve(to));
    if (!isTextSelection(selection) || selection.empty) return undefined;
    const id = ++this.excerptId;
    this.excerpts.set(id, {
      bookmark: selection.getBookmark(),
      expectedText: doc.textBetween(selection.from, selection.to, '\n'),
    });
    if (this.excerpts.size > 32) this.excerpts.delete(this.excerpts.keys().next().value!);
    return id;
  }

  map(transaction: Transaction) {
    if (!transaction.docChanged) return;
    for (const [id, excerpt] of this.excerpts) {
      const bookmark = excerpt.bookmark.map(transaction.mapping);
      const { from, to } = bookmark.resolve(transaction.doc);
      if (from === to || transaction.doc.textBetween(from, to, '\n') !== excerpt.expectedText) {
        this.excerpts.delete(id);
      } else {
        excerpt.bookmark = bookmark;
      }
    }
  }

  insert(
    editor: Editor,
    message: { id: number; mode: AgentInsertMode; markdown: string; excerptId?: number },
  ): InsertResult {
    const recorded = this.operations.get(message.id);
    if (recorded) return recorded;
    const result = this.apply(editor, message.mode, message.markdown, message.excerptId);
    this.operations.set(message.id, result);
    if (this.operations.size > 64) this.operations.delete(this.operations.keys().next().value!);
    return result;
  }

  private apply(editor: Editor, mode: AgentInsertMode, markdown: string, excerptId?: number): InsertResult {
    const { doc, schema, selection, tr } = editor.state;
    let from = selection.to;
    let to = from;
    if (mode === 'replace') {
      const excerpt = excerptId !== undefined ? this.excerpts.get(excerptId) : undefined;
      if (!excerpt) return 'staleSelection';
      const target = excerpt.bookmark.resolve(doc);
      if (
        target.empty ||
        !isTextSelection(target) ||
        doc.textBetween(target.from, target.to, '\n') !== excerpt.expectedText
      ) {
        return 'staleSelection';
      }
      ({ from, to } = target);
    }

    const parsed = fromMarkdown(markdown).content;
    const nodes = (parsed.content ?? []).map(node => schema.nodeFromJSON(node));
    if (nodes.length === 0) return 'invalid';
    const fragment = Fragment.fromArray(nodes);
    if (editor.isEmpty && mode !== 'replace') {
      tr.replaceRange(0, doc.content.size, new Slice(fragment, 0, 0));
    } else if (mode === 'append') {
      tr.replaceRange(doc.content.size, doc.content.size, new Slice(fragment, 0, 0));
    } else {
      const openStart = nodes[0].type.name === 'paragraph' ? 1 : 0;
      const openEnd = nodes.at(-1)?.type.name === 'paragraph' ? 1 : 0;
      tr.replaceRange(from, to, new Slice(fragment, openStart, openEnd));
    }
    if (!tr.docChanged) return 'invalid';
    editor.view.dispatch(tr.scrollIntoView());
    editor.view.focus();
    return 'inserted';
  }
}
