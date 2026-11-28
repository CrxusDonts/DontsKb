import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(import.meta.dirname, '../..');
const workflow = await readFile(path.join(root, '.github/workflows/build-mobile.yml'), 'utf8');
const scripts = [...workflow.matchAll(/node --input-type=module <<'JS'\n([\s\S]*?)\n +JS/g)].map(match => match[1]);

test('Android CI accepts the checked-in Flutter pubspec version', () => {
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
  const version = '0.2.10';
  const files = {
    'apps/flutter_client/pubspec.yaml': `name: dontskb_client\nversion: ${version}+12\n`,
    'apps/flutter_client/releases/0.2.10/manifest.json': JSON.stringify({
      versionName: version,
      versionCode: 2010,
      applicationId: 'com.ddonts.dontskb.mobile',
      filename: 'DontsKb_0.2.10_arm64.apk',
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

test('Android CI rejects malformed or out-of-range Flutter semantic versions', async t => {
  const bad = await releaseFixture(t, {
    'apps/flutter_client/pubspec.yaml': 'name: dontskb_client\nversion: 0.2.10-beta\n',
  });
  assert.notEqual(bad(0).status, 0);

  const overflow = await releaseFixture(t, {
    'apps/flutter_client/pubspec.yaml': 'name: dontskb_client\nversion: 0.1000.0+1\n',
  });
  assert.notEqual(overflow(0).status, 0);
});

test('Android publication rejects an APK manifest with a stale version code or wrong app ID', async t => {
  const stale = await releaseFixture(t, {
    'apps/flutter_client/releases/0.2.10/manifest.json': JSON.stringify({
      versionName: '0.2.10',
      versionCode: 1011,
      applicationId: 'com.ddonts.dontskb.mobile',
      filename: 'DontsKb_0.2.10_arm64.apk',
      certificateSha256: 'test-certificate',
    }),
  });
  assert.notEqual(stale(2).status, 0);

  const wrongApp = await releaseFixture(t, {
    'apps/flutter_client/releases/0.2.10/manifest.json': JSON.stringify({
      versionName: '0.2.10',
      versionCode: 2010,
      applicationId: 'com.example.other',
      filename: 'DontsKb_0.2.10_arm64.apk',
      certificateSha256: 'test-certificate',
    }),
  });
  assert.notEqual(wrongApp(2).status, 0);
});
