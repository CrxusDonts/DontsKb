import { chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { main, profilePaths } from '../../src/cli.js';
import { resolveCliFailure } from '../../src/cli-failure.js';
import { CliError } from '../../src/errors.js';
import { writeJsonAtomic } from '../../src/files.js';
import { LockBusy } from '../../src/session-store.js';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'cli-'));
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
it('uses a separate config/session namespace and never claims legacy credentials', async () => {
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
it('reads native document and submits a real CAS save with no refresh', async () => {
  const paths = profilePaths(dir, 'default');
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
  expect(out.errors.join('')).toContain('不支持该命令');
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

it('prints self-explanatory v2 captures help and rejects retired v1 capture commands and flags', async () => {
  const out = options();
  const fetcher = vi.fn();
  expect(await main(['--config-dir', dir, 'captures', '--help'], { ...out, fetch: fetcher })).toBe(0);
  const help = out.output.join('');
  for (const term of [
    'captures create',
    '--entry',
    '--tag',
    '--title',
    '--view all|pinned|archived|trashed|random',
    'captures patch',
    'captures entry add',
    'captures promote',
    'captures trash',
    'captures restore',
    'captures stats',
    'captures tags',
  ])
    expect(help).toContain(term);
  for (const retired of ['--note', '--organization-state', 'document-preview', 'create-document', 'captures batch'])
    expect(help).not.toContain(retired);

  for (const cmd of [
    ['captures', 'document-preview', '--file', 'req.json'],
    ['captures', 'create-document', 'id', '--digest', 'd'],
    ['captures', 'batch', '--file', 'req.json'],
    ['captures', 'link', 'id', '--base-revision', '1'],
    ['captures', 'update', 'id', '--base-revision', '1'],
    ['captures', 'create', '--url', 'https://example.com', '--note', 'old'],
    ['captures', 'list', '--organization-state', 'unorganized'],
  ]) {
    expect(await main(['--config-dir', dir, ...cmd], { ...options(), fetch: fetcher })).toBe(2);
  }
  expect(fetcher).not.toHaveBeenCalled();
});

it('supports the full v2 captures command family against the v2 HTTP contract', async () => {
  const paths = profilePaths(dir, 'default');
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

  const requests: { method: string; url: string; body: unknown }[] = [];
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    const textBody = req.method === 'GET' || req.method === 'DELETE' ? '' : await req.text();
    requests.push({
      method: req.method,
      url: req.url,
      body: textBody ? JSON.parse(textBody) : undefined,
    });
    if (req.url.endsWith('/promote-document')) {
      return Response.json({ code: 'success', desc: '成功', data: { documentId: crypto.randomUUID(), title: '文章' } });
    }
    if (req.method === 'DELETE' && /\/api\/v1\/captures\/cap-1$/.test(new URL(req.url).pathname))
      return Response.json({ code: 'success', desc: '成功', data: null });
    return Response.json({ code: 'success', desc: '成功', data: { id: 'cap-1', revision: 1 } });
  });

  const run = (args: string[]) => main(['--config-dir', dir, ...args], { ...options(), fetch: fetcher });

  const opId = '00000000-0000-4000-8000-000000000001';
  expect(
    await run([
      'captures',
      'create',
      '--url',
      'https://example.com/post',
      '--title',
      '好文章',
      '--entry',
      '第一条追记',
      '--tag',
      '阅读',
      '--tag',
      'AI',
      '--asset-id',
      '00000000-0000-4000-8000-000000000002',
      '--operation-id',
      opId,
    ]),
  ).toBe(0);
  expect(
    await run([
      'captures',
      'list',
      '--view',
      'random',
      '--kind',
      'link',
      '--tag',
      'AI',
      '--q',
      '文章',
      '--cursor',
      'cur-1',
      '--limit',
      '12',
    ]),
  ).toBe(0);
  expect(await run(['captures', 'get', 'cap-1'])).toBe(0);
  expect(await run(['captures', 'patch', 'cap-1', '--pinned', 'true'])).toBe(0);
  expect(await run(['captures', 'patch', 'cap-1', '--pinned', 'false', '--base-revision', '2'])).toBe(0);
  expect(await run(['captures', 'patch', 'cap-1', '--archived', 'true'])).toBe(0);
  expect(await run(['captures', 'patch', 'cap-1', '--archived', 'false'])).toBe(0);
  expect(await run(['captures', 'patch', 'cap-1', '--clear-title', '--pinned', 'true'])).toBe(0);
  expect(await run(['captures', 'tag', 'add', 'cap-1', '架构'])).toBe(0);
  expect(await run(['captures', 'tag', 'remove', 'cap-1', 'AI'])).toBe(0);
  expect(await run(['captures', 'entry', 'add', 'cap-1', '--body', '补充想法'])).toBe(0);
  expect(await run(['captures', 'entry', 'update', 'cap-1', 'entry-1', '--body', '更新想法'])).toBe(0);
  expect(await run(['captures', 'entry', 'delete', 'cap-1', 'entry-1'])).toBe(0);
  expect(await run(['captures', 'refresh-snapshot', 'cap-1'])).toBe(0);
  expect(await run(['captures', 're-enrich', 'cap-1'])).toBe(0);
  expect(await run(['captures', 'promote', 'cap-1', '--title', '正式页面', '--position', '0'])).toBe(0);
  expect(await run(['captures', 'tags'])).toBe(0);
  expect(await run(['captures', 'stats'])).toBe(0);
  expect(await run(['captures', 'trash', 'cap-1'])).toBe(0);
  expect(await run(['captures', 'restore', 'cap-1'])).toBe(0);
  expect(await run(['captures', 'delete', 'cap-1'])).toBe(0);

  expect(requests[0]).toEqual({
    method: 'POST',
    url: 'https://java.example/api/v1/captures',
    body: {
      clientOperationId: opId,
      sourceUrl: 'https://example.com/post',
      title: '好文章',
      entry: '第一条追记',
      tags: ['阅读', 'AI'],
      assetIds: ['00000000-0000-4000-8000-000000000002'],
    },
  });
  expect(requests[1]?.url).toBe(
    'https://java.example/api/v1/captures?view=random&kind=link&tag=AI&q=%E6%96%87%E7%AB%A0&cursor=cur-1&limit=12',
  );
  expect(requests[3]).toEqual({
    method: 'PATCH',
    url: 'https://java.example/api/v1/captures/cap-1',
    body: { pinned: true },
  });
  expect(requests[4]).toEqual({
    method: 'PATCH',
    url: 'https://java.example/api/v1/captures/cap-1',
    body: { pinned: false, baseRevision: 2 },
  });
  expect(requests[5]?.body).toEqual({ archived: true });
  expect(requests[6]?.body).toEqual({ archived: false });
  expect(requests[7]?.body).toEqual({ clearTitle: true, pinned: true });
  expect(requests[8]).toEqual({
    method: 'POST',
    url: 'https://java.example/api/v1/captures/cap-1/tags',
    body: { name: '架构' },
  });
  expect(requests[9]).toEqual({
    method: 'DELETE',
    url: 'https://java.example/api/v1/captures/cap-1/tags/AI',
    body: undefined,
  });
  expect(requests[10]).toEqual({
    method: 'POST',
    url: 'https://java.example/api/v1/captures/cap-1/entries',
    body: { body: '补充想法' },
  });
  expect(requests[11]).toEqual({
    method: 'PATCH',
    url: 'https://java.example/api/v1/captures/cap-1/entries/entry-1',
    body: { body: '更新想法' },
  });
  expect(requests[12]).toEqual({
    method: 'DELETE',
    url: 'https://java.example/api/v1/captures/cap-1/entries/entry-1',
    body: undefined,
  });
  expect(requests[13]?.url).toBe('https://java.example/api/v1/captures/cap-1/refresh-snapshot');
  expect(requests[14]?.url).toBe('https://java.example/api/v1/captures/cap-1/re-enrich');
  expect(requests[15]).toEqual({
    method: 'POST',
    url: 'https://java.example/api/v1/captures/cap-1/promote-document',
    body: { title: '正式页面', position: 0, clientOperationId: expect.any(String) },
  });
  expect(requests[16]?.url).toBe('https://java.example/api/v1/captures/tags');
  expect(requests[17]?.url).toBe('https://java.example/api/v1/captures/stats');
  expect(requests[18]).toEqual({
    method: 'POST',
    url: 'https://java.example/api/v1/captures/cap-1/trash',
    body: undefined,
  });
  expect(requests[19]).toEqual({
    method: 'POST',
    url: 'https://java.example/api/v1/captures/cap-1/restore',
    body: undefined,
  });
  expect(requests[20]).toEqual({
    method: 'DELETE',
    url: 'https://java.example/api/v1/captures/cap-1',
    body: undefined,
  });
});

it('sends rootDocumentId on search --root, rejects empty --url/--q/--root, and documents non-exclusive quote flags', async () => {
  const paths = profilePaths(dir, 'default');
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

  const helpOut = options();
  expect(await main(['--config-dir', dir, '--help'], { ...helpOut, fetch: vi.fn() })).toBe(0);
  expect(helpOut.output.join('')).not.toContain('--url <url> | --text-file <file>');
  const capturesHelpOut = options();
  expect(await main(['--config-dir', dir, 'captures', '--help'], { ...capturesHelpOut, fetch: vi.fn() })).toBe(0);
  expect(capturesHelpOut.output.join('')).not.toContain('--url <url> | --text-file <file>');
  expect(capturesHelpOut.output.join('')).toContain('[--url <url>] [--text-file <file>]');

  const urls: string[] = [];
  const fetcher = vi.fn(async (input: RequestInfo | URL) => {
    const req = new Request(input);
    urls.push(req.url);
    return Response.json({ code: 'success', desc: '成功', data: { items: [], nextCursor: null } });
  });

  const rootId = '00000000-0000-4000-8000-000000000099';
  expect(
    await main(['--config-dir', dir, 'search', '知识库', '--scope', 'documents', '--root', rootId, '--tag', '架构'], {
      ...options(),
      fetch: fetcher,
    }),
  ).toBe(0);
  const searchUrl = new URL(urls[0]!);
  expect(searchUrl.pathname).toBe('/api/v1/search');
  expect(searchUrl.searchParams.get('rootDocumentId')).toBe(rootId);
  expect(searchUrl.searchParams.has('root')).toBe(false);

  const neverFetch = vi.fn();
  const noteFile = join(dir, 'quote.txt');
  await writeJsonAtomic(noteFile, '摘录正文');
  for (const args of [
    ['captures', 'create', '--url', ''],
    ['captures', 'create', '--url', '   ', '--text-file', noteFile],
    ['captures', 'create', '--text-file', ''],
    ['captures', 'list', '--q', ''],
    ['captures', 'list', '--q', '   '],
    ['search', '关键词', '--root', ''],
    ['search', '   '],
  ]) {
    const errOut = options();
    expect(await main(['--config-dir', dir, ...args], { ...errOut, fetch: neverFetch })).toBe(2);
    expect(JSON.parse(errOut.errors.join('')).error.code).toBe('usage');
  }
  expect(neverFetch).not.toHaveBeenCalled();
});

it('reports exit code 7 and endpoint-accurate nextAction for capture create and promote unknown_outcome', async () => {
  const paths = profilePaths(dir, 'default');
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

  const opId = '11111111-1111-4111-8111-111111111111';
  const createErr = options();
  expect(
    await main(['--config-dir', dir, 'captures', 'create', '--url', 'https://example.com/a', '--operation-id', opId], {
      ...createErr,
      fetch: async () => {
        throw new TypeError('connection dropped');
      },
    }),
  ).toBe(7);
  const createPayload = JSON.parse(createErr.errors.join('')).error;
  expect(createPayload).toMatchObject({ code: 'outcome_unknown', outcome: 'unknown', retryable: true });
  expect(createPayload.nextAction).toContain('captures create');
  expect(createPayload.nextAction).toContain(opId);
  expect(createPayload.nextAction).not.toContain('changes commit');

  const entryErr = options();
  const entryFetch = vi.fn(async () => {
    throw new TypeError('connection dropped');
  });
  expect(
    await main(['--config-dir', dir, 'captures', 'entry', 'add', 'cap-1', '--body', 'note'], {
      ...entryErr,
      fetch: entryFetch,
    }),
  ).toBe(7);
  expect(JSON.parse(entryErr.errors.join('')).error).toMatchObject({
    outcome: 'unknown',
    retryable: false,
    nextAction: expect.stringContaining('核对追记'),
  });
  expect(entryFetch).toHaveBeenCalledTimes(1);

  const promoteErr = options();
  expect(
    await main(['--config-dir', dir, 'captures', 'promote', 'cap-1', '--operation-id', opId], {
      ...promoteErr,
      fetch: async () => Response.json({ code: 'internal_error', desc: 'busy', data: null }, { status: 503 }),
    }),
  ).toBe(7);
  const promotePayload = JSON.parse(promoteErr.errors.join('')).error;
  expect(promotePayload).toMatchObject({
    code: 'outcome_unknown',
    outcome: 'unknown',
    retryable: true,
    operationId: opId,
  });
  expect(promotePayload.nextAction).toContain('captures promote');
  expect(promotePayload.nextAction).toContain(opId);
  expect(promotePayload.nextAction).toContain('docs read');
  expect(promotePayload.nextAction).not.toContain('changes commit');
});

it('preserves CliError codes/exitCodes and maps LockBusy to busy/exit 8', async () => {
  expect(resolveCliFailure(new CliError('canceled', 'Input reading was interrupted.'))).toEqual({
    exitCode: 130,
    payload: { code: 'canceled', message: 'Input reading was interrupted.' },
  });
  expect(
    resolveCliFailure(
      new CliError('local_io', 'Disk full', {
        retryable: true,
        nextAction: 'Free disk space',
        extra: { path: '/tmp/out.json' },
      }),
    ),
  ).toEqual({
    exitCode: 1,
    payload: {
      code: 'local_io',
      retryable: true,
      nextAction: 'Free disk space',
      path: '/tmp/out.json',
      message: 'Disk full',
    },
  });
  expect(resolveCliFailure(new LockBusy('/tmp/config.json.lock'))).toEqual({
    exitCode: 8,
    payload: { code: 'busy', message: 'Another process holds the lock: /tmp/config.json.lock' },
  });

  const urlErr = options();
  expect(await main(['--config-dir', dir, 'config', 'use', 'work', '--server', 'ftp://bad.example'], urlErr)).toBe(2);
  expect(JSON.parse(urlErr.errors.join('')).error).toEqual({
    code: 'usage',
    message: 'Invalid server URL: ftp://bad.example',
  });
});

it('creates nested output directories for exchange preview --out without altering existing dir modes', async () => {
  const paths = profilePaths(dir, 'default');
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

  const sourceZip = join(dir, 'workspace.zip');
  await writeFile(sourceZip, Buffer.from([80, 75, 3, 4]));
  const previewOut = join(dir, 'nested', 'deep', 'preview.json');
  const existingDir = join(dir, 'existing');
  await mkdir(existingDir, { mode: 0o755 });
  await chmod(existingDir, 0o755);
  const existingPreviewOut = join(existingDir, 'preview.json');

  const fetcher = vi.fn(async () =>
    Response.json({
      code: 'success',
      desc: '成功',
      data: { digest: 'a'.repeat(64), documentCount: 1, warnings: [] },
    }),
  );

  const previewRun = options();
  expect(
    await main(['--config-dir', dir, 'exchange', 'preview', '--file', sourceZip, '--out', previewOut], {
      ...previewRun,
      fetch: fetcher,
    }),
  ).toBe(0);
  expect((await stat(join(dir, 'nested', 'deep'))).mode & 0o777).toBe(0o700);
  expect((await stat(previewOut)).mode & 0o777).toBe(0o600);
  expect(JSON.parse(await readFile(previewOut, 'utf8'))).toEqual({
    digest: 'a'.repeat(64),
    documentCount: 1,
    warnings: [],
  });

  const existingRun = options();
  expect(
    await main(['--config-dir', dir, 'exchange', 'preview', '--file', sourceZip, '--out', existingPreviewOut], {
      ...existingRun,
      fetch: fetcher,
    }),
  ).toBe(0);
  expect((await stat(existingDir)).mode & 0o777).toBe(0o755);
  expect((await stat(existingPreviewOut)).mode & 0o777).toBe(0o600);

  const emptyOutErr = options();
  const neverFetch = vi.fn();
  expect(
    await main(['--config-dir', dir, 'exchange', 'preview', '--file', sourceZip, '--out', ''], {
      ...emptyOutErr,
      fetch: neverFetch,
    }),
  ).toBe(2);
  expect(neverFetch).not.toHaveBeenCalled();
});

it('accepts --format json, rejects unimplemented --format text, and updates help', async () => {
  const helpOut = options();
  expect(await main(['--config-dir', dir, '--help'], { ...helpOut, fetch: vi.fn() })).toBe(0);
  expect(helpOut.output.join('')).toContain('--format json');
  expect(helpOut.output.join('')).not.toContain('--format json|text');

  const jsonOut = options();
  expect(await main(['--config-dir', dir, '--format', 'json', 'auth', 'status'], { ...jsonOut, fetch: vi.fn() })).toBe(
    0,
  );
  expect(JSON.parse(jsonOut.output.join('')).ok).toBe(true);

  const neverFetch = vi.fn();
  for (const invalidFormat of ['text', 'yaml', '']) {
    const errOut = options();
    expect(
      await main(['--config-dir', dir, '--format', invalidFormat, 'auth', 'status'], { ...errOut, fetch: neverFetch }),
    ).toBe(2);
    expect(JSON.parse(errOut.errors.join('')).error.code).toBe('usage');
  }
  expect(neverFetch).not.toHaveBeenCalled();
});

it('reports active auth status with stored identity without network calls', async () => {
  const paths = profilePaths(dir, 'default');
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
  const out = options();
  const fetcher = vi.fn();
  expect(await main(['--config-dir', dir, 'auth', 'status'], { ...out, fetch: fetcher })).toBe(0);
  expect(JSON.parse(out.output.join('')).data).toEqual({
    state: 'active',
    user: { id: 'owner', username: 'alice' },
    server: 'https://java.example',
  });
  expect(fetcher).not.toHaveBeenCalled();
});
