import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { combineRefinement } from '../../../../../src/modules/agent/application/agent-refinement';
import type { AgentProposal } from '../../../../../src/modules/agent/domain/agent-state';
import { applyContentOperations } from '@dontskb/editor';
const content = {
  type: 'doc' as const,
  content: [{ type: 'paragraph', attrs: { blockId: 'p' }, content: [{ type: 'text', text: '最初内容' }] }],
};
const prior: AgentProposal = {
  id: randomUUID(),
  runId: randomUUID(),
  documentId: randomUUID(),
  baseRevision: 1,
  digest: 'd',
  summary: 'first',
  status: 'rejected',
  expiresAt: '2099-01-01',
  request: {
    baseRevision: 1,
    idempotencyKey: randomUUID(),
    title: '新标题',
    operations: [{ type: 'replaceBlockContent', blockId: 'p', content: [{ type: 'text', text: '第一版' }] }],
  },
  preview: { document: { title: '新标题', content } },
};
it('combines earlier edits with corrections while keeping a fresh operation key', () => {
  const key = randomUUID();
  const request = combineRefinement(prior, {
    baseRevision: 1,
    idempotencyKey: key,
    operations: [{ type: 'replaceBlockContent', blockId: 'p', content: [{ type: 'text', text: '第二版' }] }],
  });
  expect(request.title).toBe('新标题');
  expect(request.idempotencyKey).toBe(key);
  expect(request.operations).toHaveLength(2);
  expect(JSON.stringify(applyContentOperations(content, request.operations))).toContain('第二版');
  expect(JSON.stringify(prior.request)).toContain('第一版');
});
it('refuses composition with a different document revision', () => {
  expect(() =>
    combineRefinement(prior, { baseRevision: 2, idempotencyKey: randomUUID(), title: 'changed', operations: [] }),
  ).toThrow('revision');
});
