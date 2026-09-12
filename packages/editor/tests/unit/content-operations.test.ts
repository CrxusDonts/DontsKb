import { describe, expect, it } from 'vitest';
import * as editor from '../../src/index';
import type { EditorBlock, EditorDocument } from '../../src/content-schema';
import type { ContentOperation } from '../../src/content-operations';

const p = (id: string, text = id): EditorBlock => ({
  type: 'paragraph',
  attrs: { blockId: id },
  content: [{ type: 'text', text }],
});
const doc = (...content: EditorBlock[]): EditorDocument => ({ type: 'doc', content });
const quote = (id: string, ...content: EditorBlock[]): EditorBlock => ({
  type: 'blockquote',
  attrs: { blockId: id },
  content,
});
const run = (content: EditorDocument, operations: ContentOperation[]) =>
  editor.applyContentOperations(content, operations);
const failure = (content: EditorDocument, operations: ContentOperation[], code: string, operationIndex = 0) => {
  try {
    run(content, operations);
    throw new Error('Expected operation failure');
  } catch (error) {
    expect(error).toBeInstanceOf(editor.ContentOperationError);
    expect(error).toMatchObject({ code, operationIndex });
  }
};

describe('pure content operations', () => {
  it('inserts at root and into a newly inserted nested container sequentially without mutating inputs', () => {
    const original = doc(p('a'));
    const operations: ContentOperation[] = [
      { type: 'insertBlocks', parentBlockId: null, beforeBlockId: 'a', blocks: [quote('q', p('b'))] },
      { type: 'insertBlocks', parentBlockId: 'q', beforeBlockId: 'b', blocks: [p('c')] },
    ];
    const before = structuredClone({ original, operations });
    const result = run(original, operations);
    expect(result.content).toEqual(doc(quote('q', p('c'), p('b')), p('a')));
    expect(result.changedBlockIds).toEqual(['q', 'b', 'c']);
    expect({ original, operations }).toEqual(before);
  });
  it('replaces inline content preserving identity, type and attributes, then updates attributes', () => {
    const result = run(doc(p('a')), [
      { type: 'replaceBlockContent', blockId: 'a', content: [{ type: 'text', text: '新的正文' }] },
      { type: 'updateBlockAttributes', blockId: 'a', attributes: { textAlign: 'right' } },
    ]);
    expect(result.content.content?.[0]).toEqual({ ...p('a', '新的正文'), attrs: { blockId: 'a', textAlign: 'right' } });
    expect(result.changedBlockIds).toEqual(['a']);
  });
  it('moves multiple siblings in caller order and deletes a subtree', () => {
    const result = run(doc(p('a'), p('b'), quote('q', p('c'))), [
      { type: 'moveBlocks', blockIds: ['b', 'a'], parentBlockId: 'q', beforeBlockId: 'c' },
      { type: 'deleteBlocks', blockIds: ['c'] },
    ]);
    expect(result.content).toEqual(doc(quote('q', p('b'), p('a'))));
    expect(new Set(result.changedBlockIds)).toEqual(new Set(['a', 'b', 'c', 'q']));
    expect(run(doc(p('a'), quote('q', p('c'))), [{ type: 'deleteBlocks', blockIds: ['q'] }]).changedBlockIds).toEqual([
      'q',
      'c',
    ]);
  });
  it('leaves inputs unchanged after a late failed operation', () => {
    const original = doc(p('a'));
    failure(
      original,
      [
        { type: 'replaceBlockContent', blockId: 'a', content: [{ type: 'text', text: 'changed' }] },
        { type: 'deleteBlocks', blockIds: ['missing'] },
      ],
      'block_not_found',
      1,
    );
    expect(original).toEqual(doc(p('a')));
  });
  it('allows intermediate incomplete containers when the final batch repairs them', () => {
    expect(
      run(doc(p('a'), quote('q', p('b'))), [
        { type: 'deleteBlocks', blockIds: ['b'] },
        { type: 'insertBlocks', parentBlockId: 'q', beforeBlockId: null, blocks: [p('c')] },
      ]).content,
    ).toEqual(doc(p('a'), quote('q', p('c'))));
  });
  it.each(['moveBlocks', 'deleteBlocks'] as const)('rejects duplicate and overlapping %s selections', type => {
    const base = doc(p('a'), quote('q', p('b')));
    const destination = type === 'moveBlocks' ? { parentBlockId: null, beforeBlockId: null } : {};
    failure(base, [{ type, blockIds: ['a', 'a'], ...destination } as ContentOperation], 'overlapping_selection');
    failure(base, [{ type, blockIds: ['q', 'b'], ...destination } as ContentOperation], 'overlapping_selection');
  });
  it('rejects cycles, selected anchors and anchors from a different parent', () => {
    const base = doc(p('a'), quote('q', p('b')));
    for (const [blockIds, parentBlockId, beforeBlockId] of [
      [['q'], 'b', null],
      [['a'], null, 'a'],
      [['a'], null, 'b'],
    ] as const) {
      failure(
        base,
        [{ type: 'moveBlocks', blockIds: [...blockIds], parentBlockId, beforeBlockId }],
        'invalid_destination',
      );
    }
  });
  it('rejects duplicate inserted IDs before later operations can make them ambiguous', () => {
    failure(
      doc(p('a')),
      [{ type: 'insertBlocks', parentBlockId: null, beforeBlockId: null, blocks: [p('a')] }],
      'duplicate_block_id',
    );
    failure(
      doc(p('a')),
      [{ type: 'insertBlocks', parentBlockId: null, beforeBlockId: null, blocks: [quote('q', p('b'), p('b'))] }],
      'duplicate_block_id',
    );
  });
  it('rejects changing IDs and invalid final structures', () => {
    failure(
      doc(p('a')),
      [{ type: 'updateBlockAttributes', blockId: 'a', attributes: { blockId: 'b' } }],
      'block_id_immutable',
    );
    failure(doc(p('a')), [{ type: 'deleteBlocks', blockIds: ['a'] }], 'invalid_content');
    failure(
      doc(p('a')),
      [{ type: 'insertBlocks', parentBlockId: 'a', beforeBlockId: null, blocks: [p('b')] }],
      'invalid_content',
    );
  });
  it('validates image properties and paired diagram references using the current content schema', () => {
    const asset1 = '11111111-1111-4111-8111-111111111111';
    const asset2 = '22222222-2222-4222-8222-222222222222';
    const base = doc(
      {
        type: 'assetImage',
        attrs: { blockId: 'image', assetId: asset1, filename: 'image.png', mimeType: 'image/png', size: 12 },
      },
      { type: 'diagram', attrs: { blockId: 'diagram', title: '图表', sourceAssetId: null, previewAssetId: null } },
    );
    const result = run(base, [
      { type: 'updateBlockAttributes', blockId: 'image', attributes: { widthPercent: 80, alignment: 'right' } },
      {
        type: 'updateBlockAttributes',
        blockId: 'diagram',
        attributes: { sourceAssetId: asset1, previewAssetId: asset2 },
      },
    ]);
    expect(result.content.content?.[0]?.attrs?.widthPercent).toBe(80);
    expect(result.content.content?.[1]?.attrs?.previewAssetId).toBe(asset2);
    failure(
      base,
      [{ type: 'updateBlockAttributes', blockId: 'image', attributes: { widthPercent: 101 } }],
      'invalid_content',
    );
    failure(
      base,
      [{ type: 'updateBlockAttributes', blockId: 'diagram', attributes: { sourceAssetId: asset1 } }],
      'invalid_content',
    );
    failure(
      base,
      [
        {
          type: 'updateBlockAttributes',
          blockId: 'diagram',
          attributes: { sourceAssetId: asset1, previewAssetId: asset1 },
        },
      ],
      'invalid_content',
    );
  });
  it('retains IDs when replacing a container and permits subsequent references to new children', () => {
    const result = run(doc(quote('q', p('old'))), [
      { type: 'replaceBlockContent', blockId: 'q', content: [p('new')] },
      { type: 'replaceBlockContent', blockId: 'new', content: [{ type: 'text', text: 'edited' }] },
    ]);
    expect(result.content).toEqual(doc(quote('q', p('new', 'edited'))));
    expect(result.changedBlockIds).toEqual(['q', 'old', 'new']);
  });
  it('addresses nested list and table containers without browser editor state', () => {
    const list: EditorBlock = {
      type: 'bulletList',
      attrs: { blockId: 'list' },
      content: [{ type: 'listItem', attrs: { blockId: 'item' }, content: [p('nested')] }],
    };
    const table: EditorBlock = {
      type: 'table',
      attrs: { blockId: 'table' },
      content: [
        {
          type: 'tableRow',
          attrs: { blockId: 'row' },
          content: [{ type: 'tableCell', attrs: { blockId: 'cell' }, content: [p('cell-text')] }],
        },
      ],
    };
    const result = run(doc(list, table), [
      { type: 'insertBlocks', parentBlockId: 'item', beforeBlockId: null, blocks: [p('added')] },
      { type: 'moveBlocks', blockIds: ['added'], parentBlockId: 'cell', beforeBlockId: 'cell-text' },
    ]);
    expect(result.content.content?.[1]?.content?.[0]?.content?.[0]?.content).toEqual([p('added'), p('cell-text')]);
    expect(result.content.content?.[0]).toEqual(list);
  });
  it('rejects unaddressable inserted blocks, replaced descendant collisions and unknown parents', () => {
    failure(
      doc(p('a')),
      [{ type: 'insertBlocks', parentBlockId: null, beforeBlockId: null, blocks: [{ type: 'paragraph' }] }],
      'invalid_content',
    );
    failure(
      doc(p('a'), quote('q', p('b'))),
      [{ type: 'replaceBlockContent', blockId: 'q', content: [p('a')] }],
      'duplicate_block_id',
    );
    failure(
      doc(p('a')),
      [{ type: 'insertBlocks', parentBlockId: 'missing', beforeBlockId: null, blocks: [p('b')] }],
      'block_not_found',
    );
  });
  it('reports malformed operations and uncloneable attributes as structured failures', () => {
    failure(doc(p('a')), [{ type: 'deleteBlocks', blockIds: [] }], 'invalid_operation');
    failure(
      doc(p('a')),
      [{ type: 'updateBlockAttributes', blockId: 'a', attributes: { textAlign: () => 'left' } }],
      'invalid_content',
    );
  });
  it('exports strict schemas with nonempty identifiers/selections and a 100-operation limit', () => {
    const operation = { type: 'deleteBlocks', blockIds: ['a'] };
    expect(editor.contentOperationSchema.safeParse(operation).success).toBe(true);
    expect(editor.contentOperationSchema.safeParse({ ...operation, extra: true }).success).toBe(false);
    expect(editor.contentOperationSchema.safeParse({ ...operation, blockIds: [] }).success).toBe(false);
    expect(editor.contentOperationSchema.safeParse({ ...operation, blockIds: [' '] }).success).toBe(false);
    expect(editor.contentOperationsSchema.safeParse(Array.from({ length: 100 }, () => operation)).success).toBe(true);
    expect(editor.contentOperationsSchema.safeParse(Array.from({ length: 101 }, () => operation)).success).toBe(false);
  });
});

describe('content operation validation diagnostics', () => {
  const image = (width: number): EditorBlock => ({
    type: 'assetImage',
    attrs: {
      blockId: 'image',
      assetId: '00000000-0000-4000-8000-000000000010',
      filename: 'image.png',
      mimeType: 'image/png',
      size: 1,
      widthPercent: width,
    },
  });
  it.each(['initial', 'final'])('retains field paths for invalid %s image attributes', phase => {
    const original = doc(image(phase === 'initial' ? -1 : 100));
    const before = structuredClone(original);
    expect(() =>
      run(original, [{ type: 'updateBlockAttributes', blockId: 'image', attributes: { widthPercent: -1 } }]),
    ).toThrowError(
      expect.objectContaining({
        code: 'invalid_content',
        operationIndex: phase === 'initial' ? -1 : 0,
        issues: expect.arrayContaining([
          expect.objectContaining({
            code: 'invalid_attributes',
            path: ['content', 0, 'attrs', 'widthPercent'],
            blockId: 'image',
          }),
        ]),
      }),
    );
    expect(original).toEqual(before);
  });
  it('keeps non-validation operation errors compatible without fabricated issues', () => {
    expect(() => run(doc(p('a')), [{ type: 'deleteBlocks', blockIds: ['missing'] }])).toThrowError(
      expect.objectContaining({
        code: 'block_not_found',
        operationIndex: 0,
        blockId: 'missing',
        issues: undefined,
      }),
    );
  });
});

it('resolves semantic image replacement at its sequential position while preserving presentation', () => {
  const assetId = '22222222-2222-4222-8222-222222222222';
  const content = {
    type: 'doc' as const,
    content: [
      {
        type: 'assetImage',
        attrs: {
          blockId: 'image',
          assetId: '11111111-1111-4111-8111-111111111111',
          filename: 'old.png',
          mimeType: 'image/png',
          size: 1,
          alt: 'keep',
          widthPercent: 40,
        },
      },
    ],
  };
  const result = editor.applyContentOperations(content, [{ type: 'replaceImage', blockId: 'image', assetId }], {
    assets: new Map([[assetId, { id: assetId, filename: 'new.png', mimeType: 'image/png', size: 2 }]]),
  });
  expect(result.content.content?.[0]?.attrs).toMatchObject({
    blockId: 'image',
    assetId,
    filename: 'new.png',
    alt: 'keep',
    widthPercent: 40,
  });
  expect(content.content[0]?.attrs.filename).toBe('old.png');
});
