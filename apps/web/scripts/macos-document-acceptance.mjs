import assert from 'node:assert/strict';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, expect as playwrightExpect } from '@playwright/test';

const [configPath] = process.argv.slice(2);
const { webOrigin, origin, username, password, exchange } = JSON.parse(await readFile(configPath, 'utf8'));
for (const value of [webOrigin, origin]) {
  const url = new URL(value);
  assert.equal(url.protocol, 'http:');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.origin, value);
}
const expect = playwrightExpect.configure({ timeout: 20_000 });
const initialTitle = '跨端验收初始文章';
const initialBody = '由 Web 创建的隔离正文。';
const webTitle = 'Web 保存的跨端文章';
const webSecondTitle = 'Web 再次保存的跨端文章';
const webAddition = 'Web 保存的第二段。';
const finalTitle = 'macOS 保存的跨端文章';
const imageLayout = { alt: '跨端验收图片说明', widthPercent: 50, alignment: 'center', blockHeight: 320 };
const originalImage = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAYAAAC56t6BAAAAEUlEQVR4nGOYbRP3H4QZMBgArqUNOagwyQcAAAAASUVORK5CYII=',
  'base64',
);
const replacementImage = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAUAAAACCAYAAACQahZdAAAAEklEQVR4nGPQmLjtPzpmwCYIAPEjGE1ZdZFcAAAAAElFTkSuQmCC',
  'base64',
);

function imageAttributes(snapshot) {
  return snapshot.content.editor.content.find(node => node.type === 'assetImage')?.attrs;
}

async function placeCaretAfterFirstParagraph(editor) {
  await editor.evaluate(root => {
    root.focus();
    const range = document.createRange();
    range.selectNodeContents(root.querySelector('p'));
    range.collapse(false);
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  });
}

async function signal(name, data) {
  const path = join(exchange, `${name}.json`);
  await writeFile(`${path}.tmp`, JSON.stringify(data), { mode: 0o600, flag: 'wx' });
  await rename(`${path}.tmp`, path);
}

async function waitForNative(name, timeout = 90_000) {
  const path = join(exchange, `${name}.json`);
  let marker;
  await expect
    .poll(
      async () => {
        try {
          marker = JSON.parse(await readFile(path, 'utf8'));
          return true;
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
          return false;
        }
      },
      { timeout, message: `Wait for macOS ${name}` },
    )
    .toBe(true);
  return marker;
}

let browser;
let phase = 'launch browser';
try {
  browser = await chromium.launch({ headless: true });
  phase = 'login';
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  await page.goto(webOrigin + '/login');
  await page.getByLabel('用户名', { exact: true }).fill(username);
  await page.getByLabel('密码', { exact: true }).waitFor();
  const authenticated = page.waitForRequest(request => {
    const url = new URL(request.url());
    return (
      [webOrigin, origin].includes(url.origin) &&
      url.pathname.startsWith('/api/v1/') &&
      request.headers().authorization?.startsWith('Bearer ')
    );
  });
  await page.evaluate(secret => {
    const input = document.querySelector('#login-password');
    try {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, secret);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.form.requestSubmit();
    } finally {
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }, password);
  const authorization = (await authenticated).headers().authorization;

  phase = 'create through Web';
  await page.getByRole('button', { name: '新建页面', exact: true }).first().click();
  await expect(page).toHaveURL(/\/documents\/[^/]+$/);
  const id = new URL(page.url()).pathname.split('/').at(-1);
  const title = page.getByRole('textbox', { name: '页面标题', exact: true });
  const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
  const read = async () => {
    const response = await fetch(`${origin}/api/v1/documents/${id}`, {
      headers: { authorization },
      redirect: 'error',
    });
    assert.equal(response.status, 200);
    return (await response.json()).data;
  };
  async function saved(expectedTitle, lastText, ready = () => true) {
    let snapshot;
    await expect
      .poll(async () => {
        snapshot = await read();
        return (
          snapshot.title === expectedTitle &&
          snapshot.content.schemaVersion === 4 &&
          JSON.stringify(snapshot.content.editor).includes(lastText) &&
          ready(snapshot)
        );
      })
      .toBe(true);
    return snapshot;
  }
  await title.fill(initialTitle);
  await title.press('Enter');
  await editor.fill(initialBody);

  phase = 'upload and format a private image through Web';
  await placeCaretAfterFirstParagraph(editor);
  await page.keyboard.press('Enter');
  await page.keyboard.type('/');
  const choosing = page.waitForEvent('filechooser');
  await page.getByRole('option', { name: '图片 上传并插入图片', exact: true }).click();
  await (await choosing).setFiles({ name: 'cross-client-original.png', mimeType: 'image/png', buffer: originalImage });
  const figure = editor.locator('figure.asset-image');
  await expect(figure.locator('img')).toBeVisible();
  await expect(figure.locator('img')).toHaveJSProperty('naturalWidth', 2);
  await figure.hover();
  await figure.getByRole('button', { name: '图片设置', exact: true }).click();
  await page.getByRole('button', { name: '50%', exact: true }).click();
  await page.getByRole('radio', { name: '居中', exact: true }).click();
  const height = page.getByLabel('图片块高度', { exact: true });
  await height.fill('320');
  await height.press('Enter');
  await page.getByLabel('图片替代文字', { exact: true }).fill(imageLayout.alt);
  await page.keyboard.press('Escape');
  const hasImageLayout = snapshot => {
    const attrs = imageAttributes(snapshot);
    return attrs && Object.entries(imageLayout).every(([key, value]) => attrs[key] === value);
  };
  const initial = await saved(initialTitle, initialBody, hasImageLayout);
  const firstBlock = initial.content.editor.content[0].attrs.blockId;
  const initialImage = imageAttributes(initial);
  assert.ok(firstBlock);
  assert.ok(initialImage.blockId && initialImage.assetId);
  await signal('web-created', {
    id,
    revision: initial.revision,
    firstBlock,
    image: { ...initialImage, bytes: originalImage.toString('base64') },
  });
  await waitForNative('native-opened', 180_000);

  phase = 'save through Web while macOS is open';
  await title.fill(webTitle);
  await placeCaretAfterFirstParagraph(editor);
  await page.keyboard.press('Enter');
  await page.keyboard.insertText(webAddition);
  const changed = await saved(webTitle, webAddition);
  assert.ok(changed.revision > initial.revision);
  assert.equal(changed.content.editor.content[0].attrs.blockId, firstBlock);
  assert.deepEqual(imageAttributes(changed), initialImage);
  await signal('web-updated', { revision: changed.revision });
  await waitForNative('native-reopened');

  phase = 'replace the private image during the second macOS session';
  await title.fill(webSecondTitle);
  await figure.hover();
  await figure.getByRole('button', { name: '图片设置', exact: true }).click();
  const choosingReplacement = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '替换图片', exact: true }).click();
  await (await choosingReplacement).setFiles({
    name: 'cross-client-replacement.png',
    mimeType: 'image/png',
    buffer: replacementImage,
  });
  const changedAgain = await saved(
    webSecondTitle,
    webAddition,
    snapshot => hasImageLayout(snapshot) && imageAttributes(snapshot).assetId !== initialImage.assetId,
  );
  assert.ok(changedAgain.revision > changed.revision);
  const nextImage = imageAttributes(changedAgain);
  assert.equal(nextImage.blockId, initialImage.blockId);
  assert.equal(nextImage.filename, 'cross-client-replacement.png');
  await signal('web-updated-again', {
    revision: changedAgain.revision,
    image: { ...nextImage, bytes: replacementImage.toString('base64') },
  });

  phase = 'reopen macOS changes through Web';
  const edited = await waitForNative('native-saved');
  await page.reload();
  await expect(title).toHaveValue(finalTitle);
  await expect(editor).toContainText(initialBody);
  await expect(editor).toContainText(webAddition);
  await expect(editor.getByRole('heading', { name: 'macOS 正文标题' })).toBeVisible();
  await expect(editor.locator('strong')).toHaveText('macOS 格式');
  const imageAfterReload = figure.getByRole('img', { name: imageLayout.alt, exact: true });
  await expect(imageAfterReload).toBeVisible();
  await expect(imageAfterReload).toHaveJSProperty('naturalWidth', 5);
  await expect(figure.locator('.image-presentation-frame')).toHaveCSS('height', '320px');
  const latest = await read();
  assert.equal(latest.revision, edited.revision);
  assert.equal(latest.content.editor.content[0].attrs.blockId, firstBlock);
  assert.ok(!JSON.stringify(latest.content).includes('冲突分支的内容'));
  assert.deepEqual(imageAttributes(latest), nextImage);
  for (const [assetId, bytes] of [
    [initialImage.assetId, originalImage],
    [nextImage.assetId, replacementImage],
  ]) {
    const url = `${origin}/api/v1/assets/${assetId}/content`;
    const denied = await fetch(url, { redirect: 'error' });
    assert.equal(denied.status, 401);
    const permitted = await fetch(url, { headers: { authorization }, redirect: 'error' });
    assert.equal(permitted.status, 200);
    assert.deepEqual(Buffer.from(await permitted.arrayBuffer()), bytes);
  }
  await signal('web-verified', { revision: latest.revision });
  console.log(
    'Web reopened the macOS write with rich text, original block IDs, and the private replacement image intact.',
  );
} catch (error) {
  // No trace, credentials, authorization headers or browser storage are persisted.
  console.error(`Cross-client Web phase failed: ${phase}.`);
  console.error(String(error).replaceAll(password, '[redacted]'));
  await signal('web-failed', { phase });
  process.exitCode = 1;
} finally {
  await browser?.close();
}
