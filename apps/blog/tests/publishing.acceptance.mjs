import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, webkit } from '@playwright/test';
import {
  publishingDesignCapture,
  publishingWizardAcceptance,
  tagLookupAcceptance,
} from './publishing-wizard.acceptance.mjs';

// No database or production API: the Web fixture owns its in-memory publication/save state.
async function availablePort() {
  const socket = createServer();
  await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  return port;
}
const webPort = await availablePort();
const blogPort = await availablePort();
const webBase = `http://127.0.0.1:${webPort}`;
const origin = `http://127.0.0.1:${blogPort}`;
const web = spawn(
  'corepack',
  ['pnpm', '--filter', '@dontskb/web', 'dev', '--host', '127.0.0.1', '--port', String(webPort), '--strictPort'],
  {
    cwd: new URL('../../../', import.meta.url),
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  },
);
const blog = spawn(process.execPath, ['dist/server/entry.mjs'], {
  cwd: new URL('../', import.meta.url),
  env: {
    PATH: process.env.PATH,
    HOST: '127.0.0.1',
    PORT: String(blogPort),
    BLOG_ORIGIN: origin,
    APP_ORIGIN: webBase,
    BLOG_API_ORIGIN: 'http://127.0.0.1:1',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let logs = '';
for (const process of [web, blog]) {
  process.stdout.on('data', value => {
    logs += value;
  });
  process.stderr.on('data', value => {
    logs += value;
  });
}
let browser;
try {
  for (const url of [`${webBase}/tests/fixtures/blog-publish.html`, `${origin}/preview`]) {
    let ready = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      try {
        ready = (await fetch(url)).ok;
      } catch {
        /* startup */
      }
      if (ready) break;
      await delay(200);
    }
    if (!ready) throw new Error(`Publishing test server unavailable: ${url}\n${logs}`);
  }
  const engines = process.env.E2E_BROWSER ? [process.env.E2E_BROWSER] : ['chromium', 'webkit'];
  for (const engine of engines) {
    if (!['chromium', 'webkit'].includes(engine)) throw new Error(`Unsupported browser: ${engine}`);
    const output = new URL(`../.data/publishing/${engine}/`, import.meta.url);
    await mkdir(output, { recursive: true });
    browser = await { chromium, webkit }[engine].launch();
    const page = await browser.newPage();
    page.setDefaultTimeout(15_000);
    console.log(`Publishing acceptance: ${engine}`);
    await publishingWizardAcceptance(page, webBase, origin, output);
    await tagLookupAcceptance(page, webBase, origin);
    await publishingDesignCapture(page, webBase, origin, output);
    await browser.close();
    browser = null;
  }
} finally {
  await browser?.close();
  blog.kill('SIGTERM');
  if (web.pid) process.kill(-web.pid, 'SIGTERM');
}
