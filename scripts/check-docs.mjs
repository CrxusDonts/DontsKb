import { execFileSync } from 'node:child_process';
import { access, readFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// Match the ATX headings and explicit anchors used in repository guides.
function addHeading(anchors, text) {
  const slug = text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}_ -]/gu, '')
    .replaceAll(' ', '-');
  let id = slug;
  for (let i = 1; anchors.has(id); i++) id = slug + '-' + i;
  anchors.add(id);
}

function* targets(line) {
  for (const match of line.matchAll(/\]\((<[^>]+>|[^)]+)\)/g)) {
    yield match[1].trim().split(' "')[0].replace(/^<|>$/g, '');
  }
  for (const [tag] of line.matchAll(/<(?:img|source|a)\s+[^>]*>/gi)) {
    for (const [, key, , value] of tag.matchAll(/\s(src|srcset|href)\s*=\s*(["'])(.*?)\2/gi)) {
      if (key.toLowerCase() === 'srcset') {
        if (!value.startsWith('data:')) {
          for (const item of value.split(',')) yield item.trim().split(/\s+/)[0];
        }
      } else yield value;
    }
  }
}

function scanDocument(source) {
  const anchors = new Set();
  const links = [];
  let fence = '';
  for (const [index, line] of source.split(/\r?\n/).entries()) {
    const marker = line.trimStart().match(/^(`{3,}|~{3,})/)?.[1];
    if (marker) {
      if (!fence) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length) fence = '';
      continue;
    }
    if (fence) continue;
    const heading = line.match(/^ {0,3}#{1,6}\s+(.+)/);
    if (heading) addHeading(anchors, heading[1]);
    const prose = line.replace(/(`+).*?\1/g, 'code');
    for (const [, id] of prose.matchAll(/<a\s+[^>]*?\b(?:id|name)=["']([^"']+)["']/gi)) anchors.add(id);
    for (const target of targets(prose)) {
      if (target && !/^[a-z][a-z0-9+.-]*:|^\/\//i.test(target)) links.push({ line: index + 1, target });
    }
  }
  return { anchors, links };
}

export async function checkDocuments(root, files) {
  const errors = [];
  const documents = new Map();
  async function read(path) {
    if (!documents.has(path)) documents.set(path, scanDocument(await readFile(path, 'utf8')));
    return documents.get(path);
  }

  for (const file of files) {
    const source = resolve(root, file);
    for (const { line, target } of (await read(source)).links) {
      const location = file + ':' + line;
      let path, anchor;
      try {
        const [url, fragment = ''] = target.split(/#(.*)/s);
        path = decodeURIComponent(url.split('?')[0]);
        anchor = decodeURIComponent(fragment);
      } catch {
        errors.push(location + ': malformed target: ' + target);
        continue;
      }
      const destination = path
        ? path.startsWith('/')
          ? resolve(root, path.slice(1))
          : resolve(dirname(source), path)
        : source;
      const fromRoot = relative(root, destination);
      if (fromRoot === '..' || fromRoot.startsWith('..' + sep) || isAbsolute(fromRoot)) {
        errors.push(location + ': outside repository: ' + target);
        continue;
      }
      try {
        await access(destination);
        if (anchor && destination.endsWith('.md') && !(await read(destination)).anchors.has(anchor))
          errors.push(location + ': missing anchor: ' + target);
      } catch {
        errors.push(location + ': missing target: ' + target);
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
