import { execFile, spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { Writable } from 'node:stream';
import { promisify } from 'node:util';
import { CliError } from './errors.js';
import { readJsonFile, writeJsonAtomic } from './files.js';
import { cliInstallation } from './installation.js';
import { SESSION_LOCK_OPTIONS, withFileLock } from './session-store.js';

declare const DONTSKB_INSTALLER: string;
const officialRepository = 'CrxusDonts/DontsKb';
const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const execFileAsync = promisify(execFile);
const day = 24 * 60 * 60 * 1000;
type Installation = Awaited<ReturnType<typeof cliInstallation>>;

function compareVersions(left: string, right: string) {
  if (!versionPattern.test(left) || !versionPattern.test(right)) throw new CliError('local_io', 'CLI 版本号无效。');
  const a = left.split('.').map(BigInt);
  const b = right.split('.').map(BigInt);
  for (const [index, part] of a.entries()) {
    if (part !== b[index]) return part > b[index]! ? 1 : -1;
  }
  return 0;
}

async function releaseRepository(installation: Installation) {
  if (!installation.store) return officialRepository;
  const repository = await readFile(join(installation.bundle, '.release-repo'), 'utf8')
    .then(value => value.trim())
    .catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return officialRepository;
      throw error;
    });
  if (!/^[\w-]+\/[\w-][\w.-]*$/.test(repository)) throw new CliError('local_io', '安装记录中的发布仓库无效。');
  return repository;
}

function installerError(stderr: string, checking: boolean, repo: string) {
  const releases = `https://github.com/${repo}/releases`;
  if (stderr.includes('Required command not found: gh')) {
    return new CliError('local_io', '匿名访问 GitHub 受限，当前找不到用于认证的 gh。', {
      nextAction: '安装 gh 后重新运行 dontskb update。',
    });
  }
  if (/checksum|version mismatch|does not advertise|does not contain/i.test(stderr)) {
    return new CliError('local_io', '下载的 CLI 发布包未通过完整性或版本校验。', {
      nextAction: `核对 ${releases} 的发布资产后重试。`,
    });
  }
  if (/permission denied|read-only file system|no space left|installation path is occupied/i.test(stderr)) {
    return new CliError('local_io', '安装目录无法写入。', { nextAction: '检查安装目录、权限和剩余空间后重试。' });
  }
  return new CliError('network', checking ? '无法查询 CLI 发布版本。' : 'CLI 更新未完成。', {
    nextAction: `运行 gh auth status，检查网络以及对 ${releases} 的访问后重试。`,
  });
}

// Keep the installer, gh and tar in the same process group so cancellation stops the whole update.
async function runInstaller(repo: string, install?: { tag: string; directory: string; assets?: string }) {
  const source =
    typeof DONTSKB_INSTALLER === 'undefined'
      ? await readFile(new URL('../../../scripts/install-cli.sh', import.meta.url), 'utf8')
      : DONTSKB_INSTALLER;
  const args = [
    '-c',
    source,
    'dontskb-installer',
    ...(install?.assets ? ['--local-release', install.assets] : install ? [] : ['--latest-tag']),
  ];
  const child = spawn('/bin/sh', args, {
    env: {
      ...process.env,
      GH_HOST: 'github.com',
      GH_PROMPT_DISABLED: '1',
      GH_NO_UPDATE_NOTIFIER: '1',
      DONTKSB_REPO: repo,
      DONTKSB_VERSION: install?.tag ?? '',
      DONTKSB_INSTALL_DIR: install?.directory ?? '',
    },
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '',
    stderr = '';
  child.stdout.on('data', data => {
    stdout = (stdout + data).slice(-8192);
  });
  child.stderr.on('data', data => {
    stderr = (stderr + data).slice(-8192);
  });
  let interrupted = false;
  let timedOut = false;
  const terminate = () => {
    if (child.pid) {
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
      }
    }
  };
  const cancel = () => {
    interrupted = true;
    terminate();
  };
  const timer = setTimeout(
    () => {
      timedOut = true;
      terminate();
    },
    install ? 300_000 : 15_000,
  );
  process.once('SIGINT', cancel);
  process.once('SIGTERM', cancel);
  try {
    const code = await new Promise<number | null>((resolve, reject) => {
      child.once('error', reject);
      child.once('close', resolve);
    });
    if (interrupted) throw new CliError('canceled', '更新操作已取消。');
    if (timedOut)
      throw new CliError('network', '访问 CLI 发布源超时。', { nextAction: '检查网络后运行 dontskb update --check。' });
    if (code !== 0) throw installerError(stderr, !install, repo);
    return stdout.trim();
  } finally {
    clearTimeout(timer);
    process.off('SIGINT', cancel);
    process.off('SIGTERM', cancel);
  }
}

type UpdateCache = { attemptedAt: number; latest: string; notified: string };

function cachePath(repo: string) {
  return join(process.env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'dontskb', 'updates', repo, 'status.json');
}

async function readCache(file: string): Promise<UpdateCache> {
  const cache = await readJsonFile<UpdateCache>(file).catch(() => null);
  return {
    attemptedAt: typeof cache?.attemptedAt === 'number' && Number.isFinite(cache.attemptedAt) ? cache.attemptedAt : 0,
    latest: typeof cache?.latest === 'string' && versionPattern.test(cache.latest) ? cache.latest : '',
    notified: typeof cache?.notified === 'string' ? cache.notified : '',
  };
}

type Release = { tag_name: string; draft: boolean; prerelease: boolean };

async function githubResponse(fetcher: typeof fetch, url: string, signal: AbortSignal) {
  try {
    return await fetcher(url, { headers: { 'User-Agent': 'DontsApp-CLI' }, signal });
  } catch {
    throw new CliError('network', '无法连接 GitHub 发布源。', {
      nextAction: '检查网络后运行 dontskb update --check。',
    });
  }
}

async function latestRelease(repo: string, fetcher: typeof fetch) {
  let latest = '';
  const deadline = AbortSignal.timeout(15_000);
  for (let page = 1; ; page++) {
    const response = await githubResponse(
      fetcher,
      `https://api.github.com/repos/${repo}/releases?per_page=100&page=${page}`,
      deadline,
    );
    if (response.status === 403 || response.status === 404 || response.status === 429) {
      // Private repositories and rate-limited anonymous checks can use the installer's authenticated gh path.
      const tag = await runInstaller(repo);
      if (tag.startsWith('v') && versionPattern.test(tag.slice(1))) return { version: tag.slice(1), useGh: true };
      break;
    }
    if (!response.ok) throw installerError('', true, repo);
    const releases = (await response.json().catch(() => null)) as Release[] | null;
    if (!Array.isArray(releases)) throw new CliError('network', 'GitHub 发布列表格式无效。');
    for (const release of releases) {
      if (
        !release ||
        release.draft !== false ||
        release.prerelease !== false ||
        typeof release.tag_name !== 'string' ||
        !release.tag_name.startsWith('v')
      )
        continue;
      const version = release.tag_name.slice(1);
      if (versionPattern.test(version) && (!latest || compareVersions(version, latest) > 0)) latest = version;
    }
    if (releases.length < 100) break;
  }
  if (!latest)
    throw new CliError('not_found', '发布源中没有可用的 CLI 稳定版。', {
      nextAction: `查看 https://github.com/${repo}/releases。`,
    });
  return { version: latest, useGh: false };
}

async function installRelease(repo: string, tag: string, directory: string, useGh: boolean, fetcher: typeof fetch) {
  if (useGh) return runInstaller(repo, { tag, directory });
  const assets = await mkdtemp(join(tmpdir(), 'dontskb-update-'));
  const cancellation = new AbortController();
  const cancel = () => cancellation.abort();
  const signal = AbortSignal.any([cancellation.signal, AbortSignal.timeout(300_000)]);
  process.once('SIGINT', cancel);
  process.once('SIGTERM', cancel);
  try {
    for (const filename of ['SHA256SUMS', `dontskb-${process.platform}-${process.arch}.tar.gz`]) {
      const response = await githubResponse(
        fetcher,
        `https://github.com/${repo}/releases/download/${tag}/${filename}`,
        signal,
      );
      if (!response.ok || !response.body)
        throw new CliError('network', `无法下载 ${tag} 的 ${filename}（HTTP ${response.status}）。`);
      await response.body.pipeTo(
        Writable.toWeb(createWriteStream(join(assets, filename), { flags: 'wx', mode: 0o600 })),
        { signal },
      );
    }
    await runInstaller(repo, { tag, directory, assets });
  } catch (error) {
    if (cancellation.signal.aborted) throw new CliError('canceled', '更新操作已取消。');
    if (signal.aborted || error instanceof TypeError)
      throw new CliError('network', '发布文件下载中断。', { nextAction: '检查网络后重新运行 dontskb update。' });
    throw error;
  } finally {
    process.off('SIGINT', cancel);
    process.off('SIGTERM', cancel);
    await rm(assets, { recursive: true, force: true });
  }
}

export async function updateCli(
  currentVersion: string,
  checkOnly: boolean,
  fetcher = globalThis.fetch,
  installation?: Installation,
) {
  installation ??= await cliInstallation();
  const repo = await releaseRepository(installation);
  const { version: latestVersion, useGh } = await latestRelease(repo, fetcher);
  const tag = 'v' + latestVersion;
  const releaseUrl = `https://github.com/${repo}/releases/tag/${tag}`;
  const file = cachePath(repo);
  await withFileLock(file, SESSION_LOCK_OPTIONS, async () => {
    await writeJsonAtomic(file, { ...(await readCache(file)), latest: latestVersion, attemptedAt: Date.now() });
  }).catch(() => {}); // A read-only cache must not prevent an explicit update.
  const result = { currentVersion, latestVersion, releaseUrl, installation: installation.kind };
  const comparison = compareVersions(currentVersion, latestVersion);
  if (comparison >= 0) return { ...result, status: comparison === 0 ? 'current' : 'ahead' };
  const nextAction = installation.store
    ? '运行 dontskb update 安装新版。'
    : installation.kind === 'source'
      ? '当前运行的是源码构建。更新源码后重新构建 CLI，或从发布页安装正式版。'
      : `从 ${releaseUrl} 下载当前平台的归档并替换原解压包，或使用该版本的 install.sh 安装可自更新版本。`;
  if (checkOnly) return { ...result, status: 'available', nextAction };
  const store = installation.store;
  if (!store) throw new CliError('usage', '当前 CLI 由源码或手动解压包提供。', { nextAction, extra: result });

  const directory = dirname(store);
  const entry = join(directory, 'dontskb');
  return withFileLock(join(store, '.update', 'install'), { ...SESSION_LOCK_OPTIONS, waitMs: 0 }, async () => {
    const active = await realpath(entry);
    if (
      basename(active) !== 'dontskb' ||
      dirname(dirname(active)) !== join(store, 'releases') ||
      active !== (await realpath(join(store, 'current', 'dontskb')))
    ) {
      throw new CliError('conflict', 'CLI 入口与安装记录不一致。', {
        nextAction: `用 ${releaseUrl} 的安装脚本修复该安装目录。`,
      });
    }
    // The process may have started before another updater switched the active release.
    const activeVersion = (await execFileAsync(active, ['--version'], { timeout: 5000 })).stdout.trim();
    const activeComparison = compareVersions(activeVersion, latestVersion);
    if (activeComparison >= 0)
      return { ...result, currentVersion: activeVersion, status: activeComparison === 0 ? 'current' : 'ahead' };
    await installRelease(repo, tag, directory, useGh, fetcher);
    const installed = (await execFileAsync(entry, ['--version'], { timeout: 5000 })).stdout.trim();
    if (installed !== latestVersion)
      throw new CliError('conflict', '更新后实际运行的版本与目标版本不一致。', {
        nextAction: '运行 dontskb --version 检查当前入口。',
      });
    return { ...result, previousVersion: activeVersion, currentVersion: installed, status: 'updated' };
  });
}

export async function notifyOfUpdate(currentVersion: string, args: string[]) {
  if (
    !process.stdout.isTTY ||
    !process.stderr.isTTY ||
    process.env.CI ||
    process.env.DONTKSB_NO_UPDATE_CHECK === '1' ||
    args.some(arg => ['update', '--version', '--format'].includes(arg) || arg.startsWith('--format='))
  )
    return;
  const installation = await cliInstallation();
  if (!installation.store) return;
  const file = cachePath(await releaseRepository(installation));
  await withFileLock(file, { ...SESSION_LOCK_OPTIONS, waitMs: 0 }, async () => {
    const cache = await readCache(file);
    const now = Date.now();
    const refresh = !cache.attemptedAt || now < cache.attemptedAt || now - cache.attemptedAt >= day;
    const notify = cache.latest && cache.notified !== cache.latest && compareVersions(currentVersion, cache.latest) < 0;
    if (!refresh && !notify) return;
    if (refresh) cache.attemptedAt = now;
    if (notify) cache.notified = cache.latest;
    await writeJsonAtomic(file, cache);
    if (notify) process.stderr.write(`DontsApp CLI ${currentVersion} → ${cache.latest}，运行 dontskb update 升级。\n`);
    if (refresh) {
      const checker = spawn(process.execPath, ['update', '--check'], { detached: true, stdio: 'ignore' });
      checker.on('error', () => {});
      checker.unref();
    }
  });
}
