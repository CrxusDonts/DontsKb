import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ChangeJournal, PreparedChange } from '@dontskb/sdk';
import { writeJsonAtomic } from './files.js';

export type JournalEntry = { prepared: PreparedChange; succeededAt?: string; result?: unknown };

/** Durable on-disk journal keyed by the prepared change's idempotency key.
 * A save happens before the change is sent; the receipt overwrites it on success. */
export function fileJournal(
  dir: string,
): ChangeJournal & { read: (idempotencyKey: string) => Promise<JournalEntry | null> } {
  function entry(idempotencyKey: string) {
    if (!/^[0-9a-f-]{36}$/i.test(idempotencyKey)) throw new Error('Invalid journal id.');
    return join(dir, `${idempotencyKey}.json`);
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
    async read(idempotencyKey) {
      const file = entry(idempotencyKey);
      let raw: string;
      try {
        raw = await readFile(file, 'utf8');
      } catch {
        return null;
      }
      const value = JSON.parse(raw) as JournalEntry | null;
      return value && value.prepared ? value : null;
    },
  };
}
