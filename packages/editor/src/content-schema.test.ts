import { describe, expect, it } from 'vitest';
import { createEmptyDocument, extractPlainText, parseEditorDocument } from './content-schema';

describe('editor document contract', () => {
  it('creates a valid paragraph with a stable block id', () => {
    const document = createEmptyDocument('block-1');
    expect(document).toEqual({
      type: 'doc',
      content: [{ type: 'paragraph', attrs: { blockId: 'block-1' } }],
    });
    expect(parseEditorDocument(document)).toEqual(document);
  });

  it('extracts readable text without editor structure', () => {
    const document = parseEditorDocument({
      type: 'doc',
      content: [
        { type: 'heading', attrs: { blockId: 'h1', level: 1 }, content: [{ type: 'text', text: 'Roadmap' }] },
        { type: 'paragraph', attrs: { blockId: 'p1' }, content: [{ type: 'text', text: 'Build the editor' }] },
      ],
    });
    expect(extractPlainText(document)).toBe('Roadmap\nBuild the editor');
  });

  it('rejects an addressable block without blockId', () => {
    expect(() => parseEditorDocument({ type: 'doc', content: [{ type: 'paragraph' }] })).toThrow();
  });
});
