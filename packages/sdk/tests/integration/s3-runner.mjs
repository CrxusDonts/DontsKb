import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, writeFile, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const directory = dirname(fileURLToPath(import.meta.url));
const require = createRequire(resolve(directory, '../../../../apps/api/package.json'));
const { S3Client, CreateBucketCommand } = require('@aws-sdk/client-s3');
const privateDirectory = await mkdtemp(resolve(tmpdir(), 'dontskb-sdk-s3-'));
await chmod(privateDirectory, 0o700);
const name = `dontskb-sdk-s3-test-${Date.now()}`;
const accessKey = `sdk${randomBytes(8).toString('hex')}`;
const secretKey = randomBytes(32).toString('base64url');
const envFile = resolve(privateDirectory, 'minio.env');
await writeFile(envFile, `MINIO_ROOT_USER=${accessKey}\nMINIO_ROOT_PASSWORD=${secretKey}\n`, { mode: 0o600 });
let started = false;
try {
  execFileSync(
    'docker',
    [
      'run',
      '-d',
      '--name',
      name,
      '--tmpfs',
      '/data',
      '-p',
      '127.0.0.1::9000',
      '--env-file',
      envFile,
      'minio/minio:RELEASE.2025-09-07T16-13-09Z',
      'server',
      '/data',
    ],
    { stdio: 'pipe' },
  );
  started = true;
  const inspection = JSON.parse(execFileSync('docker', ['inspect', name], { encoding: 'utf8' }))[0];
  const port = inspection.NetworkSettings.Ports['9000/tcp'][0].HostPort;
  const endpoint = `http://127.0.0.1:${port}`;
  let healthy = false;
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${endpoint}/minio/health/ready`)).ok) {
        healthy = true;
        break;
      }
    } catch {}
    await new Promise(resolveDelay => setTimeout(resolveDelay, 100));
  }
  assert(healthy, 'Isolated MinIO must be ready.');
  const bucket = 'sdk-integration';
  const s3 = new S3Client({
    endpoint,
    region: 'us-east-1',
    forcePathStyle: true,
    credentials: { accessKeyId: accessKey, secretAccessKey: secretKey },
  });
  await s3.send(new CreateBucketCommand({ Bucket: bucket }));
  s3.destroy();
  const config = resolve(privateDirectory, 'storage.json');
  await writeFile(
    config,
    JSON.stringify({
      ASSET_STORAGE_DRIVER: 's3',
      S3_ENDPOINT: endpoint,
      S3_REGION: 'us-east-1',
      S3_BUCKET: bucket,
      S3_ACCESS_KEY_ID: accessKey,
      S3_SECRET_ACCESS_KEY: secretKey,
      S3_FORCE_PATH_STYLE: 'true',
    }),
    { mode: 0o600 },
  );
  const child = spawn(process.execPath, [resolve(directory, 'runner.mjs')], {
    env: { ...process.env, SDK_TEST_STORAGE_CONFIG: config, SDK_TEST_WORKFLOW: 's3' },
    stdio: 'inherit',
  });
  const [code] = await once(child, 'exit');
  process.exitCode = code ?? 1;
} catch (error) {
  await writeFile(resolve(privateDirectory, 'failure.log'), String(error?.stack ?? error), { mode: 0o600 });
  console.error(`SDK S3 integration failed; private diagnostics: ${privateDirectory}`);
  process.exitCode = 1;
} finally {
  if (started) execFileSync('docker', ['rm', '-f', name], { stdio: 'pipe' });
}
