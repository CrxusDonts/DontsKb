import 'fake-indexeddb/auto';

import { createEmptyDocument } from '@dontskb/editor';
import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';

import { DraftStore, type DocumentDraft } from './draft-store';

const databaseNames: string[] = [];

function createStore() {
  const databaseName = `dontskb-draft-test-${crypto.randomUUID()}`;
  databaseNames.push(databaseName);
  return new DraftStore(databaseName);
}

afterEach(async () => {
  await Promise.all(databaseNames.splice(0).map((databaseName) => Dexie.delete(databaseName)));
});

describe('DraftStore', () => {
  it('round-trips the latest document draft through IndexedDB', async () => {
    const store = createStore();
    const draft: DocumentDraft = {
      documentId: 'doc-1',
      baseRevision: 3,
      draftRevision: 'draft-a',
      content: createEmptyDocument('block-a'),
      updatedAt: 1_725_000_000_000,
    };

    await store.put(draft);

    expect(await store.get('doc-1')).toEqual(draft);
  });

  it('deletes only the acknowledged draft revision', async () => {
    const store = createStore();
    const firstDraft: DocumentDraft = {
      documentId: 'doc-1',
      baseRevision: 3,
      draftRevision: 'draft-a',
      content: createEmptyDocument('block-a'),
      updatedAt: 1_725_000_000_000,
    };
    const newerDraft: DocumentDraft = {
      ...firstDraft,
      draftRevision: 'draft-b',
      content: createEmptyDocument('block-b'),
      updatedAt: 1_725_000_000_001,
    };
    await store.put(firstDraft);
    await store.put(newerDraft);

    expect(await store.delete('doc-1', firstDraft.draftRevision)).toBe(false);
    expect(await store.get('doc-1')).toEqual(newerDraft);
    expect(await store.delete('doc-1', newerDraft.draftRevision)).toBe(true);
    expect(await store.get('doc-1')).toBeUndefined();
  });

  it('rebases only the exact pending draft revision without changing its content', async () => {
    const store = createStore();
    const draft: DocumentDraft = {
      documentId: 'doc-1',
      baseRevision: 3,
      draftRevision: 'draft-b',
      content: createEmptyDocument('block-b'),
      updatedAt: 1_725_000_000_001,
    };
    await store.put(draft);

    expect(await store.rebase('doc-1', 'draft-a', 4)).toBe(false);
    expect(await store.get('doc-1')).toEqual(draft);
    expect(await store.rebase('doc-1', 'draft-b', 4)).toBe(true);
    expect(await store.get('doc-1')).toEqual({ ...draft, baseRevision: 4 });
  });
});
