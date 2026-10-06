import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SdkError } from '@dontskb/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { main } from '../../src/cli.js';
import { captureWebUrl } from '../../src/presentation.js';

const captures = vi.hoisted(() => ({
  create: vi.fn(),
  previewDocument: vi.fn(),
  createDocument: vi.fn(),
  list: vi.fn(),
  get: vi.fn(),
  update: vi.fn(),
  trash: vi.fn(),
  restore: vi.fn(),
}));
vi.mock('../../src/client.js', () => ({
  openProfileClient: vi.fn(async () => ({ client: { captures }, baseUrl: 'https://kb.example.test/api/v1' })),
}));
const id = '00000000-0000-4000-8000-000000000001';
const op = '00000000-0000-4000-8000-000000000002';
const receipt = {
  captureId: id,
  revision: 1,
  previewStatus: 'unavailable',
  duplicateUrl: true,
  webPath: `/captures/${id}`,
};
let dir: string;
let stdout: string;
let stderr: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'cli-captures-'));
  stdout = '';
  stderr = '';
  vi.spyOn(process.stdout, 'write').mockImplementation(chunk => {
    stdout += String(chunk);
    return true;
  });
  vi.spyOn(process.stderr, 'write').mockImplementation(chunk => {
    stderr += String(chunk);
    return true;
  });
  captures.create.mockResolvedValue(receipt);
  captures.list.mockResolvedValue({ items: [], nextCursor: 'next' });
  captures.get.mockResolvedValue({ id, revision: 2 });
  for (const action of ['update', 'trash', 'restore'] as const) captures[action].mockResolvedValue(receipt);
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  await rm(dir, { recursive: true, force: true });
});
const run = (args: string[]) => main(['--config-dir', dir, ...args]);

describe('capture commands', () => {
  it('creates URL cards with repeated assets and one JSON receipt', async () => {
    expect(
      await run([
        'captures',
        'create',
        '--url',
        'https://example.com',
        '--note',
        '搜索参考',
        '--title',
        '标题',
        '--operation-id',
        op,
        '--asset-id',
        id,
        '--asset-id',
        op,
      ]),
    ).toBe(0);
    expect(captures.create).toHaveBeenCalledWith(
      {
        rawText: 'https://example.com',
        sourceUrl: 'https://example.com',
        source: 'cli',
        note: '搜索参考',
        userTitle: '标题',
        clientOperationId: op,
        assetIds: [id, op],
      },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(JSON.parse(stdout).data).toMatchObject({
      captureId: id,
      previewStatus: 'unavailable',
      duplicateUrl: true,
      webUrl: `https://kb.example.test/captures/${id}`,
    });
    expect(stderr).toContain(op);
  });
  it('preserves file input literally and generates a recoverable operation UUID', async () => {
    const file = join(dir, 'note.txt');
    const raw = '  想法\n$(touch nope) `whoami`\n';
    await writeFile(file, raw);
    expect(await run(['captures', 'create', '--text-file', file])).toBe(0);
    const body = captures.create.mock.calls[0]![0];
    expect(body.rawText).toBe(raw);
    expect(body.clientOperationId).toMatch(/^[0-9a-f-]{36}$/);
    expect(body.sourceUrl).toBeUndefined();
    expect(stderr).toContain(body.clientOperationId);
    expect(stdout).not.toContain(body.clientOperationId);
  });
  it('puts retry operation identity in unknown-outcome diagnostics', async () => {
    captures.create.mockRejectedValueOnce(new SdkError('unknown_outcome', 'Unconfirmed.'));
    expect(await run(['captures', 'create', '--url', 'https://example.com'])).toBe(7);
    const body = captures.create.mock.calls[0]![0];
    expect(stdout).toBe('');
    expect(stderr).toContain(body.clientOperationId);
    expect(stderr).toContain('same input');
    expect(stderr).toContain('unknown_outcome');
  });
  it.each([
    ['create'],
    ['create', '--url', 'https://example.com', '--text-file', '-'],
    ['create', '--text', 'forbidden'],
    ['create', 'long text'],
    ['create', '--url', 'file:///etc/passwd'],
    ['create', '--url', 'https://example.com', '--operation-id', 'bad'],
    ['create', '--url', 'https://example.com', ...Array.from({ length: 21 }, () => ['--asset-id', id]).flat()],
    ['update', id, '--base-revision', '1'],
    ...['0', '-1', '1.2', '1e2', '0x10', 'Infinity', '9007199254740992'].map(revision => [
      'trash',
      id,
      '--base-revision',
      revision,
    ]),
    ['list', '--kind', 'video'],
    ['list', '--source', 'ai'],
    ['list', '--limit', '101'],
    ['list', '--limit', '2.2'],
  ])('rejects invalid input %j before a request', async (...args) => {
    expect(await run(['captures', ...args])).toBe(2);
    expect(captures.create).not.toHaveBeenCalled();
    expect(captures.trash).not.toHaveBeenCalled();
  });
  it('passes all list filters and opaque cursor', async () => {
    expect(
      await run([
        'captures',
        'list',
        '--query',
        '中文：原样',
        '--kind',
        'quote',
        '--source',
        'extension',
        '--trashed',
        '--unorganized',
        '--cursor',
        'opaque',
        '--limit',
        '20',
      ]),
    ).toBe(0);
    expect(captures.list).toHaveBeenCalledWith(
      {
        query: '中文：原样',
        kind: 'quote',
        source: 'extension',
        trashed: true,
        unorganized: true,
        cursor: 'opaque',
        limit: 20,
      },
      expect.anything(),
    );
    expect(JSON.parse(stdout).data.nextCursor).toBe('next');
  });
  it('supports omitted versus explicit null title/note updates', async () => {
    expect(
      await run(['captures', 'update', id, '--base-revision', '2', '--title', 'null', '--note', '  新备注  ']),
    ).toBe(0);
    expect(captures.update).toHaveBeenCalledWith(
      id,
      { baseRevision: 2, userTitle: null, note: '  新备注  ' },
      expect.anything(),
    );
    expect(await run(['captures', 'update', id, '--base-revision', '2', '--note', 'null'])).toBe(0);
    expect(captures.update).toHaveBeenLastCalledWith(id, { baseRevision: 2, note: null }, expect.anything());
  });
  it.each(['get', 'trash', 'restore'] as const)('dispatches %s with its declared contract', async action => {
    expect(await run(['captures', action, id, ...(action === 'get' ? [] : ['--base-revision', '2'])])).toBe(0);
    if (action === 'get') expect(captures.get).toHaveBeenCalledWith(id, expect.anything());
    else expect(captures[action]).toHaveBeenCalledWith(id, { baseRevision: 2 }, expect.anything());
  });
});

describe('capture Web URL', () => {
  it('uses the app route and encodes an untrusted identifier as one path segment', () => {
    expect(captureWebUrl('https://kb.example.test/api/v1/', 'a/b?x=1#z')).toBe(
      'https://kb.example.test/captures/a%2Fb%3Fx%3D1%23z',
    );
  });
  it.each([
    'javascript:alert(1)',
    'https://user:secret@kb.example.test',
    'https://kb.example.test?token=secret',
    'https://kb.example.test#secret',
  ])('rejects unsafe base %s', base => {
    expect(() => captureWebUrl(base, id)).toThrow('Invalid capture server URL.');
  });
  it.each(['', '.', '..'])('rejects path traversal %s', value => {
    expect(() => captureWebUrl('https://kb.example.test', value)).toThrow('Invalid capture id.');
  });
});

it('requires a saved preview and commits only its original digest, operation id and payload', async () => {
  const preview = {
    captureId: id,
    captureRevision: 2,
    title: 'Review',
    markdown: 'Original',
    parentId: null,
    sourceUrl: null,
    digest: 'a'.repeat(64),
    clientOperationId: op,
  };
  captures.previewDocument.mockResolvedValue(preview);
  captures.createDocument.mockResolvedValue({
    captureId: id,
    documentId: 'new',
    captureRevision: 3,
    webPath: '/documents/new',
  });
  expect(await run(['captures', 'create-document', id])).not.toBe(0);
  expect(captures.createDocument).not.toHaveBeenCalled();
  const out = join(dir, 'preview.json');
  expect(await run(['captures', 'document-preview', id, '--base-revision', '2', '--out', out])).toBe(0);
  expect(JSON.parse(await readFile(out, 'utf8'))).toEqual({
    version: 1,
    baseUrl: 'https://kb.example.test/api/v1',
    preview,
  });
  expect(await run(['captures', 'create-document', id, '--preview-file', out])).toBe(0);
  expect(captures.createDocument).toHaveBeenCalledWith(
    id,
    {
      baseRevision: 2,
      title: 'Review',
      markdown: 'Original',
      parentId: null,
      digest: preview.digest,
      clientOperationId: op,
    },
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
  );
  await writeFile(out, JSON.stringify({ version: 1, baseUrl: 'https://different.test', preview }));
  expect(await run(['captures', 'create-document', id, '--preview-file', out])).not.toBe(0);
  expect(captures.createDocument).toHaveBeenCalledTimes(1);
});
