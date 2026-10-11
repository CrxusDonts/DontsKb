import Placeholder from '@tiptap/extension-placeholder';
import { Plugin } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

// Recompute from the resolved cursor, including nested textblocks. The upstream
// incremental includeChildren path can retain decorations on adjacent paragraphs.
export const CurrentBlockPlaceholder = Placeholder.extend({
  addProseMirrorPlugins() {
    if (!this.options.showOnlyCurrent) return this.parent?.() ?? [];
    const editor = this.editor;
    const options = this.options;
    return [
      new Plugin({
        props: {
          decorations: ({ doc, selection }) => {
            if (options.showOnlyWhenEditable && !editor.isEditable) return DecorationSet.empty;
            const { $anchor, empty } = selection;
            const node = $anchor.parent;
            if (!empty || !node.isTextblock || node.content.size !== 0) return DecorationSet.empty;
            if (!options.includeChildren && $anchor.depth !== 1) return DecorationSet.empty;
            const pos = $anchor.before();
            const context = { editor, node, pos, hasAnchor: true };
            const label =
              typeof options.placeholder === 'function' ? options.placeholder(context) : options.placeholder;
            const emptyClass =
              typeof options.emptyNodeClass === 'function' ? options.emptyNodeClass(context) : options.emptyNodeClass;
            return DecorationSet.create(doc, [
              Decoration.node(pos, pos + node.nodeSize, {
                class: [emptyClass, editor.isEmpty ? options.emptyEditorClass : ''].filter(Boolean).join(' '),
                'data-placeholder': label,
              }),
            ]);
          },
        },
      }),
    ];
  },
});
