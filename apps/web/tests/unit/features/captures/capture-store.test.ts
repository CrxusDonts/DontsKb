import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, expect, it, vi } from 'vitest';
import { CaptureStore, newCaptureDraft } from '../../../../src/features/captures/composing/capture-store';


const owner = { userId: 'fixture-user' };
const stores: CaptureStore[] = [];
const names: string[] = [];
function setup() {
  const name = `capture-test-${crypto.randomUUID()}`;
  names.push(name);
  const store = new CaptureStore(name, owner);
  stores.push(store);
  return { store, name };
}
afterEach(async () => {
  for (const store of stores.splice(0)) store.close();
  await Promise.all(names.splice(0).map(name => Dexie.delete(name)));
});
it('clears only the submitted draft after an authoritative receipt', async () => {
  const { store } = setup();
  const submitted = await store.save({ ...newCaptureDraft(owner), rawText: 'first' });
  await store.save({ ...submitted, rawText: 'newer edit' });
  expect(await store.clearIfUnchanged(submitted.id, submitted.updatedAt)).toBe(false);
  expect((await store.get(submitted.id))?.rawText).toBe('newer edit');
});
it('restores the operation id, immutable pending request and upload bytes', async () => {
  const { store } = setup();
  const draft = newCaptureDraft(owner);
  const submission = { clientOperationId: draft.clientOperationId, rawText: 'hello', source: 'web' as const };
  await store.save({
    ...draft,
    rawText: 'hello',
    submission,
    uploads: [{ id: 'upload', file: new File(['abc'], 'a.png', { type: 'image/png' }), status: 'failed' }],
  });
  const restored = await store.latest();
  expect(restored?.submission).toEqual(submission);
  expect(restored?.clientOperationId).toBe(draft.clientOperationId);
  expect(restored?.uploads[0]?.file).toBeDefined();
});
it('preserves future-version drafts on read, overwrite and cleanup', async () => {
  const { store, name } = setup();
  await store.latest();
  const db = new Dexie(name);
  db.version(1).stores({ drafts: 'id, updatedAt, [owner.userId+updatedAt]' });
  const future = { ...newCaptureDraft(owner), schemaVersion: 999, extra: 'untouched' };
  await db.table('drafts').put(future);
  await expect(store.latest()).rejects.toThrow(/999/);
  await expect(store.get(future.id)).rejects.toThrow(/999/);
  await expect(store.save({ ...newCaptureDraft(owner), id: future.id })).rejects.toThrow(/999/);
  await expect(store.clearIfUnchanged(future.id, future.updatedAt)).rejects.toThrow(/999/);
  expect(await db.table('drafts').get(future.id)).toEqual(future);
  db.close();
});

it('forks a stale writer and preserves the other tab frozen request', async () => {
  const { store, name } = setup();
  const other = new CaptureStore(name, owner);
  stores.push(other);
  const base = await store.save({ ...newCaptureDraft(owner), rawText: '共同起点' });
  const stale = (await other.get(base.id))!;
  const frozen = await store.save({
    ...base,
    rawText: '标签 A',
    submission: { clientOperationId: base.clientOperationId, rawText: '标签 A', source: 'web' },
  });
  const fork = await other.save({ ...stale, rawText: '标签 B' });
  expect(fork.id).not.toBe(base.id);
  expect(fork.clientOperationId).not.toBe(base.clientOperationId);
  expect((await store.get(base.id))?.submission).toEqual(frozen.submission);
  expect((await store.get(fork.id))?.rawText).toBe('标签 B');
  const altered = await other.save({
    ...frozen,
    submission: { ...frozen.submission!, rawText: '替换请求' },
    rawText: '替换请求',
  });
  expect(altered.id).not.toBe(base.id);
  expect(altered.submission?.clientOperationId).toBe(altered.clientOperationId);
  expect((await store.get(base.id))?.submission).toEqual(frozen.submission);
});

it('does not revive acknowledged input or reuse its operation id for stale edits', async () => {
  const { store, name } = setup();
  const other = new CaptureStore(name, owner);
  stores.push(other);
  const base = await store.save({ ...newCaptureDraft(owner), rawText: '原内容' });
  const stale = (await other.get(base.id))!;
  const submitted = await store.save({
    ...base,
    submission: { clientOperationId: base.clientOperationId, rawText: '原内容', source: 'web' },
  });
  expect(await store.clearIfUnchanged(submitted.id, submitted.updatedAt)).toBe(true);
  await other.save(submitted);
  expect(await store.get(base.id)).toBeUndefined();
  const fork = await other.save({ ...stale, rawText: '新内容' });
  expect(fork.id).not.toBe(base.id);
  expect(fork.clientOperationId).not.toBe(base.clientOperationId);
  expect((await other.get(fork.id))?.rawText).toBe('新内容');
});

it('keeps no per-receipt storage while stale snapshots still receive fresh identities', async () => {
  const { store, name } = setup();
  const stale = await store.save({ ...newCaptureDraft(owner), rawText: '旧标签' });
  await store.clearIfUnchanged(stale.id, stale.updatedAt);
  for (let index = 0; index < 30; index++) {
    const saved = await store.save({ ...newCaptureDraft(owner), rawText: `内容 ${index}` });
    await store.clearIfUnchanged(saved.id, saved.updatedAt);
  }
  const db = new Dexie(name);
  await db.open();
  expect(db.tables.map(table => table.name)).toEqual(['drafts']);
  expect(await db.table('drafts').count()).toBe(0);
  db.close();
  const fork = await store.save({ ...stale, rawText: '旧标签中的新输入' });
  expect(fork.id).not.toBe(stale.id);
  expect(fork.clientOperationId).not.toBe(stale.clientOperationId);
});

it('retires only the matching rejected version and preserves a concurrent divergent row', async () => {
  const { store } = setup();
  const base = await store.save({ ...newCaptureDraft(owner), rawText: '原输入' });
  const frozen = await store.save({
    ...base,
    submission: { clientOperationId: base.clientOperationId, rawText: base.rawText, source: 'web' },
  });
  const editable = (await store.releaseRejected(frozen))!;
  expect(editable.id).toBe(base.id);
  expect(editable.clientOperationId).not.toBe(base.clientOperationId);
  expect(editable.submission).toBeUndefined();
  expect((await store.get(base.id))?.submission).toBeUndefined();
  const current = await store.save({ ...editable, rawText: '另一个标签的新输入' });
  const fork = (await store.releaseRejected(frozen))!;
  expect(fork.id).not.toBe(current.id);
  expect(fork.rawText).toBe('原输入');
  expect((await store.get(current.id))?.rawText).toBe('另一个标签的新输入');
});

it('rolls back deletion and rejection retirement when the request identity changes inside the transaction', async () => {
  const { store } = setup();
  const saved = await store.save({ ...newCaptureDraft(owner), rawText: '保留事务内容' });
  let checks = 0;
  expect(await store.clearIfUnchanged(saved.id, saved.updatedAt, () => ++checks === 1)).toBe(false);
  expect(await store.get(saved.id)).toEqual(saved);
  checks = 0;
  expect(await store.releaseRejected(saved, () => ++checks === 1)).toBeUndefined();
  expect(await store.get(saved.id)).toEqual(saved);
});

it('isolates content, frozen submissions and upload bytes by user', async () => {
  const { name } = setup();
  const owner = { userId: 'a' };
  const a = new CaptureStore(name, owner);
  const b = new CaptureStore(name, { userId: 'b' });
  stores.push(a, b);
  const draft = {
    ...newCaptureDraft(owner),
    owner,
    rawText: 'private A',
    uploads: [{ id: 'file-a', file: new File(['private'], 'a.png'), status: 'failed' as const }],
  };
  const saved = await a.save({
    ...draft,
    submission: { clientOperationId: draft.clientOperationId, rawText: draft.rawText, source: 'web' },
  });
  expect(await b.latest()).toBeUndefined();
  expect(await b.get(saved.id)).toBeUndefined();
  await expect(b.save(saved)).rejects.toThrow(/归属/);
  await expect(b.releaseRejected(saved)).rejects.toThrow(/归属/);
  expect(await b.clearIfUnchanged(saved.id, saved.updatedAt)).toBe(false);
  expect((await a.latest())?.rawText).toBe('private A');
});
it('leaves unowned historical rows untouched and never automatically restores them', async () => {
  const { name } = setup();
  const db = new Dexie(name);
  db.version(3).stores({ drafts: 'id, updatedAt' });
  const { owner: _owner, ...unowned } = newCaptureDraft(owner);
  const legacy = { ...unowned, rawText: 'unowned legacy' };
  await db.table('drafts').put(legacy);
  const owned = new CaptureStore(name, { userId: 'a' });
  stores.push(owned);
  expect(await owned.latest()).toBeUndefined();
  expect(await owned.get(legacy.id)).toBeUndefined();
  expect(await owned.clearIfUnchanged(legacy.id, legacy.updatedAt)).toBe(false);
  expect(await db.table('drafts').get(legacy.id)).toEqual(legacy);
  db.close();
});

it('does not adopt a frozen draft with an obsolete fingerprint', async () => {
  const { store, name } = setup();
  const saved = await store.save({ ...newCaptureDraft(owner), rawText: 'keep' });
  const db = new Dexie(name);
  db.version(1).stores({ drafts: 'id, updatedAt, [owner.userId+updatedAt]' });
  const old = { ...saved, savedFingerprint: 'old-algorithm' };
  await db.table('drafts').put(old);
  expect(await store.get(saved.id)).toBeUndefined();
  await expect(store.save({ ...saved, rawText: 'replacement' })).rejects.toThrow(/旧草稿/);
  expect(await store.clearIfUnchanged(saved.id, old.updatedAt)).toBe(false);
  expect(await db.table('drafts').get(saved.id)).toEqual(old);
  db.close();
});

it('does not open or migrate a database older than v3', async () => {
  const name = `capture-old-${crypto.randomUUID()}`;
  names.push(name);
  const old = new Dexie(name);
  old.version(1).stores({ drafts: 'id, updatedAt', receipts: 'id' });
  await old.table('receipts').put({ id: 'keep' });
  old.close();
  const store = new CaptureStore(name, owner);
  stores.push(store);
  await expect(store.latest()).rejects.toThrow(/旧草稿/);
  const check = new Dexie(name);
  check.version(1).stores({ drafts: 'id, updatedAt', receipts: 'id' });
  expect(await check.table('receipts').get('keep')).toEqual({ id: 'keep' });
  check.close();
});

it('leaves legacy workspace and missing-file drafts untouched', async () => {
  const { store, name } = setup();
  await store.latest();
  const db = new Dexie(name);
  await db.open();
  const workspace = { ...newCaptureDraft(owner), owner: { ...owner, workspaceId: 'old' }, rawText: 'old workspace' };
  const missing = { ...newCaptureDraft(owner), rawText: 'missing file', uploads: [{ id: 'lost', status: 'failed' }] };
  await db.table('drafts').bulkPut([workspace, missing]);
  expect(await store.get(workspace.id)).toBeUndefined();
  expect(await store.get(missing.id)).toBeUndefined();
  expect(await store.clearIfUnchanged(workspace.id, workspace.updatedAt)).toBe(false);
  expect(await store.clearIfUnchanged(missing.id, missing.updatedAt)).toBe(false);
  expect(await db.table('drafts').get(workspace.id)).toEqual(workspace);
  expect(await db.table('drafts').get(missing.id)).toEqual(missing);
  db.close();
});

it('restores current drafts when database enumeration is unavailable', async () => {
  const { store, name } = setup();
  const saved = await store.save({ ...newCaptureDraft(owner), rawText: 'current' });
  store.close();
  const original = indexedDB.databases;
  Object.defineProperty(indexedDB, 'databases', { configurable: true, value: undefined });
  const reopened = new CaptureStore(name, owner);
  stores.push(reopened);
  try {
    expect((await reopened.latest())?.rawText).toBe(saved.rawText);
  } finally {
    Object.defineProperty(indexedDB, 'databases', { configurable: true, value: original });
  }
});


it('does not upgrade an old database created between inspection and opening', async () => {
  const name = `capture-race-${crypto.randomUUID()}`;
  names.push(name);
  const open = indexedDB.open.bind(indexedDB);
  let injected = false;
  const spy = vi.spyOn(indexedDB, 'open').mockImplementation((databaseName, version) => {
    const request = version === undefined ? open(databaseName) : open(databaseName, version);
    if (databaseName === name && version === undefined && !injected) {
      injected = true;
      request.addEventListener('error', () => {
        const old = open(name, 10);
        old.onupgradeneeded = () => {
          old.result.createObjectStore('drafts', { keyPath: 'id' });
          old.result.createObjectStore('receipts', { keyPath: 'id' }).put({ id: 'keep' });
        };
        old.onsuccess = () => old.result.close();
      });
    }
    return request;
  });
  const store = new CaptureStore(name, owner);
  stores.push(store);
  try {
    await expect(store.latest()).rejects.toThrow(/旧草稿/);
    const old = new Dexie(name);
    old.version(1).stores({ drafts: 'id', receipts: 'id' });
    expect(await old.table('receipts').get('keep')).toEqual({ id: 'keep' });
    old.close();
  } finally {
    spy.mockRestore();
  }
});

it('does not retire a replaced old-format row after the server rejects a request', async () => {
  const { store, name } = setup();
  const initial = newCaptureDraft(owner);
  const submitted = await store.save({
    ...initial,
    rawText: 'pending',
    submission: { clientOperationId: initial.clientOperationId, rawText: 'pending', source: 'web' },
  });
  const db = new Dexie(name);
  await db.open();
  const old = { ...submitted, savedFingerprint: 'old-format' };
  await db.table('drafts').put(old);
  await expect(store.releaseRejected(submitted)).rejects.toThrow(/旧草稿/);
  expect(await db.table('drafts').get(old.id)).toEqual(old);
  db.close();
});
