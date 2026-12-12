import { CURRENT_CONTENT_SCHEMA_VERSION } from '@dontskb/editor';
import 'fake-indexeddb/auto';

import { createEmptyDocument, fromMarkdown } from '@dontskb/editor';
import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';

import { DraftStore, type DocumentDraft } from '../../../../src/features/documents/editing/draft-store';

const databaseNames: string[] = [];

function createStore() {
  const databaseName = `dontskb-draft-test-${crypto.randomUUID()}`;
  databaseNames.push(databaseName);
  return new DraftStore(databaseName);
}

async function seedStoredDraft(databaseName: string, draft: Record<string, unknown>): Promise<void> {
  const database = new Dexie(databaseName);
  database.version(1).stores({ drafts: 'documentId' });
  await database.table('drafts').put(draft);
  database.close();
}

async function readStoredDraft(databaseName: string, documentId: string): Promise<unknown> {
  const database = new Dexie(databaseName);
  database.version(1).stores({ drafts: 'documentId' });
  const draft = await database.table('drafts').get(documentId);
  database.close();
  return draft;
}

afterEach(async () => {
  await Promise.all(databaseNames.splice(0).map(databaseName => Dexie.delete(databaseName)));
});

describe('DraftStore', () => {
  it('round-trips the latest document draft through IndexedDB', async () => {
    const store = createStore();
    const draft: DocumentDraft = {
      sessionId: 'tab-a',
      documentId: 'doc-1',
      baseRevision: 3,
      draftRevision: 'draft-a',
      content: createEmptyDocument('block-a'),
      contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
      updatedAt: 1_725_000_000_000,
    };

    await store.put(draft);

    expect(await store.get('doc-1')).toEqual({ ...draft, contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION });
  });

  it('round-trips a version 4 colored table and preserves its identities when reopening', async () => {
    const store = createStore();
    const imported = fromMarkdown('| A | B |\n| --- | --- |\n| MinIO | S3 |');
    imported.content.content![0]!.content![1]!.content![0]!.content![0]!.content![0]!.marks = [
      { type: 'textColor', attrs: { color: '#245ea8' } },
    ];
    const draft: DocumentDraft = {
      ...imported,
      sessionId: 'tab-a',
      documentId: 'table',
      baseRevision: 1,
      draftRevision: 'table-draft',
      updatedAt: 1,
    };
    await store.put(draft);
    expect(await store.get('table')).toMatchObject({
      content: imported.content,
      contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
    });
    await store.put({ ...draft, draftRevision: 'next' });
    expect(await store.delete('table', 'table-draft')).toBe(false);
    expect((await store.get('table'))?.draftRevision).toBe('next');
  });

  it('leaves a versionless legacy draft untouched and does not recover it', async () => {
    const databaseName = `dontskb-draft-test-${crypto.randomUUID()}`;
    databaseNames.push(databaseName);
    const legacyDraft = {
      documentId: 'doc-legacy',
      baseRevision: 3,
      draftRevision: 'draft-legacy',
      content: createEmptyDocument('legacy-block'),
      updatedAt: 1_725_000_000_000,
    };
    await seedStoredDraft(databaseName, legacyDraft);

    await expect(new DraftStore(databaseName).get('doc-legacy')).resolves.toBeUndefined();
    await expect(readStoredDraft(databaseName, 'doc-legacy')).resolves.toEqual(legacyDraft);
  });

  it('preserves a future session draft and refuses to overwrite it', async () => {
    const databaseName = `dontskb-draft-test-${crypto.randomUUID()}`;
    databaseNames.push(databaseName);
    const db = new Dexie(databaseName);
    db.version(1).stores({ drafts: 'documentId' });
    db.version(2).stores({ drafts: 'documentId', sessions: '[documentId+sessionId], documentId' });
    const future = {
      documentId: 'future',
      sessionId: 'tab',
      baseRevision: 1,
      draftRevision: 'future',
      content: { type: 'future' },
      contentSchemaVersion: 999,
      updatedAt: 1,
    };
    await db.table('sessions').put(future);
    db.close();
    const store = new DraftStore(databaseName);
    await expect(store.get('future')).rejects.toThrow(/unsupported.*999/i);
    await expect(
      store.put({
        ...future,
        content: createEmptyDocument('current'),
        contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
      }),
    ).rejects.toThrow(/unsupported.*999/i);
    const check = new Dexie(databaseName);
    check.version(1).stores({ drafts: 'documentId' });
    check.version(2).stores({ drafts: 'documentId', sessions: '[documentId+sessionId], documentId' });
    expect(await check.table('sessions').get(['future', 'tab'])).toEqual(future);
    check.close();
  });

  it('deletes only the acknowledged draft revision', async () => {
    const store = createStore();
    const firstDraft: DocumentDraft = {
      sessionId: 'tab-a',
      documentId: 'doc-1',
      baseRevision: 3,
      draftRevision: 'draft-a',
      content: createEmptyDocument('block-a'),
      contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
      updatedAt: 1_725_000_000_000,
    };
    const newerDraft: DocumentDraft = {
      ...firstDraft,
      draftRevision: 'draft-b',
      content: createEmptyDocument('block-b'),
      contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
      updatedAt: 1_725_000_000_001,
    };
    await store.put(firstDraft);
    await store.put(newerDraft);

    expect(await store.delete('doc-1', firstDraft.draftRevision)).toBe(false);
    expect(await store.get('doc-1')).toEqual({ ...newerDraft, contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION });
    expect(await store.delete('doc-1', newerDraft.draftRevision)).toBe(true);
    expect(await store.get('doc-1')).toBeUndefined();
  });

  it('rebases only the exact pending draft revision without changing its content', async () => {
    const store = createStore();
    const draft: DocumentDraft = {
      sessionId: 'tab-a',
      documentId: 'doc-1',
      baseRevision: 3,
      draftRevision: 'draft-b',
      content: createEmptyDocument('block-b'),
      contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
      updatedAt: 1_725_000_000_001,
    };
    await store.put(draft);

    expect(await store.rebase('doc-1', 'draft-a', 4)).toBe(false);
    expect(await store.get('doc-1')).toEqual({ ...draft, contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION });
    expect(await store.rebase('doc-1', 'draft-b', 4)).toBe(true);
    expect(await store.get('doc-1')).toEqual({
      ...draft,
      contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
      baseRevision: 4,
    });
  });
});

it('updates a stored v6 draft without rejecting it as a future version', async () => {
  const store = createStore();
  const draft: DocumentDraft = {
    sessionId: 'tab-a',
    documentId: 'v6',
    baseRevision: 1,
    draftRevision: 'first',
    content: createEmptyDocument('v6-block'),
    contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
    updatedAt: 1,
  };
  await store.put(draft);
  await expect(store.get('v6')).resolves.toEqual({ ...draft, contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION });
  await store.put({ ...draft, draftRevision: 'second' });
  await expect(store.get('v6')).resolves.toMatchObject({
    draftRevision: 'second',
    contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
  });
});

it('keeps independent editing sessions and acknowledges only one after reopening', async () => {
  const store = createStore();
  const base = {
    contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
    documentId: 'shared',
    baseRevision: 1,
    content: createEmptyDocument('shared-block'),
    updatedAt: 1,
  };
  await store.put({ ...base, sessionId: 'tab-a', draftRevision: 'a' });
  await store.put({ ...base, sessionId: 'tab-b', draftRevision: 'b' });
  expect((await store.list('shared')).map(d => d.draftRevision).sort()).toEqual(['a', 'b']);
  await store.delete('shared', 'a');
  expect((await store.list('shared')).map(d => d.draftRevision)).toEqual(['b']);
});
