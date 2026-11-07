import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { writeJsonAtomic } from '../../src/files.js';
import { javaPaths, main } from '../../src/java-cli.js';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'java-cli-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});
const options = () => {
  const output: string[] = [],
    errors: string[] = [];
  return {
    output,
    errors,
    stdout: (s: string) => {
      output.push(s);
    },
    stderr: (s: string) => {
      errors.push(s);
    },
  };
};
it('uses a separate Java config/session namespace and never claims legacy credentials', async () => {
  await writeJsonAtomic(join(dir, 'config.json'), {
    version: 1,
    currentProfile: 'default',
    profiles: { default: { baseUrl: 'https://old.example' } },
  });
  const out = options();
  const fetcher = vi.fn();
  expect(await main(['--config-dir', dir, 'auth', 'status'], { ...out, fetch: fetcher })).toBe(0);
  expect(out.output.join('')).toContain('logged_out');
  expect(fetcher).not.toHaveBeenCalled();
  expect(await readFile(join(dir, 'config.json'), 'utf8')).toContain('old.example');
});
it('reads native document and submits a real CAS save to Java with no refresh', async () => {
  const paths = javaPaths(dir, 'default');
  await writeJsonAtomic(paths.config, {
    protocol: 'java-opaque-v1',
    currentProfile: 'default',
    profiles: { default: { baseUrl: 'https://java.example' } },
  });
  await writeJsonAtomic(paths.session, {
    version: 1,
    protocol: 'java-opaque-v1',
    state: 'active',
    origin: 'https://java.example',
    token: 'private-device-token',
    tokenType: 'Bearer',
    expiresAt: '2099-01-01T00:00:00Z',
    user: { id: 'owner', username: 'alice' },
  });
  const calls: Request[] = [];
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    calls.push(req);
    return Response.json({ code: 'success', desc: '成功', data: { id: 'doc', revision: 2 } });
  });
  const contentFile = join(dir, 'content.json');
  await writeJsonAtomic(contentFile, { schemaVersion: 4, editor: { type: 'doc', content: [] } });
  const out = options();
  expect(
    await main(
      ['--config-dir', dir, 'docs', 'save', 'doc', '--base-revision', '1', '--title', 'Title', '--file', contentFile],
      { ...out, fetch: fetcher },
    ),
  ).toBe(0);
  expect(calls).toHaveLength(1);
  expect(calls[0]?.method).toBe('PUT');
  expect(await calls[0]?.json()).toEqual({
    baseRevision: 1,
    title: 'Title',
    content: { schemaVersion: 4, editor: { type: 'doc', content: [] } },
  });
  expect(out.output.join('')).not.toContain('private-device-token');
});
it('refuses deferred commands explicitly without any old API request', async () => {
  const out = options();
  const fetcher = vi.fn();
  expect(await main(['--config-dir', dir, 'agent', 'run', 'doc'], { ...out, fetch: fetcher })).toBe(2);
  expect(out.errors.join('')).toContain('暂未迁移');
  expect(fetcher).not.toHaveBeenCalled();
});
it('rejects unexpected arguments before invoking a write', async () => {
  const out = options();
  const fetcher = vi.fn();
  expect(
    await main(['--config-dir', dir, 'docs', 'trash', 'doc', '--base-revision', '1', '--position', '0'], {
      ...out,
      fetch: fetcher,
    }),
  ).toBe(2);
  expect(fetcher).not.toHaveBeenCalled();
});
