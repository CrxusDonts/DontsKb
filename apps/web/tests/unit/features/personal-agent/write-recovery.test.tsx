import { beforeEach, expect, it } from 'vitest';
import { publishAgentWrite, readAgentWrite } from '../../../../src/features/personal-agent/approval/write-recovery';

beforeEach(() => localStorage.clear());
it('isolates pending formal writes by origin, owner and document and retains their identity across reload', () => {
  publishAgentWrite('origin', 'owner', 'document', { operationId: 'proposal', status: 'pending' });
  expect(readAgentWrite('origin', 'owner', 'document')).toEqual({ operationId: 'proposal', status: 'pending' });
  expect(readAgentWrite('origin', 'another', 'document')).toBeNull();
  expect(readAgentWrite('other', 'owner', 'document')).toBeNull();
  publishAgentWrite('origin', 'owner', 'document', { operationId: 'proposal', status: 'applied' });
  expect(readAgentWrite('origin', 'owner', 'document')?.status).toBe('applied');
});
it('never lets an old terminal response hide a different pending operation', () => {
  publishAgentWrite('origin', 'owner', 'document', { operationId: 'old', status: 'pending' });
  publishAgentWrite('origin', 'owner', 'document', { operationId: 'new', status: 'pending' });
  publishAgentWrite('origin', 'owner', 'document', { operationId: 'old', status: 'applied' });
  expect(readAgentWrite('origin', 'owner', 'document')).toEqual({ operationId: 'new', status: 'pending' });
  publishAgentWrite('origin', 'owner', 'document', { operationId: 'new', status: 'finished' });
  expect(readAgentWrite('origin', 'owner', 'document')?.status).toBe('applied');
});

it('ignores obsolete single-operation records without changing stored data', () => {
  const key = JSON.stringify(['dontskb:agent-document-write:v1', 'origin', 'owner', 'document']);
  const value = JSON.stringify({ operationId: 'obsolete', status: 'pending' });
  localStorage.setItem(key, value);
  expect(readAgentWrite('origin', 'owner', 'document')).toBeNull();
  expect(localStorage.getItem(key)).toBe(value);
});

it('prunes expired 24h slot records automatically without touching unrelated or legacy keys', () => {
  const legacyKey = JSON.stringify(['dontskb:agent-document-write:v1', 'origin', 'owner', 'legacy']);
  const legacyVal = JSON.stringify({ operationId: 'obsolete', status: 'pending' });
  localStorage.setItem(legacyKey, legacyVal);

  const expiredKey = `${JSON.stringify(['dontskb:agent-document-write:v1', 'origin', 'owner', 'document'])}:expired-op`;
  localStorage.setItem(
    expiredKey,
    JSON.stringify({ operationId: 'expired-op', status: 'applied', updatedAt: Date.now() - 25 * 60 * 60 * 1000 }),
  );
  publishAgentWrite('origin', 'owner', 'document', { operationId: 'fresh-op', status: 'pending' });

  expect(localStorage.getItem(expiredKey)).toBeNull();
  expect(localStorage.getItem(legacyKey)).toBe(legacyVal);
  expect(readAgentWrite('origin', 'owner', 'document')).toEqual({ operationId: 'fresh-op', status: 'pending' });
});
