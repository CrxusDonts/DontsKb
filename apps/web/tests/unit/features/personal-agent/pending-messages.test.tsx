import { beforeEach, expect, it } from 'vitest';
import {
  readPendingMessages,
  removePendingMessage,
  REOPENED_UNCONFIRMED_REASON,
  replacePendingMessage,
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

it('reopens legacy sending records as unconfirmed with a default reason and allows retrying them via replacePendingMessage', () => {
  writePendingMessage('scope', {
    operationId: 'op-reopen',
    content: '刷新前发送中',
    status: 'sending',
    createdAt: '2026-12-07T00:00:00Z',
  });
  const [reopened] = readPendingMessages('scope');
  expect(reopened).toMatchObject({
    operationId: 'op-reopen',
    status: 'unconfirmed',
    errorReason: REOPENED_UNCONFIRMED_REASON,
  });

  const retried = { ...reopened!, status: 'sending' as const, errorReason: undefined };
  expect(replacePendingMessage('scope', reopened!, retried)).toBe(true);
});

it('persists failure metadata while staying backward-compatible with older records without metadata', () => {
  writePendingMessage('scope', {
    operationId: 'op-meta',
    content: '需要视觉模型',
    status: 'rejected',
    errorReason: '当前消息包含图片，请切换到支持视觉的模型',
    errorCode: 'agent_vision_required',
    actionHint: 'model_settings',
    createdAt: '2026-12-07T00:00:00Z',
  });
  const [stored] = readPendingMessages('scope');
  expect(stored).toMatchObject({
    operationId: 'op-meta',
    status: 'rejected',
    errorReason: '当前消息包含图片，请切换到支持视觉的模型',
    errorCode: 'agent_vision_required',
    actionHint: 'model_settings',
  });
});
