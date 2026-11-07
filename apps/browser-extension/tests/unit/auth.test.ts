import { SdkError } from '@dontskb/sdk/java';
import { expect, it, vi } from 'vitest';
import { ExtensionAuth } from '../../src/auth';
import { normalizeServer, serverPermission, verificationUrl } from '../../src/server';
import { ExtensionSessionStore } from '../../src/session-store';
import { area, locks } from '../support/storage';

const grant = {
  deviceCode: 'x'.repeat(43),
  userCode: 'ABCD-EFGH',
  verificationUri: 'https://kb.example/authorize-device',
  verificationUriComplete: 'https://kb.example/authorize-device?user_code=ABCD-EFGH',
  expiresIn: 600 as const,
  interval: 5 as const,
};
function setup() {
  const local = area();
  const session = area();
  const lock = locks();
  const store = new ExtensionSessionStore(local, session, lock);
  let now = 1000;
  const start = vi.fn(async () => grant);
  const pollOnce = vi.fn(async () => ({ id: 'u', username: 'w' }));
  const logout = vi.fn(async () => {
    await store.clear();
  });
  const client = { auth: { device: { start, pollOnce }, logout }, captures: { create: vi.fn() } };
  const contains = vi.fn(async () => true);
  const schedule = vi.fn(async () => {});
  const clear = vi.fn(async () => {});
  const open = vi.fn(async () => {});
  const dependencies = {
    local,
    store,
    lock,
    makeClient: () => client,
    contains,
    schedule,
    clear,
    open,
    now: () => now,
  };
  return {
    auth: new ExtensionAuth(dependencies),
    dependencies,
    local,
    store,
    start,
    pollOnce,
    logout,
    contains,
    schedule,
    open,
    clock: (time: number) => {
      now = time;
    },
  };
}
it('requests precise normalized origins and rejects unsafe servers/verification URLs', () => {
  expect(serverPermission('HTTPS://KB.EXAMPLE/')).toEqual({ origins: ['https://kb.example/*'] });
  expect(normalizeServer('http://localhost:3000')).toBe('http://localhost:3000');
  for (const server of [
    'http://example.com',
    'https://u:p@example.com',
    'https://example.com/path',
    'https://example.com?token=x',
  ])
    expect(() => normalizeServer(server)).toThrow('INVALID_SERVER');
  expect(() => verificationUrl('https://evil.example/authorize-device', 'https://kb.example')).toThrow();
  expect(() =>
    verificationUrl('https://kb.example/authorize-device?accessToken=secret', 'https://kb.example'),
  ).toThrow();
});
it('does not start authorization or persist credentials when permission was denied', async () => {
  const x = setup();
  x.contains.mockResolvedValue(false);
  await expect(x.auth.start('https://kb.example')).rejects.toThrow('SERVER_PERMISSION_REQUIRED');
  expect(x.start).not.toHaveBeenCalled();
  expect(await x.store.read()).toBeNull();
});
it('persists poll deadline and resumes with a new controller without early polling', async () => {
  const x = setup();
  await x.auth.start('https://kb.example');
  expect(x.open).toHaveBeenCalledWith(grant.verificationUriComplete);
  const restarted = new ExtensionAuth(x.dependencies);
  await restarted.resume();
  expect(x.pollOnce).not.toHaveBeenCalled();
  x.clock(31000);
  x.pollOnce.mockRejectedValueOnce(new SdkError('http', 'secret', { code: 'authorization_pending' }));
  await restarted.resume();
  expect(x.pollOnce).toHaveBeenCalledTimes(1);
  expect(x.schedule).toHaveBeenLastCalledWith(61000);
  x.clock(61000);
  await new ExtensionAuth(x.dependencies).resume();
  expect((await x.auth.status()).login).toBeNull();
});
it('slow-down and expiry are durable and bound failures never return raw secrets', async () => {
  const x = setup();
  await x.auth.start('https://kb.example');
  x.clock(31000);
  x.pollOnce.mockRejectedValue(new SdkError('http', 'credential-secret', { code: 'slow_down' }));
  await x.auth.resume();
  expect(JSON.stringify(await x.auth.status())).not.toContain('credential-secret');
  x.clock(700000);
  await x.auth.resume();
  expect((await x.auth.status()).errorCode).toBe('LOGIN_EXPIRED');
  expect(x.pollOnce).toHaveBeenCalledTimes(1);
});
it('logout clears both stores and cancels durable login even when revocation fails', async () => {
  const x = setup();
  await x.auth.start('https://kb.example');
  x.logout.mockRejectedValue(new Error('secret'));
  await x.auth.logout();
  expect(await x.store.read()).toBeNull();
  expect((await x.auth.status()).login).toBeNull();
});
it('serializes concurrent alarm events so each grant is polled once', async () => {
  const x = setup();
  await x.auth.start('https://kb.example');
  x.clock(31000);
  await Promise.all([x.auth.resume(), new ExtensionAuth(x.dependencies).resume()]);
  expect(x.pollOnce).toHaveBeenCalledTimes(1);
});
it('logout fences a delayed poll and cannot be followed by a stale login transition', async () => {
  const x = setup();
  await x.auth.start('https://kb.example');
  x.clock(31000);
  let finish!: (value: { id: string; username: string }) => void;
  let begin!: () => void;
  const began = new Promise<void>(resolve => {
    begin = resolve;
  });
  x.pollOnce.mockImplementation(() => {
    begin();
    return new Promise(resolve => {
      finish = resolve;
    });
  });
  const polling = x.auth.resume();
  await began;
  const logout = x.auth.logout();
  finish({ id: 'u', username: 'w' });
  await Promise.all([polling, logout]);
  expect((await x.auth.status()).login).toBeNull();
  expect(await x.store.read()).toBeNull();
});
it('stops after three consecutive transport failures', async () => {
  const x = setup();
  await x.auth.start('https://kb.example');
  x.pollOnce.mockRejectedValue(new SdkError('transport', 'secret'));
  for (const time of [31000, 61000, 91000, 121000]) {
    x.clock(time);
    await x.auth.resume();
  }
  expect(x.pollOnce).toHaveBeenCalledTimes(3);
  expect((await x.auth.status()).errorCode).toBe('LOGIN_NETWORK_ERROR');
});
it('exposes missing precise host permission even with a valid active session', async () => {
  const x = setup();
  await x.auth.start('https://kb.example');
  await x.store.write({
    version: 1,
    state: 'active',
    origin: 'https://kb.example',
    protocol: 'java-opaque-v1' as const,
    tokenType: 'Bearer' as const,
    token: 'private-refresh',
    expiresAt: new Date(999999).toISOString(),
    user: { id: 'u', username: 'w' },
  });
  x.contains.mockResolvedValue(false);
  expect(await x.auth.status()).toMatchObject({ state: 'permission_missing', server: 'https://kb.example' });
  expect(await x.auth.sender()).toBeNull();
  x.contains.mockResolvedValue(true);
  expect((await x.auth.status()).state).toBe('active');
});
it('rejects an old popup binding after server/account changes and serializes intake with logout', async () => {
  const x = setup();
  await x.auth.start('https://kb.example');
  await x.store.write({
    version: 1,
    state: 'active',
    origin: 'https://kb.example',
    protocol: 'java-opaque-v1' as const,
    tokenType: 'Bearer' as const,
    token: 'fixture',
    expiresAt: new Date(999999).toISOString(),
    user: { id: 'b', username: 'w' },
  });
  const write = vi.fn(async () => {});
  await expect(
    x.auth.withCaptureBinding({ server: 'https://kb.example', identity: { id: 'a', username: 'w' } }, write),
  ).rejects.toThrow('CAPTURE_BINDING_MISMATCH');
  await expect(
    x.auth.withCaptureBinding({ server: 'https://old.example', identity: { id: 'b', username: 'w' } }, write),
  ).rejects.toThrow('CAPTURE_BINDING_MISMATCH');
  expect(write).not.toHaveBeenCalled();
  let entered!: () => void, finish!: () => void;
  const began = new Promise<void>(resolve => {
    entered = resolve;
  });
  const intake = x.auth.withCaptureBinding(
    { server: 'https://kb.example', identity: { id: 'b', username: 'w' } },
    async () => {
      entered();
      await new Promise<void>(resolve => {
        finish = resolve;
      });
      expect((await x.store.read())?.state).toBe('active');
    },
  );
  await began;
  const exit = x.auth.logout();
  finish();
  await Promise.all([intake, exit]);
  expect(await x.store.read()).toBeNull();
});
it('keeps a real shared-limit response pending and honors its Retry-After after worker restart', async () => {
  const { createJavaClient } = await import('@dontskb/sdk/java');
  const client = createJavaClient({
    baseUrl: 'https://kb.example',
    fetch: async () =>
      Response.json(
        { code: 'rate_limited', desc: '请等待', data: null },
        { status: 429, headers: { 'Retry-After': '60' } },
      ),
  });
  const error = await client.auth.device.pollOnce(grant).catch(value => value as Error);
  const x = setup();
  await x.auth.start('https://kb.example');
  x.clock(31000);
  x.pollOnce.mockRejectedValueOnce(error);
  await x.auth.resume();
  expect((await x.auth.status()).login).not.toBeNull();
  expect(x.schedule).toHaveBeenLastCalledWith(91000);
  x.clock(61000);
  await new ExtensionAuth(x.dependencies).resume();
  expect(x.pollOnce).toHaveBeenCalledTimes(1);
});
