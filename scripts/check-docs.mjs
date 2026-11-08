import { execFileSync } from 'node:child_process';
import { access, readFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
export async function checkDocuments(root, files) {
  const errors = [];
  for (const file of files) {
    let fence = '';
    let number = 0;
    for (const line of (await readFile(resolve(root, file), 'utf8')).split('\n')) {
      number++;
      const marker = line.trimStart().match(/^(`{3,}|~{3,})/)?.[1];
      if (marker) {
        if (!fence) fence = marker;
        else if (marker[0] === fence[0] && marker.length >= fence.length) fence = '';
        continue;
      }
      if (fence) continue;
      for (const match of line.matchAll(/\]\((<[^>]+>|[^)]+)\)/g)) {
        const target = match[1].replace(/^<|>$/g, '').split(' "')[0];
        if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('//')) continue;
        const path = decodeURIComponent(target.split(/[?#]/)[0]);
        if (!path) continue;
        const destination = resolve(
          root,
          path.startsWith('/') ? path.slice(1) : relative(root, resolve(root, dirname(file), path)),
        );
        const fromRoot = relative(root, destination);
        if (fromRoot === '..' || fromRoot.startsWith('..' + sep) || isAbsolute(fromRoot))
          errors.push(`${file}:${number}: outside repository: ${target}`);
        else
          try {
            await access(destination);
          } catch {
            errors.push(`${file}:${number}: missing target: ${target}`);
          }
      }
    }
  }
  return errors;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
    cwd: root,
    encoding: 'utf8',
  })
    .split('\0')
    .filter(file => file.endsWith('.md'));
  const live = [];
  for (const file of new Set(files))
    try {
      await access(resolve(root, file));
      live.push(file);
    } catch {}
  const errors = await checkDocuments(root, live);
  for (const error of errors) console.error(error);
  console.log(`Checked ${live.length} Markdown files; ${errors.length} broken local links.`);
  process.exitCode = errors.length ? 1 : 0;
}
