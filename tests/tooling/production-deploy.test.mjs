import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';

function stripJsonComments(text) {
  let result = '';
  let inString = false;
  let escaped = false;
  let inLineComment = false;
  let inBlockComment = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inLineComment) {
      if (ch === '\n') {
        inLineComment = false;
        result += ch;
      }
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i++;
      }
      continue;
    }
    if (inString) {
      result += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      result += ch;
      continue;
    }
    if (ch === '/' && next === '/') {
      inLineComment = true;
      i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i++;
      continue;
    }
    result += ch;
  }
  return result;
}

function parseHeadersBlocks(content) {
  const blocks = new Map();
  let currentPath = null;
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    if (!line.trim()) {
      continue;
    }
    if (!rawLine.startsWith(' ') && !rawLine.startsWith('\t')) {
      currentPath = line.trim();
      blocks.set(currentPath, []);
    } else if (currentPath) {
      blocks.get(currentPath).push(line.trim());
    }
  }
  return blocks;
}

test('production Web activation verifies integrity, health, and cleanup', () => {
  execFileSync('python3', ['-m', 'unittest', 'discover', '-v', '-s', 'deploy', '-p', 'test_activate.py'], {
    stdio: 'pipe',
  });
});

test('production Web reuses the loopback Tunnel entry and permits a port override', () => {
  const compose = readFileSync(new URL('../../deploy/compose.yaml', import.meta.url), 'utf8');
  assert.ok(compose.includes('127.0.0.1:${WEB_HTTP_PORT:-80}:80'));
});

test('production deployment workflows read deployment credentials from environment secrets without running CI tests', () => {
  const backendWorkflow = readFileSync(new URL('../../.github/workflows/deploy-backend.yml', import.meta.url), 'utf8');
  assert.match(backendWorkflow, /^ +environment: production$/m);
  for (const name of ['HOST', 'PORT', 'USER', 'ROOT']) {
    const input = new RegExp(`^ +${name}: \\$\\{\\{ secrets\\.PRODUCTION_${name} \\}\\}$`, 'm');
    assert.ok(input.test(backendWorkflow), `deploy-backend.yml must read ${name} from a secret`);
  }

  const webWorkflow = readFileSync(new URL('../../.github/workflows/deploy-web.yml', import.meta.url), 'utf8');
  assert.match(webWorkflow, /^ +environment: production$/m);
  for (const name of ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID']) {
    const input = new RegExp(`^ +${name}: \\$\\{\\{ secrets\\.${name} \\}\\}$`, 'm');
    assert.ok(input.test(webWorkflow), `deploy-web.yml must read ${name} from a secret`);
  }
  const webBuildIndex = webWorkflow.indexOf('corepack pnpm --filter @dontskb/web build');
  const deployIndex = webWorkflow.indexOf('wrangler@');
  assert.ok(webBuildIndex !== -1, 'deploy-web.yml must build @dontskb/web');
  assert.ok(deployIndex !== -1 && webBuildIndex < deployIndex, '@dontskb/web build must run before wrangler deploy');
  assert.doesNotMatch(webWorkflow, /\b(?:vitest|node --test|pnpm test)\b/);
  assert.match(webWorkflow, /corepack pnpm store prune/);
});

test('CSP policy matches across Caddyfile, _headers, and Cloudflare Worker fallback while detaching isolated paths', () => {
  const caddyfile = readFileSync(new URL('../../apps/web/Caddyfile', import.meta.url), 'utf8');
  const headersRaw = readFileSync(new URL('../../apps/web/public/_headers', import.meta.url), 'utf8');
  const workerSource = readFileSync(new URL('../../apps/web/worker/index.ts', import.meta.url), 'utf8');

  const caddyCsp = caddyfile.match(/header Content-Security-Policy "([^"]+)"/)?.[1];
  const workerCsp = workerSource.match(/const MAIN_SPA_CSP =\s*"([^"]+)"/)?.[1];
  const headerBlocks = parseHeadersBlocks(headersRaw);
  const rootHeaders = headerBlocks.get('/*') ?? [];
  const headersCsp = rootHeaders
    .find(line => line.startsWith('Content-Security-Policy:'))
    ?.slice('Content-Security-Policy:'.length)
    .trim();

  assert.ok(caddyCsp, 'Caddyfile must define MAIN SPA Content-Security-Policy');
  assert.equal(headersCsp, caddyCsp, '_headers /* CSP must match Caddyfile');
  assert.equal(workerCsp, caddyCsp, 'worker/index.ts MAIN_SPA_CSP must match Caddyfile');
  assert.ok(rootHeaders.includes('Cache-Control: no-cache'));

  for (const isolatedPath of ['/assets/*', '/html-runtime-host.html']) {
    const lines = headerBlocks.get(isolatedPath) ?? [];
    assert.ok(lines.includes('! Content-Security-Policy'), `${isolatedPath} must detach inherited CSP`);
    assert.ok(lines.includes('! Cache-Control'), `${isolatedPath} must reset inherited Cache-Control`);
  }
  assert.ok((headerBlocks.get('/assets/*') ?? []).includes('Cache-Control: public, max-age=31536000, immutable'));
  assert.ok((headerBlocks.get('/html-runtime-host.html') ?? []).includes('Cache-Control: no-cache'));
});

test('apps/web/wrangler.jsonc routes backend, health, and public blog paths through the Worker', () => {
  const raw = readFileSync(new URL('../../apps/web/wrangler.jsonc', import.meta.url), 'utf8');
  const config = JSON.parse(stripJsonComments(raw));
  assert.equal(config.workers_dev, false);
  const runWorkerFirst = config.assets?.run_worker_first ?? [];
  for (const route of [
    '/api',
    '/api/*',
    '/health',
    '/health/*',
    '/blog',
    '/blog/*',
    '/blog-preview',
    '/blog-preview/*',
    '/blog-assets/*',
    '/robots.txt',
  ]) {
    assert.ok(runWorkerFirst.includes(route), `run_worker_first must include ${route}`);
  }
});
