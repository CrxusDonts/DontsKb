import { expect, it } from 'vitest';
import { composeAgentContexts } from '../../../../src/features/agent/agent-context-policy';

it('freezes the latest current draft at send time without replacing explicit selection', () => {
  const current = {
    kind: 'draft' as const,
    documentId: 'one',
    title: 'Latest',
    baseRevision: 3,
    content: { type: 'doc', content: [] },
  };
  const selection = { kind: 'selection' as const, documentId: 'one', text: 'Frozen', baseRevision: 2 };
  expect(composeAgentContexts([selection], current, [])).toEqual([selection]);
  const contexts = composeAgentContexts([], current, []);
  current.title = 'Changed';
  expect(contexts[0]?.title).toBe('Latest');
});

it('keeps removal explicit and preserves distinct file and document materials', () => {
  expect(composeAgentContexts([], { kind: 'document', documentId: 'one' }, ['one'])).toEqual([]);
  expect(
    composeAgentContexts(
      [
        { kind: 'asset', assetId: 'a' },
        { kind: 'document', documentId: 'two' },
      ],
      { kind: 'document', documentId: 'one' },
      [],
    ).map(item => item.documentId ?? item.assetId),
  ).toEqual(['one', 'a', 'two']);
});

it('preserves separate explicit article, draft and selected text roles from the same page', () => {
  const contexts = [
    { kind: 'document' as const, documentId: 'one', baseRevision: 1 },
    { kind: 'draft' as const, documentId: 'one', baseRevision: 2 },
    { kind: 'selection' as const, documentId: 'one', text: 'Selected' },
  ];
  expect(composeAgentContexts(contexts, { kind: 'document', documentId: 'one', baseRevision: 3 }, [])).toEqual(
    contexts,
  );
});
