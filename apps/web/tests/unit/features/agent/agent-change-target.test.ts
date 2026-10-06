import { expect, it } from 'vitest';
import { appliedChangeTarget } from '../../../../src/features/agent/agent-change-target';
import type { AgentProposal } from '../../../../src/features/agent/agent-types';

const proposal: AgentProposal = {
  id: 'p',
  runId: 'r',
  documentId: 'doc',
  baseRevision: 2,
  digest: 'd',
  summary: '修改',
  status: 'applied',
  expiresAt: '',
  preview: { changedBlockIds: ['deleted', 'changed'] },
  receipt: { document: { id: 'doc', revision: 3 }, changedBlockIds: ['deleted', 'changed'] },
};
const current = {
  id: 'doc',
  revision: 3,
  saved: true,
  content: { type: 'doc' as const, content: [{ type: 'paragraph', attrs: { blockId: 'changed' }, content: [] }] },
};
it('uses only a retained changed block from the exact authoritative applied revision', () => {
  expect(appliedChangeTarget(proposal, current)).toBe('changed');
  expect(appliedChangeTarget(proposal, { ...current, revision: 4 })).toBeUndefined();
  expect(appliedChangeTarget(proposal, { ...current, saved: false })).toBeUndefined();
  expect(appliedChangeTarget({ ...proposal, status: 'pending' }, current)).toBeUndefined();
  const withoutReceipt = { ...proposal };
  delete withoutReceipt.receipt;
  expect(appliedChangeTarget(withoutReceipt, current)).toBeUndefined();
  expect(appliedChangeTarget(proposal, { ...current, id: 'other' })).toBeUndefined();
});
