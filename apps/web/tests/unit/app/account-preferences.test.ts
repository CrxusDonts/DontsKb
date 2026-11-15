import { expect, it } from 'vitest';
import { AccountPreferencesStore, type PreferenceResponse } from '../../../src/app/account-preferences';

const saved: PreferenceResponse = {
  userId: 'a',
  theme: 'dark',
  readingFont: 'serif',
  readingWidth: 'wide',
  updatedAt: '2026-10-06T00:00:00Z',
};
function setup(response = saved) {
  const values = new Map<string, string>();
  const writes: object[] = [];
  let remote = { ...response };
  const api = {
    read: async () => ({ ...remote }),
    update: async (patch: object) => {
      writes.push(patch);
      remote = { ...remote, ...patch, updatedAt: '2026-10-06T01:00:00Z' };
      return { ...remote };
    },
  };
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
  const store = new AccountPreferencesStore(
    api,
    storage,
    { theme: 'light', readingFont: 'sans', readingWidth: 'standard' },
    () => {},
  );
  return { store, api, values, writes, storage };
}
it('restores database preferences without uploading stale browser defaults', async () => {
  const { store, writes } = setup();
  await store.start();
  expect(store.getSnapshot()).toMatchObject({
    preferences: { theme: 'dark', readingFont: 'serif', readingWidth: 'wide' },
    status: 'saved',
  });
  expect(writes).toHaveLength(0);
});
it('keeps server preferences without migrating browser defaults or recording a legacy owner', async () => {
  const { store, api, writes, values } = setup({ ...saved, updatedAt: null });
  api.update = async patch => {
    writes.push(patch);
    return saved;
  };
  await store.start();
  expect(writes).toEqual([]);
  expect(values.has('dontskb:preferences:legacy-owner')).toBe(false);
  expect(store.getSnapshot().preferences.theme).toBe('dark');
});
it('serializes rapid changes and never restores an older save response over a newer choice', async () => {
  const { store, api, writes } = setup();
  await store.start();
  let finish!: (value: PreferenceResponse) => void;
  api.update = async patch => {
    writes.push(patch);
    if (writes.length === 1)
      return new Promise(resolve => {
        finish = resolve;
      });
    return { ...saved, ...patch };
  };
  const first = store.update({ theme: 'light' });
  const second = store.update({ theme: 'system', readingFont: 'sans' });
  finish({ ...saved, theme: 'light' });
  await Promise.all([first, second]);
  expect(writes).toEqual([{ theme: 'light' }, { theme: 'system', readingFont: 'sans' }]);
  expect(store.getSnapshot()).toMatchObject({ preferences: { theme: 'system', readingFont: 'sans' }, status: 'saved' });
});
it('retains failed changes for the same account across reload and marks them saved only after retry', async () => {
  const { store, api, storage } = setup();
  await store.start();
  api.update = async () => {
    throw new Error('offline');
  };
  await store.update({ theme: 'light' });
  expect(store.getSnapshot()).toMatchObject({ status: 'error', preferences: { theme: 'light' } });
  const fresh = new AccountPreferencesStore(
    { read: async () => saved, update: async patch => ({ ...saved, ...patch }) },
    storage,
    { theme: 'dark', readingFont: 'sans', readingWidth: 'standard' },
    () => {},
  );
  await fresh.start();
  expect(fresh.getSnapshot()).toMatchObject({ status: 'saved', preferences: { theme: 'light' } });
});
it('does not upload another account pending changes or legacy cache', async () => {
  const { store, api, storage } = setup();
  await store.start();
  api.update = async () => {
    throw new Error('offline');
  };
  await store.update({ theme: 'light' });
  store.stop();
  const writes: object[] = [];
  const other = new AccountPreferencesStore(
    {
      read: async () => ({
        ...saved,
        userId: 'b',
        updatedAt: null,
        theme: 'system',
        readingFont: 'sans',
        readingWidth: 'standard',
      }),
      update: async patch => {
        writes.push(patch);
        return { ...saved, userId: 'b', ...patch };
      },
    },
    storage,
    { theme: 'light', readingFont: 'sans', readingWidth: 'standard' },
    () => {},
  );
  await other.start();
  expect(writes).toEqual([]);
  expect(other.getSnapshot().preferences.theme).toBe('system');
});
it('ignores an in-flight response after the authenticated session ends', async () => {
  const { store, api } = setup();
  await store.start();
  let finish!: (value: PreferenceResponse) => void;
  api.update = async () =>
    new Promise(resolve => {
      finish = resolve;
    });
  const pending = store.update({ theme: 'light' });
  store.stop();
  finish({ ...saved, theme: 'light' });
  await pending;
  expect(store.getSnapshot().ready).toBe(false);
});
it('keeps every unconfirmed field recoverable when the page closes during consecutive saves', async () => {
  const { store, api, storage } = setup();
  await store.start();
  let finish!: (value: PreferenceResponse) => void;
  api.update = async () =>
    new Promise(resolve => {
      finish = resolve;
    });
  const first = store.update({ theme: 'light' });
  void store.update({ readingFont: 'sans' });
  store.stop();
  finish(saved);
  await first;
  const recovered = new AccountPreferencesStore(
    { read: async () => saved, update: async patch => ({ ...saved, ...patch }) },
    storage,
    { theme: 'dark', readingFont: 'serif', readingWidth: 'wide' },
    () => {},
  );
  await recovered.start();
  expect(recovered.getSnapshot()).toMatchObject({
    status: 'saved',
    preferences: { theme: 'light', readingFont: 'sans', readingWidth: 'wide' },
  });
});
it('ignores a refresh started before a newer local choice', async () => {
  const { store, api } = setup();
  await store.start();
  let finish!: (value: PreferenceResponse) => void;
  api.read = async () =>
    new Promise(resolve => {
      finish = resolve;
    });
  const refresh = store.refresh();
  await store.update({ theme: 'light' });
  finish(saved);
  await refresh;
  expect(store.getSnapshot().preferences.theme).toBe('light');
});
it('ignores older refresh responses after another device changes its preferences', async () => {
  const { store, api } = setup();
  await store.start();
  const pending: Array<(value: PreferenceResponse) => void> = [];
  api.read = async () =>
    new Promise(resolve => {
      pending.push(resolve);
    });
  const first = store.refresh();
  const second = store.refresh();
  pending[1]!({ ...saved, theme: 'light' });
  await second;
  pending[0]!(saved);
  await first;
  expect(store.getSnapshot().preferences.theme).toBe('light');
});

it('leaves an obsolete initialization intent untouched instead of replaying it as a current edit', async () => {
  const { store, values, writes } = setup();
  const key = 'dontskb:preferences:pending:a';
  const raw = JSON.stringify({ patch: { theme: 'light' }, initializeOnly: true });
  values.set(key, raw);
  await store.start();
  expect(writes).toEqual([]);
  expect(store.getSnapshot().preferences.theme).toBe('dark');
  expect(values.get(key)).toBe(raw);
});
