import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { readContentView, type ContentSnapshot } from '../../../../../src/modules/knowledge/application/content-view';

const paragraph = (blockId: string, text: string) => ({
  type: 'paragraph',
  attrs: { blockId },
  content: [{ type: 'text', text }],
});
const snapshot = (content: unknown, revision = 1): ContentSnapshot => ({
  documentId: '00000000-0000-4000-8000-00000000000a',
  revision,
  title: 'Page',
  content,
});

describe('readContentView', () => {
  const minimal = { type: 'doc', content: [paragraph('p0', 'anchor')] };
  it('renders markdown by default and reports full length', () => {
    const result = readContentView(snapshot({ type: 'doc', content: [paragraph('p1', 'Hello world')] }));
    expect(result.view).toBe('markdown');
    expect(result.text).toContain('Hello world');
    expect(result.nextCursor).toBeNull();
    expect(result.totalCharacters).toBe(result.text!.length);
    expect(result.totalBlocks).toBe(1);
    expect(result.title).toBe('Page');
  });

  it('rejects unknown views and malformed cursors', () => {
    expect(() => readContentView(snapshot(minimal), { view: 'html' })).toThrowError(/invalid_arguments/);
    expect(() => readContentView(snapshot(minimal), { cursor: '!!!' })).toThrowError(/invalid_arguments/);
    const binding = createHash('sha256')
      .update(JSON.stringify({ source: snapshot(minimal), view: 'markdown', blockId: undefined }))
      .digest('hex')
      .slice(0, 24);
    const bound = (offset: unknown) => Buffer.from(JSON.stringify({ binding, offset })).toString('base64url');
    expect(() => readContentView(snapshot(minimal), { cursor: bound('x') })).toThrowError(/invalid_arguments/);
    expect(() => readContentView(snapshot(minimal), { cursor: bound(-1) })).toThrowError(/invalid_arguments/);
    // A parseable cursor without a binding cannot be bound to any content: treat it as stale.
    expect(() =>
      readContentView(snapshot(minimal), { cursor: Buffer.from(JSON.stringify({ offset: 0 })).toString('base64url') }),
    ).toThrowError(/revision_conflict/);
  });

  it('rejects out-of-range offsets', () => {
    const binding = createHash('sha256')
      .update(JSON.stringify({ source: snapshot(minimal), view: 'markdown', blockId: undefined }))
      .digest('hex')
      .slice(0, 24);
    const cursor = Buffer.from(JSON.stringify({ binding, offset: 99 })).toString('base64url');
    expect(() => readContentView(snapshot(minimal), { cursor })).toThrowError(/invalid_arguments/);
  });

  it('paginates long markdown text and restores it across cursors', () => {
    const text = 'x'.repeat(25_000);
    const source = snapshot({ type: 'doc', content: [paragraph('p1', text)] });
    let result = readContentView(source);
    let restored = '';
    while (true) {
      restored += result.text!;
      if (result.nextCursor === null) break;
      result = readContentView(source, { cursor: result.nextCursor! });
    }
    expect(restored).toBe(text);
    expect(result.totalCharacters).toBe(text.length);
  });

  it('invalidates cursors when content or view changed', () => {
    const content = { type: 'doc', content: [paragraph('p1', 'y'.repeat(20_000))] };
    const first = readContentView(snapshot(content, 1));
    expect(() => readContentView(snapshot(content, 2), { cursor: first.nextCursor! })).toThrowError(
      /revision_conflict/,
    );
    expect(() => readContentView(snapshot(content, 1), { view: 'outline', cursor: first.nextCursor! })).toThrowError(
      /revision_conflict/,
    );
  });

  it('does not split surrogate pairs at the page boundary', () => {
    const text = 'a'.repeat(11_999) + '😀';
    const result = readContentView(snapshot({ type: 'doc', content: [paragraph('p1', text)] }));
    expect(result.text).not.toContain('\uFFFD');
    expect(result.nextCursor).not.toBeNull();
  });

  it('selects one block subtree by blockId and reports missing blocks as not_found', () => {
    const content = {
      type: 'doc',
      content: [
        paragraph('p1', 'first'),
        { type: 'blockquote', attrs: { blockId: 'q1' }, content: [paragraph('p2', 'nested')] },
      ],
    };
    const selected = readContentView(snapshot(content), { blockId: 'q1' });
    expect(selected.text).toContain('nested');
    expect(selected.text).not.toContain('first');
    expect(selected.totalBlocks).toBe(2);
    expect(() => readContentView(snapshot(content), { blockId: 'missing' })).toThrowError(/not_found/);
  });

  it('returns complete block rows in the blocks view without truncating JSON', () => {
    const content = {
      type: 'doc',
      content: [
        paragraph('p1', 'first'),
        { type: 'blockquote', attrs: { blockId: 'q1' }, content: [paragraph('p2', 'nested')] },
        paragraph('p2root', 'sibling'),
      ],
    };
    const page = readContentView(snapshot(content), { view: 'blocks' });
    expect(page.items).toHaveLength(3);
    expect(page.items![0]).toMatchObject({ blockId: 'p1', parentBlockId: null });
    expect(page.items![1]).toMatchObject({ blockId: 'q1', parentBlockId: null });
    expect(page.items![1]!.block.content![0]).toMatchObject({ type: 'paragraph', attrs: { blockId: 'p2' } });
    expect(page.items![2]).toMatchObject({ blockId: 'p2root', parentBlockId: null });
    expect(page.text).toBe('');
    expect(page.nextCursor).toBeNull();
  });

  it('paginates block roots and keeps nextCursor bound to the view', () => {
    const content = {
      type: 'doc',
      content: [paragraph('p1', 'a'.repeat(7_000)), paragraph('p2', 'b'.repeat(7_000)), paragraph('p3', 'c')],
    };
    const first = readContentView(snapshot(content), { view: 'blocks' });
    expect(first.items!.map(row => row.blockId)).toEqual(['p1']);
    const second = readContentView(snapshot(content), { view: 'blocks', cursor: first.nextCursor! });
    expect(second.items!.map(row => row.blockId)).toEqual(['p2', 'p3']);
    expect(() => readContentView(snapshot(content, 2), { view: 'blocks', cursor: first.nextCursor! })).toThrowError(
      /revision_conflict/,
    );
  });

  it('rejects a single block larger than one page as result_too_large', () => {
    const content = { type: 'doc', content: [paragraph('p1', 'z'.repeat(13_000))] };
    expect(() => readContentView(snapshot(content), { view: 'blocks' })).toThrowError(/result_too_large/);
  });

  it('renders outline rows with identity, type, parent and media attributes', () => {
    const content = {
      type: 'doc',
      content: [
        paragraph('p1', 'plain'),
        {
          type: 'assetImage',
          attrs: {
            blockId: 'img1',
            assetId: '00000000-0000-4000-8000-0000000000b1',
            filename: 'photo.png',
            mimeType: 'image/png',
            size: 12_345,
            alt: 'photo',
          },
        },
        { type: 'blockquote', attrs: { blockId: 'q1' }, content: [paragraph('p2', 'nested')] },
      ],
    };
    const outline = readContentView(snapshot(content), { view: 'outline' });
    const rows = outline.text!.split('\n').filter(Boolean);
    expect(rows[0]).toBe('[p1 paragraph] plain');
    expect(rows[1]).toContain('[img1 assetImage]');
    expect(rows[1]).toContain('assetId=00000000-0000-4000-8000-0000000000b1');
    expect(rows[2]).toContain('[q1 blockquote]');
    expect(rows[3]).toContain('parent=q1');
    expect(rows[3]).toContain('nested');
  });
});
