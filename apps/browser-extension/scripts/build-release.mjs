import { createHash } from 'node:crypto';
import { lstat, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { zipSync } from 'fflate';

const releaseTimestamp = new Date('1980-01-01T00:00:00.000Z');
const excludedPath = /(?:^|\/)(?:\.env[^/]*|[^/]+\.(?:ts|tsx|map))$/;

async function collectFiles(root, directory = root) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    const pathStat = await lstat(path);
    if (pathStat.isSymbolicLink()) throw new Error(`Release input must not contain symlinks: ${path}`);
    if (entry.isDirectory()) files.push(...(await collectFiles(root, path)));
    else if (entry.isFile()) files.push(relative(root, path).replaceAll('\\', '/'));
  }
  return files.sort();
}

function requiredManifestPaths(manifest) {
  return [manifest.background?.service_worker, manifest.action?.default_popup, ...Object.values(manifest.icons ?? {})];
}

export async function buildBrowserExtensionRelease({
  sourceDirectory = resolve(import.meta.dirname, '../dist'),
  outputDirectory,
}) {
  if (!outputDirectory) throw new Error('An output directory is required.');
  const source = resolve(sourceDirectory);
  const output = resolve(outputDirectory);
  const files = await collectFiles(source);
  if (!files.includes('manifest.json')) throw new Error('Extension build is missing manifest.json.');
  if (files.some(path => excludedPath.test(path)))
    throw new Error('Extension build contains source or environment files.');

  const manifest = JSON.parse(await readFile(join(source, 'manifest.json'), 'utf8'));
  if (!/^\d+\.\d+\.\d+(?:\.\d+)?$/.test(manifest.version ?? ''))
    throw new Error('Extension manifest version must use Chromium numeric version syntax.');
  for (const path of requiredManifestPaths(manifest)) {
    if (typeof path !== 'string' || !files.includes(path))
      throw new Error(`Extension manifest references a missing file: ${path}`);
  }

  const entries = Object.fromEntries(
    await Promise.all(files.map(async path => [path, await readFile(join(source, path))])),
  );
  const archiveName = `dontskb-browser-extension-v${manifest.version}.zip`;
  const archiveBytes = zipSync(entries, { level: 9, mtime: releaseTimestamp });
  const checksum = createHash('sha256').update(archiveBytes).digest('hex');
  await mkdir(output, { recursive: true });
  const archivePath = join(output, archiveName);
  const checksumPath = `${archivePath}.sha256`;
  await writeFile(archivePath, archiveBytes);
  await writeFile(checksumPath, `${checksum}  ${archiveName}\n`, { encoding: 'utf8' });
  return { archivePath, checksumPath, version: manifest.version };
}

function argument(name) {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const outputDirectory = argument('--out-dir');
  const result = await buildBrowserExtensionRelease({ outputDirectory });
  console.log(`Created ${basename(result.archivePath)} and ${basename(result.checksumPath)}.`);
}
