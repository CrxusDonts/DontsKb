import { mkdtemp, readdir, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { main } from '../../src/cli.js';
import { writeJsonAtomic } from '../../src/files.js';
import { fileJournal } from '../../src/journal.js';

let dir: string;
let stderr: string[];
let stdout: string[];
let stderrWrite: typeof process.stderr.write;
let stdoutWrite: typeof process.stdout.write;
const calls: { method: string; path: string; body?: unknown; query?: Record<string, string> }[] = [];

const TOKEN = {
  accessToken: 'test-access',
  refreshToken: 'r2',
  expiresIn: 600,
  refreshExpiresAt: '2099-01-02T00:00:00.000Z',
};
const DOCUMENT = {
  id: '00000000-0000-4000-8000-00000000000d',
  workspaceId: 'w1',
  title: 'Page',
  parentId: null,
  sortOrder: 'a0',
  manualSortOrder: false,
  content: { type: 'doc', content: [] },
  contentSchemaVersion: 7,
  revision: 3,
  status: 'active',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};
const COMPILED = {
  documentId: DOCUMENT.id,
  baseRevision: 3,
  contentSchemaVersion: 7,
  title: null,
  operations: [{ type: 'replaceBlockContent', blockId: 'p1', content: [{ type: 'text', text: 'new' }] }],
  warnings: [],
};
const CHANGE_RESULT = {
  document: DOCUMENT,
  changedBlockIds: ['p1'],
  replayed: false,
  preview: false,
  summary: { titleChanged: false, blocks: [{ blockId: 'p1', changes: ['text'] }] },
};

function route(method: string, path: string, body: unknown, url?: URL): Response {
  const query = url && [...url.searchParams].length > 0 ? Object.fromEntries(url.searchParams) : undefined;
  calls.push({ method, path, ...(query ? { query } : {}), ...(method === 'GET' ? {} : { body }) });
  if (path === '/api/v1/auth/refresh') return Response.json(TOKEN);
  if (path === '/api/v1/search')
    return Response.json({
      items: [
        {
          documentId: DOCUMENT.id,
          title: 'Page',
          snippet: 'hit',
          sourceBlockId: null,
          matchedBy: 'body',
          score: 1,
          updatedAt: DOCUMENT.updatedAt,
        },
      ],
      nextCursor: null,
    });
  if (path === `/api/v1/documents/${DOCUMENT.id}/content`)
    return Response.json({
      documentId: DOCUMENT.id,
      revision: 3,
      contentSchemaVersion: 7,
      view: url?.searchParams.get('view') ?? 'markdown',
      totalBlocks: 1,
      text: 'Hello',
      totalCharacters: 5,
      nextCursor: 'c1',
      hasMore: true,
      assetReferences: [],
    });
  if (path === `/api/v1/documents/${DOCUMENT.id}/blocks`)
    return Response.json({ documentId: DOCUMENT.id, revision: 3, contentSchemaVersion: 7, items: [] });
  if (path === `/api/v1/documents/${DOCUMENT.id}/versions`) return Response.json({ items: [], nextCursor: null });
  if (path === `/api/v1/documents/${DOCUMENT.id}/edits/compile`) return Response.json(COMPILED);
  if (path === `/api/v1/documents/${DOCUMENT.id}/changes/preview`)
    return Response.json({ ...CHANGE_RESULT, preview: true });
  if (path === `/api/v1/documents/${DOCUMENT.id}/changes`) return Response.json(CHANGE_RESULT);
  if (path === `/api/v1/documents/tree`) return Response.json({ items: [] });
  if (path === `/api/v1/documents/${DOCUMENT.id}`) return Response.json(DOCUMENT);
  return Response.json(
    { type: 'about:blank', title: 'Not found', status: 404, code: 'DOCUMENT_NOT_FOUND', detail: 'x' },
    { status: 404 },
  );
}

/** The SDK calls fetch in two shapes: auth requests use (url, init) and API requests
 * pass a single Request through the api-client. Normalize both before dispatching. */
async function mockFetch(input: unknown, init?: RequestInit): Promise<Response> {
  let url: URL;
  let method: string;
  let raw: string | undefined;
  if (typeof input === 'string' || input instanceof URL) {
    url = new URL(String(input));
    method = (init?.method ?? 'GET').toUpperCase();
    raw = typeof init?.body === 'string' && init.body ? init.body : undefined;
  } else {
    const request = input as Request;
    url = new URL(request.url);
    method = request.method;
    raw = method === 'GET' || method === 'HEAD' ? undefined : await request.clone().text();
  }
  return route(method, url.pathname, raw ? JSON.parse(raw) : undefined, url);
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'kb-cli-cmds-'));
  stderr = [];
  stdout = [];
  calls.length = 0;
  stderrWrite = process.stderr.write;
  stdoutWrite = process.stdout.write;
  process.stderr.write = ((chunk: unknown) => {
    stderr.push(String(chunk));
    return true;
  }) as typeof process.stderr.write;
  process.stdout.write = ((chunk: unknown) => {
    stdout.push(String(chunk));
    return true;
  }) as typeof process.stdout.write;
  vi.stubGlobal('fetch', vi.fn(mockFetch));
  await writeJsonAtomic(join(dir, 'config.json'), {
    version: 1,
    currentProfile: 'p',
    profiles: { p: { baseUrl: 'https://kb.example.test' } },
  });
  await writeJsonAtomic(join(dir, 'state', 'profiles', 'p', 'session.json'), {
    version: 1,
    origin: 'https://kb.example.test',
    state: 'active',
    identity: { userId: 'u1', workspaceId: 'w1' },
    refreshToken: 'r1',
    refreshExpiresAt: '2099-01-01T00:00:00.000Z',
  });
});
afterEach(async () => {
  process.stderr.write = stderrWrite;
  process.stdout.write = stdoutWrite;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await rm(dir, { recursive: true, force: true });
});

const lastJson = (): Record<string, unknown> => JSON.parse(stdout.join('')) as Record<string, unknown>;
const args = (rest: string[]) => ['--config-dir', dir, ...rest];

describe('read and search commands', () => {
  it('reads paged content and passes view, blockId and cursor', async () => {
    expect(
      await main(args(['docs', 'read', DOCUMENT.id, '--view', 'outline', '--block-id', 'p1', '--cursor', 'abc'])),
    ).toBe(0);
    expect(lastJson()).toMatchObject({
      ok: true,
      data: { documentId: DOCUMENT.id, revision: 3, view: 'outline', hasMore: true, nextCursor: 'c1' },
    });
    expect(calls.find(call => call.path.endsWith('/content'))?.query).toEqual({
      view: 'outline',
      blockId: 'p1',
      cursor: 'abc',
    });
  });

  it('searches and lists versions', async () => {
    expect(await main(args(['search', 'hello', '--limit', '5']))).toBe(0);
    expect(lastJson()).toMatchObject({ ok: true, data: { items: [{ snippet: 'hit' }] } });
    const search = calls.find(call => call.path === '/api/v1/search');
    expect(search?.method).toBe('GET');
    expect(await main(args(['docs', 'versions', DOCUMENT.id]))).toBe(0);
    expect(calls.some(call => call.path === `/api/v1/documents/${DOCUMENT.id}/versions`)).toBe(true);
  });

  it('maps 404 responses to exit code 5', async () => {
    expect(await main(args(['docs', 'get', '00000000-0000-4000-8000-00000000ffff']))).toBe(5);
    const error = JSON.parse(stderr.join('')) as { error: { code: string } };
    expect(error.error.code).toBe('not_found');
  });
});

describe('changes commands', () => {
  const edits = [{ type: 'replace_text', blockId: 'p1', find: 'old', replace: 'new' }];

  it('prepares from intent edits via compile, then writes the prepared change', async () => {
    const file = join(dir, 'edits.json');
    await writeFile(file, JSON.stringify(edits));
    const out = join(dir, 'prepared.json');
    expect(
      await main(args(['changes', 'prepare', DOCUMENT.id, '--base-revision', '3', '--file', file, '--out', out])),
    ).toBe(0);
    expect(calls.find(call => call.path.endsWith('/edits/compile'))?.body).toEqual({ baseRevision: 3, edits });
    expect(calls.some(call => call.path.endsWith('/changes'))).toBe(false);
    const prepared = lastJson() as {
      data: { request: { baseRevision: number; operations: unknown[]; idempotencyKey: string }; digest: string };
    };
    expect(prepared.data.request.baseRevision).toBe(3);
    expect(prepared.data.request.operations).toEqual(COMPILED.operations);
    expect(prepared.data.digest).toMatch(/^[0-9a-f]{64}$/);
    const written = JSON.parse(await readFile(out, 'utf8')) as { digest: string };
    expect(written.digest).toBe(prepared.data.digest);
  });

  it('rejects conflicting input files and honors --operations-file without compiling', async () => {
    const file = join(dir, 'edits.json');
    await writeFile(file, JSON.stringify(edits));
    expect(
      await main(
        args(['changes', 'prepare', DOCUMENT.id, '--base-revision', '3', '--file', file, '--operations-file', file]),
      ),
    ).toBe(2);
    expect(
      await main(
        args([
          'changes',
          'prepare',
          DOCUMENT.id,
          '--base-revision',
          '3',
          '--file',
          file,
          '--operations-file',
          join(dir, 'missing.json'),
        ]),
      ),
    ).toBe(2);
    stdout.length = 0;
    stderr.length = 0;
    calls.length = 0;
    const ops = join(dir, 'ops.json');
    await writeFile(ops, JSON.stringify(COMPILED.operations));
    expect(
      await main(args(['changes', 'prepare', DOCUMENT.id, '--base-revision', '3', '--operations-file', ops])),
    ).toBe(0);
    expect(calls.some(call => call.path.endsWith('/edits/compile'))).toBe(false);
    expect(calls.some(call => call.path.endsWith('/changes'))).toBe(false);
    const prepared = lastJson() as { data: { request: { baseRevision: number; operations: unknown[] } } };
    expect(prepared.data.request).toMatchObject({ baseRevision: 3, operations: COMPILED.operations });
  });

  it('previews without writing and commits with journal receipt', async () => {
    const file = join(dir, 'edits.json');
    await writeFile(file, JSON.stringify(edits));
    const out = join(dir, 'prepared.json');
    await main(args(['changes', 'prepare', DOCUMENT.id, '--base-revision', '3', '--file', file, '--out', out]));
    stdout.length = 0;
    stderr.length = 0;
    expect(await main(args(['changes', 'preview', '--file', out]))).toBe(0);
    expect(lastJson()).toMatchObject({ ok: true, data: { preview: true } });
    stdout.length = 0;
    stderr.length = 0;
    calls.length = 0;
    expect(await main(args(['changes', 'commit', '--file', out]))).toBe(0);
    expect(calls.find(call => call.path.endsWith('/changes'))?.body).toMatchObject({
      baseRevision: 3,
      operations: COMPILED.operations,
    });
    const journalDir = join(dir, 'state', 'profiles', 'p', 'journal');
    const journalFiles = await readdir(journalDir);
    expect(journalFiles).toHaveLength(1);
    const journalId = journalFiles[0]!.replace(/\.json$/, '');
    const receipt = JSON.parse(await readFile(join(journalDir, journalFiles[0]!), 'utf8')) as {
      succeededAt?: string;
      result?: unknown;
    };
    expect(receipt).toMatchObject({ succeededAt: expect.any(String), result: { document: { revision: 3 } } });

    stdout.length = 0;
    calls.length = 0;
    expect(await main(args(['changes', 'show', journalId]))).toBe(0);
    expect(lastJson()).toMatchObject({ data: { journalId, outcome: 'succeeded' } });
    stdout.length = 0;
    expect(await main(args(['changes', 'resume', journalId]))).toBe(0);
    expect(lastJson()).toMatchObject({ data: { replayed: false } });
    expect(calls.some(call => call.path.endsWith('/changes'))).toBe(false);
  });

  it('lists pending changes and resumes one by journal id', async () => {
    const file = join(dir, 'edits.json');
    await writeFile(file, JSON.stringify(edits));
    const out = join(dir, 'prepared.json');
    await main(args(['changes', 'prepare', DOCUMENT.id, '--base-revision', '3', '--file', file, '--out', out]));
    const prepared = JSON.parse(await readFile(out, 'utf8')) as Parameters<ReturnType<typeof fileJournal>['save']>[0];
    await fileJournal(join(dir, 'state', 'profiles', 'p', 'journal')).save(prepared);

    stdout.length = 0;
    expect(await main(args(['changes', 'pending']))).toBe(0);
    expect(lastJson()).toMatchObject({
      data: { items: [{ journalId: prepared.request.idempotencyKey, outcome: 'pending' }] },
    });
    stdout.length = 0;
    calls.length = 0;
    expect(await main(args(['changes', 'resume', prepared.request.idempotencyKey]))).toBe(0);
    expect(calls.some(call => call.path.endsWith('/changes'))).toBe(true);
  });

  it('reports malformed journal ids as usage errors', async () => {
    expect(await main(args(['changes', 'show', 'not-a-journal-id']))).toBe(2);
    expect(JSON.parse(stderr.join(''))).toMatchObject({ error: { code: 'usage' } });
  });

  it('maps revision conflicts to exit code 6', async () => {
    const file = join(dir, 'edits.json');
    await writeFile(file, JSON.stringify(edits));
    calls.length = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown, init?: RequestInit) => {
        const target =
          typeof input === 'string' || input instanceof URL ? new URL(String(input)) : new URL((input as Request).url);
        if (target.pathname.endsWith('/edits/compile'))
          return Response.json(
            {
              type: 'about:blank',
              title: 'Conflict',
              status: 409,
              code: 'DOCUMENT_REVISION_CONFLICT',
              detail: 'changed',
            },
            { status: 409 },
          );
        return mockFetch(input, init);
      }),
    );
    expect(await main(args(['changes', 'prepare', DOCUMENT.id, '--base-revision', '3', '--file', file]))).toBe(6);
    expect(JSON.parse(stderr.join(''))).toMatchObject({ ok: false, error: { code: 'conflict' } });
  });
});
