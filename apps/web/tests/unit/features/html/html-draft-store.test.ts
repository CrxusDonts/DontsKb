import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, expect, it } from 'vitest';
import { HtmlDraftStore, type HtmlDraft } from '../../../../src/features/html/html-draft-store';
import { decodeHtmlInput } from '../../../../src/features/html/html-input';

const names: string[] = [];
afterEach(async () => {
  await Promise.all(names.splice(0).map(name => Dexie.delete(name)));
});
function store() {
  const name = `html-test-${crypto.randomUUID()}`;
  names.push(name);
  return new HtmlDraftStore(name);
}
function draft(key = 'workspace:page:insert'): HtmlDraft {
  return {
    key,
    version: 1,
    revision: crypto.randomUUID(),
    sourceRevision: 'source-a',
    source: '<h1>你好</h1>',
    bytes: new TextEncoder().encode('<h1>你好</h1>'),
    filename: 'report.html',
    title: '报告',
    caption: '',
    height: 420,
    externalResources: true,
    updatedAt: 1,
  };
}
it('recovers source bytes and confirmed uploads without mixing another workspace', async () => {
  const repository = store();
  const data = draft();
  await repository.put(data);
  expect(await repository.get(data.key)).toEqual(data);
  expect(await repository.get('other-workspace:page:insert')).toBeUndefined();
});
it('clears only the acknowledged draft revision, preserving a later edit', async () => {
  const repository = store();
  const first = draft();
  const next = { ...first, revision: 'next', title: '新的标题' };
  await repository.put(first);
  await repository.put(next);
  expect(await repository.delete(first.key, first.revision)).toBe(false);
  expect((await repository.get(first.key))?.title).toBe('新的标题');
  expect(await repository.delete(first.key, next.revision)).toBe(true);
});
it('retains unknown future drafts instead of interpreting or overwriting them', async () => {
  const repository = store();
  const data = draft();
  const raw = new Dexie(names.at(-1)!);
  raw.version(1).stores({ drafts: 'key' });
  await raw.table('drafts').put({ ...data, version: 999 });
  raw.close();
  await expect(repository.get(data.key)).rejects.toThrow(/版本/);
  await expect(repository.put(data)).rejects.toThrow(/版本/);
});
it('accepts HTML fragments and keeps UTF-8 byte order marks in original bytes', () => {
  const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('<p>你好</p>')]);
  expect(decodeHtmlInput(bytes, '报告.htm')).toEqual({ source: '<p>你好</p>', filename: '报告.htm', title: '报告' });
  expect(bytes.slice(0, 3)).toEqual(new Uint8Array([0xef, 0xbb, 0xbf]));
});
it('rejects oversized, empty, wrong-extension and invalid-UTF8 sources with recoverable reasons', () => {
  expect(() => decodeHtmlInput(new Uint8Array(5 * 1024 * 1024 + 1), 'large.html')).toThrow(/5/);
  expect(() => decodeHtmlInput(new Uint8Array([0xff]), 'broken.html')).toThrow(/UTF-8/);
  expect(() => decodeHtmlInput(new Uint8Array(), 'empty.html')).toThrow(/空/);
  expect(() => decodeHtmlInput(new TextEncoder().encode('a'), 'wrong.txt')).toThrow(/html/);
});

it('rejects a stale cross-window write instead of replacing the newer draft', async () => {
  const repository = store();
  const original = draft('same-target');
  await repository.put(original, null);
  await repository.put({ ...original, revision: 'newer', source: 'new content' }, original.revision);
  await expect(
    repository.put({ ...original, revision: 'stale', source: 'old content' }, original.revision),
  ).rejects.toThrow('另一');
  expect((await repository.get(original.key))?.revision).toBe('newer');
});
