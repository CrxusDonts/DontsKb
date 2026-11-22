import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LockBusy, withFileLock } from '../../src/session-store.js';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'cli-lock-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('session-store file lock', () => {
  it('throws LockBusy when a concurrent caller holds the lock past waitMs', async () => {
    const file = join(dir, 'config.json');
    let entered!: () => void;
    let release!: () => void;
    const held = new Promise<void>(resolve => {
      entered = resolve;
    });
    const gate = new Promise<void>(resolve => {
      release = resolve;
    });

    const owner = withFileLock(file, { stale: 15_000, update: 5_000, waitMs: 500 }, async () => {
      entered();
      await gate;
    });
    await held;

    try {
      await expect(
        withFileLock(file, { stale: 15_000, update: 5_000, waitMs: 50 }, async () => 'unreachable'),
      ).rejects.toBeInstanceOf(LockBusy);
    } finally {
      release();
      await owner;
    }
  });
});
