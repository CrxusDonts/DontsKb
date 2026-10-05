import { mkdtemp, rm, writeFile, truncate, readFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SdkError } from '@dontskb/sdk';
import {
  ALLOWED_MIME_TYPES,
  ensureAsset,
  inspectAssetFile,
  registerAsset,
  readAssetCache,
  assetCachePath,
} from '../../src/resources.js';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const GIF = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 2, 3]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50, 5]);
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 1, 2, 3]);
const ZIP = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]);
const BINARY = new Uint8Array([0x00, 0x01, 0x02, 0x03, 0xff, 0xfe]);

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'kb-cli-res-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('inspectAssetFile', () => {
  it('accepts HTML as immutable UTF-8 bytes with a dedicated limit', async () => {
    const bytes = new Uint8Array([239, 187, 191, ...new TextEncoder().encode('<h1>你好</h1>')]);
    const file = join(dir, 'view.HTML');
    await writeFile(file, bytes);
    const result = await inspectAssetFile(file);
    expect(result.mimeType).toBe('text/html');
    expect(result.bytes).toEqual(bytes);
    await truncate(file, 5 * 1024 * 1024 + 1);
    await expect(inspectAssetFile(file)).rejects.toThrow('5 MiB');
  });
  it('rejects invalid UTF-8 HTML and blank HTML', async () => {
    const file = join(dir, 'view.htm');
    await writeFile(file, new Uint8Array([255, 254]));
    await expect(inspectAssetFile(file)).rejects.toThrow();
    await writeFile(file, '  ');
    await expect(inspectAssetFile(file)).rejects.toThrow();
  });
  it.each([
    ['photo.png', PNG, 'image/png'],
    ['photo.jpg', JPEG, 'image/jpeg'],
    ['anim.gif', GIF, 'image/gif'],
    ['modern.webp', WEBP, 'image/webp'],
    ['doc.pdf', PDF, 'application/pdf'],
    ['archive.zip', ZIP, 'application/zip'],
  ])('detects %s by magic bytes, not extension', async (name, bytes, mime) => {
    const path = join(dir, 'lying.txt');
    await writeFile(path, bytes);
    const info = await inspectAssetFile(path);
    expect(info.mimeType).toBe(mime);
    expect(info.filename).toBe('lying.txt');
    expect(info.size).toBe(bytes.byteLength);
    expect(info.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it.each([
    ['notes.md', 'hello', 'text/markdown'],
    ['table.csv', 'a,b\n1,2', 'text/csv'],
    ['data.json', '{"a":1}', 'application/json'],
    ['diagram.drawio', '<mxfile/>', 'text/plain'],
    ['no-ext', 'plain text', 'text/plain'],
  ])('classifies text files by extension (%s -> %s)', async (name, content, mime) => {
    const path = join(dir, name);
    await writeFile(path, content);
    const info = await inspectAssetFile(path);
    expect(info.mimeType).toBe(mime);
  });

  it('rejects missing, empty and oversized files', async () => {
    await expect(inspectAssetFile(join(dir, 'missing.png'))).rejects.toMatchObject({ code: 'usage' });
    const empty = join(dir, 'empty.png');
    await writeFile(empty, '');
    await expect(inspectAssetFile(empty)).rejects.toMatchObject({ code: 'usage' });
    const big = join(dir, 'big.png');
    await writeFile(big, PNG);
    await truncate(big, 20 * 1024 * 1024 + 1);
    await expect(inspectAssetFile(big)).rejects.toMatchObject({ code: 'usage' });
  });

  it('rejects unknown binary content; text with an unknown extension stays text/plain', async () => {
    const path = join(dir, 'blob.bin');
    await writeFile(path, BINARY);
    await expect(inspectAssetFile(path)).rejects.toMatchObject({ code: 'usage' });
    const unknownText = join(dir, 'song.mp3');
    await writeFile(unknownText, 'ID3 text pretending to be audio');
    await expect(inspectAssetFile(unknownText)).resolves.toMatchObject({ mimeType: 'text/plain' });
    expect(ALLOWED_MIME_TYPES).toContain('text/plain');
  });

  it('rejects executable or script filenames before content inspection', async () => {
    for (const name of ['tool.exe', 'run.sh', 'page.html', 'pic.svg', 'lib.dll', 'setup.msi']) {
      const path = join(dir, name);
      await writeFile(path, PNG);
      await expect(inspectAssetFile(path)).rejects.toMatchObject({ code: 'usage' });
    }
  });

  it('rejects HTML/SVG content in text files and invalid JSON or UTF-8', async () => {
    const html = join(dir, 'notes.md');
    await writeFile(html, '<!doctype html><html><body>not markdown</body></html>');
    await expect(inspectAssetFile(html)).rejects.toMatchObject({ code: 'usage' });
    const svg = join(dir, 'drawing.txt');
    await writeFile(svg, '<svg xmlns="http://www.w3.org/2000/svg"/>');
    await expect(inspectAssetFile(svg)).rejects.toMatchObject({ code: 'usage' });
    const badJson = join(dir, 'bad.json');
    await writeFile(badJson, '{"a":');
    await expect(inspectAssetFile(badJson)).rejects.toMatchObject({ code: 'usage' });
    const badUtf8 = join(dir, 'broken.md');
    await writeFile(badUtf8, new Uint8Array([0x61, 0xff, 0xfe, 0x62]));
    await expect(inspectAssetFile(badUtf8)).rejects.toMatchObject({ code: 'usage' });
  });

  it('enforces expected kinds: image for images, text/plain diagram sources, image/png previews', async () => {
    const image = join(dir, 'ok.png');
    await writeFile(image, PNG);
    await expect(inspectAssetFile(image, { expect: 'image' })).resolves.toMatchObject({ mimeType: 'image/png' });
    await expect(inspectAssetFile(image, { expect: 'diagram-source' })).rejects.toMatchObject({ code: 'usage' });
    const source = join(dir, 'source.drawio');
    await writeFile(source, '<mxfile/>');
    await expect(inspectAssetFile(source, { expect: 'diagram-source' })).resolves.toMatchObject({
      mimeType: 'text/plain',
    });
    await expect(inspectAssetFile(source, { expect: 'diagram-preview' })).rejects.toMatchObject({ code: 'usage' });
    await expect(inspectAssetFile(source, { expect: 'image' })).rejects.toMatchObject({ code: 'usage' });
  });
});

describe('asset cache', () => {
  const layout = {
    profile: (name: string) => ({
      dir: join(dir, 'state', 'profiles', name),
      session: '',
      journal: '',
      commandLock: '',
    }),
  } as never;

  it('round-trips entries and treats missing or corrupt caches as empty', async () => {
    await expect(readAssetCache(layout, 'p')).resolves.toEqual({ version: 1, entries: {} });
    await mkdir(join(dir, 'state', 'profiles', 'p'), { recursive: true });
    const png = join(dir, 'ok.png');
    await writeFile(png, PNG);
    const inspected = await inspectAssetFile(png);
    await registerAsset(layout, 'p', inspected, '11111111-1111-4111-8111-111111111111');
    const cache = await readAssetCache(layout, 'p');
    const key = Object.keys(cache.entries)[0]!;
    expect(cache.entries[key]).toMatchObject({ id: '11111111-1111-4111-8111-111111111111', mimeType: 'image/png' });
    expect(assetCachePath(layout, 'p')).toBe(join(dir, 'state', 'profiles', 'p', 'asset-cache.json'));
    await writeFile(assetCachePath(layout, 'p'), '{not json');
    await expect(readAssetCache(layout, 'p')).resolves.toEqual({ version: 1, entries: {} });
    await expect(readFile(assetCachePath(layout, 'p'), 'utf8')).resolves.toContain('{not json');
  });

  it('reuses cached assets without uploading and caches new uploads', async () => {
    const png = join(dir, 'ok.png');
    await writeFile(png, PNG);
    const info = await inspectAssetFile(png);
    let uploads = 0;
    const upload = async (): Promise<never> => {
      uploads += 1;
      throw new Error('should not upload');
    };
    await registerAsset(layout, 'p', info, '22222222-2222-4222-8222-222222222222');
    const access = async () => ({ assets: [{ id: '22222222-2222-4222-8222-222222222222' }] });
    const client = { assets: { upload, access } } as never;
    const ctx = { signal: new AbortController().signal } as never;
    const reused = await ensureAsset(ctx, client, layout, 'p', info);
    expect(reused).toMatchObject({ id: '22222222-2222-4222-8222-222222222222', mimeType: 'image/png' });
    expect(uploads).toBe(0);

    const fresh = join(dir, 'fresh.png');
    await writeFile(fresh, new Uint8Array([...PNG, 0x42]));
    const freshInfo = await inspectAssetFile(fresh);
    const uploading = async (input: { filename: string }) => ({
      id: '33333333-3333-4333-8333-333333333333',
      filename: input.filename,
      mimeType: 'image/png',
      size: freshInfo.size,
      sha256: freshInfo.sha256,
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    const client2 = { assets: { upload: uploading, access: async () => ({ assets: [] }) } } as never;
    const stored = await ensureAsset(ctx, client2, layout, 'p', freshInfo);
    expect(stored).toMatchObject({ id: '33333333-3333-4333-8333-333333333333' });
    const cache = await readAssetCache(layout, 'p');
    expect(Object.values(cache.entries).map(entry => entry.id)).toContain('33333333-3333-4333-8333-333333333333');
    const again = await ensureAsset(
      ctx,
      {
        assets: {
          upload: uploading,
          access: async () => ({ assets: [{ id: '33333333-3333-4333-8333-333333333333' }] }),
        },
      } as never,
      layout,
      'p',
      freshInfo,
    );
    expect(again.id).toBe('33333333-3333-4333-8333-333333333333');
  });

  it('evicts a stale cached asset and uploads the file once', async () => {
    const png = join(dir, 'stale.png');
    await writeFile(png, PNG);
    const info = await inspectAssetFile(png);
    await registerAsset(layout, 'p', info, '44444444-4444-4444-8444-444444444444');
    let uploads = 0;
    const client = {
      assets: {
        access: async () => ({ assets: [] }),
        upload: async () => {
          uploads += 1;
          return {
            id: '55555555-5555-4555-8555-555555555555',
            filename: info.filename,
            mimeType: info.mimeType,
            size: info.size,
            sha256: info.sha256,
            createdAt: '2026-01-01T00:00:00.000Z',
          };
        },
      },
    } as never;
    const ctx = { signal: new AbortController().signal } as never;
    await expect(ensureAsset(ctx, client, layout, 'p', info)).resolves.toMatchObject({
      id: '55555555-5555-4555-8555-555555555555',
    });
    expect(uploads).toBe(1);
    expect(Object.values((await readAssetCache(layout, 'p')).entries).map(entry => entry.id)).toEqual([
      '55555555-5555-4555-8555-555555555555',
    ]);
  });

  it('keeps every entry when cache registrations run concurrently', async () => {
    const files = await Promise.all(
      Array.from({ length: 8 }, async (_, index) => {
        const file = join(dir, `asset-${index}.png`);
        await writeFile(file, new Uint8Array([...PNG, index]));
        return inspectAssetFile(file);
      }),
    );
    await Promise.all(
      files.map((info, index) =>
        registerAsset(layout, 'p', info, `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`),
      ),
    );
    expect(Object.keys((await readAssetCache(layout, 'p')).entries)).toHaveLength(files.length);
  });

  it('does not cache uploads with unknown outcome and explains recovery', async () => {
    const png = join(dir, 'unknown.png');
    await writeFile(png, PNG);
    const info = await inspectAssetFile(png);
    const failing = async (): Promise<never> => {
      throw new SdkError('unknown_outcome', 'Asset operation was cancelled.');
    };
    const ctx = { signal: new AbortController().signal } as never;
    await expect(ensureAsset(ctx, { assets: { upload: failing } } as never, layout, 'p', info)).rejects.toMatchObject({
      code: 'unknown_outcome',
      retryable: true,
    });
    await expect(readAssetCache(layout, 'p')).resolves.toEqual({ version: 1, entries: {} });
  });
});
