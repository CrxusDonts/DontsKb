import { execFileSync } from 'node:child_process';
import { appendFileSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(import.meta.dirname, '..');
const shaPattern = /^[0-9a-f]{40}$/;
const git = (cwd, ...args) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const isAncestor = (cwd, base, head) => {
  if (!shaPattern.test(base ?? '') || !shaPattern.test(head ?? '')) return false;
  try {
    git(cwd, 'merge-base', '--is-ancestor', base, head);
    return true;
  } catch {
    return false;
  }
};

export function selectBaseline(runs, { cwd = root, head, currentRunId }) {
  return runs.find(
    run =>
      String(run.id) !== String(currentRunId) &&
      run.conclusion === 'success' &&
      run.head_branch === 'main' &&
      isAncestor(cwd, run.head_sha, head),
  )?.head_sha;
}

export function planVerification({
  cwd = root,
  base,
  head = git(cwd, 'rev-parse', 'HEAD'),
  full = false,
  turbo = path.join(root, 'node_modules/turbo/bin/turbo'),
} = {}) {
  let reason = full ? 'Manual full verification' : 'Changes since the last successful production workflow';
  let files = [];
  if (!full && !isAncestor(cwd, base, head)) {
    full = true;
    reason = 'No usable successful ancestor; verifying everything';
  }
  if (!full) {
    files = git(cwd, 'diff', '--name-only', '-z', base, head).split('\0').filter(Boolean);
    // Unknown root inputs are conservative: scripts, CI, lockfiles and global configuration broaden the gate.
    const known = file =>
      /^(apps|packages|docs|ops|tests\/operations|tests\/tooling)\//.test(file) ||
      /^(README\.md|AGENTS\.md|LICENSE|compose[^/]*\.ya?ml)$/.test(file);
    if (files.some(file => !known(file))) {
      full = true;
      reason = 'Global configuration or unclassified input changed';
    }
  }
  const report = JSON.parse(
    execFileSync(
      process.execPath,
      [turbo, 'run', 'test', ...(full ? [] : [`--filter=...[${base}...${head}]`]), '--dry=json'],
      {
        cwd,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    ),
  );
  const packages = report.packages.filter(pkg => pkg !== '//').sort();
  if (packages.some(pkg => !/^@dontskb\/[a-z-]+$/.test(pkg))) throw new Error('Unexpected workspace package name');
  const operations = files.some(file => /^(ops\/|compose[^/]*\.ya?ml|tests\/operations\/)/.test(file));
  return {
    base: full ? null : base,
    head,
    full,
    reason,
    packages,
    deploy: full || operations || packages.some(pkg => ['@dontskb/api', '@dontskb/web', '@dontskb/blog'].includes(pkg)),
    web: packages.includes('@dontskb/web'),
    tooling: full || operations || packages.length > 0 || files.some(file => file.startsWith('tests/tooling/')),
    allTooling: full || files.some(file => file.startsWith('tests/tooling/')),
    backup: full || operations || packages.includes('@dontskb/api'),
  };
}

export function commandsFor(plan, phase) {
  const packages = plan.packages;
  const turbo = (task, selected, extra = []) =>
    selected.length
      ? [['pnpm', 'exec', 'turbo', 'run', task, ...selected.map(pkg => `--filter=${pkg}`), ...extra]]
      : [];
  switch (phase) {
    case 'test':
      return turbo('test', packages, ['--cache=local:rw', '--concurrency=2']);
    case 'check':
      return turbo('check', packages, ['--cache=local:rw']);
    case 'build':
      return [
        ...turbo(
          'build',
          packages.filter(pkg => pkg !== '@dontskb/web'),
          ['--cache=local:rw'],
        ),
        ...(packages.includes('@dontskb/web') ? [['pnpm', '--filter', '@dontskb/web', 'build:bundle']] : []),
      ];
    case 'artifact':
      return [
        ...(packages.includes('@dontskb/api')
          ? [
              [
                'pnpm',
                '--filter',
                '@dontskb/api',
                'exec',
                'node',
                '--test',
                'tests/artifact/production-artifact.test.mjs',
              ],
            ]
          : []),
        ...(packages.includes('@dontskb/sdk') ? [['pnpm', '--filter', '@dontskb/sdk', 'test:artifact']] : []),
      ];
    case 'tooling': {
      if (!plan.tooling) return [];
      const files = readdirSync(path.join(root, 'tests/tooling'))
        .filter(file => file.endsWith('.test.mjs'))
        .filter(file => {
          if (plan.full || plan.allTooling) return true;
          if (file.startsWith('cli-')) return packages.includes('@dontskb/cli');
          if (file.startsWith('browser-extension-')) return packages.includes('@dontskb/browser-extension');
          return true;
        });
      return [['pnpm', 'exec', 'node', '--test', ...files.map(file => `tests/tooling/${file}`)]];
    }
    default:
      throw new Error('Unknown verification phase');
  }
}

async function main() {
  const phase = process.argv[2];
  const planFile =
    process.env.CI_PLAN ?? path.join(process.env.RUNNER_TEMP ?? '/tmp', 'dontskb-verification-plan.json');
  if (phase === 'plan') {
    let base;
    const full = process.env.CI_FULL === 'true';
    if (!full) {
      try {
        const response = await fetch(
          `https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/actions/workflows/deploy-production.yml/runs?branch=main&status=success&per_page=100`,
          {
            headers: { Authorization: `Bearer ${process.env.GH_TOKEN}`, Accept: 'application/vnd.github+json' },
            signal: AbortSignal.timeout(15000),
          },
        );
        if (!response.ok) throw new Error('Baseline lookup failed');
        base = selectBaseline((await response.json()).workflow_runs, {
          head: process.env.GITHUB_SHA,
          currentRunId: process.env.GITHUB_RUN_ID,
        });
      } catch {
        console.warn('Could not resolve a successful ancestor; using full verification.');
      }
    }
    const plan = planVerification({ base, head: process.env.GITHUB_SHA, full });
    writeFileSync(planFile, JSON.stringify(plan));
    if (process.env.GITHUB_OUTPUT) {
      for (const key of ['deploy', 'web', 'tooling', 'backup'])
        appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${plan[key]}\n`);
      appendFileSync(process.env.GITHUB_OUTPUT, `packages=${plan.packages.length > 0}\n`);
    }
    console.log(
      `${plan.reason}\nBase: ${plan.base ?? 'full'}\nPackages: ${plan.packages.join(', ') || 'none'}\nDeploy: ${plan.deploy}`,
    );
    return;
  }
  const plan = JSON.parse(readFileSync(planFile, 'utf8'));
  for (const args of commandsFor(plan, phase)) {
    console.log(`corepack ${args.join(' ')}`);
    execFileSync('corepack', args, {
      cwd: root,
      stdio: 'inherit',
      env: {
        ...process.env,
        PATH: `${path.join(root, 'scripts/bin')}${path.delimiter}${process.env.PATH}`,
      },
    });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
