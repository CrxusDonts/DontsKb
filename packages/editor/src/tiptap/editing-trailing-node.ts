import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';

const editingTrailingNodeKey = new PluginKey('editingTrailingNode');

export const EditingTrailingNode = Extension.create({
  name: 'editingTrailingNode',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: editingTrailingNodeKey,
        appendTransaction: (transactions, oldState, newState) => {
          if (!this.editor.isEditable) return;
          if (transactions.some(tr => Boolean(tr.getMeta('skipTrailingNode')))) return;

          const hasUserDocChange = transactions.some(
            tr =>
              tr.docChanged &&
              !tr.getMeta('__uniqueIDTransaction') &&
              tr.getMeta('addToHistory') !== false &&
              !tr.getMeta('history$'),
          );
          if (!hasUserDocChange) return;

          const paragraphType = newState.schema.nodes.paragraph;
          if (!paragraphType) return;

          const newLast = newState.doc.lastChild;
          if (!newLast || newLast.type === paragraphType) return;

          const oldLast = oldState.doc.lastChild;
          const sameExistingLastBlock =
            oldLast !== null &&
            (oldLast === newLast ||
              (oldLast.type === newLast.type &&
                typeof oldLast.attrs.blockId === 'string' &&
                oldLast.attrs.blockId.length > 0 &&
                oldLast.attrs.blockId === newLast.attrs.blockId));
          if (sameExistingLastBlock) return;

          return newState.tr.insert(newState.doc.content.size, paragraphType.create());
        },
      }),
    ];
  },
});
