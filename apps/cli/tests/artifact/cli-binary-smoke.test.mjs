import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const binary = process.env.DONTKSB_CLI_BINARY;

if (!binary) throw new Error('DONTKSB_CLI_BINARY must point to a compiled DontsKb CLI executable.');

test('compiled CLI executes commands without Node.js', async () => {
  const configDir = await mkdtemp(join(tmpdir(), 'dontskb-binary-'));
  try {
    const version = await execFileAsync(binary, ['--version']);
    assert.equal(version.stdout.trim(), process.env.DONTKSB_EXPECTED_VERSION ?? '0.1.0');

    const schema = await execFileAsync(binary, ['schema', 'changes.prepare']);
    const schemaEnvelope = JSON.parse(schema.stdout);
    assert.equal(schemaEnvelope.ok, true);
    assert.equal(schemaEnvelope.data.command, 'changes.prepare');

    const captureSchema = await execFileAsync(binary, ['schema', 'captures.create']);
    const captureContract = JSON.parse(captureSchema.stdout).data;
    assert.equal(captureContract.retry, 'idempotent');
    assert.ok(captureContract.output.stdout.properties.data.required.includes('webUrl'));

    const status = await execFileAsync(binary, ['--config-dir', configDir, 'auth', 'status']);
    const statusEnvelope = JSON.parse(status.stdout);
    assert.equal(statusEnvelope.ok, true);
    assert.equal(statusEnvelope.data.state, 'logged_out');

    const selected = await execFileAsync(binary, [
      '--config-dir',
      configDir,
      'config',
      'use',
      'release-smoke',
      '--server',
      'https://kb.example.com',
    ]);
    const selectedEnvelope = JSON.parse(selected.stdout);
    assert.equal(selectedEnvelope.data.currentProfile, 'release-smoke');
    const listed = await execFileAsync(binary, ['--config-dir', configDir, 'config', 'list']);
    const listedEnvelope = JSON.parse(listed.stdout);
    assert.equal(listedEnvelope.data.profiles[0].server, 'https://kb.example.com');
  } finally {
    await rm(configDir, { recursive: true, force: true });
  }
});

test('compiled CLI cancels capture stdin without EOF', async () => {
  const result = await new Promise((resolve, reject) => {
    const child = spawn(binary, ['captures', 'create', '--text-file', '-'], { stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', chunk => {
      stdout += String(chunk);
    });
    child.stderr.on('data', chunk => {
      stderr += String(chunk);
    });
    child.stdin.write('private incomplete native capture');
    const interrupt = setTimeout(() => child.kill('SIGINT'), 300);
    const guard = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('native CLI did not cancel stdin within 2s'));
    }, 2000);
    child.on('error', error => {
      clearTimeout(interrupt);
      clearTimeout(guard);
      reject(error);
    });
    child.on('close', exitCode => {
      clearTimeout(interrupt);
      clearTimeout(guard);
      resolve({ stdout, stderr, exitCode });
    });
  });
  assert.equal(result.exitCode, 130);
  assert.equal(result.stdout, '');
  assert.equal(JSON.parse(result.stderr).error.code, 'canceled');
  assert.ok(!result.stderr.includes('private incomplete native capture'));
});
