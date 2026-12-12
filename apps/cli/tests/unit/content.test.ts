import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { writeJsonAtomic } from '../../src/files.js';
import { profilePaths, main } from '../../src/cli.js';

let dir: string;
const operationId = '00000000-0000-4000-8000-000000000001';
const plan = {
  operationId,
  baseRevision: 3,
  operations: [{ type: 'replace_text', blockId: 'p', text: 'old', replacement: 'new', expectedOccurrences: 1 }],
};
const preview = {
  documentId: 'doc',
  baseRevision: 3,
  operationId,
  digest: 'a'.repeat(64),
  resultHash: 'b'.repeat(64),
  title: 'Title',
  changedBlockIds: ['p'],
  changedBlockCount: 1,
  truncated: false,
  warnings: [],
};
const receipt = {
  documentId: 'doc',
  operationId,
  baseRevision: 3,
  revision: 4,
  resultHash: preview.resultHash,
  changedBlockIds: ['p'],
  changedBlockCount: 1,
  truncated: false,
  replayed: false,
};
const ok = (data: unknown) => Response.json({ code: 'success', desc: 'ok', data });
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'content-cli-'));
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
    token: 'private-token',
    tokenType: 'Bearer',
    expiresAt: '2099-01-01T00:00:00Z',
    user: { id: 'owner', username: 'alice' },
  });
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});
function runner(fetcher: typeof fetch) {
  const output: string[] = [],
    errors: string[] = [];
  return {
    output,
    errors,
    run: (args: string[]) =>
      main(['--config-dir', dir, ...args], {
        fetch: fetcher,
        stdout: s => {
          output.push(s);
        },
        stderr: s => {
          errors.push(s);
        },
      }),
  };
}
async function prepare() {
  const file = join(dir, 'plan.json'),
    prepared = join(dir, 'prepared.json');
  await writeJsonAtomic(file, plan);
  const r = runner(async input =>
    new URL(input instanceof Request ? input.url : String(input)).pathname.endsWith('/auth/me')
      ? ok({ id: 'owner', username: 'alice' })
      : ok(preview),
  );
  expect(await r.run(['changes', 'prepare', 'doc', '--file', file, '--out', prepared])).toBe(0);
  return prepared;
}
it('reads bounded views and exact blocks rather than a whole-document Markdown endpoint', async () => {
  const calls: Request[] = [];
  const r = runner(async (input, init) => {
    calls.push(new Request(input, init));
    return ok({ text: 'bounded' });
  });
  expect(
    await r.run([
      'docs',
      'read',
      'doc',
      '--view',
      'outline',
      '--block-id',
      'p',
      '--limit',
      '256',
      '--cursor',
      'opaque',
    ]),
  ).toBe(0);
  expect(new URL(calls[0]!.url).pathname).toBe('/api/v1/documents/doc/content');
  expect(new URL(calls[0]!.url).searchParams.get('cursor')).toBe('opaque');
  expect(await r.run(['blocks', 'get', 'doc', '--block-id', 'p'])).toBe(0);
  expect(new URL(calls[1]!.url).pathname).toBe('/api/v1/documents/doc/blocks/p');
});
it('prepares a bound private file, validates it, and repeats exactly the same frozen commit', async () => {
  const file = await prepare();
  expect((await stat(file)).mode & 0o777).toBe(0o600);
  const bytes = await readFile(file, 'utf8');
  const value = JSON.parse(bytes);
  expect(value).toMatchObject({
    origin: 'https://java.example',
    userId: 'owner',
    documentId: 'doc',
    plan,
    digest: preview.digest,
  });
  expect(bytes).not.toContain('private-token');
  const commits: unknown[] = [];
  const r = runner(async (input, init) => {
    const request = new Request(input, init);
    if (request.url.endsWith('/auth/me')) return ok({ id: 'owner', username: 'alice' });
    commits.push(await request.json());
    return ok({ ...receipt, replayed: commits.length > 1 });
  });
  expect(await r.run(['changes', 'commit', '--file', file])).toBe(0);
  expect(await r.run(['changes', 'commit', '--file', file])).toBe(0);
  expect(commits).toEqual([
    { plan, digest: preview.digest },
    { plan, digest: preview.digest },
  ]);
  expect(await readFile(file, 'utf8')).toBe(bytes);
});
it.each(['plan', 'digest', 'extra'] as const)('rejects modified prepared %s before any request', async field => {
  const file = await prepare();
  const data = JSON.parse(await readFile(file, 'utf8'));
  if (field === 'plan') data.plan.operations[0].replacement = 'changed';
  if (field === 'digest') data.digest = 'c'.repeat(64);
  if (field === 'extra') data.unexpected = true;
  await writeJsonAtomic(file, data);
  const fetcher = vi.fn();
  const r = runner(fetcher);
  expect(await r.run(['changes', 'commit', '--file', file])).toBe(2);
  expect(fetcher).not.toHaveBeenCalled();
});
it('rejects a different current account before sending a plan', async () => {
  const file = await prepare();
  const requests: Request[] = [];
  const r = runner(async (input, init) => {
    requests.push(new Request(input, init));
    return ok({ id: 'someone-else', username: 'other' });
  });
  expect(await r.run(['changes', 'commit', '--file', file])).toBe(2);
  expect(requests).toHaveLength(1);
  expect(requests[0]!.url).toMatch(/\/auth\/me$/);
});
it.each(['network', 'server'] as const)(
  'preserves original prepared and reports unknown after %s failure',
  async kind => {
    const file = await prepare();
    const bytes = await readFile(file, 'utf8');
    const r = runner(async input => {
      if (String(input instanceof Request ? input.url : input).endsWith('/auth/me'))
        return ok({ id: 'owner', username: 'alice' });
      if (kind === 'network') throw new TypeError('fetch failed');
      return Response.json({ code: 'internal_error', desc: 'busy', data: null }, { status: 503 });
    });
    expect(await r.run(['changes', 'commit', '--file', file])).toBe(7);
    expect(r.errors.join('')).toContain('outcome_unknown');
    expect(r.errors.join('')).toContain('unknown');
    expect(await readFile(file, 'utf8')).toBe(bytes);
  },
);
it('uses media block snapshot revision and server metadata while preserving presentation fields', async () => {
  const requests: Request[] = [];
  const r = runner(async (input, init) => {
    const req = new Request(input, init);
    requests.push(req);
    if (req.url.endsWith('/auth/me')) return ok({ id: 'owner', username: 'alice' });
    if (req.url.endsWith('/blocks/p'))
      return ok({
        documentId: 'doc',
        revision: 3,
        schemaVersion: 4,
        parentBlockId: null,
        node: {
          type: 'assetImage',
          attrs: { blockId: 'p', assetId: 'old', alt: 'keep', widthPercent: 60, alignment: 'right' },
        },
      });
    if (req.url.endsWith('/assets/new'))
      return ok({
        id: 'new',
        fileName: 'real.png',
        contentType: 'image/png',
        size: 42,
        sha256: 'c'.repeat(64),
        createdAt: '2026-01-01T00:00:00Z',
      });
    const payload = await req.json();
    return ok({ ...preview, operationId: payload.operationId });
  });
  const file = join(dir, 'media.json');
  expect(await r.run(['media', 'prepare', 'doc', '--block-id', 'p', '--asset-id', 'new', '--out', file])).toBe(0);
  const prepared = JSON.parse(await readFile(file, 'utf8'));
  expect(prepared.plan.baseRevision).toBe(3);
  expect(prepared.plan.operations[0]).toMatchObject({
    type: 'set_attributes',
    blockId: 'p',
    attributes: { assetId: 'new', filename: 'real.png', mimeType: 'image/png', size: 42 },
  });
  expect(requests.some(req => req.url.endsWith('/edits/commit'))).toBe(false);
});
it('exposes generated authoritative edit schema without requiring login', async () => {
  const fetcher = vi.fn();
  const r = runner(fetcher);
  expect(await r.run(['schema', 'edits'])).toBe(0);
  expect(r.output.join('')).toContain('ContentEditPlan');
  expect(r.output.join('')).toContain('replace_text');
  expect(fetcher).not.toHaveBeenCalled();
});
it.each([
  { ...plan, unexpected: true },
  { ...plan, operations: [{ ...plan.operations[0], unexpected: true }] },
  {
    ...plan,
    operations: [
      { type: 'replace_block', blockId: 'p', node: { type: 'paragraph', attrs: { blockId: 'p', unexpected: true } } },
    ],
  },
  { ...plan, operations: [{ type: 'delete_blocks', blockIds: 'p' }] },
  { ...plan, operations: [] },
])('rejects malformed plans before contacting the server', async value => {
  const file = join(dir, 'invalid.json');
  await writeJsonAtomic(file, value);
  const fetcher = vi.fn(),
    r = runner(fetcher);
  expect(await r.run(['changes', 'prepare', 'doc', '--file', file])).toBe(2);
  expect(fetcher).not.toHaveBeenCalled();
});
it('refuses a different server before even querying its identity', async () => {
  const file = await prepare(),
    fetcher = vi.fn(),
    r = runner(fetcher);
  expect(await r.run(['--server', 'https://other.example', 'changes', 'commit', '--file', file])).toBe(2);
  expect(fetcher).not.toHaveBeenCalled();
});
it('accepts operation arrays with explicit revision and keeps a changed re-preview out of commit', async () => {
  const file = join(dir, 'operations.json'),
    prepared = join(dir, 'prepared.json');
  await writeJsonAtomic(file, plan.operations);
  const r = runner(async input =>
    String(input instanceof Request ? input.url : input).endsWith('/auth/me')
      ? ok({ id: 'owner', username: 'alice' })
      : ok(preview),
  );
  expect(
    await r.run([
      'changes',
      'prepare',
      'doc',
      '--file',
      file,
      '--base-revision',
      '3',
      '--operation-id',
      operationId,
      '--out',
      prepared,
    ]),
  ).toBe(0);
  const previewRun = runner(async input =>
    String(input instanceof Request ? input.url : input).endsWith('/auth/me')
      ? ok({ id: 'owner', username: 'alice' })
      : ok({ ...preview, digest: 'c'.repeat(64) }),
  );
  expect(await previewRun.run(['changes', 'preview', '--file', prepared])).toBe(2);
});
it('leaves cursor-bound view and limit unspecified when continuing with only a cursor', async () => {
  const requests: Request[] = [];
  const r = runner(async (input, init) => {
    requests.push(new Request(input, init));
    return ok({ text: 'next' });
  });
  expect(await r.run(['docs', 'read', 'doc', '--cursor', 'bound-to-markdown-limit-256'])).toBe(0);
  const params = new URL(requests[0]!.url).searchParams;
  expect(params.get('cursor')).toBe('bound-to-markdown-limit-256');
  expect(params.has('view')).toBe(false);
  expect(params.has('limit')).toBe(false);
});

it('keeps the original operation ID and private plan when a successful receipt belongs to another edit', async () => {
  const file = await prepare();
  const bytes = await readFile(file, 'utf8');
  const r = runner(async input =>
    String(input instanceof Request ? input.url : input).endsWith('/auth/me')
      ? ok({ id: 'owner', username: 'alice' })
      : ok({ ...receipt, resultHash: 'c'.repeat(64) }),
  );
  expect(await r.run(['changes', 'commit', '--file', file])).toBe(7);
  expect(JSON.parse(r.errors.join('')).error).toMatchObject({
    code: 'outcome_unknown',
    outcome: 'unknown',
    operationId,
    retryable: true,
  });
  expect(r.output).toHaveLength(0);
  expect(await readFile(file, 'utf8')).toBe(bytes);
});

it('looks up an operation without loading configuration and includes only the referenced schemas', async () => {
  await writeFile(profilePaths(dir, 'default').config, 'malformed config');
  const fetcher = vi.fn();
  const r = runner(fetcher);
  expect(await r.run(['schema', 'edits', '--operation', 'replace_text'])).toBe(0);
  const focus = JSON.parse(r.output.join('')).data;
  expect(focus.operation).toEqual({ $ref: '#/components/schemas/ReplaceTextEdit' });
  expect(Object.keys(focus.components.schemas)).toEqual(['ReplaceTextEdit']);
  expect(focus.components.schemas.ReplaceTextEdit.properties.expectedOccurrences).toMatchObject({ minimum: 1 });
  const nodes = runner(fetcher);
  expect(await nodes.run(['schema', 'edits', '--operation', 'insert_blocks'])).toBe(0);
  const { components } = JSON.parse(nodes.output.join('')).data;
  expect(components.schemas.EditorParagraph).toBeDefined();
  expect(components.schemas.ContentEditCommitRequest).toBeUndefined();
  for (const [, name] of JSON.stringify(components).matchAll(/#\/components\/schemas\/(\w+)/g)) {
    expect(Object.hasOwn(components.schemas, name!)).toBe(true);
  }
  expect(fetcher).not.toHaveBeenCalled();
});

it('returns the public operation names for an unknown type', async () => {
  const r = runner(vi.fn());
  expect(await r.run(['schema', 'edits', '--operation', 'constructor'])).toBe(2);
  expect(JSON.parse(r.errors.join('')).error.nextAction).toContain('replace_text');
});

it.each([
  [{ type: 'replace_text', blockId: 'p', text: 'private text' }, 'replacement'],
  [{ ...plan.operations[0], expectedOccurrences: 0 }, 'expectedOccurrences'],
  [{ ...plan.operations[0], blockId: 'not valid' }, 'blockId'],
])('points to the first invalid field and the relevant command without leaking input (%#)', async (bad, field) => {
  const file = join(dir, 'operations.json');
  await writeJsonAtomic(file, { ...plan, operations: [...plan.operations, bad] });
  const fetcher = vi.fn();
  const r = runner(fetcher);
  expect(await r.run(['changes', 'prepare', 'doc', '--file', file])).toBe(2);
  expect(JSON.parse(r.errors.join('')).error).toMatchObject({
    path: 'operations[1].' + field,
    nextAction: 'dontskb schema edits --operation replace_text',
  });
  expect(r.errors.join('')).not.toContain('private text');
  expect(fetcher).not.toHaveBeenCalled();
});

it('does not print parser excerpts from a malformed plan or profile', async () => {
  const file = join(dir, 'bad-plan.json');
  const fetcher = vi.fn();
  await writeFile(file, 'private-input-is-not-json');
  const r = runner(fetcher);
  expect(await r.run(['changes', 'prepare', 'doc', '--file', file])).toBe(2);
  await writeFile(profilePaths(dir, 'default').config, 'private-config-is-not-json');
  expect(await r.run(['config', 'list'])).toBe(2);
  expect(r.errors.join('')).not.toContain('private-');
  expect(r.errors.join('')).toContain('JSON');
  expect(fetcher).not.toHaveBeenCalled();
});
