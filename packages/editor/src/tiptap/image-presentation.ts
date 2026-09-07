import { Extension } from '@tiptap/core';

/** Registered only for format 6, leaving older schemas unchanged. */
export const ImagePresentation = Extension.create({
  name: 'imagePresentation',
  addGlobalAttributes() {
    return [{ types: ['assetImage'], attributes: {
      widthPercent: { default: 100, renderHTML: attrs => ({ 'data-width-percent': attrs.widthPercent }) },
      alignment: { default: 'left', renderHTML: attrs => ({ 'data-alignment': attrs.alignment }) },
    } }];
  },
});
