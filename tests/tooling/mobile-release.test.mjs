import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(import.meta.dirname, '../..');
const workflow = await readFile(path.join(root, '.github/workflows/build-mobile.yml'), 'utf8');
const scripts = [...workflow.matchAll(/node --input-type=module <<'JS'\n([\s\S]*?)\n +JS/g)].map(match => match[1]);

test('Android CI accepts the checked-in version files', () => {
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', scripts[0]], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, SIGNED: 'false', PUBLISH: 'false' },
  });
  assert.equal(result.status, 0, result.stderr);
});

async function releaseFixture(t, changes = {}) {
  const directory = await mkdtemp(path.join(tmpdir(), 'dontskb-mobile-release-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const version = '0.1.1';
  const files = {
    'apps/mobile/package.json': JSON.stringify({ version }),
    'apps/mobile/src-tauri/tauri.conf.json': JSON.stringify({ version, bundle: { android: { versionCode: 1001 } } }),
    'apps/mobile/src-tauri/Cargo.toml': '[package]\nname = "dontskb-mobile"\nversion = "0.1.1"\n',
    'apps/mobile/src-tauri/Cargo.lock': '[[package]]\nname = "dontskb-mobile"\nversion = "0.1.1"\n',
    'apps/mobile/releases/0.1.1/manifest.json': JSON.stringify({
      versionName: version,
      versionCode: 1001,
      applicationId: 'com.ddonts.dontskb.mobile',
      filename: 'DontsKb_0.1.1_arm64.apk',
      certificateSha256: 'test-certificate',
    }),
    ...changes,
  };
  for (const [file, body] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(directory, file)), { recursive: true });
    await writeFile(path.join(directory, file), body);
  }
  return (script, env = {}) =>
    spawnSync(process.execPath, ['--input-type=module', '--eval', scripts[script]], {
      cwd: directory,
      encoding: 'utf8',
      env: { ...process.env, DONTSKB_ANDROID_CERTIFICATE_SHA256: 'test-certificate', ...env },
    });
}

test('Android CI accepts matching release versions and rejects publication without release signing', async t => {
  const run = await releaseFixture(t);
  assert.equal(run(0, { SIGNED: 'true', PUBLISH: 'true' }).status, 0);
  assert.notEqual(run(0, { SIGNED: 'false', PUBLISH: 'true' }).status, 0);
});

test('Android CI rejects a mismatched Cargo lockfile before building', async t => {
  const run = await releaseFixture(t, {
    'apps/mobile/src-tauri/Cargo.lock': '[[package]]\nname = "dontskb-mobile"\nversion = "0.1.0"\n',
  });
  assert.notEqual(run(0).status, 0);
});

test('Android CI reads the Cargo package version rather than a matching dependency version', async t => {
  const run = await releaseFixture(t, {
    'apps/mobile/src-tauri/Cargo.toml':
      '[package]\nname = "dontskb-mobile"\nversion = "0.1.0"\n[dependencies]\nexample = { version = "0.1.1" }\n',
  });
  assert.notEqual(run(0).status, 0);
});

test('Android CI rejects a version code that cannot upgrade the matching semantic version', async t => {
  const run = await releaseFixture(t, {
    'apps/mobile/src-tauri/tauri.conf.json': JSON.stringify({
      version: '0.1.1',
      bundle: { android: { versionCode: 1000 } },
    }),
  });
  assert.notEqual(run(0).status, 0);
});

test('Android publication rejects an APK manifest with a stale version code', async t => {
  const run = await releaseFixture(t, {
    'apps/mobile/releases/0.1.1/manifest.json': JSON.stringify({
      versionName: '0.1.1',
      versionCode: 1000,
      applicationId: 'com.ddonts.dontskb.mobile',
      filename: 'DontsKb_0.1.1_arm64.apk',
      certificateSha256: 'test-certificate',
    }),
  });
  assert.notEqual(run(2).status, 0);
});

test('generic workspace verification never executes mobile host Rust tasks', () => {
  const report = JSON.parse(
    execFileSync(
      process.execPath,
      [path.join(root, 'node_modules/turbo/bin/turbo'), 'run', 'check', 'test', '--dry=json'],
      { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    ),
  );
  const mobileTasks = report.tasks.filter(task => task.package === '@dontskb/mobile');
  assert.ok(mobileTasks.every(task => task.command === '<NONEXISTENT>'));
});
