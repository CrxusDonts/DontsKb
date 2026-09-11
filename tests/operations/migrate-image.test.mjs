import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import test from 'node:test';

const execute = promisify(execFile);
const image = process.env.MIGRATION_TEST_IMAGE;
if (!image) throw new Error('MIGRATION_TEST_IMAGE must name the locally built migrate image.');

async function runOffline(command) {
  const name = `dontskb-migrate-test-${randomUUID()}`;
  try {
    return await execute('docker', ['run', '--rm', '--name', name, '--network', 'none', image, ...command], {
      timeout: 20000,
    });
  } finally {
    // Also remove our own container if a timeout interrupted the Docker client.
    await execute('docker', ['rm', '-f', name]).catch(() => {});
  }
}

test('the non-root migration image can run its pinned tools without network access', async () => {
  const { stdout: uid } = await runOffline(['node', '-p', 'process.getuid()']);
  assert.notEqual(uid.trim(), '0');
  const { stdout } = await runOffline([
    'corepack',
    'pnpm',
    '--filter',
    '@dontskb/api',
    'exec',
    'drizzle-kit',
    '--version',
  ]);
  assert.match(stdout, /drizzle-kit:/);
});
