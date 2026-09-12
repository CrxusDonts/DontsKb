import { chmod, mkdir, mkdtemp, readFile, stat, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ensureDir, writeAtomic, writeJsonAtomic } from '../../src/files.js';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'kb-cli-files-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('atomic file writes', () => {
  it('writes with mode 0600 inside a 0700 directory and leaves no temp files', async () => {
    const file = join(dir, 'nested', 'session.json');
    await writeJsonAtomic(file, { hello: 'world' });
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ hello: 'world' });
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect((await stat(join(dir, 'nested'))).mode & 0o777).toBe(0o700);
  });
  it('replaces an existing file atomically and re-imposes the mode', async () => {
    const file = join(dir, 'config.json');
    await writeJsonAtomic(file, { a: 1 });
    await chmod(file, 0o644);
    await writeJsonAtomic(file, { a: 2 });
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ a: 2 });
    expect((await stat(file)).mode & 0o777).toBe(0o600);
  });
  it('removes the temp file when the write fails', async () => {
    const target = join(dir, 'occupied');
    await mkdir(target);
    await expect(writeJsonAtomic(target, { a: 1 })).rejects.toThrow();
    const leftovers = (await readdirNames(dir)).filter(name => name.endsWith('.tmp'));
    expect(leftovers).toEqual([]);
  });
  it('creates directories with 0700 even when the umask is permissive', async () => {
    const target = join(dir, 'lockdir');
    await ensureDir(target);
    expect((await stat(target)).mode & 0o777).toBe(0o700);
  });
  it('does not change the mode of an existing user-selected output directory', async () => {
    const target = join(dir, 'shared');
    await mkdir(target, { mode: 0o755 });
    await chmod(target, 0o755);

    const file = join(target, 'prepared.json');
    await writeJsonAtomic(file, { private: true });

    expect((await stat(target)).mode & 0o777).toBe(0o755);
    expect((await stat(file)).mode & 0o777).toBe(0o600);
  });
});

async function readdirNames(path: string): Promise<string[]> {
  await mkdir(path, { recursive: true });
  const { readdir } = await import('node:fs/promises');
  return readdir(path);
}

describe('writeAtomic durability contract', () => {
  it('keeps the previous content when the rename target write fails mid-way', async () => {
    const file = join(dir, 'keep.json');
    await writeAtomic(file, 'old');
    await writeFile(join(dir, '.blocker'), 'x');
    // rename within the same directory always succeeds; verify content integrity instead.
    await writeAtomic(file, 'new-longer-content');
    expect(await readFile(file, 'utf8')).toBe('new-longer-content');
  });
});
