import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export function assertNewerVersion(candidate, current) {
  const parse = value => {
    if (!/^\d+\.\d+\.\d+$/.test(value)) throw new Error('Expected a stable semantic version');
    return value.split('.').map(BigInt);
  };
  const next = parse(candidate);
  const previous = parse(current);
  for (let index = 0; index < 3; index++) {
    if (next[index] > previous[index]) return;
    if (next[index] < previous[index]) break;
  }
  throw new Error('Release version must be newer than the current public release');
}

export function createManifest({ version, baseUrl, signature, notes = '' }) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('A stable semantic version is required');
  const base = new URL(baseUrl);
  if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash) {
    throw new Error('A public HTTPS download directory is required');
  }
  if (!signature?.trim()) throw new Error('Update signature is required');
  if (!base.pathname.endsWith('/')) base.pathname += '/';
  const artifact = { url: new URL('DontsKb.app.tar.gz', base).href, signature: signature.trim() };
  return {
    version,
    notes,
    pub_date: new Date().toISOString(),
    platforms: {
      'darwin-aarch64': artifact,
      'darwin-x86_64': artifact,
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [bundle, baseUrl, notesFile] = process.argv.slice(2);
  if (!bundle || !baseUrl)
    throw new Error('Usage: update-manifest.mjs BUNDLE_DIRECTORY HTTPS_DOWNLOAD_DIRECTORY [NOTES_FILE]');
  const config = JSON.parse(await readFile(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf8'));
  const signature = await readFile(resolve(bundle, 'macos/DontsKb.app.tar.gz.sig'), 'utf8');
  // Do not publish a manifest that points to a missing archive.
  const archive = await readFile(resolve(bundle, 'macos/DontsKb.app.tar.gz'));
  if (!archive.length) throw new Error('Update archive is empty');
  const notes = notesFile ? await readFile(notesFile, 'utf8') : '';
  await writeFile(
    resolve(bundle, 'latest.json'),
    `${JSON.stringify(createManifest({ version: config.version, baseUrl, signature, notes }), null, 2)}\n`,
  );
}
