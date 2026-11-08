import { dirname } from 'node:path';
import lockfile from 'proper-lockfile';
import { ensureDir } from './files.js';

export type LockOptions = { stale: number; update: number; waitMs: number };

export const SESSION_LOCK_OPTIONS: LockOptions = { stale: 15_000, update: 5_000, waitMs: 10_000 };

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
