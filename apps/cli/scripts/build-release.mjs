#!/usr/bin/env bun
import { createHash } from 'node:crypto';
import { chmod, copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { releaseTargets } from './release-targets.mjs';

function readOptions(argv) {
  const index = argv.indexOf('--out-dir');
  if (index === -1 || !argv[index + 1]) {
    throw new Error('Usage: bun apps/cli/scripts/build-release.mjs --out-dir <directory> [--platform <name>]');
  }
  const platformIndex = argv.indexOf('--platform');
  const platform = platformIndex === -1 ? undefined : argv[platformIndex + 1];
  if (platformIndex !== -1 && !platform) throw new Error('--platform requires a value.');
  const targets = platform ? releaseTargets.filter(target => target.platform === platform) : releaseTargets;
  if (targets.length === 0) throw new Error(`Unsupported release platform: ${platform}.`);
  return { outputDirectory: resolve(argv[index + 1]), targets };
}

async function run(command) {
  const child = Bun.spawn(command, { stdout: 'inherit', stderr: 'inherit' });
  const exitCode = await child.exited;
  if (exitCode !== 0) throw new Error(`${command[0]} exited with status ${exitCode}.`);
}

const { outputDirectory, targets } = readOptions(process.argv.slice(2));
const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const cliRoot = resolve(scriptDirectory, '..');
const repositoryRoot = resolve(cliRoot, '../..');
const binaryDirectory = join(outputDirectory, 'binaries');
const assetDirectory = join(outputDirectory, 'assets');

await rm(outputDirectory, { recursive: true, force: true });
await mkdir(binaryDirectory, { recursive: true });
await mkdir(assetDirectory, { recursive: true });
// Bun stages cross-target runtimes in the process cwd. Keep those temporary files
// inside the disposable release directory instead of polluting the repository.
process.chdir(outputDirectory);

for (const { platform, bunTarget } of targets) {
  const platformDirectory = join(binaryDirectory, platform);
  const executable = join(platformDirectory, 'dontskb');
  await mkdir(platformDirectory, { recursive: true });
  const result = await Bun.build({
    entrypoints: [join(cliRoot, 'src/bin.ts')],
    minify: true,
    sourcemap: 'none',
    compile: {
      target: bunTarget,
      outfile: executable,
      autoloadDotenv: false,
      autoloadBunfig: false,
      autoloadPackageJson: false,
    },
  });
  if (!result.success) {
    const messages = result.logs.map(log => log.message).join('\n');
    throw new Error(`Failed to compile ${platform}:\n${messages}`);
  }
  await chmod(executable, 0o755);
  const skillDirectory = join(platformDirectory, 'skills', 'dontskb-capture');
  await mkdir(skillDirectory, { recursive: true });
  await chmod(join(platformDirectory, 'skills'), 0o755);
  await chmod(skillDirectory, 0o755);
  const skillPath = join(skillDirectory, 'SKILL.md');
  await copyFile(join(cliRoot, 'skills', 'dontskb-capture', 'SKILL.md'), skillPath);
  await chmod(skillPath, 0o644);
  await run([
    'tar',
    '-czf',
    join(assetDirectory, `dontskb-${platform}.tar.gz`),
    '-C',
    platformDirectory,
    'dontskb',
    'skills',
  ]);
}

await copyFile(resolve(repositoryRoot, 'scripts/install-cli.sh'), join(assetDirectory, 'install.sh'));
await chmod(join(assetDirectory, 'install.sh'), 0o755);

const checksumLines = [];
for (const { platform } of targets) {
  const filename = `dontskb-${platform}.tar.gz`;
  const bytes = await readFile(join(assetDirectory, filename));
  checksumLines.push(`${createHash('sha256').update(bytes).digest('hex')}  ${filename}`);
}
await writeFile(join(assetDirectory, 'SHA256SUMS'), `${checksumLines.join('\n')}\n`);
