import { randomUUID } from 'node:crypto';
import { parseEditorDocument } from '@dontskb/editor';
import type { ActorContext } from '@dontskb/shared';
import { expect, it } from 'vitest';
import { resolveAgentInteraction } from '../../../../../src/modules/agent/application/agent-interaction';
import { replaceAgentSelection } from '../../../../../src/modules/agent/application/agent-selection';

const documentId = randomUUID();
const content = parseEditorDocument({
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      attrs: { blockId: 'a' },
      content: [
        { type: 'text', text: '重复 ' },
        { type: 'text', text: '重复', marks: [{ type: 'bold' }] },
        { type: 'text', text: ' 后文' },
      ],
    },
    { type: 'codeBlock', attrs: { blockId: 'code', language: 'ts' }, content: [{ type: 'text', text: 'keep()' }] },
  ],
});
const range = { blockId: 'a', from: 3, to: 5, selectedText: '重复' };
const documents = { get: async () => ({ id: documentId, title: '标题', revision: 2, content }) };
const actor = {} as ActorContext;
it('defaults new messages to read-only ask and binds an explicit edit target to the saved frozen revision', async () => {
  expect(await resolveAgentInteraction({ contexts: [], actor, documents })).toEqual({ mode: 'ask' });
  expect(
    await resolveAgentInteraction({
      mode: 'edit',
      contexts: [{ kind: 'selection', documentId, content, baseRevision: 2, selectionRanges: [range] }],
      actor,
      documents,
    }),
  ).toEqual({ mode: 'edit', documentId, baseRevision: 2, selectionRanges: [range] });
});
it('rejects ambiguous targets, unsynchronized snapshots and stale revisions', async () => {
  await expect(
    resolveAgentInteraction({
      mode: 'edit',
      contexts: [
        { kind: 'document', documentId },
        { kind: 'document', documentId: randomUUID() },
      ],
      actor,
      documents,
    }),
  ).rejects.toThrow();
  await expect(
    resolveAgentInteraction({
      mode: 'edit',
      contexts: [{ kind: 'draft', documentId, content, baseRevision: 1 }],
      actor,
      documents,
    }),
  ).rejects.toThrow();
  const changed = structuredClone(content);
  changed.content![0]!.content![0]!.text = '本地 ';
  await expect(
    resolveAgentInteraction({
      mode: 'edit',
      contexts: [{ kind: 'draft', documentId, content: changed, baseRevision: 2 }],
      actor,
      documents,
    }),
  ).rejects.toThrow();
});
it('replaces the second identical fragment without modifying outside text, marks, attributes or code', () => {
  const result = replaceAgentSelection(content, [range], [{ blockId: 'a', text: '新的表达' }]);
  expect(result.operations).toEqual([
    {
      type: 'replaceBlockContent',
      blockId: 'a',
      content: [
        { type: 'text', text: '重复 ' },
        { type: 'text', text: '新的表达', marks: [{ type: 'bold' }] },
        { type: 'text', text: ' 后文' },
      ],
    },
  ]);
  expect(result.selectionRanges).toEqual([{ blockId: 'a', from: 3, to: 7, selectedText: '新的表达' }]);
  expect(content.content![1]!.content![0]!.text).toBe('keep()');
});
it('rejects range mismatch, extra targets, unsupported inline content and surrogate boundaries', () => {
  expect(() =>
    replaceAgentSelection(content, [{ ...range, selectedText: '假的' }], [{ blockId: 'a', text: 'x' }]),
  ).toThrow();
  expect(() => replaceAgentSelection(content, [range], [{ blockId: 'code', text: 'x' }])).toThrow();
  const unicode = parseEditorDocument({
    type: 'doc',
    content: [{ type: 'paragraph', attrs: { blockId: 'a' }, content: [{ type: 'text', text: '😀z' }] }],
  });
  expect(() =>
    replaceAgentSelection(
      unicode,
      [{ blockId: 'a', from: 1, to: 2, selectedText: '\ude00' }],
      [{ blockId: 'a', text: 'x' }],
    ),
  ).toThrow();
  const complex = parseEditorDocument({
    type: 'doc',
    content: [
      { type: 'paragraph', attrs: { blockId: 'a' }, content: [{ type: 'text', text: 'a' }, { type: 'hardBreak' }] },
    ],
  });
  expect(() =>
    replaceAgentSelection(
      complex,
      [{ blockId: 'a', from: 0, to: 1, selectedText: 'a' }],
      [{ blockId: 'a', text: 'x' }],
    ),
  ).toThrow();
});

it('binds the unique current selection while retaining an older same-article reference as read-only material', async () => {
  const reference = { kind: 'document' as const, documentId, content, baseRevision: 1 };
  const selection = { kind: 'selection' as const, documentId, content, baseRevision: 2, selectionRanges: [range] };
  expect(
    await resolveAgentInteraction({
      mode: 'edit',
      editTargetDocumentId: documentId,
      contexts: [reference, selection],
      actor,
      documents,
    }),
  ).toMatchObject({ mode: 'edit', baseRevision: 2, selectionRanges: [range] });
  await expect(
    resolveAgentInteraction({ mode: 'edit', contexts: [selection, selection], actor, documents }),
  ).rejects.toThrow('one selection');
  await expect(
    resolveAgentInteraction({
      mode: 'edit',
      contexts: [reference, { kind: 'document', documentId, content, baseRevision: 2 }],
      actor,
      documents,
    }),
  ).rejects.toThrow('multiple-version');
});
