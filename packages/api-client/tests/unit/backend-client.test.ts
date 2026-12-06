import { expect, it } from 'vitest';
import { BackendApiError, backendData, createBackendClient, parseBackendEnvelope } from '../../src/backend-client';

it('uses Java generated login types and unwraps the actual response envelope', async () => {
  const client = createBackendClient('https://kb.test', async request => {
    const input = request as Request;
    expect(await input.json()).toEqual({ username: 'alice', password: 'test-only' });
    return Response.json({
      code: 'success',
      desc: '成功',
      data: {
        token: 'opaque',
        tokenType: 'Bearer',
        expiresAt: '2099-01-01T00:00:00Z',
        user: { id: 'alice-id', username: 'alice' },
      },
    });
  });
  const result = backendData(
    await client.POST('/api/v1/auth/login', { body: { username: 'alice', password: 'test-only' } }),
  );
  expect(result.user.id).toBe('alice-id');
  expect(result.token).toBe('opaque');
});

it('preserves HTTP errors with Java error codes and never treats failed envelopes as success', async () => {
  const client = createBackendClient('https://kb.test', async () =>
    Response.json({ code: 'revision_conflict', desc: '修订冲突', data: null }, { status: 409 }),
  );
  expect(() =>
    backendData({
      data: undefined,
      error: { code: 'revision_conflict', desc: '修订冲突', data: null },
      response: new Response(null, { status: 409 }),
    }),
  ).toThrow(BackendApiError);
  try {
    backendData(await client.GET('/api/v1/auth/me'));
  } catch (error) {
    expect(error).toMatchObject({ status: 409, code: 'revision_conflict', message: '修订冲突' });
  }
  expect(() => backendData({ data: { code: 'bad', desc: '坏响应', data: null }, response: new Response() })).toThrow();
  expect(() => backendData({ data: { code: 'success', desc: '成功' }, response: new Response() })).toThrow();
});

it('returns explicit null for successful operations without inventing data', async () => {
  const client = createBackendClient('https://kb.test', async () =>
    Response.json({ code: 'success', desc: '成功', data: null }),
  );
  expect(backendData(await client.POST('/api/v1/auth/logout'))).toBeNull();
});

it('keeps authenticated binary responses outside JSON envelope decoding', async () => {
  const client = createBackendClient(
    'https://kb.test',
    async () => new Response(new Uint8Array([0, 1, 255]), { headers: { 'Content-Type': 'application/octet-stream' } }),
  );
  const result = await client.GET('/api/v1/assets/{id}/content', {
    params: { path: { id: 'owned' } },
    parseAs: 'arrayBuffer',
  });
  expect(new Uint8Array(result.data!)).toEqual(new Uint8Array([0, 1, 255]));
  expect(result.response.headers.get('Content-Type')).toBe('application/octet-stream');
});

it('validates backend response envelopes structurally via parseBackendEnvelope', () => {
  expect(parseBackendEnvelope({ code: 'success', desc: '成功', data: { ok: true } }, 200)).toEqual({
    code: 'success',
    desc: '成功',
    data: { ok: true },
  });
  expect(parseBackendEnvelope({ code: 'not_found', desc: '未找到', data: null }, 404)).toEqual({
    code: 'not_found',
    desc: '未找到',
    data: null,
  });
  for (const invalid of [
    null,
    undefined,
    'str',
    [],
    { code: 'success', desc: '成功' },
    { code: 123, desc: 'x', data: null },
  ]) {
    try {
      parseBackendEnvelope(invalid, 502);
      throw new Error('expected parseBackendEnvelope to throw');
    } catch (error) {
      expect(error).toBeInstanceOf(BackendApiError);
      expect(error).toMatchObject({ status: 502, code: 'invalid_response' });
    }
  }
});

it('maps non-JSON 504/524 edge HTML and JSON upstream_timeout envelopes to upstream_timeout BackendApiError', async () => {
  for (const status of [504, 524] as const) {
    const client = createBackendClient('https://kb.test', async () => {
      return new Response(`<html><title>${status} Timeout</title></html>`, {
        status,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    });
    try {
      backendData(await client.GET('/api/v1/auth/me'));
      throw new Error(`expected HTTP ${status} HTML to throw`);
    } catch (error) {
      expect(error).toBeInstanceOf(BackendApiError);
      expect(error).toMatchObject({
        status,
        code: 'upstream_timeout',
        desc: '服务器响应超时，请稍后刷新确认结果后重试',
        message: '服务器响应超时，请稍后刷新确认结果后重试',
      });
    }
  }

  const jsonTimeoutClient = createBackendClient('https://kb.test', async () =>
    Response.json(
      { code: 'upstream_timeout', desc: 'Gateway Timeout', data: null },
      { status: 504 },
    ),
  );
  try {
    backendData(await jsonTimeoutClient.GET('/api/v1/auth/me'));
    throw new Error('expected JSON upstream_timeout to throw');
  } catch (error) {
    expect(error).toBeInstanceOf(BackendApiError);
    expect(error).toMatchObject({
      status: 504,
      code: 'upstream_timeout',
      desc: '服务器响应超时，请稍后刷新确认结果后重试',
      message: '服务器响应超时，请稍后刷新确认结果后重试',
    });
  }
});
