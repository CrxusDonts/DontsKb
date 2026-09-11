import { describe, expect, it } from 'vitest';
import { applyContentOperations, createEmptyDocument, parseEditorDocument, type EditorDocument } from '@dontskb/editor';
import {
  AGENT_CONTENT_EDIT_TYPES,
  agentContentEditJsonSchema,
  agentContentEditShape,
  convertContentEdits,
  parseContentEdits,
  type AgentContentEditResult,
} from '../../../../../src/modules/agent/application/agent-content-edits';
import {
  describeToolFailure,
  type AgentToolFailureDescription,
} from '../../../../../src/modules/agent/application/agent-tool-failure';

const asset = '3f2504e0-4f89-11d3-9a0c-0305e82c3301';
const preview = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';
const attempt = (
  content: EditorDocument,
  edit: unknown,
): { result?: AgentContentEditResult; failure?: AgentToolFailureDescription } => {
  try {
    return { result: convertContentEdits(content, parseContentEdits([edit])) };
  } catch (error) {
    return { failure: describeToolFailure(error) };
  }
};

describe('agent content edit protocol', () => {
  it('builds prose, a GFM table and a Mermaid diagram in one batch without any model-supplied identity', () => {
    const document = createEmptyDocument('intro');
    const edits = parseContentEdits([
      { type: 'replace', blockId: 'intro', markdown: '# 最左前缀原则\n\n联合索引按定义顺序匹配查询条件。' },
      {
        type: 'insert',
        afterBlockId: 'intro',
        markdown: '| 查询条件 | 是否命中 |\n| --- | --- |\n| a = 1 AND b = 2 | 命中 |',
      },
      { type: 'insert', at: 'end', markdown: '```mermaid\nflowchart LR\n  A --> B\n```' },
    ]);
    const { operations, warnings } = convertContentEdits(document, edits);
    expect(warnings).toEqual([]);
    const { content } = applyContentOperations(document, operations);
    expect(content.content!.map(block => block.type)).toEqual(['heading', 'paragraph', 'table', 'codeBlock']);
    expect(content.content![3]!.attrs).toMatchObject({ language: 'mermaid' });
    expect(JSON.stringify(content)).toContain('最左前缀原则');
  });

  it('assigns identity itself so a model can never hijack or reuse an existing blockId', () => {
    const document = createEmptyDocument('intro');
    const { operations } = attempt(document, {
      type: 'insert',
      at: 'end',
      blocks: [
        {
          type: 'blockquote',
          attrs: { blockId: 'intro' },
          content: [{ type: 'paragraph', attrs: { blockId: 'intro' }, content: [{ type: 'text', text: '注意' }] }],
        },
      ],
    }).result!;
    const inserted = (operations[0] as { blocks: { attrs?: Record<string, unknown> }[] }).blocks;
    expect(inserted[0]!.attrs!.blockId).not.toBe('intro');
    expect(parseEditorDocument(applyContentOperations(document, operations).content).content).toHaveLength(2);
  });

  it('keeps the target blockId when one same-type fragment replaces it and leaves other blocks untouched', () => {
    const document = parseEditorDocument({
      type: 'doc',
      content: [
        { type: 'paragraph', attrs: { blockId: 'p1' }, content: [{ type: 'text', text: '旧句子' }] },
        { type: 'horizontalRule', attrs: { blockId: 'hr' } },
      ],
    });
    const { operations } = attempt(document, { type: 'replace', blockId: 'p1', markdown: '新句子' }).result!;
    expect(operations).toEqual([
      { type: 'replaceBlockContent', blockId: 'p1', content: [{ type: 'text', text: '新句子' }] },
    ]);
    const { content, changedBlockIds } = applyContentOperations(document, operations);
    expect(changedBlockIds).toEqual(['p1']);
    expect(content.content![1]).toEqual(document.content![1]);
  });

  it('rewrites only the matched text node and keeps sibling runs and marks byte-identical', () => {
    const document = parseEditorDocument({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'p1' },
          content: [
            { type: 'text', text: '索引 ' },
            { type: 'text', text: 'leftmost', marks: [{ type: 'code' }] },
            { type: 'text', text: ' 前缀' },
          ],
        },
      ],
    });
    const { operations } = attempt(document, { type: 'replace_text', blockId: 'p1', find: '前缀', replace: '匹配' })
      .result!;
    expect(operations).toHaveLength(1);
    expect(applyContentOperations(document, operations).content.content![0]!.content).toEqual([
      { type: 'text', text: '索引 ' },
      { type: 'text', text: 'leftmost', marks: [{ type: 'code' }] },
      { type: 'text', text: ' 匹配' },
    ]);
  });

  it('explains every replace_text failure with the fact needed to fix it', () => {
    const document = parseEditorDocument({
      type: 'doc',
      content: [
        { type: 'paragraph', attrs: { blockId: 'p1' }, content: [{ type: 'text', text: '索引 索引' }] },
        {
          type: 'blockquote',
          attrs: { blockId: 'q' },
          content: [
            {
              type: 'paragraph',
              attrs: { blockId: 'p2' },
              content: [
                { type: 'text', text: '加粗', marks: [{ type: 'bold' }] },
                { type: 'text', text: '索引' },
              ],
            },
          ],
        },
      ],
    });
    const missing = attempt(document, { type: 'replace_text', blockId: 'p1', find: '不存在', replace: 'x' }).failure!;
    expect(missing).toMatchObject({
      code: 'not_found',
      retryable: true,
      detail: { blockId: 'p1', reason: 'no_match' },
    });
    expect(missing.detail!.excerpt).toContain('索引');
    expect(
      attempt(document, { type: 'replace_text', blockId: 'p1', find: '索引', replace: 'x' }).failure,
    ).toMatchObject({ code: 'ambiguous_target', detail: { blockId: 'p1', matchCount: 2 } });
    expect(
      attempt(document, { type: 'replace_text', blockId: 'p2', find: '粗索', replace: 'x' }).failure,
    ).toMatchObject({
      code: 'invalid_arguments',
      detail: { blockId: 'p2', reason: 'spans_formatted_runs', suggestion: 'replace' },
    });
    expect(attempt(document, { type: 'replace_text', blockId: 'q', find: '索引', replace: 'x' }).failure).toMatchObject(
      {
        code: 'invalid_arguments',
        detail: { blockId: 'q', reason: 'nested_block', candidates: [{ blockId: 'p2', type: 'paragraph' }] },
      },
    );
  });

  it('fans replaceAll out to one operation per owning block', () => {
    const paragraph = (blockId: string, text: string) => ({
      type: 'paragraph',
      attrs: { blockId },
      content: [{ type: 'text', text }],
    });
    const document = parseEditorDocument({
      type: 'doc',
      content: [
        {
          type: 'bulletList',
          attrs: { blockId: 'l' },
          content: [
            { type: 'listItem', attrs: { blockId: 'i1' }, content: [paragraph('a', '旧 A')] },
            { type: 'listItem', attrs: { blockId: 'i2' }, content: [paragraph('b', '旧 B')] },
          ],
        },
      ],
    });
    const { operations } = attempt(document, {
      type: 'replace_text',
      blockId: 'l',
      find: '旧',
      replace: '新',
      replaceAll: true,
    }).result!;
    expect(operations.map(operation => (operation as { blockId: string }).blockId)).toEqual(['a', 'b']);
    const content = applyContentOperations(document, operations).content;
    expect(content.content![0]!.content!.map(item => item.content![0]!.content![0]!.text)).toEqual(['新 A', '新 B']);
  });

  it('maps attribute, media, delete and move edits onto existing atomic operations', () => {
    const document = parseEditorDocument({
      type: 'doc',
      content: [
        { type: 'heading', attrs: { blockId: 'h1', level: 2 }, content: [{ type: 'text', text: '标题' }] },
        { type: 'paragraph', attrs: { blockId: 'p1' }, content: [{ type: 'text', text: '正文' }] },
        {
          type: 'assetImage',
          attrs: { blockId: 'img', assetId: asset, filename: 'a.png', mimeType: 'image/png', size: 12 },
        },
        { type: 'diagram', attrs: { blockId: 'dg', title: '图表', sourceAssetId: null, previewAssetId: null } },
      ],
    });
    expect(
      attempt(document, { type: 'set_attributes', blockId: 'h1', attributes: { level: 3 } }).result!.operations,
    ).toEqual([{ type: 'updateBlockAttributes', blockId: 'h1', attributes: { level: 3 } }]);
    expect(
      attempt(document, { type: 'set_attributes', blockId: 'h1', attributes: { blockId: 'p1' } }).failure,
    ).toMatchObject({ code: 'invalid_arguments', detail: { blockId: 'h1', reason: 'block_id_immutable' } });
    expect(
      attempt(document, { type: 'set_attributes', blockId: 'dg', attributes: { title: 'x'.repeat(201) } }).failure,
    ).toMatchObject({ code: 'content_invalid', detail: { blockId: 'dg', issueCount: 1 } });
    expect(attempt(document, { type: 'set_image', blockId: 'img', assetId: preview }).result!.operations).toEqual([
      { type: 'replaceImage', blockId: 'img', assetId: preview },
    ]);
    expect(
      attempt(document, { type: 'set_diagram', blockId: 'dg', sourceAssetId: asset, previewAssetId: preview }).result!
        .operations,
    ).toEqual([{ type: 'replaceDiagram', blockId: 'dg', sourceAssetId: asset, previewAssetId: preview }]);
    expect(attempt(document, { type: 'delete', blockIds: ['p1'] }).result!.operations).toEqual([
      { type: 'deleteBlocks', blockIds: ['p1'] },
    ]);
    expect(attempt(document, { type: 'move', blockIds: ['dg'], beforeBlockId: 'h1' }).result!.operations).toEqual([
      { type: 'moveBlocks', blockIds: ['dg'], parentBlockId: null, beforeBlockId: 'h1' },
    ]);
    const moved = applyContentOperations(
      document,
      attempt(document, { type: 'move', blockIds: ['dg'], afterBlockId: 'p1' }).result!.operations,
    ).content;
    expect(moved.content!.map(block => block.attrs!.blockId)).toEqual(['h1', 'p1', 'dg', 'img']);
  });

  it('resolves anchors against the current snapshot and reports missing ones', () => {
    const document = parseEditorDocument({
      type: 'doc',
      content: [
        { type: 'paragraph', attrs: { blockId: 'p1' }, content: [{ type: 'text', text: '一' }] },
        { type: 'paragraph', attrs: { blockId: 'p2' }, content: [{ type: 'text', text: '二' }] },
      ],
    });
    const inserted = attempt(document, { type: 'insert', afterBlockId: 'p1', markdown: '插入' }).result!
      .operations[0] as { parentBlockId: string | null; beforeBlockId: string | null; blocks: { type: string }[] };
    expect(inserted).toMatchObject({ type: 'insertBlocks', parentBlockId: null, beforeBlockId: 'p2' });
    expect(inserted.blocks.map(block => block.type)).toEqual(['paragraph']);
    expect(attempt(document, { type: 'insert', at: 'start', markdown: '插入' }).result!.operations[0]).toMatchObject({
      type: 'insertBlocks',
      parentBlockId: null,
      beforeBlockId: 'p1',
    });
    expect(attempt(document, { type: 'insert', afterBlockId: 'missing', markdown: '插入' }).failure).toMatchObject({
      code: 'not_found',
      detail: { blockId: 'missing' },
    });
  });

  it('reports markdown it cannot fully express instead of silently dropping it', () => {
    const { warnings } = attempt(createEmptyDocument('p'), {
      type: 'insert',
      at: 'end',
      markdown: '![图](https://example.com/a.png)',
    }).result!;
    expect(warnings).toEqual([{ editIndex: 0, code: 'EXTERNAL_IMAGE', message: expect.any(String) }]);
  });

  it('rejects malformed edits with the offending field instead of a generic failure', () => {
    const issues = (value: unknown) => {
      try {
        parseContentEdits(value);
      } catch (error) {
        const described = describeToolFailure(error);
        expect(described.code).toBe('invalid_arguments');
        return (described.detail?.issues ?? []) as { path: (string | number)[]; message: string }[];
      }
      throw new Error('expected the edit batch to be rejected');
    };
    expect(issues([{ type: 'insert', afterBlockId: 'a', beforeBlockId: 'b', markdown: 'x' }])[0]).toMatchObject({
      path: [0],
      message: expect.stringContaining('anchor'),
    });
    expect(issues([{ type: 'replace_text', blockId: 'a', find: 'x' }])[0]!.message).toContain('replace');
    expect(issues([{ type: 'insert', at: 'end', markdown: 'x', blocks: [{ type: 'paragraph' }] }])[0]!.message).toMatch(
      /markdown|blocks/,
    );
    expect(issues([{ type: 'insert', at: 'end' }])).toHaveLength(1);
    expect(issues([{ type: 'unknown' }])[0]!.path).toEqual([0, 'type']);
  });

  it('keeps the published JSON Schema in step with the zod protocol', () => {
    expect(agentContentEditJsonSchema.properties.type.enum).toEqual(AGENT_CONTENT_EDIT_TYPES);
    expect(agentContentEditShape.shape.type.options).toEqual(AGENT_CONTENT_EDIT_TYPES);
    expect(Object.keys(agentContentEditJsonSchema.properties).sort()).toEqual(
      Object.keys(agentContentEditShape.shape).sort(),
    );
    expect(agentContentEditJsonSchema).toMatchObject({
      type: 'object',
      additionalProperties: false,
      required: ['type'],
    });
  });
});

it('composes consecutive text edits on the same block', () => {
  const source = parseEditorDocument({
    type: 'doc',
    content: [{ type: 'paragraph', attrs: { blockId: 'p' }, content: [{ type: 'text', text: 'alpha beta' }] }],
  });
  const edits = parseContentEdits([
    { type: 'replace_text', blockId: 'p', find: 'alpha', replace: 'ALPHA' },
    { type: 'replace_text', blockId: 'p', find: 'beta', replace: 'BETA' },
  ]);
  const result = applyContentOperations(source, convertContentEdits(source, edits).operations);
  expect(result.content.content?.[0]?.content?.[0]?.text).toBe('ALPHA BETA');
  expect(source.content?.[0]?.content?.[0]?.text).toBe('alpha beta');
});
it('removes empty text nodes when deleting all text while preserving the paragraph', () => {
  const source = parseEditorDocument({
    type: 'doc',
    content: [{ type: 'paragraph', attrs: { blockId: 'p' }, content: [{ type: 'text', text: 'alpha' }] }],
  });
  const result = applyContentOperations(
    source,
    convertContentEdits(source, parseContentEdits([{ type: 'replace_text', blockId: 'p', find: 'alpha', replace: '' }]))
      .operations,
  );
  expect(result.content.content?.[0]).toMatchObject({ type: 'paragraph', attrs: { blockId: 'p' } });
  expect(result.content.content?.[0]?.content ?? []).toEqual([]);
});
