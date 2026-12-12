import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect as playwrightExpect } from '@playwright/test';

const expect = playwrightExpect.configure({ timeout: 20_000 });

/** Loads the built MV3 extension and sends ordinary captures to the real isolated Java server. */
export async function runExtensionAcceptance({
  page,
  call,
  token,
  origin,
  backend,
  publicPostUrl,
  reportDirectory,
  checks,
}) {
  const profile = await mkdtemp(join(reportDirectory, 'extension-'));
  const extension = fileURLToPath(new URL('../../browser-extension/dist', import.meta.url));
  let context;
  try {
    context = await chromium.launchPersistentContext(profile, {
      channel: 'chromium',
      headless: true,
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
    });
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const extensionId = new URL(worker.url()).hostname;
    const settings = await context.newPage();
    await settings.goto('chrome://extensions');
    for (const allowed of [backend, origin]) {
      // Install only the two exact test-server grants in the real browser permission
      // store; business networking and extension messaging remain unchanged.
      await settings.evaluate(async ({ id, host }) => chrome.developerPrivate.addHostPermission(id, host), {
        id: extensionId,
        host: `${allowed}/*`,
      });
    }
    await settings.close();
    let popup = await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/src/popup/index.html`);
    const message = async type => {
      const reply = await popup.evaluate(type => chrome.runtime.sendMessage({ type }), type);
      assert.equal(reply.ok, true, 'Built extension message must succeed');
      return reply.data;
    };
    await popup.getByLabel('你的 DontsApp 服务器').fill(origin);
    await popup.getByRole('button', { name: '连接收集箱', exact: true }).click();
    await expect(popup.getByText('请在打开的页面确认授权。确认码', { exact: false })).toBeVisible();
    await expect
      .poll(() =>
        context
          .pages()
          .find(item => item.url().includes('/authorize-device?user_code='))
          ?.url(),
      )
      .toBeTruthy();
    const verification = context
      .pages()
      .find(item => item.url().includes('/authorize-device?user_code='))
      .url();
    assert.equal(new URL(verification).origin, origin);
    await page.goto(verification);
    await page.getByRole('button', { name: '允许', exact: true }).click();
    await expect.poll(async () => (await message('GET_STATUS')).state, { timeout: 40_000 }).toBe('active');
    await popup.close();
    const article = await context.newPage();
    await article.goto(publicPostUrl);
    await article.bringToFront();
    const opened = context.waitForEvent('page');
    await worker.evaluate(() =>
      chrome.tabs.create({ url: chrome.runtime.getURL('src/popup/index.html'), active: false }),
    );
    popup = await opened;
    await popup.waitForLoadState();
    await popup.getByLabel('追记（可选）').fill('ExtensionCaptureNeedle');
    await popup.getByRole('button', { name: '收藏', exact: true }).click();
    await expect(popup.getByRole('button', { name: '打开卡片', exact: true })).toBeVisible();
    const captures = await call('GET', '/api/v1/captures?view=all&kind=link&limit=50', undefined, token);
    const saved = captures.items.find(item => item.latestEntry?.body === 'ExtensionCaptureNeedle');
    assert.ok(saved, 'Java must persist the real extension submission');
    assert.equal(saved.sourceUrl, publicPostUrl);
    assert.equal(saved.snapshot?.origin, 'extension');
    assert.equal(saved.entryCount, 1);
    assert.equal(saved.revision, 1);
    checks.push('built MV3 extension authorizes through real Web and saves a public article to Java captures');
  } finally {
    await context?.close();
    await rm(profile, { recursive: true, force: true });
  }
}
