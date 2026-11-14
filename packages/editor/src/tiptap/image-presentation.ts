import { Extension } from '@tiptap/core';
import { z } from 'zod';

export const blockHeightSchema = z.number().int().min(160).max(1600).nullable().optional();

/** 格式 6/7 增加图片和图表布局，格式 9 增加代码与 HTML，格式 10 增加整块高度。 */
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
