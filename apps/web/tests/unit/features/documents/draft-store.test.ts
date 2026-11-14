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
      documentId: 'doc-1',
      baseRevision: 3,
      draftRevision: 'draft-a',
      content: createEmptyDocument('block-a'),
      contentSchemaVersion: 2,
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

  it('reopens a legacy versionless draft as version 1 content migrated to current version', async () => {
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

    await expect(new DraftStore(databaseName).get('doc-legacy')).resolves.toEqual({
      ...legacyDraft,
      contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
    });
  });

  it('retains a future-version draft verbatim when recovery reports it as unsupported', async () => {
    const databaseName = `dontskb-draft-test-${crypto.randomUUID()}`;
    databaseNames.push(databaseName);
    const futureDraft = {
      documentId: 'doc-future',
      baseRevision: 3,
      draftRevision: 'draft-future',
      content: { type: 'doc', content: [{ type: 'futureBlock', attrs: { blockId: 'future-block' } }] },
      contentSchemaVersion: 999,
      updatedAt: 1_725_000_000_000,
    };
    await seedStoredDraft(databaseName, futureDraft);
    const store = new DraftStore(databaseName);

    await expect(store.get('doc-future')).rejects.toThrow(/unsupported.*999/i);
    await expect(readStoredDraft(databaseName, 'doc-future')).resolves.toEqual(futureDraft);
  });

  it('refuses to overwrite a retained future-version draft with a current edit', async () => {
    const databaseName = `dontskb-draft-test-${crypto.randomUUID()}`;
    databaseNames.push(databaseName);
    const futureDraft = {
      documentId: 'doc-future',
      baseRevision: 3,
      draftRevision: 'draft-future',
      content: { type: 'doc', content: [{ type: 'futureBlock', attrs: { blockId: 'future-block' } }] },
      contentSchemaVersion: 999,
      title: 'Future title',
      updatedAt: 1_725_000_000_000,
    };
    await seedStoredDraft(databaseName, futureDraft);
    const store = new DraftStore(databaseName);

    await expect(
      store.put({
        documentId: 'doc-future',
        baseRevision: 3,
        draftRevision: 'draft-current',
        content: createEmptyDocument('current-block'),
        contentSchemaVersion: 2,
        title: 'Current title',
        updatedAt: 1_725_000_000_001,
      }),
    ).rejects.toThrow(/unsupported.*999/i);
    await expect(readStoredDraft(databaseName, 'doc-future')).resolves.toEqual(futureDraft);
  });

  it('deletes only the acknowledged draft revision', async () => {
    const store = createStore();
    const firstDraft: DocumentDraft = {
      documentId: 'doc-1',
      baseRevision: 3,
      draftRevision: 'draft-a',
      content: createEmptyDocument('block-a'),
      contentSchemaVersion: 2,
      updatedAt: 1_725_000_000_000,
    };
    const newerDraft: DocumentDraft = {
      ...firstDraft,
      draftRevision: 'draft-b',
      content: createEmptyDocument('block-b'),
      contentSchemaVersion: 2,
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
      documentId: 'doc-1',
      baseRevision: 3,
      draftRevision: 'draft-b',
      content: createEmptyDocument('block-b'),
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
    documentId: 'v6',
    baseRevision: 1,
    draftRevision: 'first',
    content: createEmptyDocument('v6-block'),
    contentSchemaVersion: 6,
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
  const base = { documentId: 'shared', baseRevision: 1, content: createEmptyDocument('shared-block'), updatedAt: 1 };
  await store.put({ ...base, sessionId: 'tab-a', draftRevision: 'a' });
  await store.put({ ...base, sessionId: 'tab-b', draftRevision: 'b' });
  expect((await store.list('shared')).map(d => d.draftRevision).sort()).toEqual(['a', 'b']);
  await store.delete('shared', 'a');
  expect((await store.list('shared')).map(d => d.draftRevision)).toEqual(['b']);
});
