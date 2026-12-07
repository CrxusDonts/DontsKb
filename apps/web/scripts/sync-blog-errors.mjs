import { readFileSync, writeFileSync } from 'node:fs';
import { blogErrorPage, shareErrorPage } from '../blog-error-page.ts';

// Keep the production fallback entirely inside Caddy, even when assets are unavailable.
// Node is used only to generate/check configuration, never to serve the page.
const config = new URL('../Caddyfile', import.meta.url);
const begin = '# BEGIN generated blog errors (node apps/web/scripts/sync-blog-errors.mjs)';
const end = '# END generated blog errors';
const blogSnippets = [404, 503].map(
  status =>
    `(blog_error_${status}) {\n  header Content-Type "text/html; charset=utf-8"\n  respond \`${blogErrorPage(status, '/blog/{http.vars.blog_site}')}\` ${status}\n}`,
);
const shareSnippets = [404, 503].map(
  status =>
    `(share_error_${status}) {\n  header Content-Type "text/html; charset=utf-8"\n  respond \`${shareErrorPage(status)}\` ${status}\n}`,
);
const snippets = [...blogSnippets, ...shareSnippets].join('\n\n');
const generated = `${begin}\n${snippets}\n${end}\n`;
const current = readFileSync(config, 'utf8');
const start = current.indexOf(begin);
const finish = current.indexOf(end);
if ((start === -1) !== (finish === -1) || finish < start) {
  throw new Error('Malformed generated blog errors block');
}
const updated =
  start === -1
    ? generated + '\n' + current
    : current.slice(0, start) + generated + current.slice(finish + end.length + 1);
if (process.argv.includes('--check')) {
  if (current !== updated) throw new Error('Run node apps/web/scripts/sync-blog-errors.mjs to update Caddy fallbacks');
} else if (current !== updated) writeFileSync(config, updated);
