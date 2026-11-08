import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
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
    assert.equal(
      version.stdout.trim(),
      process.env.DONTKSB_EXPECTED_VERSION ??
        JSON.parse(await readFile(new URL('../../package.json', import.meta.url), 'utf8')).version,
    );

    const schema = await execFileAsync(binary, ['schema', 'edits']);
    const schemaEnvelope = JSON.parse(schema.stdout);
    assert.equal(schemaEnvelope.ok, true);
    assert.equal(schemaEnvelope.protocol, 'java-opaque-v1');
    assert.equal(schemaEnvelope.data.protocol, 'java-content-edits-v1');
    const help = await execFileAsync(binary, ['--help']);
    assert.match(help.stdout, /captures create/);
    assert.doesNotMatch(help.stdout, /schema changes.prepare/);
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
    assert.equal(selectedEnvelope.data.profile, 'release-smoke');
    const listed = await execFileAsync(binary, ['--config-dir', configDir, 'config', 'list']);
    const listedEnvelope = JSON.parse(listed.stdout);
    assert.equal(listedEnvelope.data.profiles['release-smoke'].baseUrl, 'https://kb.example.com');
  } finally {
    await rm(configDir, { recursive: true, force: true });
  }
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
