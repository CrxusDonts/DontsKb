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

it('auto binds only a unique saved target or an explicitly attached target, keeping selection scope frozen', async () => {
  const selection = { kind: 'selection' as const, documentId, content, baseRevision: 2, selectionRanges: [range] };
  expect(await resolveAgentInteraction({ mode: 'auto', contexts: [selection], actor, documents })).toEqual({
    mode: 'auto',
    documentId,
    baseRevision: 2,
    selectionRanges: [range],
  });
  const references = [selection, { kind: 'document' as const, documentId: randomUUID() }];
  expect(await resolveAgentInteraction({ mode: 'auto', contexts: references, actor, documents })).toEqual({
    mode: 'auto',
    editUnavailableReason: 'ambiguous_target',
  });
  expect(
    await resolveAgentInteraction({
      mode: 'auto',
      editTargetDocumentId: documentId,
      contexts: references,
      actor,
      documents,
    }),
  ).toEqual({ mode: 'auto', documentId, baseRevision: 2, selectionRanges: [range] });
  await expect(
    resolveAgentInteraction({
      mode: 'auto',
      editTargetDocumentId: randomUUID(),
      contexts: [selection],
      actor,
      documents,
    }),
  ).rejects.toThrow('attached');
});

it('auto preserves answering on stale or unsynchronized material without edit authority', async () => {
  expect(await resolveAgentInteraction({ mode: 'auto', contexts: [], actor, documents })).toEqual({
    mode: 'auto',
    editUnavailableReason: 'no_target',
  });
  expect(
    await resolveAgentInteraction({
      mode: 'auto',
      contexts: [{ kind: 'document', documentId, baseRevision: 1, content }],
      actor,
      documents,
    }),
  ).toEqual({ mode: 'auto', editUnavailableReason: 'outdated_material' });
  const changed = structuredClone(content);
  changed.content![0]!.content![0]!.text = '未保存';
  expect(
    await resolveAgentInteraction({
      mode: 'auto',
      contexts: [{ kind: 'draft', documentId, baseRevision: 2, content: changed }],
      actor,
      documents,
    }),
  ).toEqual({ mode: 'auto', editUnavailableReason: 'unsynchronized_material' });
  expect(
    await resolveAgentInteraction({
      mode: 'auto',
      contexts: [{ kind: 'selection', documentId, baseRevision: 2, content }],
      actor,
      documents,
    }),
  ).toEqual({ mode: 'auto', editUnavailableReason: 'selection_unavailable' });
});

it('auto does not swallow authorization, ownership or malformed range failures', async () => {
  const denied = new Error('not authorized');
  await expect(
    resolveAgentInteraction({
      mode: 'auto',
      contexts: [{ kind: 'document', documentId }],
      actor,
      documents: {
        get: async () => {
          throw denied;
        },
      },
    }),
  ).rejects.toBe(denied);
  await expect(
    resolveAgentInteraction({
      mode: 'auto',
      contexts: [
        {
          kind: 'selection',
          documentId,
          baseRevision: 2,
          content,
          selectionRanges: [{ ...range, selectedText: '伪造' }],
        },
      ],
      actor,
      documents,
    }),
  ).rejects.toThrow();
  for (const mode of ['ask', 'research'] as const)
    await expect(
      resolveAgentInteraction({
        mode,
        editTargetDocumentId: documentId,
        contexts: [{ kind: 'document', documentId }],
        actor,
        documents,
      }),
    ).rejects.toThrow('requires');
});

it('auto treats duplicate same-article selections as read-only while edit still rejects them', async () => {
  const selection = { kind: 'selection' as const, documentId, content, baseRevision: 2, selectionRanges: [range] };
  for (const editTargetDocumentId of [undefined, documentId]) {
    expect(
      await resolveAgentInteraction({
        mode: 'auto',
        editTargetDocumentId,
        contexts: [selection, selection],
        actor,
        documents,
      }),
    ).toEqual({ mode: 'auto', editUnavailableReason: 'ambiguous_target' });
    await expect(
      resolveAgentInteraction({
        mode: 'edit',
        editTargetDocumentId,
        contexts: [selection, selection],
        actor,
        documents,
      }),
    ).rejects.toThrow('one selection');
  }
});

it('an explicit ask fallback stays read-only even when its frozen article is a unique synchronized candidate', async () => {
  expect(
    await resolveAgentInteraction({
      mode: 'ask',
      contexts: [{ kind: 'document', documentId, content, baseRevision: 2 }],
      actor,
      documents,
    }),
  ).toEqual({ mode: 'ask' });
});
