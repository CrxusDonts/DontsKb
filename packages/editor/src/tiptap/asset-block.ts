import { Node } from '@tiptap/core';
import { z } from 'zod';
import { blockHeightSchema } from './image-presentation';

export const assetBlockAttributesSchema = z
  .object({
    blockId: z.string().refine(value => value.trim().length > 0, 'blockId must not be blank'),
    assetId: z.uuid(),
    filename: z.string().refine(value => value.trim().length > 0, 'filename must not be blank'),
    mimeType: z.string().refine(value => value.trim().length > 0, 'mimeType must not be blank'),
    size: z.number().int().nonnegative(),
    alt: z.string().nullable().optional(),
  })
  .strict();

export const imageAssetBlockAttributesSchema = assetBlockAttributesSchema.extend({
  blockHeight: blockHeightSchema,
  widthPercent: z.number().int().min(20).max(100).optional(),
  alignment: z.enum(['left', 'center', 'right']).optional(),
});

export type AssetBlockAttributes = z.infer<typeof imageAssetBlockAttributesSchema>;

export function parseAssetBlockAttributes(value: unknown): AssetBlockAttributes {
  return imageAssetBlockAttributesSchema.parse(value);
}

const assetAttributes = {
  blockId: { default: null },
  assetId: { default: null },
  filename: { default: null },
  mimeType: { default: null },
  size: { default: null },
  alt: { default: null },
};

export const AssetImage = Node.create({
  name: 'assetImage',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,

  addAttributes() {
    return assetAttributes;
  },

  renderHTML({ node }) {
    const { blockId, assetId, filename, alt } = parseAssetBlockAttributes(node.attrs);
    return [
      'img',
      {
        src: `/api/v1/assets/${assetId}/content`,
        alt: alt ?? filename,
        'data-blockid': blockId,
        'data-asset-id': assetId,
        'data-filename': filename,
      },
    ];
  },
});

export const Attachment = Node.create({
  name: 'attachment',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,

  addAttributes() {
    return assetAttributes;
  },

  renderHTML({ node }) {
    const { blockId, assetId, filename } = parseAssetBlockAttributes(node.attrs);
    return [
      'a',
      {
        href: `/api/v1/assets/${assetId}/content`,
        'data-blockid': blockId,
        'data-asset-id': assetId,
        download: filename,
      },
      filename,
    ];
  },
});
