import { describe, expect, it } from 'vitest';
import { ContentProtocolError } from '../../../../../src/modules/knowledge/application/content-protocol-errors';
import {
  convertContentEdits,
  convertContentFragment,
  parseContentEdits,
} from '../../../../../src/modules/knowledge/application/content-edits';
import type { EditorDocument } from '@dontskb/editor';

const paragraph = (blockId: string, text: string) => ({
  type: 'paragraph',
  attrs: { blockId },
  content: [{ type: 'text', text }],
});
const doc = (...content: unknown[]): EditorDocument => ({ type: 'doc', content }) as EditorDocument;
const expectFailure = (run: () => unknown, code: string, detail?: Record<string, unknown>): ContentProtocolError => {
  try {
    run();
    expect.unreachable();
  } catch (error) {
    expect(error).toBeInstanceOf(ContentProtocolError);
    const failure = error as ContentProtocolError;
    expect(failure.code).toBe(code);
    if (detail) expect(failure.detail).toMatchObject(detail);
    return failure;
  }
};

describe('parseContentEdits', () => {
  it('rejects unknown fields and unknown edit types as invalid_arguments', () => {
    const failure = expectFailure(
      () => parseContentEdits([{ type: 'insert', markdown: '# Hi', stealth: true }]),
      'invalid_arguments',
    );
    const issues = (failure.detail as { issues: { path: (string | number)[]; message: string }[] }).issues;
    expect(issues.some(issue => issue.path.includes('stealth') && /Unknown argument/.test(issue.message))).toBe(true);
    expectFailure(() => parseContentEdits([{ type: 'explode' }]), 'invalid_arguments');
    expectFailure(() => parseContentEdits('nope'), 'invalid_arguments');
  });

  it('rejects conflicting anchors and fragment forms', () => {
    const anchors = expectFailure(
      () => parseContentEdits([{ type: 'insert', markdown: 'a', afterBlockId: 'x', beforeBlockId: 'y' }]),
      'invalid_arguments',
    );
    const issues = (anchors.detail as { issues: { message: string }[] }).issues;
    expect(issues.some(issue => /exactly one anchor/.test(issue.message))).toBe(true);
    const fragments = expectFailure(
      () =>
        parseContentEdits([
          {
            type: 'insert',
            markdown: 'a',
            blocks: [{ type: 'paragraph', content: [{ type: 'text', text: 'b' }] }],
            afterBlockId: 'x',
          },
        ]),
      'invalid_arguments',
    );
    expect(
      (fragments.detail as { issues: { message: string }[] }).issues.some(issue =>
        /markdown or blocks/.test(issue.message),
      ),
    ).toBe(true);
    expectFailure(() => parseContentEdits([{ type: 'insert', markdown: 'a' }]), 'invalid_arguments');
  });
});

describe('convertContentFragment', () => {
  it('parses markdown and assigns fresh block identities', () => {
    const { blocks, warnings } = convertContentFragment({ markdown: '# Title\n\nBody' });
    expect(blocks[0]!.type).toBe('heading');
    expect(blocks[0]!.attrs?.blockId).toMatch(/[\w-]{8,}/);
    expect(blocks[1]!.type).toBe('paragraph');
    expect(warnings).toEqual([]);
  });

  it('strips caller block ids before repairing identity', () => {
    const { blocks } = convertContentFragment({
      blocks: [{ type: 'paragraph', attrs: { blockId: 'stolen' }, content: [{ type: 'text', text: 'hi' }] }],
    });
    expect(blocks[0]!.attrs?.blockId).not.toBe('stolen');
    expect(blocks[0]!.attrs?.blockId).toMatch(/[\w-]{8,}/);
  });

  it('reports structurally invalid fragments as content_invalid with edit index', () => {
    expectFailure(
      () =>
        convertContentFragment(
          {
            blocks: [
              { type: 'paragraph', attrs: { blockId: 'x', nonsense: 'x' }, content: [{ type: 'text', text: 'hi' }] },
            ],
          },
          3,
        ),
      'content_invalid',
      { editIndex: 3 },
    );
  });
});

describe('convertContentEdits', () => {
  const source = doc(paragraph('p1', 'first'), paragraph('p2', 'second'), paragraph('p3', 'third'));

  it('compiles insert after an anchor into insertBlocks with generated identity', () => {
    const { operations, warnings } = convertContentEdits(source, [
      { type: 'insert', markdown: 'New', afterBlockId: 'p1' },
    ]);
    expect(operations).toHaveLength(1);
    expect(operations[0]).toMatchObject({ type: 'insertBlocks', parentBlockId: null, beforeBlockId: 'p2' });
    const inserted = operations[0];
    if (inserted?.type !== 'insertBlocks') throw new Error('expected insertBlocks operation');
    expect(inserted.blocks[0]!.attrs?.blockId).not.toBe('');
    expect(inserted.blocks[0]!.attrs?.blockId).not.toBe('p1');
    expect(warnings).toEqual([]);
  });

  it('throws ambiguous_target for multiple matches without replaceAll', () => {
    const repeated = doc(paragraph('p1', 'same same'));
    expectFailure(
      () => convertContentEdits(repeated, [{ type: 'replace_text', blockId: 'p1', find: 'same', replace: 'x' }]),
      'ambiguous_target',
      { matchCount: 2 },
    );
  });

  it('replaces every occurrence with replaceAll and keeps other blocks untouched', () => {
    const { operations } = convertContentEdits(doc(paragraph('p1', 'same same'), paragraph('p2', 'other')), [
      { type: 'replace_text', blockId: 'p1', find: 'same', replace: 'x', replaceAll: true },
    ]);
    expect(operations).toEqual([
      { type: 'replaceBlockContent', blockId: 'p1', content: [{ type: 'text', text: 'x x' }] },
    ]);
  });

  it('compiles delete and move against existing identities', () => {
    const removed = convertContentEdits(source, [{ type: 'delete', blockIds: ['p2'] }]);
    expect(removed.operations).toEqual([{ type: 'deleteBlocks', blockIds: ['p2'] }]);
    const moved = convertContentEdits(source, [{ type: 'move', blockIds: ['p1'], afterBlockId: 'p3' }]);
    expect(moved.operations).toEqual([
      { type: 'moveBlocks', blockIds: ['p1'], parentBlockId: null, beforeBlockId: null },
    ]);
  });

  it('rejects missing targets as not_found with the block id', () => {
    expectFailure(() => convertContentEdits(source, [{ type: 'delete', blockIds: ['ghost'] }]), 'not_found', {
      blockId: 'ghost',
      reason: 'block_not_found',
    });
  });

  it('rejects attribute rewrites of blockId as invalid_arguments', () => {
    expectFailure(
      () => convertContentEdits(source, [{ type: 'set_attributes', blockId: 'p1', attributes: { blockId: 'evil' } }]),
      'invalid_arguments',
      { reason: 'block_id_immutable' },
    );
  });

  it('suggests replace when find spans formatted runs', () => {
    const formatted = doc({
      type: 'paragraph',
      attrs: { blockId: 'p1' },
      content: [
        { type: 'text', text: 'ab', marks: [{ type: 'bold' }] },
        { type: 'text', text: 'cd' },
      ],
    });
    expectFailure(
      () => convertContentEdits(formatted, [{ type: 'replace_text', blockId: 'p1', find: 'bc', replace: 'x' }]),
      'invalid_arguments',
      { reason: 'spans_formatted_runs', suggestion: 'replace' },
    );
  });

  it('compiles set_attributes for valid attribute merges', () => {
    const heading = doc({
      type: 'heading',
      attrs: { blockId: 'h1', level: 2 },
      content: [{ type: 'text', text: 'Head' }],
    });
    const { operations } = convertContentEdits(heading, [
      { type: 'set_attributes', blockId: 'h1', attributes: { level: 3 } },
    ]);
    expect(operations).toEqual([{ type: 'updateBlockAttributes', blockId: 'h1', attributes: { level: 3 } }]);
  });

  it('applies earlier edits before later anchors see them', () => {
    const { operations } = convertContentEdits(source, [
      { type: 'insert', markdown: 'New', afterBlockId: 'p1' },
      { type: 'delete', blockIds: ['p2'] },
    ]);
    expect(operations.map(operation => operation.type)).toEqual(['insertBlocks', 'deleteBlocks']);
    const inserted = operations[0];
    if (inserted?.type !== 'insertBlocks') throw new Error('expected insertBlocks operation');
    expect(operations[1]).toMatchObject({ blockIds: ['p2'] });
    expect(inserted.blocks[0]!.attrs?.blockId).toBeDefined();
  });
});
