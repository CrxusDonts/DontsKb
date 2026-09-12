import { mkdtemp, rm, utimes, writeFile, readFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fileSessionStore, readSessionFile, withFileLock, LockBusy } from '../../src/session-store.js';
import type { SessionRecord } from '@dontskb/sdk';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'kb-cli-lock-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const record = (origin: string): SessionRecord => ({
  version: 1,
  origin,
  state: 'active',
  identity: { userId: 'u', workspaceId: 'w' },
  refreshToken: 'refresh-token',
  refreshExpiresAt: '2099-01-01T00:00:00.000Z',
});

describe('file session store', () => {
  it('round-trips a record and returns null when absent or empty', async () => {
    const file = join(dir, 'p1', 'session.json');
    const store = fileSessionStore(file);
    expect(await store.read()).toBeNull();
    await store.write(record('https://kb.test/api/v1'));
    expect(await store.read()).toEqual(record('https://kb.test/api/v1'));
    await store.clear();
    expect(await store.read()).toBeNull();
    const raw = await readFile(file, 'utf8');
    expect(raw).not.toContain('refresh-token'.slice(0, 6)); // cleared
  });
  it('never stores the access token in the file', async () => {
    const file = join(dir, 'p2', 'session.json');
    const store = fileSessionStore(file);
    await store.write(record('https://kb.test'));
    const raw = await readFile(file, 'utf8');
    expect(raw).not.toContain('accessToken');
  });
  it('rejects corrupt content instead of treating it as logged out', async () => {
    const file = join(dir, 'p3', 'session.json');
    await mkdir(join(dir, 'p3'), { recursive: true });
    await writeFile(file, 'not json');
    await expect(fileSessionStore(file).read()).rejects.toThrow();
  });
  it('serializes exclusive sections across store instances sharing the file', async () => {
    const file = join(dir, 'p4', 'session.json');
    const events: Array<[string, number, number]> = [];
    const a = fileSessionStore(file);
    const b = fileSessionStore(file);
    const track = (name: string, store: typeof a) =>
      store.withExclusiveLock(async () => {
        const start = Date.now();
        await new Promise(resolve => setTimeout(resolve, 120));
        events.push([name, start, Date.now()]);
      });
    await Promise.all([track('a', a), track('b', b)]);
    events.sort((x, y) => x[1] - y[1]);
    expect(events).toHaveLength(2);
    expect(events[1]![1]).toBeGreaterThanOrEqual(events[0]![2]);
  });
  it('reports busy when the lock cannot be acquired within the wait window', async () => {
    const file = join(dir, 'p5', 'session.json');
    let releaseHold!: () => void;
    const holder = withFileLock(
      file,
      { stale: 60_000, update: 5_000, waitMs: 60_000 },
      () =>
        new Promise<void>(resolve => {
          releaseHold = resolve;
        }),
    );
    await new Promise(resolve => setTimeout(resolve, 100));
    const store = fileSessionStore(file, { stale: 60_000, update: 5_000, waitMs: 200 });
    await expect(store.withExclusiveLock(async () => 'x')).rejects.toBeInstanceOf(LockBusy);
    releaseHold();
    await holder;
  });
  it('takes over a stale lock whose holder died', async () => {
    const file = join(dir, 'p6', 'session.json');
    const lockDir = `${file}.lock`;
    await mkdir(lockDir, { recursive: true });
    const old = new Date(Date.now() - 60_000);
    await utimes(lockDir, old, old);
    const store = fileSessionStore(file, { stale: 1_000, update: 5_000, waitMs: 2_000 });
    await expect(store.withExclusiveLock(async () => 'recovered')).resolves.toBe('recovered');
  });
  it('surfaces non-contention lock errors instead of reporting busy', async () => {
    const invalid = `${join(dir, 'p-invalid', 'session.json')}\0`;
    const failure = await withFileLock(invalid, { stale: 1_000, update: 500, waitMs: 0 }, async () => 'never').catch(
      error => error as Error,
    );
    expect(failure).not.toBeInstanceOf(LockBusy);
    expect(failure).toBeInstanceOf(Error);
  });
  it('readSessionFile tolerates garbage without throwing', async () => {
    const file = join(dir, 'p7', 'session.json');
    await mkdir(join(dir, 'p7'), { recursive: true });
    await writeFile(file, 'garbage');
    expect(await readSessionFile(file)).toBeNull();
    expect(await readSessionFile(join(dir, 'missing.json'))).toBeNull();
  });
});
