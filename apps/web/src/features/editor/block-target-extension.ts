import { Decoration, Extension } from '@tiptap/react';

export interface BlockTargetStorage {
  targetBlockId: string | null;
}

export const BlockTarget = Extension.create<Record<string, never>, BlockTargetStorage>({
  name: 'blockTarget',

  addStorage() {
    return { targetBlockId: null };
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
            decorations.push(Decoration.Node(
              position,
              position + node.nodeSize,
              { class: 'block-target-flash' },
            ));
            return false;
          }
          return true;
        });
        return decorations;
      },
    };
  },
});
