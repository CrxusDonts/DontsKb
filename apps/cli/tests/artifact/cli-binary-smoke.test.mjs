import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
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
    assert.equal(version.stdout.trim(), process.env.DONTKSB_EXPECTED_VERSION ?? '0.3.0');

    const schema = await execFileAsync(binary, ['schema', 'changes.prepare']);
    const schemaEnvelope = JSON.parse(schema.stdout);
    assert.equal(schemaEnvelope.ok, true);
    assert.equal(schemaEnvelope.data.command, 'changes.prepare');

    const captureSchema = await execFileAsync(binary, ['schema', 'captures.create']);
    const captureContract = JSON.parse(captureSchema.stdout).data;
    assert.equal(captureContract.retry, 'idempotent');
    assert.ok(captureContract.output.stdout.properties.data.required.includes('webUrl'));

    const htmlSchema = await execFileAsync(binary, ['schema', 'html.insert']);
    const htmlContract = JSON.parse(htmlSchema.stdout).data;
    assert.equal(htmlContract.sideEffect, 'prepare');
    assert.deepEqual(htmlContract.options['external-resources'].enum, ['on', 'off']);
    assert.match(htmlContract.options.file.description, /stdin/);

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

const releaseDirectory = process.env.DONTKSB_CLI_RELEASE_DIR;
test('every release archive includes the portable Skill with safe file modes', {
  skip: !releaseDirectory && 'Set DONTKSB_CLI_RELEASE_DIR to check release archives',
}, async () => {
  const { releaseTargets } = await import('../../scripts/release-targets.mjs');
  for (const { platform } of releaseTargets) {
    const archive = join(releaseDirectory, 'assets', `dontskb-${platform}.tar.gz`);
    const { stdout } = await execFileAsync('tar', ['-tzf', archive]);
    const entries = stdout.trim().split('\n');
    assert.ok(entries.includes('dontskb'), platform);
    assert.ok(entries.includes('skills/dontskb-capture/SKILL.md'), platform);
    assert.ok(
      entries.every(entry => !entry.startsWith('/') && !entry.split('/').includes('..')),
      platform,
    );
    const extracted = await mkdtemp(join(tmpdir(), 'dontskb-release-skill-'));
    try {
      await execFileAsync('tar', ['-xzf', archive, '-C', extracted]);
      const skill = join(extracted, 'skills/dontskb-capture/SKILL.md');
      const sourceSkill = await readFile(new URL('../../skills/dontskb-capture/SKILL.md', import.meta.url), 'utf8');
      assert.equal(await readFile(skill, 'utf8'), sourceSkill, platform);
      assert.equal((await stat(skill)).mode & 0o777, 0o644, platform);
      assert.equal((await stat(join(extracted, 'dontskb'))).mode & 0o777, 0o755, platform);
    } finally {
      await rm(extracted, { recursive: true, force: true });
    }
  }
});
