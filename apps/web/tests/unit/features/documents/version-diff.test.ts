import type { EditorDocument } from '@dontskb/editor';
import { describe, expect, it } from 'vitest';
import { compareDocumentVersions } from '../../../../src/features/documents/history/version-diff';

const paragraph = (id: string, text = id, bold = false) => ({
  type: 'paragraph',
  attrs: { blockId: id },
  content: [{ type: 'text', text, ...(bold ? { marks: [{ type: 'bold' }] } : {}) }],
});
const snapshot = (content: NonNullable<EditorDocument['content']>, title = '标题') => ({
  title,
  content: { type: 'doc' as const, content },
});

describe('compareDocumentVersions', () => {
  it('describes restoration from current to selected, without treating insertion as moves', () => {
    const result = compareDocumentVersions(
      snapshot([paragraph('a'), paragraph('b')]),
      snapshot([paragraph('x'), paragraph('a'), paragraph('b', '修改')], '旧标题'),
    );
    expect(result.title).toEqual({ before: '标题', after: '旧标题' });
    expect(result.blocks.map(({ kind }) => kind)).toEqual(['added', 'modified']);
    expect(result.blocks.every(({ moved }) => !moved)).toBe(true);
  });
  it('detects formatting changes and actual reorder, and reports deleted blocks', () => {
    const result = compareDocumentVersions(
      snapshot([paragraph('a'), paragraph('b'), paragraph('c')]),
      snapshot([paragraph('b', 'b', true), paragraph('a')]),
    );
    expect(result.blocks.some(({ kind }) => kind === 'removed')).toBe(true);
    expect(result.blocks.some(({ kind }) => kind === 'modified')).toBe(true);
    expect(result.blocks.filter(({ moved }) => moved)).toHaveLength(1);
  });
  it('matches legacy containers using stable descendant ids', () => {
    const list = (text: string) => ({
      type: 'bulletList',
      content: [{ type: 'listItem', content: [paragraph('nested', text)] }],
    });
    expect(
      compareDocumentVersions(snapshot([list('前')]), snapshot([paragraph('new'), list('后')])).blocks.map(
        ({ kind }) => kind,
      ),
    ).toEqual(['added', 'modified']);
  });
  it('compares attachment and diagram references, including nested nodes', () => {
    const diagram = (preview: string) => ({
      type: 'diagram',
      attrs: { blockId: 'd', sourceAssetId: 'source', previewAssetId: preview },
    });
    const result = compareDocumentVersions(
      snapshot([diagram('old')]),
      snapshot([
        diagram('new'),
        { type: 'attachment', attrs: { blockId: 'f', assetId: 'file', filename: '笔记.pdf' } },
      ]),
    );
    expect(result.assets.added.map(({ assetId }) => assetId)).toEqual(['new', 'file']);
    expect(result.assets.removed.map(({ assetId }) => assetId)).toEqual(['old']);
  });
  it('ignores object property ordering and reports identical snapshots as unchanged', () => {
    const a = snapshot([{ type: 'paragraph', attrs: { blockId: 'a', align: 'left' } }]);
    const b = snapshot([{ attrs: { align: 'left', blockId: 'a' }, type: 'paragraph' }]);
    expect(compareDocumentVersions(a, b).blocks).toEqual([]);
  });
});

it('keeps legacy container identity when its first child changes', () => {
  const list = (items: ReturnType<typeof paragraph>[]) => ({
    type: 'bulletList',
    content: items.map(node => ({ type: 'listItem', content: [node] })),
  });
  expect(
    compareDocumentVersions(
      snapshot([list([paragraph('a')])]),
      snapshot([list([paragraph('new'), paragraph('a')])]),
    ).blocks.map(({ kind }) => kind),
  ).toEqual(['modified']);
});
