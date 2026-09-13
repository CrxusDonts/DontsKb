import { expect, it } from 'vitest';
import { parseMessage, stableError, trustedSender } from '../../src/messages';

it('accepts only exact discriminated messages and bounded capture metadata', () => {
  expect(parseMessage({ type: 'GET_STATUS' })).toEqual({ type: 'GET_STATUS' });
  expect(parseMessage({ type: 'LOGOUT' })).toEqual({ type: 'LOGOUT' });
  for (const value of [
    null,
    [],
    { type: 'GET_STATUS', logout: true },
    { type: 'GET_JOB', id: 'x' },
    { type: 'START_LOGIN', server: 4 },
    { type: 'CAPTURE_CURRENT_PAGE', input: { rawText: 'x' } },
  ])
    expect(parseMessage(value)).toBeNull();
  const input = { clientOperationId: '11111111-1111-4111-8111-111111111111', rawText: 'hello', source: 'extension' };
  const expected = { server: 'https://kb.example', identity: { userId: 'u', workspaceId: 'w' } };
  expect(parseMessage({ type: 'CAPTURE_CURRENT_PAGE', input, expected })).not.toBeNull();
  expect(parseMessage({ type: 'CAPTURE_CURRENT_PAGE', input })).toBeNull();
  expect(parseMessage({ type: 'RETRY_JOB', id: input.clientOperationId, expected })).not.toBeNull();
  for (const binding of [
    null,
    { ...expected, identity: null },
    { ...expected, server: 'https://other.example/path' },
    { ...expected, token: 'secret' },
  ]) {
    expect(parseMessage({ type: 'CAPTURE_CURRENT_PAGE', input, expected: binding })).toBeNull();
    expect(parseMessage({ type: 'RETRY_JOB', id: input.clientOperationId, expected: binding })).toBeNull();
  }
  for (const extra of [
    { rawText: 'x'.repeat(20001) },
    { sourceUrl: 'file:///tmp/private' },
    { sourceUrl: 'https://u:p@example.com' },
    { source: 'web' },
    { browserPreview: { script: 'evil' } },
  ])
    expect(parseMessage({ type: 'CAPTURE_CURRENT_PAGE', input: { ...input, ...extra }, expected })).toBeNull();
});
it('rejects foreign extensions, content scripts, and unknown UI documents', () => {
  const popup = 'chrome-extension://our-id/src/popup/index.html';
  expect(trustedSender({ id: 'our-id', url: popup }, 'our-id', popup)).toBe(true);
  expect(trustedSender({ id: 'other-id', url: popup }, 'our-id', popup)).toBe(false);
  expect(trustedSender({ id: 'our-id', url: 'https://example.com' }, 'our-id', popup)).toBe(false);
  expect(
    trustedSender(
      {
        id: 'our-id',
        url: 'https://example.com',
        tab: {
          id: 1,
          index: 0,
          pinned: false,
          highlighted: false,
          windowId: 1,
          active: true,
          incognito: false,
          selected: false,
          discarded: false,
          autoDiscardable: true,
          groupId: -1,
          frozen: false,
        },
      },
      'our-id',
      popup,
    ),
  ).toBe(false);
  expect(stableError(new Error('Authorization: secret https://server/private?token=x'))).toBe('REQUEST_FAILED');
});
