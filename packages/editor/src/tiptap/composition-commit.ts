import { Extension } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';

// WebKit 替换整段输入法预编辑文字时，可能暂时移除整个段落。
// ProseMirror 会把临时的 <br> 当作 Enter；这里改为执行输入事件报告的文字删除，并保留段落和 ID。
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
            // 用户停下来挑选候选字时，也要把预编辑和最终文字留在同一组撤销记录中。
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
