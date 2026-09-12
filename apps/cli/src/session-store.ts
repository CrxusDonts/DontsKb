import lockfile from 'proper-lockfile';
import { readFile, stat } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { SessionRecord, SessionStore } from '@dontskb/sdk';
import { ensureDir, writeAtomic } from './files.js';

export type LockOptions = { stale: number; update: number; waitMs: number };

export const SESSION_LOCK_OPTIONS: LockOptions = { stale: 15_000, update: 5_000, waitMs: 10_000 };
export const COMMAND_LOCK_OPTIONS: LockOptions = { stale: 120_000, update: 10_000, waitMs: 10_000 };

export class LockBusy extends Error {
  readonly file: string;
  constructor(file: string) {
    super(`Another process holds the lock: ${file}`);
    this.name = 'LockBusy';
    this.file = file;
  }
}

/** True cross-process lock: mkdir-based lockfile with staleness detection and bounded waiting. */
export async function withFileLock<T>(file: string, options: LockOptions, action: () => Promise<T>): Promise<T> {
  await ensureDir(dirname(file));
  const deadline = Date.now() + options.waitMs;
  let release: (() => Promise<void>) | undefined;
  while (release === undefined) {
    try {
      release = await lockfile.lock(file, {
        lockfilePath: `${file}.lock`,
        stale: options.stale,
        update: options.update,
        realpath: false,
        retries: 0,
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ELOCKED') throw error;
      if (Date.now() >= deadline) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  }
  if (!release) throw new LockBusy(`${file}.lock`);
  try {
    return await action();
  } finally {
    await release().catch(() => {});
  }
}

/** SessionStore over a single JSON file. The SDK runs every read/write/clear inside
 * withExclusiveLock, so only the lock callback synchronizes; the record itself is
 * still replaced atomically so an unlocked reader never sees a torn write. */
export function fileSessionStore(file: string, options: LockOptions = SESSION_LOCK_OPTIONS): SessionStore {
  async function readRecord(): Promise<SessionRecord | null> {
    let raw: string;
    try {
      raw = await readFile(file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
    if (!raw.trim()) return null;
    const value = JSON.parse(raw) as unknown;
    if (!value || typeof value !== 'object' || !('version' in value) || !('state' in value) || !('origin' in value)) {
      throw new Error('Session store content is not a session record.');
    }
    return value as SessionRecord;
  }
  return {
    async read() {
      return readRecord();
    },
    async write(record) {
      await writeAtomic(file, `${JSON.stringify(record, null, 2)}\n`);
    },
    async clear() {
      await writeAtomic(file, '');
    },
    withExclusiveLock(action) {
      return withFileLock(file, options, action);
    },
  };
}

export async function readSessionFile(file: string): Promise<SessionRecord | null> {
  try {
    if (!(await stat(file)).isFile()) return null;
  } catch {
    return null;
  }
  try {
    const value = JSON.parse(await readFile(file, 'utf8')) as SessionRecord | null;
    return value && typeof value === 'object' && 'state' in value ? value : null;
  } catch {
    return null;
  }
}
