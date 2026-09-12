import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { openArchiveStorage, parseArchiveStorageConfig } from '../../scripts/s3-operations.mjs';
import { isAssetStorageKey } from '../../scripts/asset-storage-key.mjs';

test('archive key validation accepts the hierarchy and rejects legacy paths, traversal and invalid dates', () => {
  const root = 'workspaces/20000000-0000-4000-8000-000000000001/assets/2026/09/07/50000000-0000-4000-8000-000000000001';
  for (const ext of ['png', 'jpg', 'gif', 'webp', 'pdf', 'txt', 'md', 'csv', 'json', 'zip']) {
    assert.equal(isAssetStorageKey(`${root}/original.${ext}`), true);
  }
  for (const key of [
    '50000000-0000-4000-8000-000000000001',
    `${root}/../original.png`,
    `${root}/original.png\n`,
    `${root}/original.svg`,
    `${root}/original.png?x=1`,
    `${root.replace('/09/07/', '/02/30/')}/original.png`,
    `${root.replaceAll('/', '\\')}/original.png`,
  ]) {
    assert.equal(isAssetStorageKey(key), false);
  }
});

const config = {
  NODE_ENV: 'test',
  ASSET_STORAGE_DRIVER: 's3',
  S3_ENDPOINT: 'http://127.0.0.1:1234',
  S3_REGION: 'auto',
  S3_BUCKET: 'private',
  S3_PREFIX: 'test/prefix',
  S3_ACCESS_KEY_ID: 'synthetic-access',
  S3_SECRET_ACCESS_KEY: 'synthetic-secret',
  S3_FORCE_PATH_STYLE: 'true',
};

test('S3 operations fail closed and restore never falls back to source credentials or prefix', () => {
  assert.equal(parseArchiveStorageConfig({}), null);
  assert.throws(() => parseArchiveStorageConfig({ ASSET_STORAGE_DRIVER: 'other' }), /local or s3/);
  for (const change of [
    { NODE_ENV: 'production' },
    { S3_ENDPOINT: 'http://example.test' },
    { S3_ENDPOINT: 'https://example.test/path' },
    { S3_ENDPOINT: 'https://user:secret@example.test' },
    { S3_ENDPOINT: 'https://example.test?token=secret' },
    { S3_PREFIX: '../bad' },
    { S3_SECRET_ACCESS_KEY: '' },
    { S3_FORCE_PATH_STYLE: 'yes' },
  ]) {
    assert.throws(() => parseArchiveStorageConfig({ ...config, ...change }));
  }
  assert.throws(
    () => parseArchiveStorageConfig({ ...config, RESTORE_ASSET_STORAGE_DRIVER: 's3' }, { restore: true }),
    /endpoint/i,
  );
  const restore = Object.fromEntries(
    Object.entries(config)
      .filter(([key]) => key !== 'NODE_ENV')
      .map(([key, value]) => [`RESTORE_${key}`, value]),
  );
  assert.equal(
    parseArchiveStorageConfig({ ...config, ...restore, RESTORE_S3_PREFIX: 'new-target' }, { restore: true }).prefix,
    'new-target',
  );
});

test('archive SDK uses exact keys, create-only PUT, byte reads and sanitized errors', async t => {
  const seen = [];
  let occupied = false;
  let fail = false;
  const bytes = Buffer.from('original');
  const server = createServer(async (request, response) => {
    seen.push({
      method: request.method,
      path: request.url.split('?')[0],
      conditional: request.headers['if-none-match'],
      mimeType: request.headers['content-type'],
    });
    if (fail) {
      response.writeHead(403);
      response.end('<Error><Code>AccessDenied</Code><Message>synthetic-secret</Message></Error>');
      return;
    }
    if (request.url.includes('list-type=')) {
      response.end(
        `<ListBucketResult><IsTruncated>false</IsTruncated>${occupied ? '<Contents><Key>test/prefix/existing</Key></Contents>' : ''}</ListBucketResult>`,
      );
      return;
    }
    if (request.method === 'PUT') {
      if (occupied || request.headers['if-none-match'] !== '*') {
        response.writeHead(412);
        response.end();
        return;
      }
      for await (const _ of request) {
        /* consume request */
      }
      occupied = true;
      response.end();
      return;
    }
    response.end(bytes);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const storage = await openArchiveStorage({ ...config, S3_ENDPOINT: `http://127.0.0.1:${server.address().port}` });
  t.after(() => storage.close());
  const key =
    'workspaces/20000000-0000-4000-8000-000000000001/assets/2026/09/07/50000000-0000-4000-8000-000000000001/original.txt';
  await storage.assertEmpty();
  await storage.put(key, bytes, 'text/plain');
  await assert.rejects(storage.put(key, bytes), /S3 archive operation failed/);
  await assert.rejects(storage.assertEmpty(), /empty/i);
  assert.deepEqual(await storage.read(key), bytes);
  assert.ok(
    seen.filter(r => r.method === 'PUT').every(r => r.path === `/private/test/prefix/${key}` && r.conditional === '*'),
  );
  assert.equal(seen.find(r => r.method === 'PUT').mimeType, 'text/plain');
  await assert.rejects(storage.put('../escape', bytes), /key/i);
  fail = true;
  await assert.rejects(
    storage.read(key),
    error => !error.message.includes('synthetic-secret') && error.cause === undefined,
  );
});
