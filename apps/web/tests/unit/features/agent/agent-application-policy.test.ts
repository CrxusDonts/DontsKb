import { describe, expect, it, vi } from 'vitest';
import {
  affectedDocumentIds,
  applicationLockTarget,
  canApplyAgentProposal,
} from '../../../../src/features/agent/agent-application-policy';
import type { AgentProposal } from '../../../../src/features/agent/agent-types';
const proposal: AgentProposal = {
  id: 'proposal',
  runId: 'run',
  documentId: 'parent',
  action: 'trash',
  baseRevision: 1,
  digest: 'digest',
  summary: '移入回收站',
  status: 'pending',
  expiresAt: '',
  preview: { affectedPages: [{ documentId: 'parent' }, { documentId: 'child' }, { documentId: 'grandchild' }] },
};
describe('proposal impact draft protection', () => {
  it('checks all affected documents and blocks an inactive descendant draft', async () => {
    const readDraft = vi.fn(async (id: string) => (id === 'grandchild' ? { text: 'unsynced' } : undefined));
    const beforeApply = vi.fn(async (_id: string) => true);
    expect(
      await canApplyAgentProposal(proposal, {
        readDraft,
        beforeApply,
        currentDocumentId: 'unrelated',
        saveStatus: 'saved',
      }),
    ).toBe(false);
    expect(readDraft.mock.calls.map(call => call[0])).toEqual(['parent', 'child', 'grandchild']);
    expect(beforeApply).not.toHaveBeenCalled();
  });
  it('runs the parent guard for every affected document and locks an active child', async () => {
    const beforeApply = vi.fn(async (id: string) => id !== 'child');
    expect(affectedDocumentIds(proposal)).toEqual(['parent', 'child', 'grandchild']);
    expect(applicationLockTarget(proposal, 'child')).toBe('child');
    expect(applicationLockTarget(proposal, 'unrelated')).toBe('parent');
    expect(await canApplyAgentProposal(proposal, { readDraft: async () => undefined, beforeApply })).toBe(false);
    expect(beforeApply.mock.calls.map(call => call[0])).toEqual(['parent', 'child']);
  });
  it('blocks current child edits before any confirmation guard and visits all guards when clean', async () => {
    const beforeApply = vi.fn(async (_id: string) => true);
    const readDraft = vi.fn(async () => undefined);
    expect(
      await canApplyAgentProposal(proposal, {
        readDraft,
        beforeApply,
        currentDocumentId: 'child',
        saveStatus: 'dirty',
      }),
    ).toBe(false);
    expect(readDraft).not.toHaveBeenCalled();
    expect(beforeApply).not.toHaveBeenCalled();
    expect(
      await canApplyAgentProposal(proposal, {
        readDraft,
        beforeApply,
        currentDocumentId: 'child',
        saveStatus: 'saved',
      }),
    ).toBe(true);
    expect(beforeApply.mock.calls.map(call => call[0])).toEqual(['parent', 'child', 'grandchild']);
  });
});
