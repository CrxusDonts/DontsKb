import Details from '@tiptap/extension-details';
import { findParentNode } from '@tiptap/core';
import { Fragment } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
/** Keep the summary's stable identity when it becomes an ordinary paragraph. */
export const EditorDetails = Details.extend({
  addCommands() {
    return {
      ...this.parent!(),
      unsetDetails:
        () =>
        ({ state, tr, dispatch }) => {
          const details = findParentNode(node => node.type.name === 'details')(state.selection);
          if (!details) return false;
          const summary = details.node.child(0);
          const paragraph = state.schema.nodes.paragraph!.create(
            { blockId: summary.attrs.blockId, textAlign: summary.attrs.textAlign },
            summary.content,
          );
          const content = Fragment.from(paragraph).append(details.node.child(1).content);
          const $pos = state.doc.resolve(details.pos);
          if (!$pos.parent.canReplace($pos.index(), $pos.index() + 1, content)) return false;
          if (dispatch) {
            tr.replaceWith(details.pos, details.pos + details.node.nodeSize, content);
            tr.setSelection(TextSelection.near(tr.doc.resolve(details.pos + 1)));
          }
          return true;
        },
    };
  },
}).configure({
  persist: false,
  renderToggleButton: ({ element, isOpen }) => {
    element.setAttribute('aria-label', isOpen ? '收起折叠块' : '展开折叠块');
    element.setAttribute('aria-expanded', String(isOpen));
  },
});
