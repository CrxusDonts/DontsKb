import { beforeEach, expect, it } from 'vitest';
import {
  readPendingMessages,
  removePendingMessage,
  writePendingMessage,
} from '../../../../src/features/personal-agent/runtime/pending-messages';

beforeEach(() => localStorage.clear());
it('keeps concurrent tab writes as separate records scoped to account and conversation', () => {
  const one = { operationId: 'one', content: 'same', status: 'sending' as const, createdAt: '2026-01-01T00:00:00Z' };
  const two = { operationId: 'two', content: 'same', status: 'sending' as const, createdAt: '2026-01-01T00:00:01Z' };
  writePendingMessage('account-a/conversation', one);
  writePendingMessage('account-a/conversation', two);
  writePendingMessage('account-b/conversation', { ...one, content: 'private' });
  expect(readPendingMessages('account-a/conversation').map(item => item.operationId)).toEqual(['one', 'two']);
  removePendingMessage('account-a/conversation', 'one');
  expect(readPendingMessages('account-a/conversation').map(item => item.operationId)).toEqual(['two']);
  expect(readPendingMessages('account-b/conversation')[0]?.content).toBe('private');
});

it('leaves malformed records untouched and still reads later valid operations', () => {
  localStorage.setItem('dontskb:personal-agent-pending-message:v1:broken', '{');
  writePendingMessage('scope', {
    operationId: 'valid',
    content: '保留',
    status: 'unconfirmed',
    createdAt: '2026-01-01',
  });
  expect(readPendingMessages('scope').map(item => item.operationId)).toEqual(['valid']);
  expect(localStorage.getItem('dontskb:personal-agent-pending-message:v1:broken')).toBe('{');
});
