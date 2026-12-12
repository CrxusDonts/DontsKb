import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const binary = process.env.DONTKSB_CLI_BINARY;

if (!binary) throw new Error('DONTKSB_CLI_BINARY must point to a compiled DontsApp CLI executable.');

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
    const help = await execFileAsync(binary, ['captures', 'create', '--help']);
    assert.match(help.stdout, /captures create/);
    assert.doesNotMatch(help.stdout, /schema changes.prepare/);
    const { stdout: catalog } = await execFileAsync(binary, ['skills', 'list']);
    const names = JSON.parse(catalog).data.map(skill => skill.name);
    assert.deepEqual(names, [
      'dontskb-capture',
      'dontskb-documents',
      'dontskb-inbox',
      'dontskb-research',
      'dontskb-transfer',
    ]);
    const host = join(configDir, 'agent skills');
    const { stdout: enabled } = await execFileAsync(binary, ['skills', 'install', '--dir', host]);
    assert.deepEqual(JSON.parse(enabled).data.installed, names);
    for (const name of names) {
      const { stdout } = await execFileAsync(binary, ['skills', 'show', name]);
      assert.equal(await readFile(join(host, name, 'SKILL.md'), 'utf8'), JSON.parse(stdout).data.content);
    }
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
  const sourceRoot = new URL('../../skills/', import.meta.url);
  const names = (await readdir(sourceRoot)).sort();
  for (const { platform } of releaseTargets) {
    const archive = join(releaseDirectory, 'assets', `dontskb-${platform}.tar.gz`);
    // Read the raw member names. The macOS tar listing hides AppleDouble files.
    const { stdout } = await execFileAsync('python3', [
      '-c',
      'import json,sys,tarfile; print(json.dumps(tarfile.open(sys.argv[1]).getnames()))',
      archive,
    ]);
    const entries = JSON.parse(stdout);
    assert.ok(
      entries.every(entry => !entry.split('/').some(part => part.startsWith('._'))),
      platform,
    );
    assert.ok(entries.includes('dontskb'), platform);
    for (const name of names) assert.ok(entries.includes(`skills/${name}/SKILL.md`), platform);
    assert.ok(
      entries.every(entry => !entry.startsWith('/') && !entry.split('/').includes('..')),
      platform,
    );
    const extracted = await mkdtemp(join(tmpdir(), 'dontskb-release-skill-'));
    try {
      await execFileAsync('tar', ['-xzf', archive, '-C', extracted]);
      assert.deepEqual((await readdir(join(extracted, 'skills'))).sort(), names);
      for (const name of names) {
        const skill = join(extracted, 'skills', name, 'SKILL.md');
        assert.equal(
          await readFile(skill, 'utf8'),
          await readFile(new URL(`${name}/SKILL.md`, sourceRoot), 'utf8'),
          platform,
        );
        assert.equal((await stat(skill)).mode & 0o777, 0o644, platform);
      }
      assert.equal((await stat(join(extracted, 'dontskb'))).mode & 0o777, 0o755, platform);
    } finally {
      await rm(extracted, { recursive: true, force: true });
    }
  }
});
