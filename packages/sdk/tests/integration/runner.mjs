import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, writeFile, chmod, access, readFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const { runWorkflow } =
  process.env.SDK_TEST_WORKFLOW === 's3' ? await import('./s3-workflow.mjs') : await import('./workflow.mjs');

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const api = resolve(root, 'apps/api');
const require = createRequire(resolve(api, 'package.json'));
const { Client } = require('pg');
const container = process.env.SDK_TEST_POSTGRES_CONTAINER;
assert(
  container && /(?:^|[-_])test(?:[-_]|$)/.test(container),
  'Set SDK_TEST_POSTGRES_CONTAINER to an explicitly dedicated test PostgreSQL container.',
);
const inspection = JSON.parse(execFileSync('docker', ['inspect', container], { encoding: 'utf8' }))[0];
assert.match(inspection.Config.Image, /postgres/);
const configuration = Object.fromEntries(
  inspection.Config.Env.map(value => {
    const i = value.indexOf('=');
    return [value.slice(0, i), value.slice(i + 1)];
  }),
);
assert.match(configuration.POSTGRES_USER, /test/, 'Only a dedicated test database role is accepted.');
const binding = inspection.NetworkSettings.Ports['5432/tcp']?.find(value => value.HostIp === '127.0.0.1');
assert(binding, 'Test PostgreSQL must bind to loopback.');
const privateDirectory = await mkdtemp(resolve(tmpdir(), 'dontskb-sdk-integration-'));
await chmod(privateDirectory, 0o700);
const databaseName = `dontskb_sdk_test_${Date.now()}_${randomBytes(4).toString('hex')}`;
const connection = {
  host: '127.0.0.1',
  port: Number(binding.HostPort),
  user: configuration.POSTGRES_USER,
  password: configuration.POSTGRES_PASSWORD,
};
const admin = new Client({ ...connection, database: 'postgres' });
await admin.connect();
await admin.query(`CREATE DATABASE "${databaseName}"`);
await admin.end();
const databaseUrl = new URL(`postgresql://127.0.0.1:${binding.HostPort}/${databaseName}`);
databaseUrl.username = connection.user;
databaseUrl.password = connection.password;
const server = createServer();
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const port = server.address().port;
server.close();
await once(server, 'close');
const baseUrl = `http://127.0.0.1:${port}`;
const login = { email: 'sdk-integration@example.test', password: randomBytes(24).toString('base64url') };
const env = {
  ...process.env,
  DATABASE_URL: databaseUrl.href,
  TEST_DATABASE_URL: databaseUrl.href,
  NODE_ENV: 'test',
  PORT: String(port),
  APP_ORIGIN: baseUrl,
  BETTER_AUTH_SECRET: randomBytes(36).toString('base64url'),
  JWT_SECRET: randomBytes(36).toString('base64url'),
  ASSET_STORAGE_DRIVER: 'local',
  ASSET_STORAGE_PATH: resolve(privateDirectory, 'assets'),
  E2E_PASSWORD: login.password,
};
if (process.env.SDK_TEST_STORAGE_CONFIG) {
  const storage = JSON.parse(await readFile(process.env.SDK_TEST_STORAGE_CONFIG, 'utf8'));
  for (const [key, value] of Object.entries(storage)) {
    assert(
      /^(S3_[A-Z_]+|ASSET_STORAGE_DRIVER)$/.test(key) && typeof value === 'string',
      'Invalid test storage configuration.',
    );
    env[key] = value;
  }
}
await writeFile(
  resolve(privateDirectory, 'credentials.json'),
  JSON.stringify({ login, databaseUrl: databaseUrl.href }),
  { mode: 0o600 },
);
async function command(label, args) {
  const child = spawn('corepack', ['pnpm', ...args], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  child.stdout.on('data', data => {
    output += data;
  });
  child.stderr.on('data', data => {
    output += data;
  });
  const [code] = await once(child, 'exit');
  await writeFile(resolve(privateDirectory, `${label}.log`), output, { mode: 0o600 });
  assert.equal(code, 0, `${label} failed; inspect the private diagnostic directory.`);
}
let child;
try {
  await access(resolve(api, 'dist/server.mjs'));
  await access(resolve(root, 'packages/sdk/dist/index.js'));
  await command('migration', ['--filter', '@dontskb/api', 'db:migrate']);
  await command('bootstrap', [
    '--filter',
    '@dontskb/api',
    'user:bootstrap',
    '--email',
    login.email,
    '--password-env',
    'E2E_PASSWORD',
  ]);
  child = spawn(process.execPath, [resolve(api, 'dist/server.mjs')], {
    cwd: api,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', data => {
    output += data;
  });
  child.stderr.on('data', data => {
    output += data;
  });
  let healthy = false;
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) break;
    try {
      const response = await fetch(`${baseUrl}/health/ready`);
      if (response.ok) {
        healthy = true;
        break;
      }
    } catch {}
    await new Promise(resolveDelay => setTimeout(resolveDelay, 100));
  }
  await writeFile(resolve(privateDirectory, 'api.log'), output, { mode: 0o600 });
  assert(healthy, 'Isolated API did not become ready.');
  const result = await runWorkflow({ baseUrl, login, privateDirectory });
  const database = new Client({ ...connection, database: databaseName });
  await database.connect();
  try {
    const audit = await database.query('select count(*)::int as count from document_changes where document_id=$1', [
      result.documentId,
    ]);
    const history = await database.query(
      'select revision, reason from document_versions where document_id=$1 order by revision',
      [result.documentId],
    );
    assert.equal(audit.rows[0].count, 1, 'A replay must have one durable change receipt.');
    assert.equal(
      history.rows.filter(row => row.reason === 'change').length,
      1,
      'A replay must produce one changed-history snapshot.',
    );
    assert.deepEqual(
      history.rows.map(row => row.revision),
      [1, 1, 2],
    );
    const evidence = {
      ...result,
      databaseName,
      privateDirectory,
      changeReceipts: audit.rows[0].count,
      history: history.rows,
    };
    await writeFile(resolve(privateDirectory, 'evidence.json'), JSON.stringify(evidence, null, 2), { mode: 0o600 });
    console.log(JSON.stringify(evidence, null, 2));
  } finally {
    await database.end();
  }
} catch (error) {
  console.error(`SDK integration failed (${error?.name ?? 'Error'}). Private diagnostics: ${privateDirectory}`);
  await writeFile(resolve(privateDirectory, 'failure.log'), String(error?.stack ?? error), { mode: 0o600 });
  process.exitCode = 1;
} finally {
  if (child && child.exitCode === null) {
    child.kill('SIGTERM');
    await once(child, 'exit');
  }
}
