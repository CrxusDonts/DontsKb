import { describe, expect, it } from 'vitest';

import type { EditorDocument } from '../content-schema';
import { duplicateBlockWithFreshIds, repairMissingBlockIds } from './block-id';

describe('block id repair', () => {
  it('fills missing ids throughout imported nested content without replacing existing ids', () => {
    const imported = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2, blockId: 'kept-heading' } },
        {
          type: 'taskList',
          content: [{
            type: 'taskItem',
            attrs: { checked: false },
            content: [{ type: 'paragraph' }],
          }],
        },
      ],
    } as EditorDocument;
    const ids = ['new-list', 'new-item', 'new-paragraph'];

    expect(repairMissingBlockIds(imported, () => ids.shift() ?? 'unexpected')).toEqual({
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2, blockId: 'kept-heading' } },
        {
          type: 'taskList',
          attrs: { blockId: 'new-list' },
          content: [{
            type: 'taskItem',
            attrs: { checked: false, blockId: 'new-item' },
            content: [{ type: 'paragraph', attrs: { blockId: 'new-paragraph' } }],
          }],
        },
      ],
    });
    expect(imported.content?.[1]?.attrs).toBeUndefined();
  });

  it('returns the original document after ids have already been repaired', () => {
    const document = {
      type: 'doc',
      content: [{ type: 'paragraph', attrs: { blockId: 'block-1' } }],
    } satisfies EditorDocument;

    expect(repairMissingBlockIds(document, () => 'unused')).toBe(document);
  });

  it('gives a duplicated block and every nested addressable child fresh ids', () => {
    const source = {
      type: 'bulletList',
      attrs: { blockId: 'source-list' },
      content: [{
        type: 'listItem',
        attrs: { blockId: 'source-item' },
        content: [{ type: 'paragraph', attrs: { blockId: 'source-paragraph' } }],
      }],
    };
    const ids = ['copy-list', 'copy-item', 'copy-paragraph'];

    expect(duplicateBlockWithFreshIds(source, () => ids.shift() ?? 'unexpected')).toEqual({
      type: 'bulletList',
      attrs: { blockId: 'copy-list' },
      content: [{
        type: 'listItem',
        attrs: { blockId: 'copy-item' },
        content: [{ type: 'paragraph', attrs: { blockId: 'copy-paragraph' } }],
      }],
    });
    expect(source.attrs.blockId).toBe('source-list');
  });
});
