import assert from 'node:assert/strict';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, expect as playwrightExpect } from '@playwright/test';
import { submitTestLogin } from '../tests/e2e/support/auth.ts';

const { webOrigin, origin, username, password, exchange } = JSON.parse(await readFile(process.argv[2], 'utf8'));
for (const address of [origin, webOrigin]) {
  const url = new URL(address);
  assert.equal(url.protocol, 'http:');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.origin, address);
}

const expect = playwrightExpect.configure({ timeout: 20_000 });
const goal = '跨端验收：读书会笔记';
const webTitle = 'Web 整理的读书会 📝';
const nativeTitle = 'macOS 定稿的读书会 📚';
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(webOrigin + '/login');
  await submitTestLogin(page, username, password);
  await page.waitForURL(url => url.pathname !== '/login');
  await page.goto(webOrigin + '/agent?view=new');
  await page.getByRole('textbox', { name: '给 Agent 发送消息' }).fill(goal);
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(page.getByRole('heading', { name: goal, exact: true })).toBeVisible();
  const id = new URL(page.url()).searchParams.get('c');
  assert.ok(id, 'The first send must open its saved conversation');

  await page.getByRole('button', { name: '重命名对话', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '重命名对话' });
  await dialog.getByRole('textbox', { name: '对话标题' }).fill(webTitle);
  await dialog.getByRole('button', { name: '保存', exact: true }).click();
  await expect(dialog).toBeHidden();
  await page.reload();
  await expect(page.getByRole('heading', { name: webTitle, exact: true })).toBeVisible();
  const marker = join(exchange, 'web-renamed.json');
  await writeFile(marker + '.tmp', JSON.stringify({ id, title: webTitle }), { mode: 0o600, flag: 'wx' });
  await rename(marker + '.tmp', marker);
  console.log('Web created the conversation, renamed it, and verified it after reload.');

  await expect
    .poll(
      async () => {
        try {
          return JSON.parse(await readFile(join(exchange, 'native-renamed.json'), 'utf8'));
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
          return null;
        }
      },
      { timeout: 240_000, message: 'macOS saves a new title on the same conversation' },
    )
    .toEqual({ id, title: nativeTitle });
  await page.reload();
  await expect(page.getByRole('heading', { name: nativeTitle, exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Agent 会话' })).toContainText(nativeTitle);
  assert.equal(new URL(page.url()).searchParams.get('c'), id);
  console.log('Web reopened the same conversation with the title saved from macOS.');
} finally {
  await browser.close();
}
