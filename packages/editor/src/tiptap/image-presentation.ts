import { Extension } from '@tiptap/core';

/** Formats 6/7 add image/diagram layout; format 9 extends it to code previews and HTML. */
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
