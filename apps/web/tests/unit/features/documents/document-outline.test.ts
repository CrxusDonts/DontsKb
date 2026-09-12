import type { EditorDocument } from '@dontskb/editor';
import { describe, expect, it } from 'vitest';

import { deriveDocumentOutline } from '../../../../src/features/documents/document-outline';

describe('deriveDocumentOutline', () => {
  it('derives nested heading text, level and stable block identity in document order', () => {
    const content: EditorDocument = {
      type: 'doc',
      content: [
        { type: 'paragraph', attrs: { blockId: 'intro' }, content: [{ type: 'text', text: 'Intro' }] },
        {
          type: 'heading',
          attrs: { blockId: 'heading-1', level: 1 },
          content: [
            { type: 'text', text: 'Notes ' },
            { type: 'text', text: 'today' },
          ],
        },
        { type: 'heading', attrs: { blockId: 'heading-2', level: 3 }, content: [{ type: 'text', text: 'Next steps' }] },
        { type: 'heading', attrs: { blockId: 'blank', level: 2 } },
      ],
    };

    expect(deriveDocumentOutline(content)).toEqual([
      { blockId: 'heading-1', title: 'Notes today', level: 1 },
      { blockId: 'heading-2', title: 'Next steps', level: 3 },
    ]);
  });

  it('returns no fabricated entries for an empty document', () => {
    expect(deriveDocumentOutline({ type: 'doc', content: [] })).toEqual([]);
  });
});
