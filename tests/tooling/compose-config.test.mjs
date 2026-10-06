import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

const execute = promisify(execFile);
const cwd = new URL('../..', import.meta.url);
async function configuration(overrides = {}, files = ['compose.yaml']) {
  const { stdout } = await execute(
    'docker',
    [
      'compose',
      '--env-file',
      '.env.test.example',
      ...files.flatMap(file => ['-f', file]),
      '--profile',
      'operations',
      'config',
      '--format',
      'json',
    ],
    { cwd, env: { ...process.env, ...overrides }, timeout: 10000 },
  );
  return JSON.parse(stdout);
}

test('one stack exposes only the chosen HTTP entry and isolates test and production volumes by project', async () => {
  const local = await configuration({
    COMPOSE_PROJECT_NAME: 'dontskb-test-fixture',
    HTTP_PORT: '28080',
    HTTP_BIND_ADDRESS: '127.0.0.1',
    APP_ORIGIN: 'http://localhost:28080',
  });
  const production = await configuration({
    COMPOSE_PROJECT_NAME: 'dontskb-production-fixture',
    HTTP_PORT: '80',
    HTTP_BIND_ADDRESS: '0.0.0.0',
    APP_ORIGIN: 'https://kb.example.test',
    POSTGRES_PASSWORD: 'config-only-password',
    DATABASE_URL: 'postgres://dontskb:config-only-password@postgres:5432/dontskb',
    BETTER_AUTH_SECRET: 'config-only-auth-secret-not-for-deployment',
  });
  assert.deepEqual(Object.keys(local.services).sort(), Object.keys(production.services).sort());
  for (const config of [local, production]) {
    assert.equal(config.networks.backend.internal, true);
    assert.equal(config.services.api.environment.NODE_ENV, 'production');
    assert.equal(
      config.services.api.environment.ASSET_STORAGE_PATH,
      config.services.operations.environment.ASSET_STORAGE_PATH,
    );
    assert.equal(
      config.services.api.environment.ASSET_STORAGE_PATH,
      config.services.operations.environment.RESTORE_ASSET_STORAGE_PATH,
    );
    const apiAssetVolume = config.services.api.volumes.find(volume => volume.source === 'asset-data');
    const operationsAssetVolume = config.services.operations.volumes.find(volume => volume.source === 'asset-data');
    assert.equal(apiAssetVolume.target, operationsAssetVolume.target);
    assert.equal(path.posix.dirname(config.services.api.environment.ASSET_STORAGE_PATH), apiAssetVolume.target);
    assert.equal(config.services.postgres.ports, undefined);
    assert.equal(config.services.api.ports, undefined);
    assert.equal(config.services.web.ports, undefined);
    assert.equal(config.services.caddy.ports.length, 1);
    assert.equal(config.services.caddy.ports[0].target, 8080);
    assert.deepEqual(config.services.caddy.healthcheck.test, [
      'CMD',
      'wget',
      '--spider',
      '--quiet',
      'http://127.0.0.1:2019/config/',
    ]);
    assert.equal(config.services.api.depends_on.migrate.condition, 'service_completed_successfully');
    assert.equal(config.services.api.depends_on.postgres.condition, 'service_healthy');
    assert.equal(config.volumes['caddy-data'], undefined);
    assert.equal(config.services.operations.profiles[0], 'operations');
  }
  assert.equal(local.services.caddy.ports[0].published, '28080');
  assert.equal(production.services.caddy.ports[0].published, '80');
  assert.equal(local.services.caddy.ports[0].host_ip, '127.0.0.1');
  assert.equal(production.services.api.environment.APP_ORIGIN, 'https://kb.example.test');
  assert.equal(production.services.migrate.environment.APP_ORIGIN, production.services.api.environment.APP_ORIGIN);
  assert.equal(production.services.migrate.environment.NODE_ENV, 'production');
  assert.notEqual(local.volumes['postgres-data'].name, production.volumes['postgres-data'].name);
  assert.notEqual(local.volumes['asset-data'].name, production.volumes['asset-data'].name);
});

test('native development runs only persistent loopback infrastructure with stable database volume identity', async () => {
  const config = await configuration(
    {
      COMPOSE_PROJECT_NAME: 'dontskb-dev',
      MINIO_ROOT_USER: 'config-only-user',
      MINIO_ROOT_PASSWORD: 'config-only-secret',
    },
    ['compose.dev.yaml'],
  );
  assert.deepEqual(Object.keys(config.services).sort(), ['minio', 'postgres']);
  assert.equal(config.networks.backend.internal ?? false, false);
  assert.equal(config.services.postgres.ports.length, 1);
  assert.equal(config.services.postgres.ports[0].published, '54329');
  assert.equal(config.services.postgres.ports[0].host_ip, '127.0.0.1');
  assert.equal(config.services.postgres.image, 'postgres:16-alpine');
  assert.equal(config.volumes['postgres16-data'].name, 'dontskb-dev_postgres16-data');
  assert.equal(config.volumes['postgres-data'], undefined);
  assert.equal(config.volumes['minio-data'].name, 'dontskb-dev_minio-data');
  assert.ok(config.services.minio.volumes.some(volume => volume.type === 'volume' && volume.target === '/data'));
  assert.equal(config.services.minio.tmpfs, undefined);
  for (const port of config.services.minio.ports) assert.equal(port.host_ip, '127.0.0.1');
  assert.deepEqual(config.services.minio.ports.map(port => port.published).sort(), ['59020', '59021']);
  assert.ok(config.services.minio.healthcheck.test.length > 0);
  assert.equal(config.services.minio.environment.MINIO_API_CORS_ALLOW_ORIGIN, 'http://localhost:5173');
});

test('shared deployment refuses empty auth, database and public-origin configuration', async () => {
  for (const key of ['BETTER_AUTH_SECRET', 'JWT_SECRET', 'POSTGRES_PASSWORD', 'DATABASE_URL', 'APP_ORIGIN']) {
    await assert.rejects(configuration({ [key]: '' }), error => {
      assert.match(error.stderr, new RegExp(`${key}.*required`));
      return true;
    });
  }
});

test('S3 driver config reaches API and operations with isolated explicit restore target and outbound access', async () => {
  const config = await configuration({
    ASSET_STORAGE_DRIVER: 's3',
    S3_ENDPOINT: 'https://s3.example.test',
    S3_REGION: 'auto',
    S3_BUCKET: 'private',
    S3_ACCESS_KEY_ID: 'synthetic-access',
    S3_SECRET_ACCESS_KEY: 'synthetic-secret',
    S3_PREFIX: 'source',
    RESTORE_ASSET_STORAGE_DRIVER: 's3',
    RESTORE_S3_ENDPOINT: 'https://s3.example.test',
    RESTORE_S3_REGION: 'auto',
    RESTORE_S3_BUCKET: 'private',
    RESTORE_S3_ACCESS_KEY_ID: 'synthetic-restore-access',
    RESTORE_S3_SECRET_ACCESS_KEY: 'synthetic-restore-secret',
    RESTORE_S3_PREFIX: 'destination',
  });
  for (const service of [config.services.api, config.services.operations]) {
    assert.equal(service.environment.ASSET_STORAGE_DRIVER, 's3');
    assert.equal(service.environment.S3_PREFIX, 'source');
    assert.equal(service.environment.S3_ENDPOINT, 'https://s3.example.test');
    assert.ok(Object.hasOwn(service.networks, 'edge'));
  }
  assert.equal(config.services.operations.environment.RESTORE_S3_PREFIX, 'destination');
  assert.equal(config.services.operations.environment.RESTORE_S3_ACCESS_KEY_ID, 'synthetic-restore-access');
  assert.equal(config.services.api.environment.RESTORE_S3_PREFIX, undefined);
});

test('external database deployment removes local database dependencies and gives migrations outbound access', async () => {
  const databaseUrl = 'postgresql://fixture:synthetic@db.example.test:5432/dontskb';
  const config = await configuration({ DATABASE_URL: databaseUrl }, ['compose.yaml', 'compose.external-db.yaml']);
  assert.equal(config.services.postgres, undefined);
  assert.equal(config.volumes['postgres-data'], undefined);
  for (const name of ['api', 'migrate', 'operations']) {
    const service = config.services[name];
    assert.equal(service.environment.DATABASE_URL, databaseUrl);
    assert.equal(service.depends_on?.postgres, undefined);
    assert.ok(Object.hasOwn(service.networks, 'edge'));
  }
  assert.equal(config.services.api.depends_on.migrate.condition, 'service_completed_successfully');
  assert.equal(config.services.migrate.environment.POSTGRES_MAJOR_VERSION, '16');
  assert.equal(config.services.operations.build.args.POSTGRES_MAJOR_VERSION, '16');
});

test('database server, preflight and backup clients use the same explicitly selected major', async () => {
  for (const files of [['compose.yaml'], ['compose.yaml', 'compose.external-db.yaml']]) {
    const config = await configuration({ POSTGRES_MAJOR_VERSION: '17' }, files);
    if (config.services.postgres) assert.equal(config.services.postgres.image, 'postgres:17-alpine');
    assert.equal(config.services.migrate.environment.POSTGRES_MAJOR_VERSION, '17');
    assert.equal(config.services.operations.build.args.POSTGRES_MAJOR_VERSION, '17');
  }
});

test('external overlay loaded last removes the old host database mount but preserves owner initialization settings', async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'dontskb-external-compose-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const hostFile = path.join(directory, 'compose.host.yaml');
  await writeFile(
    hostFile,
    `services:
  postgres:
    volumes:
      - /srv/dontskb-existing/postgres:/var/lib/postgresql/data
  migrate:
    environment:
      APP_ORIGIN: https://kb.example.test
      BETTER_AUTH_SECRET: synthetic-host-bootstrap-secret
`,
  );
  const config = await configuration({}, ['compose.yaml', hostFile, 'compose.external-db.yaml']);
  assert.equal(config.services.postgres, undefined);
  assert.equal(config.services.migrate.environment.APP_ORIGIN, 'https://kb.example.test');
  assert.equal(config.services.migrate.environment.BETTER_AUTH_SECRET, 'synthetic-host-bootstrap-secret');
  assert.equal(config.services.migrate.depends_on?.postgres, undefined);
});
