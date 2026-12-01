import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const repositoryRoot = resolve(import.meta.dirname, '../..');
const installer = join(repositoryRoot, 'scripts/install-cli.sh');

async function makeRelease(
  root,
  {
    corruptChecksum = false,
    skillText = 'test capture skill\n',
    includeSkill = true,
    version = '0.5.0',
    protocol = true,
    legacyHelp = false,
  } = {},
) {
  const release = join(root, 'release');
  const staging = join(root, 'staging');
  await mkdir(release, { recursive: true });
  await mkdir(staging, { recursive: true });
  const binary = join(staging, 'dontskb');
  await writeFile(
    binary,
    `#!/bin/sh\ncase "$1" in\n--version) printf '${version}\\n' ;;\n--help) printf '${protocol ? (legacyHelp ? 'DontsKb Java CLI (java-v1)' : 'DontsKb CLI (独立 java-v1 配置与凭据)') : 'DontsKb CLI (legacy)'}\\n' ;;\nesac\n`,
    { mode: 0o755 },
  );
  const skillDir = join(staging, 'skills/dontskb-capture');
  await mkdir(skillDir, { recursive: true });
  await writeFile(join(skillDir, 'SKILL.md'), skillText, { mode: 0o644 });
  const researchDir = join(staging, 'skills/dontskb-research');
  await mkdir(researchDir, { recursive: true });
  await writeFile(join(researchDir, 'SKILL.md'), 'research workflow');
  const archiveName = 'dontskb-linux-x64.tar.gz';
  await execFileAsync('tar', [
    '-czf',
    join(release, archiveName),
    '-C',
    staging,
    'dontskb',
    ...(includeSkill ? ['skills'] : []),
  ]);
  const digest = createHash('sha256')
    .update(await readFile(join(release, archiveName)))
    .digest('hex');
  const checksum = corruptChecksum ? `${digest[0] === '0' ? '1' : '0'}${digest.slice(1)}` : digest;
  await writeFile(join(release, 'SHA256SUMS'), `${checksum}  ${archiveName}\n`);
  return release;
}

async function makeFakeTools(root, release, version = '0.5.0') {
  const bin = join(root, 'fake-bin');
  await mkdir(bin, { recursive: true });
  const gh = join(bin, 'gh');
  await writeFile(
    gh,
    `#!/bin/sh
set -eu
printf '%s\\n' "$*" >> "$FAKE_GH_LOG"
if [ "$1 $2" = "release view" ]; then
  printf 'desktop-v99.0.0\\n'
  exit 0
fi
if [ "$1" = api ]; then
  printf '%s\\n' 'desktop-v99.0.0' 'browser-extension-v50.0.0' 'v9.0.0-java' 'v${version}' 'v0.0.99'
  exit 0
fi
destination=''
while [ "$#" -gt 0 ]; do
  if [ "$1" = "-D" ]; then destination=$2; shift 2; continue; fi
  shift
done
cp "${release}/dontskb-linux-x64.tar.gz" "$destination/"
cp "${release}/SHA256SUMS" "$destination/"
`,
  );
  await chmod(gh, 0o755);
  const uname = join(bin, 'uname');
  await writeFile(uname, '#!/bin/sh\n[ "$1" = "-s" ] && printf "Linux\\n" || printf "x86_64\\n"\n', { mode: 0o755 });
  return bin;
}

function runInstaller(env) {
  return new Promise((resolveResult, reject) => {
    const child = spawn('sh', [installer], { cwd: repositoryRoot, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', chunk => {
      stdout += chunk;
    });
    child.stderr.on('data', chunk => {
      stderr += chunk;
    });
    child.on('error', reject);
    child.on('close', code => resolveResult({ code, stdout, stderr }));
  });
}

test('installer resolves one release tag, verifies the archive, and installs the CLI', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dontskb-installer-'));
  try {
    const release = await makeRelease(root);
    const fakeBin = await makeFakeTools(root, release);
    const installDir = join(root, 'installed');
    const log = join(root, 'gh.log');
    const result = await runInstaller({
      ...process.env,
      PATH: `${fakeBin}:${process.env.PATH}`,
      HOME: join(root, 'home'),
      DONTKSB_INSTALL_DIR: installDir,
      FAKE_GH_LOG: log,
    });
    assert.equal(result.code, 0, result.stderr);
    const installed = join(installDir, 'dontskb');
    const { stdout } = await execFileAsync(installed, ['--version']);
    assert.equal(stdout.trim(), '0.5.0');
    const calls = await readFile(log, 'utf8');
    assert.match(calls, /api --paginate repos\/CrxusDonts\/DontsKb\/releases/);
    assert.match(calls, /release download v0\.5\.0 --repo CrxusDonts\/DontsKb/);
    assert.match(calls, /-p dontskb-linux-x64\.tar\.gz/);
    assert.match(result.stdout, /Installed DontsKb CLI 0\.5\.0/);
    const installedSkill = join(installDir, '.dontskb-cli/current/skills/dontskb-capture/SKILL.md');
    assert.equal(await readFile(installedSkill, 'utf8'), 'test capture skill\n');
    assert.equal((await stat(installedSkill)).mode & 0o777, 0o644);
    const stableSkills = join(installDir, '.dontskb-cli/current/skills');
    assert.ok(result.stdout.includes(stableSkills));
    assert.equal(await readFile(join(stableSkills, 'dontskb-research/SKILL.md'), 'utf8'), 'research workflow');
    const agentLink = join(root, 'activated');
    await symlink(join(stableSkills, 'dontskb-capture'), agentLink);

    assert.deepEqual(await readdir(join(root, 'home')).catch(() => []), []);
    await makeRelease(root, { skillText: 'updated capture skill\n' });
    const updated = await runInstaller({
      ...process.env,
      PATH: `${fakeBin}:${process.env.PATH}`,
      HOME: join(root, 'home'),
      DONTKSB_INSTALL_DIR: installDir,
      FAKE_GH_LOG: log,
    });
    assert.equal(updated.code, 0, updated.stderr);
    assert.equal(await readFile(installedSkill, 'utf8'), 'updated capture skill\n');
    assert.equal(await readFile(join(agentLink, 'SKILL.md'), 'utf8'), 'updated capture skill\n');
    assert.deepEqual((await readdir(installDir)).sort(), ['.dontskb-cli', 'dontskb']);
    assert.deepEqual(await readdir(join(root, 'home')).catch(() => []), []);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('installer keeps the existing CLI when checksum verification fails', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dontskb-installer-'));
  try {
    const release = await makeRelease(root, { corruptChecksum: true });
    const fakeBin = await makeFakeTools(root, release);
    const installDir = join(root, 'installed');
    const log = join(root, 'gh.log');
    await mkdir(installDir, { recursive: true });
    const installed = join(installDir, 'dontskb');
    await writeFile(installed, '#!/bin/sh\nprintf "old\\n"\n', { mode: 0o755 });
    const result = await runInstaller({
      ...process.env,
      PATH: `${fakeBin}:${process.env.PATH}`,
      HOME: join(root, 'home'),
      DONTKSB_INSTALL_DIR: installDir,
      FAKE_GH_LOG: log,
    });
    assert.notEqual(result.code, 0);
    assert.match(result.stderr, /Checksum verification failed/);
    const { stdout } = await execFileAsync(installed);
    assert.equal(stdout.trim(), 'old');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('installer can install older binary-only releases and reports no bundled Skill', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dontskb-installer-old-'));
  try {
    const release = await makeRelease(root, { includeSkill: false, legacyHelp: true });
    const fakeBin = await makeFakeTools(root, release);
    const installDir = join(root, 'installed');
    const result = await runInstaller({
      ...process.env,
      PATH: `${fakeBin}:${process.env.PATH}`,
      HOME: join(root, 'home'),
      DONTKSB_INSTALL_DIR: installDir,
      FAKE_GH_LOG: join(root, 'gh.log'),
    });
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /does not bundle Skills/);
    assert.deepEqual((await readdir(installDir)).sort(), ['.dontskb-cli', 'dontskb']);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

for (const failure of ['staging', 'publication']) {
  test(`installer reports Skill ${failure} failure without claiming complete installation`, async () => {
    const root = await mkdtemp(join(tmpdir(), 'dontskb-installer-skill-failure-'));
    try {
      const release = await makeRelease(root);
      const fakeBin = await makeFakeTools(root, release);
      const installDir = join(root, 'installed');
      await mkdir(installDir, { recursive: true });
      const installed = join(installDir, 'dontskb');
      await writeFile(installed, '#!/bin/sh\nprintf "old\\n"\n', { mode: 0o755 });
      if (failure === 'staging') {
        await writeFile(join(installDir, '.dontskb-cli'), 'directory blocked');
      } else {
        await writeFile(join(fakeBin, 'mv'), '#!/bin/sh\ncase "$3" in */current) exit 1 ;; esac\nexec /bin/mv "$@"\n', {
          mode: 0o755,
        });
      }
      const result = await runInstaller({
        ...process.env,
        PATH: `${fakeBin}:${process.env.PATH}`,
        HOME: join(root, 'home'),
        DONTKSB_INSTALL_DIR: installDir,
        FAKE_GH_LOG: join(root, 'gh.log'),
      });
      assert.notEqual(result.code, 0);
      assert.doesNotMatch(result.stdout, /Installed DontsKb CLI/);
      const { stdout } = await execFileAsync(installed, ['--version']);
      assert.equal(stdout.trim(), 'old');
      assert.deepEqual(await readdir(join(root, 'home')).catch(() => []), []);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
}

test('installer rejects a legacy protocol artifact before replacing the existing CLI', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dontskb-installer-legacy-'));
  try {
    const release = await makeRelease(root, { version: '0.1.0', protocol: false });
    const fakeBin = await makeFakeTools(root, release, '0.1.0');
    const installDir = join(root, 'installed');
    await mkdir(installDir, { recursive: true });
    const installed = join(installDir, 'dontskb');
    const original = '#!/bin/sh\nprintf "existing\\n"\n';
    await writeFile(installed, original, { mode: 0o755 });
    const result = await runInstaller({
      ...process.env,
      PATH: `${fakeBin}:${process.env.PATH}`,
      DONTKSB_INSTALL_DIR: installDir,
      DONTKSB_VERSION: 'v0.1.0',
      FAKE_GH_LOG: join(root, 'gh.log'),
    });
    assert.notEqual(result.code, 0);
    assert.match(result.stderr, /does not advertise the supported java-v1 protocol/);
    assert.equal(await readFile(installed, 'utf8'), original);
    assert.deepEqual(await readdir(installDir), ['dontskb']);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
