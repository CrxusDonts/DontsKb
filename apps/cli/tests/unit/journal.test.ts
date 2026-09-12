import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fileJournal, type JournalEntry } from '../../src/journal.js';
import type { PreparedChange } from '@dontskb/sdk';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'kb-cli-journal-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const prepared = (idempotencyKey: string): PreparedChange => ({
  requestFormatVersion: 1,
  baseUrl: 'https://kb.test/api/v1',
  userId: 'u',
  workspaceId: 'w',
  documentId: '00000000-0000-4000-8000-000000000001',
  request: { baseRevision: 3, idempotencyKey, operations: [] },
  digest: 'd'.repeat(64),
});

describe('file journal', () => {
  it('saves before send, reads back, and records the receipt on success', async () => {
    const journal = fileJournal(dir);
    const change = prepared('00000000-0000-4000-8000-0000000000aa');
    await journal.save(change);
    const entry = await journal.read(change.request.idempotencyKey);
    expect(entry?.prepared.digest).toBe(change.digest);
    expect(entry?.succeededAt).toBeUndefined();
    await journal.markSucceeded(change, {
      document: {
        id: change.documentId,
        workspaceId: 'w',
        title: 'Page',
        parentId: null,
        sortOrder: 'a0',
        manualSortOrder: false,
        content: {},
        contentSchemaVersion: 7,
        revision: 4,
        status: 'active' as const,
        createdAt: '2026-09-11T00:00:00.000Z',
        updatedAt: '2026-09-11T00:00:00.000Z',
      },
      changedBlockIds: ['b'],
      replayed: false,
      preview: false,
    });
    const done = (await journal.read(change.request.idempotencyKey)) as JournalEntry;
    expect(done.succeededAt).toBeTruthy();
    expect(done.result).toMatchObject({ replayed: false });
  });
  it('returns null for unknown entries and rejects malformed ids', async () => {
    const journal = fileJournal(dir);
    expect(await journal.read('00000000-0000-4000-8000-0000000000bb')).toBeNull();
    await expect(journal.read('../escape')).rejects.toThrow();
  });
  it('lists pending entries in newest-first order without losing their ids', async () => {
    const journal = fileJournal(dir);
    const first = prepared('00000000-0000-4000-8000-0000000000aa');
    const second = prepared('00000000-0000-4000-8000-0000000000bb');
    await journal.save(first);
    await new Promise(resolve => setTimeout(resolve, 5));
    await journal.save(second);
    await journal.markSucceeded(first, {
      document: { id: first.documentId, revision: 4 },
      changedBlockIds: [],
      replayed: false,
      preview: false,
    } as never);

    await expect(journal.list({ outcome: 'pending', limit: 10 })).resolves.toMatchObject([
      { journalId: second.request.idempotencyKey, outcome: 'pending', documentId: second.documentId, baseRevision: 3 },
    ]);
    const all = await journal.list({ outcome: 'all', limit: 10 });
    expect(all.map(entry => entry.journalId)).toEqual([first.request.idempotencyKey, second.request.idempotencyKey]);
  });
});
