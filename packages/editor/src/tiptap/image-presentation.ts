import { Extension } from '@tiptap/core';
import { z } from 'zod';

export const blockHeightSchema = z.number().int().min(160).max(1600).nullable().optional();

/** Formats 6/7 add image/diagram layout; format 9 adds code/HTML and 10 adds whole-block height. */
export const ImagePresentation = Extension.create({
  name: 'imagePresentation',
  addOptions() {
    return { types: ['assetImage'], blockHeight: false };
  },
  addGlobalAttributes() {
    return [
      {
        types: this.options.types,
        attributes: {
          widthPercent: { default: 100, renderHTML: attrs => ({ 'data-width-percent': attrs.widthPercent }) },
          alignment: { default: 'left', renderHTML: attrs => ({ 'data-alignment': attrs.alignment }) },
          ...(this.options.blockHeight
            ? {
                blockHeight: {
                  default: null,
                  renderHTML: (attrs: Record<string, unknown>) =>
                    attrs.blockHeight == null ? {} : { 'data-block-height': attrs.blockHeight },
                },
              }
            : {}),
        },
      },
    ];
  },
});
