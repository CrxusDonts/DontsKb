import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, expect, it } from 'vitest';
import { CaptureStore, newCaptureDraft } from '../../../../src/features/captures/capture-store';

const stores: CaptureStore[] = [];
const names: string[] = [];
function setup() {
  const name = `capture-test-${crypto.randomUUID()}`;
  names.push(name);
  const store = new CaptureStore(name);
  stores.push(store);
  return { store, name };
}
afterEach(async () => {
  for (const store of stores.splice(0)) store.close();
  await Promise.all(names.splice(0).map(name => Dexie.delete(name)));
});
it('clears only the submitted draft after an authoritative receipt', async () => {
  const { store } = setup();
  const submitted = await store.save({ ...newCaptureDraft(), rawText: 'first' });
  await store.save({ ...submitted, rawText: 'newer edit' });
  expect(await store.clearIfUnchanged(submitted.id, submitted.updatedAt)).toBe(false);
  expect((await store.get(submitted.id))?.rawText).toBe('newer edit');
});
it('restores the operation id, immutable pending request and upload bytes', async () => {
  const { store } = setup();
  const draft = newCaptureDraft();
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
  const future = { ...newCaptureDraft(), schemaVersion: 999, extra: 'untouched' };
  await db.table('drafts').put(future);
  await expect(store.latest()).rejects.toThrow(/999/);
  await expect(store.save({ ...newCaptureDraft(), id: future.id })).rejects.toThrow(/999/);
  await expect(store.clearIfUnchanged(future.id, future.updatedAt)).rejects.toThrow(/999/);
  expect(await db.table('drafts').get(future.id)).toEqual(future);
  db.close();
});

it('forks a stale writer and preserves the other tab frozen request', async () => {
  const { store, name } = setup();
  const other = new CaptureStore(name);
  stores.push(other);
  const base = await store.save({ ...newCaptureDraft(), rawText: '共同起点' });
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
  const other = new CaptureStore(name);
  stores.push(other);
  const base = await store.save({ ...newCaptureDraft(), rawText: '原内容' });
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
