import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, expect, it } from 'vitest';
import { CaptureStore, newCaptureDraft } from '../../../../src/features/captures/composing/capture-store';

import { seedLegacyFrozenDraft } from './legacy-capture-draft';

const owner = { userId: 'fixture-user', workspaceId: 'fixture-workspace' };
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
  const db = new Dexie(name);
  db.version(1).stores({ drafts: 'id, updatedAt' });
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

it('upgrades old local drafts with snapshot provenance and removes the receipt table', async () => {
  const { store, name } = setup();
  const legacy = new Dexie(name);
  legacy.version(1).stores({ drafts: 'id, updatedAt' });
  legacy.version(2).stores({ drafts: 'id, updatedAt', receipts: 'id' });
  const draft = newCaptureDraft(owner);
  await legacy.table('drafts').put(draft);
  await legacy.table('receipts').put({ id: 'retired', fingerprint: 'old-digest' });
  legacy.close();
  const restored = (await store.get(draft.id))!;
  expect(restored.savedFingerprint).toMatch(/^[a-f0-9]{64}$/u);
  await store.clearIfUnchanged(restored.id, restored.updatedAt);
  const fork = await store.save({ ...restored, rawText: '旧快照的新内容' });
  expect(fork.id).not.toBe(draft.id);
  const upgraded = new Dexie(name);
  await upgraded.open();
  expect(upgraded.tables.map(table => table.name)).toEqual(['drafts']);
  upgraded.close();
});

it.each(['initial', 'asset-recovery', 'unresolved-empty'] as const)(
  'does not resurrect an acknowledged historical %s frozen draft after an unchanged second-store checkpoint',
  async algorithm => {
    const { store, name } = setup();
    const legacy = await seedLegacyFrozenDraft(name, algorithm);
    const other = new CaptureStore(name, owner);
    stores.push(other);
    const first = (await store.get(legacy.id))!;
    const stale = (await other.latest())!;
    const raw = new Dexie(name);
    await raw.open();
    expect(await raw.table('drafts').get(legacy.id)).toEqual(legacy);
    expect(raw.table('drafts').schema.indexes.map(index => index.name)).toContain(
      '[owner.userId+owner.workspaceId+updatedAt]',
    );
    raw.close();
    expect(await store.clearIfUnchanged(first.id, first.updatedAt)).toBe(true);
    const checkpoint = await other.save(stale);
    expect(checkpoint.id).toBe(legacy.id);
    expect(checkpoint.clientOperationId).toBe(legacy.clientOperationId);
    expect(await other.latest()).toBeUndefined();
    expect(await store.get(legacy.id)).toBeUndefined();
    const edited = await other.save({ ...stale, rawText: '真实新编辑' });
    expect(edited.id).not.toBe(legacy.id);
    expect(edited.clientOperationId).not.toBe(legacy.clientOperationId);
    expect(edited.submission?.rawText).toBe('真实新编辑');
    const unresolved = await other.save({ ...stale, unresolvedAssetIds: ['legacy-image'] });
    expect(unresolved.id).not.toBe(legacy.id);
    expect(unresolved.id).not.toBe(edited.id);
    expect(unresolved.clientOperationId).not.toBe(legacy.clientOperationId);
    expect((await store.get(unresolved.id))?.unresolvedAssetIds).toEqual(['legacy-image']);
    await store.clearIfUnchanged(unresolved.id, unresolved.updatedAt);
    const resolved = await other.save({ ...unresolved, unresolvedAssetIds: [] });
    expect(resolved.id).not.toBe(unresolved.id);
    expect(resolved.clientOperationId).not.toBe(unresolved.clientOperationId);
  },
);

it('isolates content, frozen submissions and upload bytes by user and workspace', async () => {
  const { name } = setup();
  const owner = { userId: 'a', workspaceId: 'one' };
  const a = new CaptureStore(name, owner);
  const b = new CaptureStore(name, { userId: 'b', workspaceId: 'one' });
  const otherWorkspace = new CaptureStore(name, { userId: 'a', workspaceId: 'two' });
  stores.push(a, b, otherWorkspace);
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
  expect(await otherWorkspace.latest()).toBeUndefined();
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
  const owned = new CaptureStore(name, { userId: 'a', workspaceId: 'one' });
  stores.push(owned);
  expect(await owned.latest()).toBeUndefined();
  expect(await owned.get(legacy.id)).toBeUndefined();
  expect(await owned.clearIfUnchanged(legacy.id, legacy.updatedAt)).toBe(false);
  expect(await db.table('drafts').get(legacy.id)).toEqual(legacy);
  db.close();
});

it('scopes new backend drafts by the public account ID without adopting a legacy workspace draft', async () => {
  const name = `java-capture-${crypto.randomUUID()}`;
  const java = new CaptureStore(name, { userId: 'alice' });
  const other = new CaptureStore(name, { userId: 'bob' });
  const legacy = new CaptureStore(name, { userId: 'alice', workspaceId: 'legacy-workspace' });
  try {
    const first = newCaptureDraft(java.owner);
    first.rawText = 'Java raw material';
    const old = newCaptureDraft(legacy.owner);
    old.rawText = 'Legacy raw material';
    await java.save(first);
    await legacy.save(old);
    expect((await java.latest())!.rawText).toBe('Java raw material');
    expect((await legacy.latest())!.rawText).toBe('Legacy raw material');
    expect(await other.latest()).toBeUndefined();
    expect((await java.get(first.id))!.owner).toEqual({ userId: 'alice' });
  } finally {
    java.close();
    other.close();
    legacy.close();
    await Dexie.delete(name);
  }
});
