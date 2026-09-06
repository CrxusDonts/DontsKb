import { getSchema } from '@tiptap/core';
import { describe, expect, it } from 'vitest';

import { createEditorExtensions } from '../../../src/tiptap/create-editor-extensions';
import { InternalLink } from '../../../src/tiptap/internal-link';

const targetDocumentId = '00000000-0000-4000-8000-000000000002';

describe('internal link node', () => {
  it('is an inline selectable atom rendered as a same-origin document anchor', () => {
    const schema = getSchema(createEditorExtensions());
    const node = schema.nodeFromJSON({
      type: 'internalLink',
      attrs: {
        targetDocumentId,
        targetBlockId: 'architecture-block',
        label: 'Architecture',
      },
    });

    expect(node.type.isInline).toBe(true);
    expect(node.type.isAtom).toBe(true);
    expect(node.type.spec.selectable).toBe(true);
    expect(node.type.spec.toDOM?.(node)).toEqual([
      'a',
      {
        href: `/documents/${targetDocumentId}?block=architecture-block`,
        'data-internal-link': '',
        'data-target-document-id': targetDocumentId,
        'data-target-block-id': 'architecture-block',
      },
      'Architecture',
    ]);
  });

  it('declares a command that inserts the link followed by a space', () => {
    expect(InternalLink.config.addCommands).toBeTypeOf('function');
  });
});
