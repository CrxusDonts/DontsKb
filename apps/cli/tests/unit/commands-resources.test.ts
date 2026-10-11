import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { main } from '../../src/cli.js';
import * as fileModule from '../../src/files.js';
import { writeJsonAtomic } from '../../src/files.js';

let dir: string;
let stderr: string[];
let stdout: string[];
let stderrWrite: typeof process.stderr.write;
let stdoutWrite: typeof process.stdout.write;
const calls: { method: string; path: string; body?: unknown }[] = [];

const TOKEN = {
  accessToken: 'test-access',
  refreshToken: 'r2',
  expiresIn: 600,
  refreshExpiresAt: '2099-01-02T00:00:00.000Z',
};
const DOCUMENT_ID = '00000000-0000-4000-8000-00000000000d';
const DOCUMENT = {
  id: DOCUMENT_ID,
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
  documentId: DOCUMENT_ID,
  baseRevision: 3,
  contentSchemaVersion: 7,
  title: null,
  operations: [{ type: 'updateBlockAttributes', blockId: 'b1', attributes: { alt: 'x' } }],
  warnings: [],
};
const GRANT_EXPIRES = '2099-01-01T00:00:00.000Z';
const BLOCK: { type: string; attrs: Record<string, unknown> } = { type: 'paragraph', attrs: { blockId: 'b1' } };

/** Upload grants are assigned in order; a grant id in failPutFor fails its object PUT with 500. */
let uploadCount = 0;
let loseCreateResponse = false;
const initiated = new Map<number, { filename: string; mimeType: string; size: number }>();
let failPutFor = new Set<number>();
const assetId = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let accessKnown = new Set<string>();

function route(method: string, path: string, body: unknown, url?: URL): Response {
  const query = url && [...url.searchParams].length > 0 ? Object.fromEntries(url.searchParams) : undefined;
  calls.push({ method, path, ...(query ? { query } : {}), ...(method === 'GET' ? {} : { body }) });
  if (path === '/api/v1/documents' && method === 'POST') {
    if (loseCreateResponse) throw new TypeError('lost response');
    return Response.json({ ...DOCUMENT, ...(body as object), revision: 1 });
  }
  if (path === '/api/v1/auth/me') return Response.json({ userId: 'u1', workspaceId: 'w1' });
  if (path === '/api/v1/auth/refresh') return Response.json(TOKEN);
  if (path === '/api/v1/assets/config') return Response.json({ directUpload: true });
  if (path === '/api/v1/assets/uploads' && method === 'POST') {
    uploadCount += 1;
    initiated.set(uploadCount, body as { filename: string; mimeType: string; size: number });
    return Response.json({
      assetId: assetId(uploadCount),
      uploadUrl: `https://object.example.test/put-${uploadCount}`,
      method: 'PUT',
      headers: { 'if-none-match': '*' },
      expiresAt: GRANT_EXPIRES,
    });
  }
  if (url?.host === 'object.example.test') {
    const n = Number(path.replace('/put-', ''));
    if (failPutFor.has(n))
      return Response.json(
        { type: 'about:blank', title: 'err', status: 500, code: 'STORAGE', detail: 'x' },
        { status: 500 },
      );
    return new Response(null, { status: 200 });
  }
  const complete = path.match(/^\/api\/v1\/assets\/uploads\/([^/]+)\/complete$/);
  if (complete && method === 'POST') {
    const granted = [...initiated.entries()].find(([key]) => assetId(key) === complete[1]);
    const meta = granted?.[1] ?? { filename: 'x', mimeType: 'application/octet-stream', size: 0 };
    accessKnown.add(complete[1]!);
    return Response.json({ id: complete[1], ...meta, sha256: 'f'.repeat(64), createdAt: '2026-01-01T00:00:00.000Z' });
  }
  if (path === '/api/v1/assets/access' && method === 'POST') {
    const ids = (body as { assetIds: string[] }).assetIds.filter(id => accessKnown.has(id));
    return Response.json({
      assets: ids.map(id => ({ id, url: `/api/v1/assets/${id}/content`, expiresAt: GRANT_EXPIRES })),
    });
  }
  const content = path.match(/^\/api\/v1\/assets\/([^/]+)\/content$/);
  if (content && method === 'GET') {
    const bytes =
      content[1]!.endsWith('a002') || content[1]!.endsWith('002')
        ? new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])
        : new TextEncoder().encode('<mxfile/>');
    return new Response(bytes as unknown as BodyInit, { status: 200 });
  }
  if (path === `/api/v1/documents/${DOCUMENT_ID}/edits/compile`) return Response.json(COMPILED);
  if (path === `/api/v1/documents/${DOCUMENT_ID}/content`)
    return Response.json({
      documentId: DOCUMENT_ID,
      revision: 3,
      contentSchemaVersion: 7,
      view: 'blocks',
      totalBlocks: 1,
      items: [{ blockId: 'b1', parentBlockId: null, block: BLOCK }],
      hasMore: false,
      assetReferences: [],
    });
  if (path === `/api/v1/documents/${DOCUMENT_ID}`) return Response.json(DOCUMENT);
  return Response.json(
    { type: 'about:blank', title: 'Not found', status: 404, code: 'DOCUMENT_NOT_FOUND', detail: 'x' },
    { status: 404 },
  );
}

async function mockFetch(input: unknown, init?: RequestInit): Promise<Response> {
  let url: URL;
  let verb: string;
  let raw: string | undefined;
  if (typeof input === 'string' || input instanceof URL) {
    url = new URL(String(input));
    verb = (init?.method ?? 'GET').toUpperCase();
    raw = typeof init?.body === 'string' && init.body ? init.body : undefined;
  } else {
    const request = input as Request;
    url = new URL(request.url);
    verb = request.method;
    raw = verb === 'GET' || verb === 'HEAD' ? undefined : await request.clone().text();
  }
  return route(verb, url.pathname, raw ? JSON.parse(raw) : undefined, url);
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'kb-cli-res-cmds-'));
  stderr = [];
  stdout = [];
  calls.length = 0;
  uploadCount = 0;
  loseCreateResponse = false;
  initiated.clear();
  failPutFor = new Set();
  accessKnown = new Set();
  BLOCK.type = 'paragraph';
  BLOCK.attrs = { blockId: 'b1' };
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
const errorJson = (): { error: { code: string } } => JSON.parse(stderr.join('')) as { error: { code: string } };
const args = (rest: string[]) => ['--config-dir', dir, ...rest];
const compileCalls = () => calls.filter(call => call.path.endsWith('/edits/compile'));
const uploadCalls = () => calls.filter(call => call.path === '/api/v1/assets/uploads');
const cacheFile = () => join(dir, 'state', 'profiles', 'p', 'asset-cache.json');

async function writePng(name: string): Promise<string> {
  const path = join(dir, name);
  await writeFile(path, new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]));
  return path;
}

describe('images commands', () => {
  it('inserts an image: revision check, single upload, compiled intent, prepared change', async () => {
    const pic = await writePng('pic.png');
    const out = join(dir, 'prepared.json');
    expect(
      await main(
        args([
          'images',
          'insert',
          DOCUMENT_ID,
          '--file',
          pic,
          '--base-revision',
          '3',
          '--after-block-id',
          'p1',
          '--alt',
          'A photo',
          '--width-percent',
          '80',
          '--alignment',
          'center',
          '--out',
          out,
        ]),
      ),
    ).toBe(0);
    expect(compileCalls()).toHaveLength(1);
    expect(compileCalls()[0]!.body).toEqual({
      baseRevision: 3,
      edits: [
        {
          type: 'insert',
          afterBlockId: 'p1',
          blocks: [
            {
              type: 'assetImage',
              attrs: {
                assetId: assetId(1),
                filename: 'pic.png',
                mimeType: 'image/png',
                size: 11,
                alt: 'A photo',
                widthPercent: 80,
                alignment: 'center',
              },
            },
          ],
        },
      ],
    });
    expect(uploadCalls()).toHaveLength(1);
    expect(calls.some(call => call.path === `/api/v1/documents/${DOCUMENT_ID}/changes`)).toBe(false);
    const prepared = lastJson() as { data: { baseRevision: number; digest: string; request?: unknown } };
    expect(prepared.data.baseRevision).toBe(3);
    expect(prepared.data.request).toBeUndefined();
    expect(JSON.parse(await readFile(out, 'utf8'))).toMatchObject({ digest: prepared.data.digest });
    await expect(readFile(cacheFile(), 'utf8')).resolves.toContain(assetId(1));
  });

  it('reuses the cached asset on a second insert without uploading again', async () => {
    const pic = await writePng('pic.png');
    expect(
      await main(
        args(['images', 'insert', DOCUMENT_ID, '--file', pic, '--base-revision', '3', '--after-block-id', 'p1']),
      ),
    ).toBe(0);
    expect(
      await main(
        args([
          'images',
          'insert',
          DOCUMENT_ID,
          '--file',
          pic,
          '--base-revision',
          '3',
          '--parent-block-id',
          'p0',
          '--at',
          'end',
        ]),
      ),
    ).toBe(0);
    expect(uploadCalls()).toHaveLength(1);
    expect(compileCalls()).toHaveLength(2);
    expect(
      (compileCalls()[1]!.body as { edits: { blocks: { attrs: { assetId: string } }[] }[] }).edits[0]!.blocks[0]!.attrs
        .assetId,
    ).toBe(assetId(1));
  });

  it('rejects stale revisions, missing anchors and non-image files before uploading', async () => {
    const pic = await writePng('pic.png');
    expect(
      await main(
        args(['images', 'insert', DOCUMENT_ID, '--file', pic, '--base-revision', '2', '--after-block-id', 'p1']),
      ),
    ).toBe(6);
    expect(errorJson().error.code).toBe('conflict');
    expect(uploadCalls()).toHaveLength(0);
    expect(await main(args(['images', 'insert', DOCUMENT_ID, '--file', pic, '--base-revision', '3']))).toBe(2);
    expect(uploadCalls()).toHaveLength(0);
    const text = join(dir, 'note.txt');
    await writeFile(text, 'hello');
    expect(
      await main(
        args(['images', 'insert', DOCUMENT_ID, '--file', text, '--base-revision', '3', '--after-block-id', 'p1']),
      ),
    ).toBe(2);
    expect(uploadCalls()).toHaveLength(0);
  });

  it('replaces only after confirming the target block is an image', async () => {
    const pic = await writePng('pic.png');
    expect(
      await main(args(['images', 'replace', DOCUMENT_ID, '--block-id', 'b1', '--file', pic, '--base-revision', '3'])),
    ).toBe(2);
    expect(uploadCalls()).toHaveLength(0);
    BLOCK.type = 'assetImage';
    expect(
      await main(args(['images', 'replace', DOCUMENT_ID, '--block-id', 'b1', '--file', pic, '--base-revision', '3'])),
    ).toBe(0);
    expect(compileCalls()[0]!.body).toEqual({
      baseRevision: 3,
      edits: [{ type: 'set_image', blockId: 'b1', assetId: assetId(1) }],
    });
    expect(uploadCalls()).toHaveLength(1);
  });

  it('updates display attributes without uploading', async () => {
    expect(
      await main(
        args(['images', 'update', DOCUMENT_ID, '--block-id', 'b1', '--base-revision', '3', '--width-percent', '50']),
      ),
    ).toBe(0);
    expect(uploadCalls()).toHaveLength(0);
    expect(compileCalls()[0]!.body).toEqual({
      baseRevision: 3,
      edits: [{ type: 'set_attributes', blockId: 'b1', attributes: { widthPercent: 50 } }],
    });
    expect(await main(args(['images', 'update', DOCUMENT_ID, '--block-id', 'b1', '--base-revision', '3']))).toBe(2);
    expect(
      await main(
        args(['images', 'update', DOCUMENT_ID, '--block-id', 'b1', '--base-revision', '3', '--width-percent', '10']),
      ),
    ).toBe(2);
    expect(
      await main(args(['images', 'update', DOCUMENT_ID, '--block-id', 'b1', '--base-revision', '3', '--alt', ''])),
    ).toBe(2);
  });
});

describe('attachments commands', () => {
  it('replaces attachment fields while leaving presentation attributes to the server', async () => {
    const file = join(dir, 'note.txt');
    await writeFile(file, 'attachment bytes');
    expect(
      await main(
        args(['attachments', 'replace', DOCUMENT_ID, '--block-id', 'b1', '--file', file, '--base-revision', '3']),
      ),
    ).toBe(2);
    BLOCK.type = 'attachment';
    BLOCK.attrs = { blockId: 'b1', assetId: 'old', filename: 'old.txt', mimeType: 'text/plain', size: 9, alt: 'keep' };
    expect(
      await main(
        args(['attachments', 'replace', DOCUMENT_ID, '--block-id', 'b1', '--file', file, '--base-revision', '3']),
      ),
    ).toBe(0);
    expect(compileCalls()[0]!.body).toEqual({
      baseRevision: 3,
      edits: [
        {
          type: 'set_attributes',
          blockId: 'b1',
          attributes: { assetId: assetId(1), filename: 'note.txt', mimeType: 'text/plain', size: 16 },
        },
      ],
    });
  });

  it('inserts an attachment block from an uploaded file', async () => {
    const file = join(dir, 'report.pdf');
    await writeFile(file, new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 1]));
    expect(
      await main(
        args(['attachments', 'insert', DOCUMENT_ID, '--file', file, '--base-revision', '3', '--before-block-id', 'p1']),
      ),
    ).toBe(0);
    expect(uploadCalls()).toHaveLength(1);
    expect(compileCalls()[0]!.body).toEqual({
      baseRevision: 3,
      edits: [
        {
          type: 'insert',
          beforeBlockId: 'p1',
          blocks: [
            {
              type: 'attachment',
              attrs: { assetId: assetId(1), filename: 'report.pdf', mimeType: 'application/pdf', size: 6 },
            },
          ],
        },
      ],
    });
  });
});

describe('diagrams commands', () => {
  let source: string;
  let preview: string;

  beforeEach(async () => {
    source = join(dir, 'diagram.drawio');
    preview = join(dir, 'preview.png');
    await writeFile(source, '<mxfile><diagram name="Page-1"/></mxfile>');
    await writeFile(preview, new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9]));
  });

  it('inserts a diagram pair and rejects wrong source/preview types', async () => {
    expect(
      await main(
        args([
          'diagrams',
          'insert',
          DOCUMENT_ID,
          '--source',
          source,
          '--preview',
          preview,
          '--base-revision',
          '3',
          '--after-block-id',
          'p1',
          '--title',
          '架构',
        ]),
      ),
    ).toBe(0);
    expect(uploadCalls()).toHaveLength(2);
    expect(compileCalls()[0]!.body).toEqual({
      baseRevision: 3,
      edits: [
        {
          type: 'insert',
          afterBlockId: 'p1',
          blocks: [
            { type: 'diagram', attrs: { sourceAssetId: assetId(1), previewAssetId: assetId(2), title: '架构' } },
          ],
        },
      ],
    });
    await writeFile(source, new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    expect(
      await main(
        args([
          'diagrams',
          'insert',
          DOCUMENT_ID,
          '--source',
          source,
          '--preview',
          preview,
          '--base-revision',
          '3',
          '--after-block-id',
          'p1',
        ]),
      ),
    ).toBe(2);
    expect(uploadCalls()).toHaveLength(2);
  });

  it('replaces a diagram only when the block is a diagram', async () => {
    expect(
      await main(
        args([
          'diagrams',
          'replace',
          DOCUMENT_ID,
          '--block-id',
          'b1',
          '--source',
          source,
          '--preview',
          preview,
          '--base-revision',
          '3',
        ]),
      ),
    ).toBe(2);
    BLOCK.type = 'diagram';
    expect(
      await main(
        args([
          'diagrams',
          'replace',
          DOCUMENT_ID,
          '--block-id',
          'b1',
          '--source',
          source,
          '--preview',
          preview,
          '--base-revision',
          '3',
        ]),
      ),
    ).toBe(0);
    expect(compileCalls()[0]!.body).toEqual({
      baseRevision: 3,
      edits: [{ type: 'set_diagram', blockId: 'b1', sourceAssetId: assetId(1), previewAssetId: assetId(2) }],
    });
  });

  it('never re-uploads a known source after a failed preview upload', async () => {
    failPutFor = new Set([2]);
    expect(
      await main(
        args([
          'diagrams',
          'insert',
          DOCUMENT_ID,
          '--source',
          source,
          '--preview',
          preview,
          '--base-revision',
          '3',
          '--after-block-id',
          'p1',
        ]),
      ),
    ).not.toBe(0);
    expect(compileCalls()).toHaveLength(0);
    await expect(readFile(cacheFile(), 'utf8')).resolves.toContain(assetId(1));
    failPutFor = new Set();
    expect(
      await main(
        args([
          'diagrams',
          'insert',
          DOCUMENT_ID,
          '--source',
          source,
          '--preview',
          preview,
          '--base-revision',
          '3',
          '--after-block-id',
          'p1',
        ]),
      ),
    ).toBe(0);
    // Only the preview is uploaded again: grant #3 (the failed grant #2 never completed).
    expect(uploadCalls()).toHaveLength(3);
    expect(compileCalls()[0]!.body).toEqual({
      baseRevision: 3,
      edits: [
        {
          type: 'insert',
          afterBlockId: 'p1',
          blocks: [{ type: 'diagram', attrs: { sourceAssetId: assetId(1), previewAssetId: assetId(3) } }],
        },
      ],
    });
  });

  it('accepts an already-uploaded asset ID pair instead of files', async () => {
    expect(
      await main(
        args([
          'diagrams',
          'insert',
          DOCUMENT_ID,
          '--source-asset-id',
          assetId(1),
          '--preview-asset-id',
          assetId(2),
          '--base-revision',
          '3',
          '--after-block-id',
          'p1',
        ]),
      ),
    ).toBe(0);
    expect(uploadCalls()).toHaveLength(0);
    expect(compileCalls()[0]!.body).toEqual({
      baseRevision: 3,
      edits: [
        {
          type: 'insert',
          afterBlockId: 'p1',
          blocks: [{ type: 'diagram', attrs: { sourceAssetId: assetId(1), previewAssetId: assetId(2) } }],
        },
      ],
    });
  });

  it('updates diagram presentation without touching the source', async () => {
    expect(
      await main(
        args([
          'diagrams',
          'update',
          DOCUMENT_ID,
          '--block-id',
          'b1',
          '--base-revision',
          '3',
          '--title',
          '新标题',
          '--alignment',
          'center',
        ]),
      ),
    ).toBe(0);
    expect(uploadCalls()).toHaveLength(0);
    expect(compileCalls()[0]!.body).toEqual({
      baseRevision: 3,
      edits: [{ type: 'set_attributes', blockId: 'b1', attributes: { title: '新标题', alignment: 'center' } }],
    });
  });

  it('downloads source and preview of a diagram block', async () => {
    BLOCK.type = 'diagram';
    const sourceId = assetId(1);
    const previewId = assetId(2);
    BLOCK.attrs = {
      blockId: 'b1',
      sourceAssetId: sourceId,
      previewAssetId: previewId,
      title: '架构',
      widthPercent: 80,
    };
    accessKnown = new Set([sourceId, previewId]);
    const outDir = join(dir, 'download');
    expect(await main(args(['diagrams', 'download', DOCUMENT_ID, '--block-id', 'b1', '--dir', outDir]))).toBe(0);
    expect(await readFile(join(outDir, 'b1-source.xml'), 'utf8')).toBe('<mxfile/>');
    expect(new Uint8Array(await readFile(join(outDir, 'b1-preview.png')))).toEqual(
      new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]),
    );
    expect(lastJson()).toMatchObject({
      ok: true,
      data: { blockId: 'b1', title: '架构', source: { assetId: sourceId }, preview: { assetId: previewId } },
    });
  });
});

describe('assets commands', () => {
  it('uploads a file and registers a known asset id without uploading', async () => {
    const pic = await writePng('pic.png');
    expect(await main(args(['assets', 'upload', pic]))).toBe(0);
    expect(uploadCalls()).toHaveLength(1);
    expect(lastJson()).toMatchObject({ ok: true, data: { id: assetId(1), mimeType: 'image/png' } });
    accessKnown = new Set([assetId(9)]);
    expect(await main(args(['assets', 'upload', pic, '--asset-id', assetId(9)]))).toBe(0);
    expect(uploadCalls()).toHaveLength(1);
    await expect(readFile(cacheFile(), 'utf8')).resolves.toContain(assetId(9));
    expect(await main(args(['assets', 'upload', pic, '--asset-id', assetId(8)]))).toBe(5);
  });

  it('downloads an asset to a file', async () => {
    accessKnown = new Set([assetId(1)]);
    const out = join(dir, 'bytes.bin');
    expect(await main(args(['assets', 'download', assetId(1), '--out', out]))).toBe(0);
    expect(await readFile(out, 'utf8')).toBe('<mxfile/>');
    expect(lastJson()).toMatchObject({ ok: true, data: { assetId: assetId(1) } });
  });
});

const htmlFile = async () => {
  const file = join(dir, 'report.html');
  await writeFile(file, '<title>AI report</title><script>window.test = 1</script>');
  return file;
};

describe('HTML commands', () => {
  it('prepares an HTML insertion with defaults, caches the immutable source and never commits', async () => {
    const file = await htmlFile();
    const command = ['html', 'insert', DOCUMENT_ID, '--file', file, '--base-revision', '3', '--at', 'end'];
    expect(await main(args(command))).toBe(0);
    expect(compileCalls()[0]?.body).toMatchObject({
      baseRevision: 3,
      edits: [
        {
          type: 'insert',
          at: 'end',
          blocks: [
            {
              type: 'htmlEmbed',
              attrs: { title: 'report', mimeType: 'text/html', caption: null, height: 420, externalResources: true },
            },
          ],
        },
      ],
    });
    stdout.length = 0;
    expect(await main(args(command))).toBe(0);
    expect(uploadCalls()).toHaveLength(1);
    expect(calls.some(call => call.path.endsWith('/changes') || call.path === '/api/v1/documents')).toBe(false);
  });

  it('uses the filename for an actual content.html file instead of the unnamed-stdin title', async () => {
    const file = join(dir, 'content.html');
    await writeFile(file, '<h1>Report</h1>');
    expect(await main(args(['html', 'create', '--file', file]))).toBe(0);
    expect(calls.find(call => call.path === '/api/v1/documents')?.body).toMatchObject({ title: 'content' });
  });

  it('replaces only asset metadata while retaining the original block and display settings', async () => {
    BLOCK.type = 'htmlEmbed';
    BLOCK.attrs = {
      blockId: 'b1',
      assetId: assetId(99),
      title: 'User title',
      caption: 'Keep',
      height: 700,
      externalResources: false,
    };
    const file = await htmlFile();
    expect(
      await main(args(['html', 'replace', DOCUMENT_ID, '--block-id', 'b1', '--file', file, '--base-revision', '3'])),
    ).toBe(0);
    const body = compileCalls()[0]?.body as {
      edits: { type: string; blockId: string; attributes: Record<string, unknown> }[];
    };
    expect(body.edits[0]).toMatchObject({
      type: 'set_attributes',
      blockId: 'b1',
      attributes: { assetId: assetId(1), mimeType: 'text/html' },
    });
    expect(body.edits[0]?.attributes).not.toHaveProperty('title');
    expect(body.edits[0]?.attributes).not.toHaveProperty('height');
  });

  it('updates display fields without uploading, including clearing a caption', async () => {
    BLOCK.type = 'htmlEmbed';
    expect(
      await main(
        args([
          'html',
          'update',
          DOCUMENT_ID,
          '--block-id',
          'b1',
          '--base-revision',
          '3',
          '--caption',
          'null',
          '--height',
          '600',
          '--external-resources',
          'off',
        ]),
      ),
    ).toBe(0);
    expect(compileCalls()[0]?.body).toMatchObject({
      edits: [
        { type: 'set_attributes', blockId: 'b1', attributes: { caption: null, height: 600, externalResources: false } },
      ],
    });
    expect(uploadCalls()).toHaveLength(0);
  });

  it('rejects a wrong block before uploading or compiling', async () => {
    const file = await htmlFile();
    expect(
      await main(args(['html', 'replace', DOCUMENT_ID, '--block-id', 'b1', '--file', file, '--base-revision', '3'])),
    ).toBe(2);
    expect(uploadCalls()).toHaveLength(0);
    expect(compileCalls()).toHaveLength(0);
  });

  it('freezes a lost page creation before sending and resumes the same body without needing the source file', async () => {
    const file = await htmlFile();
    loseCreateResponse = true;
    expect(
      await main(args(['html', 'create', '--file', file, '--parent-id', DOCUMENT_ID, '--external-resources', 'off'])),
    ).toBe(7);
    const diagnostic = JSON.parse(stderr[0]!);
    const failure = JSON.parse(stderr.slice(1).join('')).error;
    expect(failure).toMatchObject({ code: 'unknown_outcome', operationId: diagnostic.operationId });
    expect(failure.nextAction).toContain('html resume');
    const original = calls.find(call => call.path === '/api/v1/documents')?.body;
    expect(original).toMatchObject({
      operationId: diagnostic.operationId,
      parentId: DOCUMENT_ID,
      title: 'report',
      contentSchemaVersion: 10,
    });
    await rm(file);
    stdout.length = 0;
    stderr.length = 0;
    expect(await main(args(['html', 'pending']))).toBe(0);
    expect((lastJson().data as { items: unknown[] }).items).toHaveLength(1);
    stdout.length = 0;
    loseCreateResponse = false;
    expect(await main(args(['html', 'resume', diagnostic.operationId]))).toBe(0);
    expect(calls.filter(call => call.path === '/api/v1/documents').map(call => call.body)).toEqual([
      original,
      original,
    ]);
    expect(uploadCalls()).toHaveLength(1);
    expect(lastJson().data).toMatchObject({ documentId: DOCUMENT_ID, operationId: diagnostic.operationId });
    stdout.length = 0;
    expect(await main(args(['html', 'pending']))).toBe(0);
    expect((lastJson().data as { items: unknown[] }).items).toHaveLength(0);
    stdout.length = 0;
    expect(await main(args(['html', 'resume', diagnostic.operationId]))).toBe(0);
    expect(calls.filter(call => call.path === '/api/v1/documents')).toHaveLength(2);
  });

  it('refuses recovery on a different server or account, and rejects a changed frozen request', async () => {
    const file = await htmlFile();
    loseCreateResponse = true;
    expect(await main(args(['html', 'create', '--file', file]))).toBe(7);
    const id = JSON.parse(stderr[0]!).operationId;
    const path = join(dir, 'state', 'profiles', 'p', 'html-creations', `${id}.json`);
    const record = JSON.parse(await readFile(path, 'utf8'));
    const writes = () => calls.filter(call => call.path === '/api/v1/documents').length;
    await writeJsonAtomic(path, { ...record, baseUrl: 'https://other.example.test' });
    stdout.length = 0;
    stderr.length = 0;
    expect(await main(args(['html', 'resume', id]))).toBe(4);
    await writeJsonAtomic(path, { ...record, identity: { userId: 'u2', workspaceId: 'w1' } });
    stderr.length = 0;
    expect(await main(args(['html', 'resume', id]))).toBe(4);
    await writeJsonAtomic(path, { ...record, request: { ...record.request, title: 'Changed' } });
    stderr.length = 0;
    expect(await main(args(['html', 'resume', id]))).toBe(1);
    expect(writes()).toBe(1);
  });

  it('reports an acknowledged create separately when saving the local receipt fails', async () => {
    const file = await htmlFile();
    const original = fileModule.writeJsonAtomic;
    vi.spyOn(fileModule, 'writeJsonAtomic').mockImplementation(async (path, value, mode) => {
      if (path.includes('html-creations') && (value as { receipt?: unknown }).receipt) throw new Error('disk failure');
      return original(path, value, mode);
    });
    expect(await main(args(['html', 'create', '--file', file]))).toBe(1);
    const failure = JSON.parse(stderr.slice(1).join('')).error;
    expect(failure).toMatchObject({ code: 'journal', outcome: 'succeeded', receipt: { documentId: DOCUMENT_ID } });
    expect(calls.filter(call => call.path === '/api/v1/documents')).toHaveLength(1);
  });

  it('downloads an explicit HTML block as original bytes without running it', async () => {
    BLOCK.type = 'htmlEmbed';
    BLOCK.attrs = { assetId: assetId(99) };
    accessKnown.add(assetId(99));
    const out = join(dir, 'saved.html');
    expect(await main(args(['html', 'download', DOCUMENT_ID, '--block-id', 'b1', '--out', out]))).toBe(0);
    expect(await readFile(out, 'utf8')).toBe('<mxfile/>');
    expect(uploadCalls()).toHaveLength(0);
  });
});
