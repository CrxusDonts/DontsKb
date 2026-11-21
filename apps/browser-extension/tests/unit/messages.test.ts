import { expect, it } from 'vitest';
import { parseMessage, stableError, trustedSender } from '../../src/messages';

it('accepts only exact discriminated messages and bounded v2 capture metadata', () => {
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
  const input = {
    clientOperationId: '11111111-1111-4111-8111-111111111111',
    rawText: 'hello',
    sourceUrl: 'https://example.com/article',
    entry: '初始追记',
    tags: ['AI', '阅读'],
    clientSnapshot: {
      title: '标题',
      description: '简介',
      siteName: 'Example',
      author: 'Alice',
      coverImageUrl: 'https://cdn.example.com/cover.png',
      readableMarkdown: '# 标题\n\n正文',
    },
  };
  const expected = { server: 'https://kb.example', identity: { id: 'u', username: 'w' } };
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
    { source: 'extension' },
    { note: 'legacy' },
    { userTitle: 'legacy' },
    { browserPreview: { script: 'evil' } },
    { tags: ['has space'] },
    { clientSnapshot: { coverImageUrl: 'javascript:alert(1)' } },
    { clientSnapshot: { readableMarkdown: 'a'.repeat(100_001) } },
  ])
    expect(parseMessage({ type: 'CAPTURE_CURRENT_PAGE', input: { ...input, ...extra }, expected })).toBeNull();

  expect(
    parseMessage({
      type: 'CAPTURE_CURRENT_PAGE',
      input: {
        clientOperationId: input.clientOperationId,
        rawText: 'note only',
        clientSnapshot: { title: 'invalid without sourceUrl' },
      },
      expected,
    }),
  ).toBeNull();
  expect(
    parseMessage({
      type: 'CAPTURE_CURRENT_PAGE',
      input: {
        ...input,
        rawText: 'emoji 😀 OK',
        entry: '追记 😀',
        tags: ['😀标签'],
        clientSnapshot: { title: '标题 😀', readableMarkdown: '# 正文 😀' },
      },
      expected,
    }),
  ).not.toBeNull();
  for (const bad of ['bad\u0000text', 'lone\uD800high', 'lone\uDC00low']) {
    expect(
      parseMessage({
        type: 'CAPTURE_CURRENT_PAGE',
        input: { ...input, rawText: bad },
        expected,
      }),
    ).toBeNull();
  }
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
