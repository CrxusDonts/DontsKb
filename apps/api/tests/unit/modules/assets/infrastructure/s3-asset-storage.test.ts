import { createServer, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AssetTooLargeError, MAX_ASSET_SIZE_BYTES } from '../../../../../src/modules/assets/domain/asset';
import { AssetStorageError } from '../../../../../src/modules/assets/domain/asset-upload';
import { S3AssetStorage } from '../../../../../src/modules/assets/infrastructure/s3-asset-storage';

// These are hostile-response transport tests, NOT the signature-verifying S3 integration suite.
describe('S3 bounded response handling', () => {
  const dispose: Array<() => Promise<void> | void> = [];
  afterEach(async () => {
    for (const close of dispose.reverse()) await close();
    dispose.length = 0;
    vi.restoreAllMocks();
  });
  async function setup(handler: RequestListener) {
    const server = createServer(handler);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    dispose.push(
      () =>
        new Promise<void>(resolve => {
          server.closeAllConnections();
          server.close(() => resolve());
        }),
    );
    const storage = new S3AssetStorage({
      driver: 's3',
      endpoint: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      region: 'us-east-1',
      bucket: 'test',
      accessKeyId: 'local-test',
      secretAccessKey: 'local-test',
      prefix: 'isolated',
      forcePathStyle: true,
      uploadTtlSeconds: 600,
      readTtlSeconds: 300,
    });
    dispose.push(() => storage.close());
    return storage;
  }
  it.each([true, false])(
    'exposes private storage endpoint and only the used virtual bucket origin (path style: %s)',
    forcePathStyle => {
      const storage = new S3AssetStorage({
        driver: 's3',
        endpoint: 'https://objects.example.test:9443',
        bucket: 'private',
        region: 'auto',
        accessKeyId: 'hidden-access-key',
        secretAccessKey: 'hidden-secret',
        prefix: 'hidden-prefix',
        forcePathStyle,
        uploadTtlSeconds: 600,
        readTtlSeconds: 300,
      });
      dispose.push(() => storage.close());
      expect(storage.htmlExcludedOrigins).toEqual(
        forcePathStyle
          ? ['https://objects.example.test:9443']
          : ['https://objects.example.test:9443', 'https://private.objects.example.test:9443'],
      );
    },
  );
  const key =
    'workspaces/00000000-0000-4000-8000-000000000002/assets/2026/09/07/00000000-0000-4000-8000-000000000011/original.txt';
  it('signs the exact nested path for PUT and GET and rejects old or unsafe keys', async () => {
    const storage = await setup((_request, response) => response.end());
    const now = new Date('2026-09-07T00:00:00Z');
    const expires = new Date(now.getTime() + 300_000);
    const upload = await storage.signUpload(key, 'text/plain', expires, now);
    const read = await storage.signRead(key, expires, now);
    expect(new URL(upload.url).pathname).toBe(`/test/isolated/${key}`);
    expect(new URL(read).pathname).toBe(`/test/isolated/${key}`);
    for (const invalid of ['00000000-0000-4000-8000-000000000011', `${key}/../escape`, `${key}\n`]) {
      await expect(storage.signRead(invalid, expires, now)).rejects.toThrow(/storage key/i);
      await expect(storage.put(invalid, Uint8Array.of(1))).rejects.toThrow(/storage key/i);
    }
  });
  it('binds HTML upload to safe object MIME and attachment disposition', async () => {
    let metadata: { mimeType?: string | undefined; disposition?: string | undefined } = {};
    const storage = await setup((request, response) => {
      metadata = { mimeType: request.headers['content-type'], disposition: request.headers['content-disposition'] };
      response.end();
    });
    const htmlKey = key.replace(/\.txt$/, '.html');
    const now = new Date('2026-09-07T00:00:00Z');
    const expires = new Date(now.getTime() + 300_000);
    const grant = await storage.signUpload(htmlKey, 'text/html', expires, now);
    expect(grant.headers).toMatchObject({
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': 'attachment',
      'If-None-Match': '*',
    });
    expect(new URL(grant.url).searchParams.get('X-Amz-SignedHeaders')).toContain('content-disposition');
    await storage.put(htmlKey, new TextEncoder().encode('<script>1</script>'), 'text/html');
    expect(metadata).toEqual({ mimeType: 'application/octet-stream', disposition: 'attachment' });
    const read = new URL(await storage.signRead(htmlKey, expires, now));
    expect(read.searchParams.get('response-content-type')).toBe('application/octet-stream');
    expect(read.searchParams.get('response-content-disposition')).toBe('attachment');
  });
  it('counts actual stream bytes despite a small HEAD and keeps conditional GET ETag', async () => {
    let conditional = '';
    const storage = await setup((request, response) => {
      if (request.method === 'HEAD') {
        response.writeHead(200, { 'Content-Length': '5', 'Content-Type': 'text/plain', ETag: '"original"' });
        response.end();
        return;
      }
      conditional = String(request.headers['if-match']);
      response.writeHead(200, { 'Content-Type': 'text/plain', ETag: '"original"' });
      response.end(Buffer.alloc(MAX_ASSET_SIZE_BYTES + 1));
    });
    const head = await storage.inspect(key);
    expect(head?.size).toBe(5);
    await expect(storage.read(key, head!.etag)).rejects.toBeInstanceOf(AssetTooLargeError);
    expect(conditional).toBe('"original"');
  });
  it('bounds stalled GET body consumption after response headers arrive', async () => {
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => timeout(100));
    let closed!: () => void;
    const socketClosed = new Promise<void>(resolve => {
      closed = resolve;
    });
    const storage = await setup((_request, response) => {
      response.once('close', closed);
      response.writeHead(200, { 'Content-Type': 'text/plain' });
      response.write('partial'); // Keep the response open indefinitely.
    });
    const outcome = await Promise.race([
      storage.read(key).then(
        () => 'resolved',
        error => error,
      ),
      new Promise(resolve => setTimeout(() => resolve('body timeout missing'), 500)),
    ]);
    expect(outcome).toBeInstanceOf(AssetStorageError);
    expect(
      await Promise.race([
        socketClosed.then(() => true),
        new Promise(resolve => setTimeout(() => resolve(false), 500)),
      ]),
    ).toBe(true);
  });
  it('maps upstream failures to sanitized errors without exposing request diagnostics', async () => {
    const storage = await setup((_request, response) => {
      response.writeHead(403, { 'Content-Type': 'application/xml' });
      response.end('<Error><Code>AccessDenied</Code><Message>sensitive upstream diagnostic</Message></Error>');
    });
    await expect(storage.read(key)).rejects.toBeInstanceOf(AssetStorageError);
    await expect(storage.read(key)).rejects.toThrow('Asset storage is temporarily unavailable.');
    await expect(storage.put(key, Uint8Array.of(1))).rejects.toBeInstanceOf(AssetStorageError);
  });
});
