import { expect, it } from 'vitest';
import { ExtensionSessionStore } from '../../src/session-store';
import { area, locks } from '../support/storage';

const record = {
  version: 1,
  protocol: 'java-opaque-v1',
  origin: 'https://kb.example',
  state: 'active',
  user: { id: 'u', username: 'alice' },
  token: 'opaque-device-secret',
  tokenType: 'Bearer',
  expiresAt: '2099-01-01T00:00:00Z',
} as const;
it('restricts opaque session to trusted extension contexts and a Java namespace', async () => {
  const local = area();
  const session = area();
  const store = new ExtensionSessionStore(local, session, locks());
  await store.write(record);
  expect(local.setAccessLevel).toHaveBeenCalledWith({ accessLevel: 'TRUSTED_CONTEXTS' });
  expect(local.data.session).toBeUndefined();
  expect(local.data['dontskb.java.v1.session']).toEqual(record);
  expect(await new ExtensionSessionStore(local, undefined, locks()).read()).toEqual(record);
  await store.clear();
  expect(await store.read()).toBeNull();
});
it('uses shared exclusive locks across store instances', async () => {
  const local = area();
  const lock = locks();
  const events: number[] = [];
  const a = new ExtensionSessionStore(local, undefined, lock);
  const b = new ExtensionSessionStore(local, undefined, lock);
  await Promise.all([
    a.withExclusiveLock(async () => {
      events.push(1);
      await Promise.resolve();
      events.push(2);
    }),
    b.withExclusiveLock(async () => {
      events.push(3);
    }),
  ]);
  expect(events).toEqual([1, 2, 3]);
});
