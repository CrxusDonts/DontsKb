import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import test from 'node:test';

test('local bucket initialization preserves an existing bucket and creates only after an explicit 404', async t => {
  const { initializeLocalS3 } = await import('../../scripts/init-local-s3.mjs');
  let exists = false;
  let creates = 0;
  const server = createServer((req, res) => {
    assert.equal(req.url.split('?')[0], '/dontskb-local/');
    if (req.method === 'HEAD') {
      res.writeHead(exists ? 200 : 404);
      res.end();
    } else if (req.method === 'PUT') {
      creates++;
      exists = true;
      res.writeHead(200);
      res.end();
    } else {
      res.writeHead(405);
      res.end();
    }
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const env = {
    MINIO_API_PORT: String(server.address().port),
    MINIO_ROOT_USER: 'synthetic-user',
    MINIO_ROOT_PASSWORD: 'synthetic-local-secret',
  };
  assert.equal(await initializeLocalS3(env), 'created');
  assert.equal(await initializeLocalS3(env), 'existing');
  assert.equal(creates, 1);
});

test('a rejected bucket check does not trigger creation or disclose SDK authentication details', async t => {
  const { initializeLocalS3 } = await import('../../scripts/init-local-s3.mjs');
  let creates = 0;
  const server = createServer((req, res) => {
    if (req.method === 'PUT') creates++;
    res.writeHead(403);
    res.end();
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const secret = 'synthetic-private-value';
  await assert.rejects(
    initializeLocalS3({
      MINIO_API_PORT: String(server.address().port),
      MINIO_ROOT_USER: 'synthetic-user',
      MINIO_ROOT_PASSWORD: secret,
    }),
    error => {
      assert.ok(!error.message.includes(secret));
      assert.ok(!error.message.includes('Authorization'));
      assert.ok(!error.message.includes('http'));
      return true;
    },
  );
  assert.equal(creates, 0);
});
