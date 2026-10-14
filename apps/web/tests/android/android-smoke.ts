import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { CURRENT_CONTENT_SCHEMA_VERSION, fromMarkdown, parseEditorDocument } from '@dontskb/editor';
import { chromium, expect } from '@playwright/test';
import { createCredentialSafeApiClient } from '../e2e/support/credential-safe-api-client';
import { expectRefreshStorageValueCleared } from '../e2e/support/credential-safe-assertions';
import { enterEditMode } from '../e2e/support/edit-mode';

const expectSafe = (condition: boolean, message: string) => expect(condition, message).toBe(true);

const configFile = process.env.ANDROID_TEST_CONFIG;
if (!configFile) throw new Error('ANDROID_TEST_CONFIG must point to a dedicated Android test environment.');
const config = JSON.parse(readFileSync(configFile, 'utf8'));
const database = new URL(config.TEST_DATABASE_URL);
if (
  !['127.0.0.1', 'localhost'].includes(database.hostname) ||
  !database.pathname.includes('_android_e2e') ||
  config.APP_ORIGIN !== 'http://127.0.0.1:30380'
)
  throw new Error('Android smoke requires the isolated Android E2E backend.');
const serial = process.env.ANDROID_TEST_SERIAL ?? 'emulator-5580';
const packageName = 'com.ddonts.dontskb.mobile.debug';
const adb = (...args: string[]) => execFileSync('adb', ['-s', serial, ...args], { encoding: 'utf8' }).trim();
if (process.env.ANDROID_TEST_RESET === '1') {
  if (!serial.startsWith('emulator-'))
    throw new Error('App data reset is restricted to an isolated emulator debug package.');
  adb('shell', 'am', 'force-stop', packageName);
  adb('shell', 'pm', 'clear', packageName);
  adb('shell', 'am', 'start', '-n', `${packageName}/com.ddonts.dontskb.mobile.MainActivity`);
}
const evidence = process.env.ANDROID_TEST_EVIDENCE ?? '/private/tmp/dontskb-mobile-evidence';
mkdirSync(evidence, { recursive: true });
const keyboardSetting = adb('shell', 'settings', 'get', 'secure', 'show_ime_with_hard_keyboard');

async function authenticateTestClient() {
  try {
    const response = await fetch(`${config.APP_ORIGIN}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'error',
      body: JSON.stringify({ email: config.E2E_EMAIL, password: config.E2E_PASSWORD }),
    });
    expectSafe(response.status === 200, 'Dedicated test API login must succeed.');
    const body = await response.json();
    return createCredentialSafeApiClient(config.APP_ORIGIN, body.accessToken);
  } catch {
    throw new Error('Dedicated Android test API authentication failed.');
  }
}

async function connect() {
  let pid = '';
  for (let attempt = 0; attempt < 40; attempt++) {
    try {
      pid = adb('shell', 'pidof', packageName).split(' ')[0] ?? '';
      if (pid && adb('shell', 'cat', '/proc/net/unix').includes(`webview_devtools_remote_${pid}`)) break;
    } catch {
      /* Wait for this confirmed launch only. */
    }
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  if (!/^\d+$/.test(pid)) throw new Error('Android debug application is not running.');
  adb('forward', 'tcp:9228', `localabstract:webview_devtools_remote_${pid}`);
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9228');
  const page = browser.contexts()[0]?.pages()[0];
  if (!page) throw new Error('Android WebView is not ready.');
  return { browser, page };
}

const api = await authenticateTestClient();
const id = randomUUID().slice(0, 8);
const targetResult = await api.post('/api/v1/documents', { data: { title: `Android 链接目标 ${id}` } });
expectSafe(targetResult.ok(), 'Target document creation must succeed.');
const target = await targetResult.json<{ id: string }>();
const image = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=',
  'base64',
);
const html = Buffer.from(
  '<!doctype html><html><head><meta charset="utf-8"></head><body><p>Android HTML 预览成功</p></body></html>',
);
const imageResult = await api.post('/api/v1/assets', {
  multipart: { file: { name: 'android-test.png', mimeType: 'image/png', buffer: image } },
});
const htmlResult = await api.post('/api/v1/assets', {
  multipart: { file: { name: 'android-test.html', mimeType: 'text/html', buffer: html } },
});
expectSafe(imageResult.ok() && htmlResult.ok(), 'Dedicated image and HTML uploads must succeed.');
const imageAsset = await imageResult.json<{ id: string }>();
const htmlAsset = await htmlResult.json<{ id: string }>();
const content = fromMarkdown(
  `# 折叠屏阅读验收\n\n[打开另一篇文章](${config.APP_ORIGIN}/documents/${target.id})\n\n` +
    Array.from(
      { length: 24 },
      (_, index) =>
        `## 阅读章节 ${index + 1}\n\n这是一段用于 Android 折叠与展开阅读位置检查的正文。内容随可用宽度排版，草稿和编辑会话需要保持。`,
    ).join('\n\n'),
).content;
(content.content ??= []).push(
  {
    type: 'assetImage',
    attrs: {
      blockId: randomUUID(),
      assetId: imageAsset.id,
      filename: 'android-test.png',
      mimeType: 'image/png',
      size: image.length,
      alt: 'Android 图片附件',
      widthPercent: 100,
      alignment: 'center',
    },
  },
  {
    type: 'htmlEmbed',
    attrs: {
      blockId: randomUUID(),
      assetId: htmlAsset.id,
      filename: 'android-test.html',
      mimeType: 'text/html',
      size: html.length,
      title: 'Android HTML',
      caption: '',
      height: 280,
      externalResources: false,
    },
  },
);
parseEditorDocument(content);
const created = await api.post('/api/v1/documents', {
  data: { title: `Android 折叠屏验收 ${id}`, content, contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION },
});
if (!created.ok()) {
  const problem = await created.json<{ code?: string; detail?: string }>();
  console.error('Synthetic document validation:', problem.code, problem.detail);
}
expectSafe(created.ok(), 'Android test document creation must succeed.');
const document = await created.json<{ id: string }>();

let { browser, page } = await connect();
try {
  await page.goto('http://tauri.localhost/login');
  await expect(page.getByRole('heading', { name: '欢迎回来', exact: true })).toBeVisible({ timeout: 30000 });
  try {
    await page.getByLabel('邮箱', { exact: true }).fill(config.E2E_EMAIL);
    await page.getByLabel('密码', { exact: true }).fill(config.E2E_PASSWORD);
  } catch {
    throw new Error('Android login form could not be filled.');
  }
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page.getByRole('heading', { name: '收集箱', exact: true })).toBeVisible({ timeout: 30000 });
  expectRefreshStorageValueCleared(await page.evaluate(() => localStorage.getItem('dontskb:auth:refresh:v1')));
  await page.goto(`http://tauri.localhost/documents/${document.id}`);
  await expect(page.getByRole('heading', { name: `Android 折叠屏验收 ${id}`, exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: '手机导航' })).toBeVisible();
  await page.screenshot({ path: `${evidence}/android-folded-reading.png` });
  await page.getByText('阅读章节 12', { exact: true }).scrollIntoViewIfNeeded();
  const anchor = await page.getByText('阅读章节 12', { exact: true }).boundingBox();
  const original = await page.locator('.document-editor-content').elementHandle();
  adb('shell', 'wm', 'size', '2520x2520');
  await expect.poll(() => page.evaluate(() => innerWidth)).toBeGreaterThanOrEqual(800);
  await expect(page.getByRole('navigation', { name: '手机导航' })).toBeVisible();
  expectSafe(await original!.evaluate(node => node.isConnected), 'Fold resizing must retain the document instance.');
  await expect
    .poll(async () => Math.abs((await page.getByText('阅读章节 12', { exact: true }).boundingBox())!.y - anchor!.y))
    .toBeLessThan(100);
  await page.screenshot({ path: `${evidence}/android-expanded-reading.png` });
  adb('shell', 'wm', 'size', 'reset');
  await expect(page.getByRole('navigation', { name: '手机导航' })).toBeVisible();
  await page.getByRole('link', { name: '打开另一篇文章' }).click();
  await expect(page).toHaveURL(new RegExp(`/documents/${target.id}`));
  adb('shell', 'input', 'keyevent', '4');
  await expect(page).toHaveURL(new RegExp(`/documents/${document.id}`));
  await page.getByAltText('Android 图片附件').scrollIntoViewIfNeeded();
  await expect(page.getByAltText('Android 图片附件')).toBeVisible();
  expectSafe(
    await page.getByAltText('Android 图片附件').evaluate((node: HTMLImageElement) => node.naturalWidth > 0),
    'Native private image bytes must decode.',
  );
  await page.locator('.html-embed-block').scrollIntoViewIfNeeded();
  const htmlFrame = page.frameLocator('iframe').frameLocator('iframe');
  await expect(htmlFrame.getByText('Android HTML 预览成功')).toBeVisible({ timeout: 30000 });
  await page.screenshot({ path: `${evidence}/android-html-preview.png` });

  await page.getByRole('button', { name: '搜索页面', exact: true }).last().click();
  const search = page.getByRole('dialog', { name: '搜索知识库', exact: true });
  await search.getByRole('combobox', { name: '搜索页面和卡片', exact: true }).fill(`Android 链接目标 ${id}`);
  await search
    .getByRole('option')
    .filter({ hasText: `Android 链接目标 ${id}` })
    .click();
  await expect(page).toHaveURL(new RegExp(`/documents/${target.id}`));

  const sharedText = `Android-share-${id}-https://example.test/article`;
  adb(
    'shell',
    'am',
    'start',
    '-n',
    `${packageName}/com.ddonts.dontskb.mobile.MainActivity`,
    '-a',
    'android.intent.action.SEND',
    '-t',
    'text/plain',
    '--es',
    'android.intent.extra.TEXT',
    sharedText,
  );
  const shareDialog = page.getByRole('dialog', { name: '收集分享内容', exact: true });
  await expect(shareDialog).toContainText(sharedText);
  await shareDialog.getByRole('button', { name: '保存到收集箱', exact: true }).click();
  await expect(shareDialog).toBeHidden({ timeout: 30000 });
  await expect
    .poll(async () => {
      const response = await api.get(`/api/v1/captures?limit=20&query=${encodeURIComponent(sharedText)}`);
      return (await response.json<{ items: { rawText: string }[] }>()).items.some(item => item.rawText === sharedText);
    })
    .toBe(true);

  const sharedCards = await api.get(`/api/v1/captures?limit=20&query=${encodeURIComponent(sharedText)}`);
  const sharedCard = (await sharedCards.json<{ items: { id: string; rawText: string }[] }>()).items.find(
    item => item.rawText === sharedText,
  );
  expectSafe(Boolean(sharedCard), 'System sharing must create a readable collection card.');
  await page.goto(`http://tauri.localhost/captures/${sharedCard!.id}`);
  await expect(page.getByRole('button', { name: '交给 Agent', exact: true })).toBeVisible();
  await expect(page.locator('.capture-workbench-filters')).toBeHidden();
  const captureRoot = await page.locator('[data-testid="capture-workbench"]').elementHandle();
  adb('shell', 'wm', 'size', '2520x2520');
  await expect.poll(() => page.evaluate(() => innerWidth)).toBeGreaterThanOrEqual(800);
  await expect(page.locator('.capture-workbench-stream')).toBeVisible();
  await expect(page.locator('.capture-workbench-inspector')).toBeVisible();
  await expect(page.locator('.capture-workbench-filters')).toBeVisible();
  const stream = await page.locator('.capture-workbench-stream').boundingBox();
  const inspector = await page.locator('.capture-workbench-inspector').boundingBox();
  expectSafe(stream!.x + stream!.width <= inspector!.x, 'Expanded inbox must display separate list and detail panes.');
  expectSafe(
    await captureRoot!.evaluate(node => node.isConnected),
    'Collection resizing must preserve its mounted state.',
  );
  await page.screenshot({ path: `${evidence}/android-expanded-inbox.png` });
  adb('shell', 'wm', 'size', 'reset');
  await expect(page.locator('.capture-workbench-filters')).toBeHidden();
  await expect(page.getByRole('button', { name: '交给 Agent', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '交给 Agent', exact: true }).click();
  const agentPage = page.getByRole('region', { name: 'Agent', exact: true });
  await expect(agentPage).toBeVisible();
  await expect(agentPage.locator('.agent-context-text').filter({ hasText: sharedText })).toHaveCount(1);
  await page.screenshot({ path: `${evidence}/android-capture-agent-handoff.png` });
  await page.getByRole('navigation', { name: '手机导航' }).getByRole('button', { name: '收集箱', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/captures/${sharedCard!.id}`));
  await expect(page.getByRole('button', { name: '交给 Agent', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '新建收集', exact: true }).click();
  const composer = page.getByRole('dialog', { name: '收集', exact: true });
  await expect(composer).toBeVisible();
  await composer.getByRole('button', { name: '关闭收集', exact: true }).click();
  await expect(composer).toBeHidden();
  await expect(page.getByRole('button', { name: '新建收集', exact: true })).toBeFocused();
  await page.screenshot({ path: `${evidence}/android-inbox-detail.png` });

  const imageShareText = `Android-image-share-${id}`;
  adb(
    'shell',
    'am',
    'start',
    '-n',
    `${packageName}.test/com.ddonts.dontskb.mobile.ShareSenderActivity`,
    '--es',
    'shareText',
    imageShareText,
  );
  const imageDialog = page.getByRole('dialog', { name: '收集分享内容', exact: true });
  await expect(imageDialog).toContainText(imageShareText, { timeout: 30000 });
  await expect(imageDialog).toContainText('android-shared.png');
  await imageDialog.getByRole('button', { name: '保存到收集箱', exact: true }).click();
  await expect(imageDialog).toBeHidden({ timeout: 30000 });
  await expect
    .poll(async () => {
      const response = await api.get(`/api/v1/captures?limit=20&query=${imageShareText}`);
      return (await response.json<{ items: { rawText: string; assetIds: string[] }[] }>()).items.some(
        item => item.rawText === imageShareText && item.assetIds.length === 1,
      );
    })
    .toBe(true);

  await page.goto(`http://tauri.localhost/documents/${target.id}`);
  await enterEditMode(page);
  adb('shell', 'settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '1');
  const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
  const inputBounds = await editor.boundingBox();
  const scale = await page.evaluate(() => devicePixelRatio);
  adb(
    'shell',
    'input',
    'tap',
    String(Math.round((inputBounds!.x + 40) * scale)),
    String(Math.round((inputBounds!.y + 24) * scale)),
  );
  await expect.poll(() => page.evaluate(() => window.document.documentElement.dataset.keyboard)).toBe('open');
  await expect(page.getByRole('navigation', { name: '手机导航' })).toBeHidden();
  const chineseText = `安卓中文正文验证 ${id}`;
  await page.keyboard.insertText(chineseText);
  await expect(editor).toContainText(chineseText);
  writeFileSync(
    `${evidence}/android-keyboard.png`,
    execFileSync('adb', ['-s', serial, 'exec-out', 'screencap', '-p'], { maxBuffer: 32 * 1024 * 1024 }),
  );
  execFileSync('adb', ['-s', serial, 'shell', 'input', 'text', 'keyboard_marker']);
  await expect(editor).toContainText('keyboard_marker');
  adb('shell', 'input', 'keyevent', '4');
  await expect.poll(() => page.evaluate(() => window.document.documentElement.dataset.keyboard)).toBe('closed');
  const offlineTitle = `Android 离线草稿 ${id}`;
  adb('reverse', '--remove', 'tcp:30380');
  await page.getByRole('textbox', { name: '页面标题', exact: true }).fill(offlineTitle);
  const status = page.getByLabel('保存状态', { exact: true });
  await expect(status).toHaveText('尚未同步', { timeout: 30000 });
  await expect(status).toHaveAttribute('title', /修改已保存在本机/);
  await page.screenshot({ path: `${evidence}/android-offline-draft.png` });
  adb('shell', 'am', 'force-stop', packageName);
  await browser.close();
  if (process.env.ANDROID_TEST_UPGRADE_APK) {
    expectSafe(
      adb('install', '-r', process.env.ANDROID_TEST_UPGRADE_APK).includes('Success'),
      'Debug upgrade must replace the APK without clearing data.',
    );
  }
  adb('reverse', 'tcp:30380', 'tcp:30380');
  adb('shell', 'am', 'start', '-n', `${packageName}/com.ddonts.dontskb.mobile.MainActivity`);
  ({ browser, page } = await connect());
  await page.goto(`http://tauri.localhost/documents/${target.id}`);
  await expect(page.getByRole('dialog', { name: '发现本地草稿', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '继续编辑本机草稿', exact: true }).click();
  await enterEditMode(page);
  await expect(page.getByLabel('保存状态', { exact: true })).toHaveText('已保存', { timeout: 30000 });
  await expect(page.getByRole('textbox', { name: '页面标题', exact: true })).toHaveValue(offlineTitle);
  await expect(page.getByRole('textbox', { name: '正文编辑器', exact: true })).toContainText(chineseText);
  const recovered = await (await api.get(`/api/v1/documents/${target.id}`)).json<{ title: string; content: unknown }>();
  expectSafe(recovered.title === offlineTitle, 'Recovered Android draft title must reach the dedicated server.');
  expectSafe(
    JSON.stringify(recovered.content).includes(chineseText) &&
      JSON.stringify(recovered.content).includes('keyboard_marker'),
    'Recovered Chinese body and native keyboard input must reach the dedicated server.',
  );
  console.log(
    'Android native login, credential isolation, fold resizing, reading anchor, internal links, back navigation, private image, HTML preview, search, system text/image sharing, capture-to-Agent handoff, expanded inbox panes, quick collection focus recovery, keyboard layout, Chinese text insertion and offline draft recovery passed.',
  );
} finally {
  adb('shell', 'wm', 'size', 'reset');
  adb('reverse', 'tcp:30380', 'tcp:30380');
  if (keyboardSetting === 'null') adb('shell', 'settings', 'delete', 'secure', 'show_ime_with_hard_keyboard');
  else adb('shell', 'settings', 'put', 'secure', 'show_ime_with_hard_keyboard', keyboardSetting);
  await browser.close();
}
