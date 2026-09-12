import { Extension } from '@tiptap/core';

/** Format 6 adds image layout; format 7 shares the same attributes with diagrams. */
export const ImagePresentation = Extension.create({
  name: 'imagePresentation',
  addOptions() {
    return { types: ['assetImage'] };
  },
  addGlobalAttributes() {
    return [
      {
        types: this.options.types,
        attributes: {
          widthPercent: { default: 100, renderHTML: attrs => ({ 'data-width-percent': attrs.widthPercent }) },
          alignment: { default: 'left', renderHTML: attrs => ({ 'data-alignment': attrs.alignment }) },
        },
      },
    ];
  },
});
