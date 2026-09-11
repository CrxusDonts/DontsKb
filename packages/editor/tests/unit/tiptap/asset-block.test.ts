import { getSchema } from '@tiptap/core';
import { describe, expect, it } from 'vitest';

import { createEditorExtensions } from '../../../src/tiptap/create-editor-extensions';

const assetId = '00000000-0000-4000-8000-000000000010';

describe('asset block nodes', () => {
  it.each([
    {
      type: 'assetImage',
      attrs: {
        blockId: 'image-block',
        assetId,
        filename: 'diagram.png',
        mimeType: 'image/png',
        size: 128,
        alt: 'System diagram',
      },
      dom: [
        'img',
        {
          src: `/api/v1/assets/${assetId}/content`,
          alt: 'System diagram',
          'data-blockid': 'image-block',
          'data-asset-id': assetId,
          'data-filename': 'diagram.png',
        },
      ],
    },
    {
      type: 'attachment',
      attrs: {
        blockId: 'attachment-block',
        assetId,
        filename: 'architecture.pdf',
        mimeType: 'application/pdf',
        size: 256,
      },
      dom: [
        'a',
        {
          href: `/api/v1/assets/${assetId}/content`,
          'data-blockid': 'attachment-block',
          'data-asset-id': assetId,
          download: 'architecture.pdf',
        },
        'architecture.pdf',
      ],
    },
  ])('registers $type as a selectable block atom', ({ type, attrs, dom }) => {
    const schema = getSchema(createEditorExtensions());
    const node = schema.nodeFromJSON({ type, attrs });

    expect(node.type.isBlock).toBe(true);
    expect(node.type.isAtom).toBe(true);
    expect(node.type.spec.selectable).toBe(true);
    expect(node.type.spec.toDOM?.(node)).toEqual(dom);
  });
});
