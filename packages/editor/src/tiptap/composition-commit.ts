import { Extension } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';

// WebKit can remove the paragraph itself while replacing a whole IME preedit
// range. ProseMirror interprets that temporary <br> as a synthetic Enter.
// Apply the announced text deletion instead, retaining the block and its ID.
export const CompositionCommit = Extension.create({
  name: 'compositionCommit',
  priority: 1000,
  addProseMirrorPlugins() {
    const key = new PluginKey<number | null>('compositionCommit');
    let deletion: { from: number; to: number; doc: ProseMirrorNode } | null = null;
    const clear = () => {
      deletion = null;
      return false;
    };
    return [
      new Plugin<number | null>({
        key,
        state: {
          init: () => null,
          apply: (transaction, previous) => {
            const composition: unknown = transaction.getMeta('composition');
            return typeof composition === 'number' ? composition : previous;
          },
        },
        props: {
          handleDOMEvents: {
            beforeinput: (view, event) => {
              deletion = null;
              if (!view.editable || !view.composing || event.inputType !== 'deleteCompositionText') return false;
              const ranges = event.getTargetRanges?.();
              if (ranges?.length !== 1) return false;
              const range = ranges[0]!;
              if (!view.dom.contains(range.startContainer) || !view.dom.contains(range.endContainer)) return false;
              const from = view.posAtDOM(range.startContainer, range.startOffset);
              const to = view.posAtDOM(range.endContainer, range.endOffset);
              const $from = view.state.doc.resolve(from);
              const $to = view.state.doc.resolve(to);
              if (from < to && $from.sameParent($to) && $from.parent.isTextblock) {
                deletion = { from, to, doc: view.state.doc };
              }
              return false;
            },
            input: clear,
            compositionend: clear,
            blur: clear,
          },
          handleKeyDown: (view, event) => {
            if (
              !view.editable ||
              !view.composing ||
              event.isTrusted ||
              event.key !== 'Enter' ||
              deletion === null ||
              deletion.doc !== view.state.doc
            )
              return false;
            const { from, to } = deletion;
            deletion = null;
            const transaction = view.state.tr.delete(from, to);
            // Keep a paused candidate selection in the same undo group as its
            // preedit and final text, even beyond history's normal time window.
            const composition = key.getState(view.state);
            if (composition != null) transaction.setMeta('composition', composition);
            view.dispatch(transaction);
            return true;
          },
        },
      }),
    ];
  },
});
