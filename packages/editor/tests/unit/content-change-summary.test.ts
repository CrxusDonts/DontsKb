import { describe, expect, it } from 'vitest';
import { summarizeContentChanges } from '../../src/content-change-summary';
import type { EditorBlock } from '../../src/content-schema';
const p = (id: string, text = id): EditorBlock => ({
  type: 'paragraph',
  attrs: { blockId: id },
  content: [{ type: 'text', text }],
});
const snapshot = (content: EditorBlock[], title = '标题') => ({ title, content: { type: 'doc' as const, content } });
describe('net snapshot summary', () => {
  it('ignores no-ops and attribute key ordering without mutating inputs', () => {
    const before = snapshot([{ ...p('a'), attrs: { blockId: 'a', textAlign: 'left' } }]);
    const copy = structuredClone(before);
    expect(
      summarizeContentChanges(before, snapshot([{ ...p('a'), attrs: { textAlign: 'left', blockId: 'a' } }])),
    ).toEqual({ titleChanged: false, blocks: [] });
    expect(before).toEqual(copy);
  });
  it('does not mark shifts from insertion or deletion as moves', () => {
    expect(summarizeContentChanges(snapshot([p('a'), p('b')]), snapshot([p('x'), p('a'), p('b')])).blocks).toEqual([
      { blockId: 'x', changes: ['inserted'] },
    ]);
    expect(summarizeContentChanges(snapshot([p('x'), p('a'), p('b')]), snapshot([p('a'), p('b')])).blocks).toEqual([
      { blockId: 'x', changes: ['deleted'] },
    ]);
  });
  it('reports a minimal sibling reorder and reparenting', () => {
    const changes = summarizeContentChanges(
      snapshot([p('a'), p('b'), p('c')]),
      snapshot([p('c'), p('a'), p('b')]),
    ).blocks;
    expect(changes).toEqual([{ blockId: 'c', changes: ['moved'] }]);
    const group = (children: EditorBlock[]): EditorBlock => ({
      type: 'blockquote',
      attrs: { blockId: 'g' },
      content: children,
    });
    expect(
      summarizeContentChanges(snapshot([group([p('a')]), p('b')]), snapshot([group([p('b')]), p('a')])).blocks,
    ).toEqual([
      { blockId: 'a', changes: ['moved'] },
      { blockId: 'b', changes: ['moved'] },
    ]);
  });
  it('reports descendant text once and enumerates deleted subtrees', () => {
    const group = (text: string): EditorBlock => ({
      type: 'blockquote',
      attrs: { blockId: 'g' },
      content: [p('a', text)],
    });
    expect(summarizeContentChanges(snapshot([group('old')]), snapshot([group('new')])).blocks).toEqual([
      { blockId: 'a', changes: ['text'] },
    ]);
    expect(summarizeContentChanges(snapshot([group('old')]), snapshot([])).blocks).toEqual([
      { blockId: 'g', changes: ['deleted'] },
      { blockId: 'a', changes: ['deleted'] },
    ]);
  });
  it('reports newly entered text without a spurious attribute change', () => {
    expect(
      summarizeContentChanges(snapshot([{ type: 'paragraph', attrs: { blockId: 'a' } }]), snapshot([p('a', 'hello')]))
        .blocks,
    ).toEqual([{ blockId: 'a', changes: ['text'] }]);
  });
  it('reports marks as attributes', () => {
    const marked = p('a');
    marked.content![0]!.marks = [{ type: 'bold' }];
    expect(summarizeContentChanges(snapshot([p('a')]), snapshot([marked])).blocks).toEqual([
      { blockId: 'a', changes: ['attributes'] },
    ]);
  });
  it('ignores equivalent adjacent text segmentation', () => {
    const single = { ...p('a'), content: [{ type: 'text', text: 'ab', marks: [{ type: 'bold' }] }] };
    const split = {
      ...p('a'),
      content: [
        { type: 'text', text: 'a', marks: [{ type: 'bold' }] },
        { type: 'text', text: 'b', marks: [{ type: 'bold' }] },
      ],
    };
    expect(summarizeContentChanges(snapshot([single]), snapshot([split])).blocks).toEqual([]);
  });
  it('does not classify nonmedia attributes as resources', () => {
    expect(
      summarizeContentChanges(snapshot([p('a')]), snapshot([{ ...p('a'), attrs: { blockId: 'a', size: 2 } }])).blocks,
    ).toEqual([{ blockId: 'a', changes: ['attributes'] }]);
  });
  it('distinguishes resources, presentation, and title', () => {
    const media = (assetId: string, widthPercent: number): EditorBlock => ({
      type: 'assetImage',
      attrs: { blockId: 'm', assetId, widthPercent },
    });
    expect(summarizeContentChanges(snapshot([media('old', 50)]), snapshot([media('new', 60)], '新标题'))).toEqual({
      titleChanged: true,
      blocks: [{ blockId: 'm', changes: ['attributes', 'resources'] }],
    });
  });
});

it('detects formatting range shifts without text changes', () => {
  const formatted = (bold: string, plain: string) =>
    snapshot([
      {
        type: 'paragraph',
        attrs: { blockId: 'p' },
        content: [
          { type: 'text', text: bold, marks: [{ type: 'bold' }] },
          { type: 'text', text: plain },
        ],
      },
    ]);
  expect(summarizeContentChanges(formatted('a', 'bc'), formatted('ab', 'c')).blocks).toEqual([
    { blockId: 'p', changes: ['attributes'] },
  ]);
});
