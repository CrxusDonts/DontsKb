import assert from 'node:assert/strict';
import { once } from 'node:events';
import { access } from 'node:fs/promises';
import { createServer } from 'node:net';
import { dirname, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const apiDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const artifact = resolve(apiDirectory, 'dist/server.mjs');

async function availablePort() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.notEqual(address, null);
  assert.equal(typeof address, 'object');
  const port = address.port;
  server.close();
  await once(server, 'close');
  return port;
}

test('the production artifact starts with Node and serves liveness', async () => {
  await access(artifact);
  const port = await availablePort();
  const child = spawn(process.execPath, [artifact], {
    cwd: apiDirectory,
    env: {
      ...process.env,
      APP_ORIGIN: `http://127.0.0.1:${port}`,
      BETTER_AUTH_SECRET: 'dontskb-production-artifact-contract-secret',
      JWT_SECRET: 'dontskb-production-artifact-jwt-contract-secret',
      DATABASE_URL: 'postgres://dontskb:dontskb@127.0.0.1:1/dontskb',
      NODE_ENV: 'production',
      PORT: String(port),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk.toString(); });
  child.stderr.on('data', (chunk) => { output += chunk.toString(); });

  try {
    let response;
    for (let attempt = 0; attempt < 50; attempt += 1) {
      if (child.exitCode !== null) {
        assert.fail(`production artifact exited before liveness:\n${output}`);
      }
      try {
        response = await fetch(`http://127.0.0.1:${port}/health/live`);
        break;
      } catch {
        await new Promise((resolveDelay) => setTimeout(resolveDelay, 100));
      }
    }

    assert.notEqual(response, undefined, `production artifact never served liveness:\n${output}`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: 'ok' });
  } finally {
    child.kill('SIGTERM');
    if (child.exitCode === null) {
      await once(child, 'exit');
    }
  }
});

test('the built server fails closed without an explicit JWT secret in every runtime environment', async () => {
  for (const nodeEnv of ['development', 'production']) {
    const child = spawn(process.execPath, [artifact], {
      cwd: apiDirectory,
      env: { ...process.env, APP_ORIGIN: 'http://localhost:3000', JWT_SECRET: '', NODE_ENV: nodeEnv, DATABASE_URL: 'postgres://dontskb@127.0.0.1:1/unused' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', chunk => { output += chunk.toString(); });
    child.stderr.on('data', chunk => { output += chunk.toString(); });
    const timer = setTimeout(() => child.kill('SIGTERM'), 5000);
    try {
      const [code, signal] = await once(child, 'exit');
      assert.notEqual(code, 0);
      assert.equal(signal, null, `startup should reject missing JWT config promptly: ${output}`);
      assert.match(output, /JWT_SECRET must be explicitly configured/);
    } finally { clearTimeout(timer); }
  }
});
