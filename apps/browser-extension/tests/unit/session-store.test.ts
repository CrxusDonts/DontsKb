import { expect, it } from 'vitest';
import { ExtensionSessionStore } from '../../src/session-store';
import { area, locks } from '../support/storage';
const record = {
  version: 1,
  origin: 'https://kb.example',
  state: 'active',
  identity: { userId: 'u', workspaceId: 'w' },
  refreshToken: 'refresh-secret',
  refreshExpiresAt: '2099-01-01T00:00:00Z',
} as const;
it('restricts local storage before reading, keeps access only in session and clears both on logout', async () => {
  const local = area();
  const session = area();
  const store = new ExtensionSessionStore(local, session, locks());
  await store.write(record);
  await store.writeAccess({ token: 'access-secret', until: Date.now() + 10000, refreshToken: record.refreshToken });
  expect(local.setAccessLevel).toHaveBeenCalledWith({ accessLevel: 'TRUSTED_CONTEXTS' });
  expect(JSON.stringify(local.data)).not.toContain('access-secret');
  expect((await store.read())?.state).toBe('active');
  expect((await store.readAccess())?.token).toBe('access-secret');
  await store.clear();
  expect(await store.read()).toBeNull();
  expect(await store.readAccess()).toBeNull();
});
it('falls back to memory only when storage.session does not exist', async () => {
  const local = area();
  const store = new ExtensionSessionStore(local, undefined, locks());
  await store.writeAccess({ token: 'secret', until: 9, refreshToken: 'r' });
  expect(await store.readAccess()).toMatchObject({ token: 'secret' });
  expect(await new ExtensionSessionStore(local, undefined, locks()).readAccess()).toBeNull();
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
