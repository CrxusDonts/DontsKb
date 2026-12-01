import { Decoration, Extension } from '@tiptap/core';
import type { Fragment } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration as NodeDecoration, DecorationSet } from '@tiptap/pm/view';

export const blockMoveTargetKey = new PluginKey<DecorationSet>('blockMoveTarget');

export interface BlockTargetStorage {
  targetBlockId: string | null;
}

export const BlockTarget = Extension.create<Record<string, never>, BlockTargetStorage>({
  name: 'blockTarget',

  addStorage() {
    return { targetBlockId: null };
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: blockMoveTargetKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, previous) {
            const moved = tr.getMeta(blockMoveTargetKey) as Fragment | false | undefined;
            if (moved === false) return DecorationSet.empty;
            if (!moved) {
              // 移动事务附带的规范化可以映射装饰，下一次正文编辑或撤销会立即清除它。
              return tr.docChanged && !tr.getMeta('appendedTransaction')
                ? DecorationSet.empty
                : previous.map(tr.mapping, tr.doc);
            }
            const ids = new Set(moved.content.map(node => node.attrs.blockId).filter(id => typeof id === 'string'));
            const decorations: NodeDecoration[] = [];
            tr.doc.descendants((node, pos) => {
              if (!ids.delete(node.attrs.blockId)) return ids.size > 0;
              decorations.push(NodeDecoration.node(pos, pos + node.nodeSize, { class: 'block-move-target' }));
              return false;
            });
            return DecorationSet.create(tr.doc, decorations);
          },
        },
        props: { decorations: state => blockMoveTargetKey.getState(state) },
        view() {
          let timeout: ReturnType<typeof setTimeout> | undefined;
          return {
            update(view, previous) {
              const targets = blockMoveTargetKey.getState(view.state);
              if (targets === blockMoveTargetKey.getState(previous)) return;
              clearTimeout(timeout);
              if (targets === DecorationSet.empty) return;
              timeout = setTimeout(() => {
                view.dispatch(view.state.tr.setMeta(blockMoveTargetKey, false).setMeta('addToHistory', false));
              }, 650);
            },
            destroy: () => clearTimeout(timeout),
          };
        },
      }),
    ];
  },

  addDecorations() {
    return {
      update: 'manual',
      create: ({ state }) => {
        const targetBlockId = this.storage.targetBlockId;
        if (targetBlockId === null) {
          return [];
        }
        const decorations: Decoration[] = [];
        state.doc.descendants((node, position) => {
          if (node.attrs.blockId === targetBlockId) {
            decorations.push(Decoration.Node(position, position + node.nodeSize, { class: 'block-target-flash' }));
            return false;
          }
          return true;
        });
        return decorations;
      },
    };
  },
});
