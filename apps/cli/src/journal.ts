import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { ChangeJournal, ChangeResult, PreparedChange } from '@dontskb/sdk';
import { writeJsonAtomic } from './files.js';

export type JournalEntry = { prepared: PreparedChange; succeededAt?: string; result?: ChangeResult };
export type JournalSummary = {
  journalId: string;
  outcome: 'pending' | 'succeeded';
  documentId: string;
  baseRevision: number;
  updatedAt: string;
};
export type FileJournal = ChangeJournal & {
  read: (idempotencyKey: string) => Promise<JournalEntry | null>;
  list: (options?: { outcome?: 'pending' | 'succeeded' | 'all'; limit?: number }) => Promise<JournalSummary[]>;
};

const JOURNAL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Durable on-disk journal keyed by the prepared change's idempotency key.
 * A save happens before the change is sent; the receipt overwrites it on success. */
export function fileJournal(dir: string): FileJournal {
  function entry(idempotencyKey: string) {
    if (!JOURNAL_ID.test(idempotencyKey)) throw new Error('Invalid journal id.');
    return join(dir, `${idempotencyKey}.json`);
  }
  async function read(idempotencyKey: string): Promise<JournalEntry | null> {
    const file = entry(idempotencyKey);
    let raw: string;
    try {
      raw = await readFile(file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
    const value = JSON.parse(raw) as JournalEntry | null;
    return value && value.prepared ? value : null;
  }
  return {
    async save(prepared) {
      await writeJsonAtomic(entry(prepared.request.idempotencyKey), { prepared });
    },
    async markSucceeded(prepared, result) {
      await writeJsonAtomic(entry(prepared.request.idempotencyKey), {
        prepared,
        succeededAt: new Date().toISOString(),
        result,
      });
    },
    read,
    async list(options = {}) {
      const outcome = options.outcome ?? 'all';
      const limit = Math.max(1, Math.min(options.limit ?? 50, 100));
      let names: string[];
      try {
        names = await readdir(dir);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
        throw error;
      }
      const candidates = await Promise.all(
        names
          .filter(name => name.endsWith('.json') && JOURNAL_ID.test(name.slice(0, -5)))
          .map(async name => {
            const journalId = name.slice(0, -5);
            const [stored, info] = await Promise.all([read(journalId), stat(join(dir, name))]);
            if (!stored) return null;
            const storedOutcome = stored.succeededAt ? ('succeeded' as const) : ('pending' as const);
            return {
              journalId,
              outcome: storedOutcome,
              documentId: stored.prepared.documentId,
              baseRevision: stored.prepared.request.baseRevision,
              updatedAt: info.mtime.toISOString(),
            };
          }),
      );
      return candidates
        .filter((value): value is JournalSummary => value !== null && (outcome === 'all' || value.outcome === outcome))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, limit);
    },
  };
}
