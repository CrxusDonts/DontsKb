import { createHash } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { writeJsonAtomic } from '../../src/files.js';
import { profilePaths, main } from '../../src/cli.js';

let dir: string;
const origin = 'https://java.example';
const sha256 = createHash('sha256').update('hello').digest('hex');
const asset = {
  id: '00000000-0000-4000-8000-000000000001',
  fileName: 'hello.txt',
  contentType: 'text/plain',
  size: 5,
  sha256,
  createdAt: '2026-11-08T00:00:00Z',
};
const ticket = {
  asset,
  status: 'pending',
  method: 'PUT',
  url: 'https://s3.test/private?signature=never-persist',
  headers: { 'Content-Type': 'text/plain', 'If-None-Match': '*' },
  expiresAt: '2099-01-01T00:00:00Z',
};
const ok = (data: unknown) => Response.json({ code: 'success', desc: '成功', data });
async function session(owner = 'owner') {
  await writeJsonAtomic(profilePaths(dir, 'default').session, {
    version: 1,
    protocol: 'java-opaque-v1',
    state: 'active',
    origin,
    token: 'never-persist-to-checkpoint',
    tokenType: 'Bearer',
    expiresAt: '2099-01-01T00:00:00Z',
    user: { id: owner, username: owner },
  });
}
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'asset-upload-cli-'));
  await session();
  await writeFile(join(dir, 'hello.txt'), 'hello');
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function run(fetch: typeof globalThis.fetch, extra: string[] = []) {
  const stdout: string[] = [],
    stderr: string[] = [];
  const finished = main(
    ['--config-dir', dir, '--server', origin, 'assets', 'upload', join(dir, 'hello.txt'), ...extra],
    {
      fetch,
      stdout: value => {
        stdout.push(value);
      },
      stderr: value => {
        stderr.push(value);
      },
    },
  );
  return { stdout, stderr, finished };
}

it('real upload command persists a private scoped id before S3, reports it, and resumes metadata after an unknown confirmation', async () => {
  const paths: string[] = [];
  let stored;
  const first = run(async (input, init) => {
    const request = new Request(input, init);
    paths.push(new URL(request.url).pathname);
    if (request.url.startsWith('https://s3.test')) {
      expect(request.headers.get('Authorization')).toBeNull();
      const directory = profilePaths(dir, 'default').uploads;
      const checkpoint = (await readdir(directory)).find(name => name.endsWith('.json'))!;
      stored = JSON.parse(await readFile(join(directory, checkpoint), 'utf8'));
      expect((await stat(join(directory, checkpoint))).mode & 0o777).toBe(0o600);
      expect(stored).toMatchObject({
        version: 1,
        origin,
        ownerId: 'owner',
        path: join(dir, 'hello.txt'),
        size: 5,
        sha256,
        assetId: asset.id,
      });
      expect(JSON.stringify(stored)).not.toMatch(/signature|never-persist|Bearer/);
      return new Response();
    }
    if (request.url.endsWith('/complete')) return new Response(null, { status: 503 });
    return ok(ticket);
  });
  expect(await first.finished).toBe(7);
  const failure = JSON.parse(first.stderr.join('')).error;
  expect(failure.assetId).toBe(asset.id);
  expect(failure.nextAction).toContain('--resume-asset-id');
  expect(failure.nextAction).not.toContain('changes commit');
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    expect(new URL(new Request(input, init).url).pathname).toBe('/api/v1/assets/' + asset.id);
    return ok(asset);
  });
  const resumed = run(fetcher);
  expect(await resumed.finished).toBe(0);
  expect(JSON.parse(resumed.stdout.join('')).data).toEqual(asset);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(await readdir(profilePaths(dir, 'default').uploads)).toEqual([]);
});

it('accepts an explicit recoverable asset id and verifies the same local file through metadata', async () => {
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    expect(new URL(new Request(input, init).url).pathname).toBe('/api/v1/assets/' + asset.id);
    return ok(asset);
  });
  const resumed = run(fetcher, ['--resume-asset-id', asset.id]);
  expect(await resumed.finished).toBe(0);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('real command resumes a pending ticket after raw PUT failure without preparing another asset', async () => {
  const first = run(async (input, init) => {
    const request = new Request(input, init);
    if (request.url.startsWith('https://s3.test')) throw new TypeError('offline');
    return ok(ticket);
  });
  expect(await first.finished).toBe(8);
  expect(JSON.parse(first.stderr.join('')).error.assetId).toBe(asset.id);
  const paths: string[] = [];
  const second = run(async (input, init) => {
    const request = new Request(input, init);
    const path = new URL(request.url).pathname;
    paths.push(path);
    if (path === '/api/v1/assets/' + asset.id)
      return Response.json({ code: 'not_found', desc: '不存在', data: null }, { status: 404 });
    if (request.url.startsWith('https://s3.test')) return new Response(null, { status: 412 });
    return ok(path.endsWith('/complete') ? asset : ticket);
  });
  expect(await second.finished).toBe(0);
  expect(paths).toEqual([
    '/api/v1/assets/' + asset.id,
    '/api/v1/assets/uploads/' + asset.id,
    '/private',
    '/api/v1/assets/uploads/' + asset.id + '/complete',
  ]);
});

it.each(['owner', 'bytes', 'origin'])('never reuses a pending id after the %s scope changes', async change => {
  const interrupted = run(async (input, init) => {
    const request = new Request(input, init);
    if (request.url.startsWith('https://s3.test')) throw new TypeError('offline');
    return ok(ticket);
  });
  expect(await interrupted.finished).toBe(8);
  if (change === 'owner') await session('other-owner');
  if (change === 'bytes') await writeFile(join(dir, 'hello.txt'), 'world');
  if (change === 'origin') {
    const record = JSON.parse(await readFile(profilePaths(dir, 'default').session, 'utf8'));
    await writeJsonAtomic(profilePaths(dir, 'default').session, { ...record, origin: 'https://another.example' });
  }
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    expect(new URL(new Request(input, init).url).pathname).toBe('/api/v1/assets/uploads');
    return Response.json({ code: 'rate_limited', desc: '停止新的票据', data: null }, { status: 429 });
  });
  if (change === 'origin') {
    const out: string[] = [];
    expect(
      await main(
        ['--config-dir', dir, '--server', 'https://another.example', 'assets', 'upload', join(dir, 'hello.txt')],
        {
          fetch: fetcher,
          stderr: value => {
            out.push(value);
          },
        },
      ),
    ).toBe(8);
  } else expect(await run(fetcher).finished).toBe(8);
  expect(fetcher).toHaveBeenCalledTimes(1);
  const files = await readdir(profilePaths(dir, 'default').uploads);
  expect(files.filter(name => name.endsWith('.json'))).toHaveLength(1);
});

it('stops before storing another owner checkpoint or sending bytes when the local owner changes during prepare', async () => {
  const calls: string[] = [];
  const upload = run(async (input, init) => {
    const request = new Request(input, init);
    calls.push(new URL(request.url).origin);
    await session('new-owner');
    return ok(ticket);
  });
  expect(await upload.finished).toBe(3);
  expect(calls).toEqual([origin]);
  expect((await readdir(profilePaths(dir, 'default').uploads)).filter(name => name.endsWith('.json'))).toEqual([]);
});
