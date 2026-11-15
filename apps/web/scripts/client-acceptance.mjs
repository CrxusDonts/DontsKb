import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect as playwrightExpect } from '@playwright/test';

// 仅由后端隔离环境调用；不读取 .env、不录 trace/HAR、不拦截业务响应，也不访问旧后端。
const expect = playwrightExpect.configure({ timeout: 20_000 });
const origin = process.env.DONTS_TEST_ORIGIN;
const backend = process.env.DONTS_TEST_BACKEND_ORIGIN;
const username = process.env.DONTS_TEST_USERNAME;
const password = process.env.DONTS_TEST_PASSWORD;
for (const value of [origin, backend]) {
  const url = new URL(value);
  assert.equal(url.protocol, 'http:');
  assert.equal(url.hostname, '127.0.0.1');
}
assert.ok(username && password && process.env.DONTS_TEST_REPORT);
const checks = [];
const screenshotDirectory = join(dirname(process.env.DONTS_TEST_REPORT), 'screenshots');
await mkdir(screenshotDirectory, { recursive: true });
async function captureScreen(name, target = page) {
  const hasPassword = await target
    .locator('input[type=password]')
    .evaluateAll(inputs => inputs.some(input => input.value.length > 0));
  assert.equal(hasPassword, false, 'Never capture a populated password field');
  await target.screenshot({ path: join(screenshotDirectory, name + '.png'), fullPage: true });
}

const directUploadRequests = [];
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
page.setDefaultTimeout(20_000);
const requests = new Set();
const failedBusiness = [];
let cliDirectory;
const cliProcesses = new Set();
page.on('request', request => {
  const url = new URL(request.url());
  if (url.pathname.startsWith('/api/')) requests.add(`${request.method()} ${url.pathname}`);
});
page.on('response', response => {
  const url = new URL(response.url());
  if (url.pathname.startsWith('/api/') && response.status() >= 500)
    failedBusiness.push(`${response.status()} ${url.pathname}`);
});

async function call(method, path, body, token, expected = 200) {
  const response = await fetch(backend + path, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'error',
  });
  assert.equal(response.status, expected, `${method} ${path} returned HTTP ${response.status}`);
  const envelope = await response.json();
  if (expected < 400) assert.equal(envelope.code, 'success', 'Business response must use the Java envelope');
  return envelope.data;
}
async function uploadFixture(bytes, fileName, contentType, token) {
  const ticket = await call(
    'POST',
    '/api/v1/assets/uploads',
    {
      operationId: randomUUID(),
      fileName,
      contentType,
      size: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    },
    token,
    201,
  );
  assert.equal(ticket.status, 'pending');
  assert.equal(ticket.method, 'PUT');
  const headers = new Headers(ticket.headers);
  for (const name of ['authorization', 'cookie', 'host', 'content-length']) assert.equal(headers.has(name), false);
  let uploaded;
  try {
    uploaded = await fetch(ticket.url, {
      method: 'PUT',
      headers,
      body: new Blob([bytes], { type: contentType }),
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    });
  } catch {
    // Capability URLs must never be included in error output or the private report.
    throw new Error('Fixture S3 direct upload failed');
  }
  assert.ok(uploaded.ok || uploaded.status === 412, `Fixture S3 PUT returned HTTP ${uploaded.status}`);
  return call('POST', `/api/v1/assets/uploads/${ticket.asset.id}/complete`, undefined, token, 201);
}

function native(text, blockId = randomUUID()) {
  return {
    schemaVersion: 4,
    editor: { type: 'doc', content: [{ type: 'paragraph', attrs: { blockId }, content: [{ type: 'text', text }] }] },
  };
}
function startCli(args, stdin) {
  const file = fileURLToPath(new URL('../../cli/dist/cli.js', import.meta.url));
  const child = spawn(process.execPath, [file, '--config-dir', cliDirectory, '--server', backend, ...args], {
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  cliProcesses.add(child);
  let output = '';
  let error = '';
  child.stdout.on('data', value => {
    output += value;
  });
  child.stderr.on('data', value => {
    error += value;
  });
  const finished = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error('Real CLI process timed out'));
    }, 45_000);
    child.once('error', () => {
      clearTimeout(timer);
      reject(new Error('Unable to launch built CLI'));
    });
    child.once('exit', code => {
      clearTimeout(timer);
      cliProcesses.delete(child);
      if (code === 0) resolve(output);
      else reject(new Error(`Real CLI process exited with ${code}`));
    });
  });
  // Approval is completed through the real page below; prevent early rejection from
  // becoming unhandled while the browser waits for the human-code view.
  finished.catch(() => {});
  child.stdin.end(stdin);
  return { finished, error: () => error };
}

try {
  // Chromium can omit streamed Request bodies from CDP/Playwright postData.
  // Observe a clone at the native-fetch boundary, then delegate the original call
  // unchanged. Never retain request headers, capability URLs or response bodies.
  await page.addInitScript(
    ({ webOrigin, apiOrigin }) => {
      const nativeFetch = globalThis.fetch.bind(globalThis);
      const observations = [];
      globalThis.__dontsUploadObservations = observations;
      globalThis.fetch = (input, init) => {
        const url = new URL(input instanceof Request ? input.url : String(input), location.href);
        const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
        const business =
          [webOrigin, apiOrigin].includes(url.origin) &&
          (url.pathname === '/api/v1/assets/uploads' ||
            /^\/api\/v1\/assets\/uploads\/[^/]+\/complete$/.test(url.pathname));
        const storage = ![webOrigin, apiOrigin].includes(url.origin) && method === 'PUT';
        if ((business && method === 'POST') || storage) {
          const inspection = new Request(input instanceof Request ? input.clone() : input, init);
          const kind = business ? 'business' : 'storage';
          const path = business ? url.pathname : null;
          observations.push(
            inspection.arrayBuffer().then(
              buffer => ({
                kind,
                path,
                method,
                bytes: Array.from(new Uint8Array(buffer)),
              }),
              () => ({ kind, path, method, error: 'Unable to inspect outgoing upload body' }),
            ),
          );
        }
        return nativeFetch(input, init);
      };
    },
    { webOrigin: new URL(origin).origin, apiOrigin: new URL(backend).origin },
  );
  await page.goto(origin + '/login');
  await page.getByLabel('用户名', { exact: true }).fill(username);
  await page.getByLabel('密码', { exact: true }).fill(password);
  const loginResponse = page.waitForResponse(
    response => new URL(response.url()).pathname === '/api/v1/auth/login' && response.request().method() === 'POST',
  );
  // Login performs a full navigation. Observe the actual authenticated request
  // instead of reading a response body Chromium may discard during that navigation.
  const authenticatedRequest = page.waitForRequest(request => {
    const url = new URL(request.url());
    return (
      [new URL(origin).origin, new URL(backend).origin].includes(url.origin) &&
      url.pathname.startsWith('/api/v1/') &&
      request.headers().authorization?.startsWith('Bearer ')
    );
  });
  await page.getByRole('button', { name: '登录', exact: true }).click();
  const login = await loginResponse;
  assert.equal(login.status(), 200, 'Real Java login must succeed');
  const token = (await authenticatedRequest).headers().authorization.slice('Bearer '.length);
  assert.equal((await call('GET', '/api/v1/application', undefined, token)).webOrigin, origin);
  await captureScreen('app-after-login');
  await expect(page.getByRole('button', { name: '新建页面', exact: true }).first()).toBeVisible();
  checks.push('real UI login and authenticated workspace');

  const creation = page.waitForResponse(
    response => new URL(response.url()).pathname === '/api/v1/documents' && response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: '新建页面', exact: true }).first().click();
  const created = await creation;
  assert.equal(created.status(), 201, 'Real UI document creation must return 201');
  const documentId = (await created.json()).data.id;
  const title = page.getByRole('textbox', { name: '页面标题', exact: true });
  const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
  await expect(title).toBeEnabled();
  await expect(title).toBeFocused();
  await title.fill('真实写作验收');
  await title.press('Enter');
  await expect(editor).toBeFocused();
  await editor.fill('ClientBrowserNeedle 中文正文与原生编辑器保存。');
  await expect
    .poll(
      async () => {
        const snapshot = await call('GET', `/api/v1/documents/${documentId}`, undefined, token);
        return (
          snapshot.title === '真实写作验收' &&
          snapshot.content.schemaVersion === 4 &&
          JSON.stringify(snapshot.content.editor).includes('ClientBrowserNeedle')
        );
      },
      { timeout: 20_000 },
    )
    .toBe(true);
  await page.reload();
  await expect(title).toHaveValue('真实写作验收');
  await expect(editor).toContainText('ClientBrowserNeedle');
  const documentUrl = page.url();
  checks.push('UI create, title Enter focus, native wire v4 autosave and reload');
  await captureScreen('document-desktop');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('textbox', { name: '页面标题', exact: true })).toBeVisible();
  await captureScreen('document-mobile');
  await page.setViewportSize({ width: 1440, height: 1000 });

  const snapshot = await call('GET', `/api/v1/documents/${documentId}`, undefined, token);
  await call(
    'PUT',
    `/api/v1/documents/${documentId}`,
    { title: snapshot.title, content: snapshot.content, baseRevision: snapshot.revision - 1 },
    token,
    409,
  );
  await call('PUT', `/api/v1/documents/${documentId}/favorite`, { favorite: true }, token);
  const navigation = await call('GET', '/api/v1/navigation', undefined, token);
  assert.ok(JSON.stringify(navigation).includes(documentId));
  const search = await call('GET', '/api/v1/search?q=ClientBrowserNeedle&scope=documents', undefined, token);
  assert.ok(JSON.stringify(search).includes(documentId));
  await call(
    'POST',
    `/api/v1/documents/${documentId}/versions`,
    { baseRevision: snapshot.revision, summary: '浏览器验收检查点' },
    token,
    201,
  );
  const history = await call('GET', `/api/v1/documents/${documentId}/versions?limit=1`, undefined, token);
  assert.equal(history.items.length, 1);
  checks.push('real CAS conflict, navigation, global search and history checkpoint');

  await page.getByRole('link', { name: '收集箱', exact: true }).first().click();
  await expect(page.getByText('收集箱', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: '添加图片或文件', exact: true }).click();
  const composer = page.getByRole('dialog', { name: '收集', exact: true });
  await composer.getByRole('textbox', { name: '收集内容', exact: true }).fill('ClientCaptureNeedle 真实收集');
  const captureCreation = page.waitForResponse(
    response => new URL(response.url()).pathname === '/api/v1/captures' && response.request().method() === 'POST',
  );
  await composer.getByRole('button', { name: '保存', exact: true }).click();
  assert.equal((await captureCreation).status(), 201, 'Real UI capture must persist');
  if (await composer.isVisible()) await composer.getByRole('button', { name: '关闭收集', exact: true }).click();
  await page.reload();
  await expect(page.getByText('ClientCaptureNeedle 真实收集', { exact: false }).first()).toBeVisible();
  checks.push('existing capture composer persists and workbench reloads a real Java capture');
  await captureScreen('capture-workbench');

  await page.getByRole('checkbox', { name: '选择：ClientCaptureNeedle 真实收集', exact: true }).check();
  await page.getByRole('button', { name: '合并成新文章', exact: true }).click();
  await page.getByRole('textbox', { name: '整理页面标题', exact: true }).fill('真实材料整理页面');
  const beforeConversion = (await call('GET', '/api/v1/documents', undefined, token)).length;
  await page.getByRole('button', { name: '生成预览', exact: true }).click();
  await expect(page.getByRole('button', { name: '确认生成页面', exact: true })).toBeEnabled();
  assert.equal((await call('GET', '/api/v1/documents', undefined, token)).length, beforeConversion);
  await page.getByRole('button', { name: '确认生成页面', exact: true }).click();
  await expect(page.getByRole('heading', { name: '整理完成', exact: true })).toBeVisible();
  await page.getByRole('link', { name: '打开页面', exact: true }).click();
  await expect(page.getByRole('textbox', { name: '页面标题', exact: true })).toHaveValue('真实材料整理页面');
  await expect(page.getByRole('textbox', { name: '正文编辑器', exact: true })).toContainText('ClientCaptureNeedle');
  checks.push('existing capture workflow previews without writes then confirms a native knowledge page');

  const metadataSource = origin + '/metadata-private-test';
  const metadataCapture = await call(
    'POST',
    '/api/v1/captures',
    { clientOperationId: randomUUID(), source: 'web', rawText: metadataSource, userTitle: '真实网页预览验收' },
    token,
    201,
  );
  await page.goto(origin + '/captures/' + metadataCapture.id);
  const metadataPanel = page.getByRole('region', { name: '链接预览', exact: true });
  await expect(metadataPanel.getByText('预览不可用 ·', { exact: true })).toBeVisible();
  const metadataRetry = page.waitForResponse(
    response =>
      new URL(response.url()).pathname === `/api/v1/captures/${metadataCapture.id}/url-preview` &&
      response.request().method() === 'POST',
  );
  await metadataPanel.getByRole('button', { name: '重试', exact: true }).click();
  assert.equal((await metadataRetry).status(), 200);
  await expect
    .poll(
      async () => (await call('GET', `/api/v1/captures/${metadataCapture.id}/url-preview`, undefined, token)).status,
    )
    .toBe('unavailable');
  await expect(metadataPanel.getByText('预览不可用 ·', { exact: true })).toBeVisible();
  const metadataRetained = await call('GET', '/api/v1/captures/' + metadataCapture.id, undefined, token);
  assert.equal(metadataRetained.revision, 1);
  assert.equal(metadataRetained.rawText, metadataSource);
  assert.equal(metadataRetained.previewStatus, 'unavailable');
  checks.push('real URL-preview worker rejects private targets and explicit UI retry retains original material');

  const siteKey = 'browser-' + randomUUID().slice(0, 8);
  const site = await call(
    'PUT',
    '/api/v1/publishing/site',
    {
      baseRevision: 0,
      draft: {
        siteKey,
        name: '验收博客',
        tagline: '验收',
        role: '作者',
        introduction: '公开快照',
        about: native('关于真实作者'),
        avatarAssetId: null,
        links: [],
      },
    },
    token,
  );
  const sitePreview = await call('POST', '/api/v1/publishing/site/previews', { baseRevision: site.revision }, token);
  await call(
    'POST',
    '/api/v1/publishing/publications',
    { previewId: sitePreview.preview.id, operationId: randomUUID() },
    token,
  );
  assert.equal((await fetch(origin + `/blog/${siteKey}`)).status, 200);
  const post = await call(
    'POST',
    '/api/v1/publishing/posts/drafts',
    {
      sourceDocumentId: documentId,
      baseRevision: 0,
      metadata: {
        title: '公开写作验收',
        slug: 'real-article',
        summary: '明确确认的摘要',
        tags: [],
        pinned: false,
        coverAssetId: null,
        downloadAssetIds: [],
      },
    },
    token,
  );
  const preview = await call(
    'POST',
    '/api/v1/publishing/previews',
    { postId: post.id, baseRevision: post.revision, sourceRevision: snapshot.revision },
    token,
  );
  await call(
    'POST',
    '/api/v1/publishing/publications',
    { previewId: preview.preview.id, operationId: randomUUID() },
    token,
  );
  assert.equal((await fetch(origin + `/blog/${siteKey}`)).status, 200);
  const reader = await context.newPage();
  await reader.goto(origin + `/blog/${siteKey}/real-article`);
  await expect(reader.getByRole('heading', { name: '公开写作验收', exact: true })).toBeVisible();
  await expect(reader.getByText('ClientBrowserNeedle 中文正文与原生编辑器保存。', { exact: true })).toBeVisible();
  assert.equal(await reader.locator('input[type=password]').count(), 0);
  checks.push('real frozen publication and Java template pages through the unified origin');
  // Playwright visibility does not account for an ancestor's fade-in opacity.
  for (const content of [
    reader.getByRole('heading', { name: '公开写作验收', exact: true }),
    reader.getByText('ClientBrowserNeedle 中文正文与原生编辑器保存。', { exact: true }),
  ]) {
    await expect
      .poll(() =>
        content.evaluate(element => {
          for (let current = element; current; current = current.parentElement) {
            if (Number(getComputedStyle(current).opacity) < 0.999) return false;
            if (current.getAnimations().some(animation => animation.playState === 'running' || animation.pending))
              return false;
          }
          return true;
        }),
      )
      .toBe(true);
  }
  await captureScreen('public-reader', reader);
  await reader.close();

  await page.goto(documentUrl);
  await page.getByRole('button', { name: '更多页面操作', exact: true }).click();
  await page.getByRole('button', { name: '发布到博客', exact: true }).click();
  const wizard = page.getByRole('dialog', { name: '更新博客文章', exact: true });
  await wizard.getByRole('button', { name: '下一步', exact: true }).click();
  await wizard.getByRole('button', { name: '保存文章并预览', exact: true }).click();
  const frame = wizard.locator('iframe[title="博客发布预览"]');
  await expect(frame).toHaveAttribute('sandbox', 'allow-scripts');
  await expect(
    page
      .frameLocator('iframe[title="博客发布预览"]')
      .getByText('ClientBrowserNeedle 中文正文与原生编辑器保存。', { exact: true }),
  ).toBeVisible();
  await expect(wizard.getByRole('button', { name: '确认发布这个版本', exact: true })).toBeEnabled();
  await wizard.getByRole('button', { name: '确认发布这个版本', exact: true }).click();
  await expect(wizard.getByRole('heading', { name: '文章更新已确认', exact: true })).toBeVisible();
  await expect(wizard.getByText('公开页面已更新，可以通过下方链接查看。', { exact: true })).toBeVisible({
    timeout: 180_000,
  });
  checks.push('existing publication wizard, isolated real reader preview, explicit confirmation');
  await captureScreen('publication-result');

  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6BzQAAAAASUVORK5CYII=',
    'base64',
  );
  const uploadProof = await call(
    'POST',
    '/api/v1/documents',
    {
      title: '真实浏览器预签名上传验收',
      content: native('通过工具栏选择一张图片'),
    },
    token,
    201,
  );
  await page.goto(origin + '/documents/' + uploadProof.id);
  const proofEditor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
  await expect(proofEditor).toBeVisible();
  await proofEditor.click();
  await proofEditor.press('ControlOrMeta+End');
  const observedUploads = [];
  const observeUpload = request => {
    const url = new URL(request.url());
    if (request.method() !== 'OPTIONS' && (request.method() === 'PUT' || url.pathname.startsWith('/api/v1/assets')))
      observedUploads.push(request);
  };
  page.on('request', observeUpload);
  try {
    const preparing = page.waitForResponse(
      response =>
        new URL(response.url()).pathname === '/api/v1/assets/uploads' && response.request().method() === 'POST',
    );
    const completing = page.waitForResponse(
      response =>
        /^\/api\/v1\/assets\/uploads\/[^/]+\/complete$/.test(new URL(response.url()).pathname) &&
        response.request().method() === 'POST',
    );
    await page.keyboard.press('Enter');
    await page.keyboard.type('/');
    const choosing = page.waitForEvent('filechooser');
    await page.getByRole('option', { name: '图片 上传并插入图片', exact: true }).click();
    await (await choosing).setFiles({ name: 'ui-direct.png', mimeType: 'image/png', buffer: png });
    const prepared = await preparing;
    assert.equal(prepared.status(), 201);
    const preparedJson = await prepared.json();
    assert.equal(preparedJson.code, 'success');
    const preparedTicket = preparedJson.data;
    const storageOrigin = new URL(preparedTicket.url).origin;
    assert.ok(
      ![new URL(origin).origin, new URL(backend).origin].includes(storageOrigin),
      'Real browser bytes must target an S3 origin separate from the business API',
    );
    const confirmed = await completing;
    assert.equal(confirmed.status(), 201);
    const confirmedJson = await confirmed.json();
    assert.equal(confirmedJson.code, 'success');
    const uiAsset = confirmedJson.data;
    assert.equal(uiAsset.id, preparedTicket.asset.id);
    const prepareRequest = prepared.request();
    assert.equal(prepareRequest.method(), 'POST');
    assert.equal(confirmed.request().method(), 'POST');
    assert.match(prepareRequest.headers()['content-type'] ?? '', /^application\/json/);
    const outgoingBodies = await page.evaluate(() => Promise.all(globalThis.__dontsUploadObservations));
    const metadataBody = outgoingBodies.filter(
      item => item.kind === 'business' && item.method === 'POST' && item.path === '/api/v1/assets/uploads',
    );
    assert.equal(metadataBody.length, 1);
    assert.equal(metadataBody[0].error, undefined);
    const prepareJson = JSON.parse(Buffer.from(metadataBody[0].bytes).toString('utf8'));
    assert.ok(prepareJson && typeof prepareJson === 'object', 'Actual outgoing prepare body must be JSON metadata');
    assert.deepEqual(Object.keys(prepareJson).sort(), ['contentType', 'fileName', 'operationId', 'sha256', 'size']);
    assert.equal(prepareJson.sha256, createHash('sha256').update(png).digest('hex'));
    assert.equal(prepareJson.size, png.length);
    if (prepareRequest.postDataJSON() !== null) assert.deepEqual(prepareRequest.postDataJSON(), prepareJson);
    const businessUploads = observedUploads.filter(
      request =>
        [new URL(origin).origin, new URL(backend).origin].includes(new URL(request.url()).origin) &&
        request.method() === 'POST',
    );
    assert.equal(businessUploads.length, 2, 'Only prepare metadata and complete may reach the business API');
    const completionBody = outgoingBodies.filter(
      item =>
        item.kind === 'business' &&
        item.method === 'POST' &&
        item.path === `/api/v1/assets/uploads/${uiAsset.id}/complete`,
    );
    assert.equal(completionBody.length, 1);
    assert.equal(completionBody[0].error, undefined);
    assert.deepEqual(completionBody[0].bytes, []);
    const storageUploads = observedUploads.filter(
      request => request.method() === 'PUT' && new URL(request.url()).origin === storageOrigin,
    );
    assert.equal(storageUploads.length, 1);
    const storageRequest = storageUploads[0];
    const storageHeaders = await storageRequest.allHeaders();
    for (const name of ['authorization', 'cookie', 'referer']) assert.equal(storageHeaders[name], undefined);
    assert.equal(storageHeaders.origin, new URL(origin).origin);
    assert.equal(storageHeaders['if-none-match'], '*');
    const storageBodies = outgoingBodies.filter(item => item.kind === 'storage' && item.method === 'PUT');
    assert.equal(storageBodies.length, 1);
    assert.equal(storageBodies[0].error, undefined);
    assert.deepEqual(Buffer.from(storageBodies[0].bytes), png);
    if (storageRequest.postDataBuffer() !== null) assert.deepEqual(storageRequest.postDataBuffer(), png);
    const storageResponse = await storageRequest.response();
    assert.ok(storageResponse && storageResponse.ok(), 'Cross-origin S3 PUT must succeed through real browser CORS');
    await expect
      .poll(async () => {
        const saved = await call('GET', '/api/v1/documents/' + uploadProof.id, undefined, token);
        return JSON.stringify(saved.content.editor).includes(uiAsset.id);
      })
      .toBe(true);
    await expect(proofEditor.locator('img').first()).toBeVisible();
    directUploadRequests.push(
      ...[prepareRequest, storageRequest, confirmed.request()].map(request => ({
        origin: new URL(request.url()).origin,
        method: request.method(),
      })),
    );
    checks.push(
      'real editor slash-menu file selection sends JSON metadata to API and credential-free PNG bytes to cross-origin S3 with CORS',
    );
    let untrustedPreflight;
    try {
      // This is a raw server CORS-policy check, not a browser cross-origin failure test.
      untrustedPreflight = await fetch(storageRequest.url(), {
        method: 'OPTIONS',
        headers: {
          Origin: 'https://untrusted.invalid',
          'Access-Control-Request-Method': 'PUT',
          'Access-Control-Request-Headers': 'content-type,if-none-match',
        },
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
      });
    } catch {
      throw new Error('Untrusted-origin raw S3 preflight request failed');
    }
    assert.equal(
      untrustedPreflight.headers.get('Access-Control-Allow-Origin'),
      null,
      'Raw OPTIONS must not grant an untrusted origin or wildcard CORS access',
    );
    directUploadRequests.push({ origin: storageOrigin, method: 'OPTIONS' });
    checks.push('raw Node OPTIONS to the actual S3 object grants no CORS access to an untrusted Origin');
  } finally {
    page.off('request', observeUpload);
  }

  const retryProof = await call(
    'POST',
    '/api/v1/documents',
    {
      title: '真实浏览器上传重试验收',
      content: native('确认失败后使用同一附件继续上传'),
    },
    token,
    201,
  );
  await page.goto(origin + '/documents/' + retryProof.id);
  const retryEditor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
  await expect(retryEditor).toBeVisible();
  await retryEditor.click();
  await retryEditor.press('ControlOrMeta+End');
  const retryRequests = [];
  const blockedConfirmations = [];
  const observeRetry = request => {
    const url = new URL(request.url());
    if (request.method() !== 'OPTIONS' && (request.method() === 'PUT' || url.pathname.startsWith('/api/v1/assets')))
      retryRequests.push(request);
  };
  const observeBlockedConfirmation = request => {
    if (
      request.method() === 'POST' &&
      /^\/api\/v1\/assets\/uploads\/[^/]+\/complete$/.test(new URL(request.url()).pathname)
    )
      blockedConfirmations.push({ method: request.method(), errorText: request.failure()?.errorText ?? '' });
  };
  const network = await context.newCDPSession(page);
  const faultActions = [];
  const interruptedMethods = [];
  const interruptConfirmation = event => {
    const method = event.request.method;
    const action =
      method === 'POST'
        ? network.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'Failed' })
        : network.send('Fetch.continueRequest', { requestId: event.requestId });
    if (method === 'POST') interruptedMethods.push(method);
    faultActions.push(action);
    // Observe command rejection below, without leaking request details from an async handler.
    void action.catch(() => {});
  };
  network.on('Fetch.requestPaused', interruptConfirmation);
  page.on('request', observeRetry);
  page.on('requestfailed', observeBlockedConfirmation);
  try {
    // Interrupt only the actual POST. CORS OPTIONS must reach the real server.
    // No business response is intercepted or replaced.
    await network.send('Fetch.enable', {
      patterns: [...new Set([new URL(origin).origin, new URL(backend).origin])].map(apiOrigin => ({
        urlPattern: apiOrigin + '/api/v1/assets/uploads/*/complete',
        requestStage: 'Request',
      })),
    });
    const preparingRetry = page.waitForResponse(
      response =>
        new URL(response.url()).pathname === '/api/v1/assets/uploads' && response.request().method() === 'POST',
    );
    await page.keyboard.press('Enter');
    await page.keyboard.type('/');
    const choosingRetry = page.waitForEvent('filechooser');
    await page.getByRole('option', { name: '图片 上传并插入图片', exact: true }).click();
    await (await choosingRetry).setFiles({ name: 'ui-retry.png', mimeType: 'image/png', buffer: png });
    const firstPreparation = await preparingRetry;
    assert.equal(firstPreparation.status(), 201);
    const retryTicket = (await firstPreparation.json()).data;
    const retryStorageOrigin = new URL(retryTicket.url).origin;
    const failure = page.getByRole('status', { name: '图片上传状态', exact: true });
    const retryButton = failure.getByRole('button', { name: '重试上传', exact: true });
    await expect(retryButton).toBeVisible();
    await Promise.all(faultActions);
    assert.deepEqual(interruptedMethods, ['POST'], 'CDP must interrupt exactly one actual confirmation POST');
    assert.ok(
      blockedConfirmations.some(item => item.method === 'POST' && item.errorText.length > 0),
      `CDP must produce a real confirmation POST failure; observed method/errorText: ${JSON.stringify(blockedConfirmations)}`,
    );
    const firstStorage = retryRequests.filter(
      request => request.method() === 'PUT' && new URL(request.url()).origin === retryStorageOrigin,
    );
    assert.equal(firstStorage.length, 1);
    const firstStored = await firstStorage[0].response();
    assert.ok(firstStored && firstStored.ok(), 'S3 must receive real bytes before confirmation is blocked');
    const firstBodies = (await page.evaluate(() => Promise.all(globalThis.__dontsUploadObservations))).filter(
      item => item.kind === 'storage' && item.method === 'PUT',
    );
    assert.equal(firstBodies.length, 1);
    assert.equal(firstBodies[0].error, undefined);
    assert.deepEqual(Buffer.from(firstBodies[0].bytes), png);
    if (firstStorage[0].postDataBuffer() !== null) assert.deepEqual(firstStorage[0].postDataBuffer(), png);

    await network.send('Fetch.disable');
    const completingRetry = page.waitForResponse(
      response =>
        new URL(response.url()).pathname === `/api/v1/assets/uploads/${retryTicket.asset.id}/complete` &&
        response.request().method() === 'POST',
    );
    await retryButton.click();
    const retriedConfirmation = await completingRetry;
    assert.equal(retriedConfirmation.status(), 201);
    const retriedAsset = (await retriedConfirmation.json()).data;
    assert.equal(retriedAsset.id, retryTicket.asset.id);
    const metadataRecovery = retryRequests.find(
      request =>
        request.method() === 'GET' && new URL(request.url()).pathname === '/api/v1/assets/' + retryTicket.asset.id,
    );
    const ticketRecovery = retryRequests.find(
      request =>
        request.method() === 'GET' &&
        new URL(request.url()).pathname === '/api/v1/assets/uploads/' + retryTicket.asset.id,
    );
    assert.ok(metadataRecovery && ticketRecovery, 'Retry must recover the existing asset and ticket identities');
    assert.equal((await metadataRecovery.response())?.status(), 404);
    assert.equal((await ticketRecovery.response())?.status(), 200);
    assert.equal(
      retryRequests.filter(
        request => request.method() === 'POST' && new URL(request.url()).pathname === '/api/v1/assets/uploads',
      ).length,
      1,
      'A normal editor retry must not prepare a second asset',
    );
    const storageRetries = retryRequests.filter(
      request => request.method() === 'PUT' && new URL(request.url()).origin === retryStorageOrigin,
    );
    assert.equal(storageRetries.length, 2);
    const beforeRetry = new URL(storageRetries[0].url());
    const afterRetry = new URL(storageRetries[1].url());
    assert.ok(
      beforeRetry.origin === afterRetry.origin && beforeRetry.pathname === afterRetry.pathname,
      'Retry must PUT to the original immutable S3 object key',
    );
    assert.equal((await storageRetries[1].response())?.status(), 412);
    const retryBodies = (await page.evaluate(() => Promise.all(globalThis.__dontsUploadObservations))).filter(
      item => item.kind === 'storage' && item.method === 'PUT',
    );
    assert.equal(retryBodies.length, 2);
    for (const [index, request] of storageRetries.entries()) {
      const headers = await request.allHeaders();
      for (const name of ['authorization', 'cookie', 'referer']) assert.equal(headers[name], undefined);
      assert.equal(headers['if-none-match'], '*');
      assert.equal(retryBodies[index].error, undefined);
      assert.deepEqual(Buffer.from(retryBodies[index].bytes), png);
      if (request.postDataBuffer() !== null) assert.deepEqual(request.postDataBuffer(), png);
    }
    await expect
      .poll(async () => {
        const saved = await call('GET', '/api/v1/documents/' + retryProof.id, undefined, token);
        return JSON.stringify(saved.content.editor).includes(retriedAsset.id);
      })
      .toBe(true);
    await expect(failure).not.toBeVisible();
    await expect(retryEditor.locator('img').first()).toBeVisible();
    directUploadRequests.push(
      ...retryRequests.map(request => ({
        origin: new URL(request.url()).origin,
        method: request.method(),
      })),
    );
    checks.push(
      'real editor retries a CDP-blocked confirmation using the same stable asset id, metadata/ticket recovery and immutable S3 PUT 412',
    );
  } finally {
    page.off('request', observeRetry);
    page.off('requestfailed', observeBlockedConfirmation);
    try {
      await network.send('Fetch.disable');
    } finally {
      network.off('Fetch.requestPaused', interruptConfirmation);
      await network.detach();
    }
  }
  const image = await uploadFixture(png, 'real-browser.png', 'image/png', token);
  const withImage = structuredClone(snapshot.content);
  withImage.editor.content.push({
    type: 'assetImage',
    attrs: {
      blockId: randomUUID(),
      assetId: image.id,
      filename: image.fileName,
      mimeType: image.contentType,
      size: image.size,
      alt: '真实私有图片',
      widthPercent: 75,
      alignment: 'center',
      blockHeight: null,
    },
  });
  await call(
    'PUT',
    `/api/v1/documents/${documentId}`,
    { title: snapshot.title, content: withImage, baseRevision: snapshot.revision },
    token,
  );
  await page.goto(documentUrl);
  const privateImage = page.getByAltText('真实私有图片', { exact: true });
  await expect(privateImage).toBeVisible();
  await expect.poll(() => privateImage.evaluate(element => element.complete && element.naturalWidth === 1)).toBe(true);
  assert.equal((await fetch(backend + `/api/v1/assets/${image.id}/content`)).status, 401);
  checks.push('private S3 upload and real image NodeView loads authenticated bytes');

  await context.setOffline(true);
  await editor.click();
  await editor.press('ControlOrMeta+End');
  await page.keyboard.insertText(' OfflineDurableNeedle');
  await expect(page.getByText('尚未同步', { exact: true }).first()).toBeVisible();
  const unchanged = await call('GET', `/api/v1/documents/${documentId}`, undefined, token);
  assert.ok(!JSON.stringify(unchanged.content).includes('OfflineDurableNeedle'));
  await context.setOffline(false);
  await page.getByRole('button', { name: '重试保存', exact: true }).click();
  await expect
    .poll(
      async () =>
        JSON.stringify((await call('GET', `/api/v1/documents/${documentId}`, undefined, token)).content).includes(
          'OfflineDurableNeedle',
        ),
      { timeout: 20_000 },
    )
    .toBe(true);
  await page.reload();
  await expect(page.getByRole('textbox', { name: '正文编辑器', exact: true })).toContainText('OfflineDurableNeedle');
  checks.push('network failure retains local edit, explicit retry persists and reloads it');

  const grant = await call('POST', '/api/v1/auth/device/authorize', { displayName: '浏览器验收CLI设备' });
  await page.goto(grant.verificationUriComplete);
  await expect(page.getByText('浏览器验收CLI设备', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '允许', exact: true }).click();
  await expect(page.getByRole('heading', { name: '已允许访问', exact: true })).toBeVisible();
  const device = await call('POST', '/api/v1/auth/device/token', { deviceCode: grant.deviceCode });
  assert.equal((await call('GET', '/api/v1/auth/me', undefined, device.token)).username, username);
  await page.goto(origin + '/settings');
  await page
    .getByRole('navigation', { name: '设置分类', exact: true })
    .getByRole('button', { name: '设备与会话', exact: true })
    .click();
  await expect(page.getByText('浏览器验收CLI设备', { exact: false }).first()).toBeVisible();
  await page
    .getByRole('region', { name: '设备授权', exact: true })
    .locator('div')
    .filter({ hasText: '浏览器验收CLI设备' })
    .filter({ has: page.getByRole('button', { name: '撤销', exact: true }) })
    .last()
    .getByRole('button', { name: '撤销', exact: true })
    .click();
  await page
    .getByRole('dialog', { name: '撤销此设备授权？', exact: true })
    .getByRole('button', { name: '撤销授权', exact: true })
    .click();
  await expect
    .poll(
      async () =>
        (await fetch(backend + '/api/v1/auth/me', { headers: { Authorization: `Bearer ${device.token}` } })).status,
    )
    .toBe(401);
  assert.equal((await call('GET', '/api/v1/auth/me', undefined, token)).username, username);
  checks.push('real browser approves a device and settings revokes it without logging out the browser');

  cliDirectory = await mkdtemp(join(dirname(process.env.DONTS_TEST_REPORT), 'cli-'));
  const cliLogin = startCli(['auth', 'login', '--name', '真实产物CLI', '--no-browser']);
  await expect.poll(() => cliLogin.error().match(/确认码：([A-Z0-9]{4}-[A-Z0-9]{4})/)?.[1]).toBeTruthy();
  const humanCode = cliLogin.error().match(/确认码：([A-Z0-9]{4}-[A-Z0-9]{4})/)[1];
  await page.goto(origin + '/authorize-device?user_code=' + humanCode);
  await expect(page.getByText('真实产物CLI', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '允许', exact: true }).click();
  const cliSession = JSON.parse(await cliLogin.finished);
  assert.equal(cliSession.data.user.username, username);
  assert.ok(!('token' in cliSession.data));
  const cliDocument = JSON.parse(await startCli(['docs', 'get', documentId]).finished).data;
  assert.equal(cliDocument.content.schemaVersion, 4);
  assert.ok(JSON.stringify(cliDocument.content).includes('OfflineDurableNeedle'));
  const cliCapture = JSON.parse(
    await startCli(
      ['captures', 'create', '--text-file', '-', '--operation-id', randomUUID()],
      'RealCliStdinNeedle 原始材料\n',
    ).finished,
  ).data;
  assert.equal(cliCapture.rawText, 'RealCliStdinNeedle 原始材料\n');
  const outputFile = join(cliDirectory, 'download.png');
  await startCli(['assets', 'download', image.id, '--out', outputFile]).finished;
  assert.deepEqual(await readFile(outputFile), png);
  const externalEdit = await call(
    'POST',
    '/api/v1/documents',
    {
      title: 'CLI外部内容操作验收',
      content: native('ExternalOriginalNeedle ' + '有界读取😀'.repeat(100), 'external-text'),
    },
    token,
    201,
  );
  const externalId = externalEdit.id;
  const bounded = JSON.parse(
    await startCli(['docs', 'read', externalId, '--view', 'outline', '--limit', '256']).finished,
  ).data;
  assert.ok(bounded.text.includes('external-text'));
  const exactBlock = JSON.parse(
    await startCli(['blocks', 'get', externalId, '--block-id', 'external-text']).finished,
  ).data;
  assert.equal(exactBlock.node.attrs.blockId, 'external-text');
  const planFile = join(cliDirectory, 'edits.json');
  const preparedFile = join(cliDirectory, 'prepared.json');
  await writeFile(
    planFile,
    JSON.stringify([
      {
        type: 'replace_text',
        blockId: 'external-text',
        text: 'ExternalOriginalNeedle',
        replacement: 'ExternalChangedNeedle',
      },
    ]),
  );
  await startCli(['changes', 'prepare', externalId, '--base-revision', '1', '--file', planFile, '--out', preparedFile])
    .finished;
  await startCli(['changes', 'preview', '--file', preparedFile]).finished;
  assert.equal((await call('GET', '/api/v1/documents/' + externalId, undefined, token)).revision, 1);
  const externalCommit = JSON.parse(await startCli(['changes', 'commit', '--file', preparedFile]).finished).data;
  assert.equal(externalCommit.revision, 2);
  assert.equal(externalCommit.replayed, false);
  const externalReplay = JSON.parse(await startCli(['changes', 'commit', '--file', preparedFile]).finished).data;
  assert.equal(externalReplay.revision, 2);
  assert.equal(externalReplay.replayed, true);
  const externalSaved = await call('GET', '/api/v1/documents/' + externalId, undefined, token);
  assert.ok(JSON.stringify(externalSaved.content).includes('ExternalChangedNeedle'));
  const externalHistory = await call('GET', '/api/v1/documents/' + externalId + '/versions', undefined, token);
  assert.equal(externalHistory.items.length, 2);
  checks.push(
    'built CLI bounded/exact reads and prepared preview/commit/replay use real Java CAS and one history revision',
  );
  const mediaEdit = await call(
    'POST',
    '/api/v1/documents',
    {
      title: 'CLI媒体操作验收',
      content: {
        schemaVersion: 4,
        editor: {
          type: 'doc',
          content: [
            {
              type: 'assetImage',
              attrs: {
                blockId: 'external-image',
                assetId: image.id,
                filename: image.fileName,
                mimeType: image.contentType,
                size: image.size,
                alt: '保留的图片说明',
                widthPercent: 75,
                alignment: 'center',
              },
            },
          ],
        },
      },
    },
    token,
    201,
  );
  const replacement = await uploadFixture(png, 'replacement.png', 'image/png', token);
  const mediaPrepared = join(cliDirectory, 'media-prepared.json');
  await startCli([
    'media',
    'prepare',
    mediaEdit.id,
    '--block-id',
    'external-image',
    '--asset-id',
    replacement.id,
    '--out',
    mediaPrepared,
  ]).finished;
  assert.equal(
    (await call('GET', '/api/v1/documents/' + mediaEdit.id, undefined, token)).content.editor.content[0].attrs.assetId,
    image.id,
  );
  await startCli(['changes', 'commit', '--file', mediaPrepared]).finished;
  const mediaSaved = await call('GET', '/api/v1/documents/' + mediaEdit.id, undefined, token);
  assert.equal(mediaSaved.content.editor.content[0].attrs.assetId, replacement.id);
  assert.equal(mediaSaved.content.editor.content[0].attrs.widthPercent, 75);
  assert.equal(mediaSaved.content.editor.content[0].attrs.alt, '保留的图片说明');
  const mediaOld = await call('GET', '/api/v1/documents/' + mediaEdit.id + '/versions/1', undefined, token);
  assert.equal(mediaOld.content.editor.content[0].attrs.assetId, image.id);
  checks.push(
    'built CLI media prepare uses real asset metadata and preserves display attributes and immutable history',
  );
  await startCli(['auth', 'logout']).finished;
  const afterCliLogout = await call('GET', '/api/v1/auth/devices?pageSize=100', undefined, token);
  assert.ok(afterCliLogout.items.find(item => item.clientName === '真实产物CLI')?.revokedAt);
  checks.push(
    'built CLI authorizes through real UI and reads native content, creates capture, downloads private bytes',
  );

  await page.goto(origin + '/settings');
  await page
    .getByRole('navigation', { name: '设置分类', exact: true })
    .getByRole('button', { name: '数据管理', exact: true })
    .click();
  const beforeImport = await call('GET', '/api/v1/documents', undefined, token);
  await page.getByRole('button', { name: '导入…', exact: true }).click();
  const importer = page.getByRole('dialog', { name: '导入 Markdown 与 HTML', exact: true });
  await importer.locator('input[type=file]').setInputFiles([
    {
      name: 'real.md',
      mimeType: 'text/markdown',
      buffer: Buffer.from('# 真正导入的Markdown\n\n- [x] 原生任务\n\n**完整粗体**'),
    },
    {
      name: 'real.html',
      mimeType: 'text/html',
      buffer: Buffer.from(
        '<!doctype html><title>真正导入的HTML</title><h1>保留原始HTML</h1><script>window.insideOnly=true</script>',
      ),
    },
  ]);
  await importer.getByRole('button', { name: '预览导入', exact: true }).click();
  await expect(importer.getByRole('button', { name: '确认导入', exact: true })).toBeEnabled();
  assert.equal(
    (await call('GET', '/api/v1/documents', undefined, token)).length,
    beforeImport.length,
    'Import preview must not create pages',
  );
  await importer.getByRole('button', { name: '确认导入', exact: true }).click();
  await expect(importer).not.toBeVisible();
  const afterImport = await call('GET', '/api/v1/documents', undefined, token);
  assert.equal(afterImport.length, beforeImport.length + 2);
  checks.push('existing import dialog previews without writes then atomically imports Markdown and HTML');

  const htmlDocument = afterImport.find(item => item.title === '真正导入的HTML');
  assert.ok(htmlDocument);
  await page.goto(origin + '/documents/' + htmlDocument.id);
  const htmlHost = page.locator('iframe[title="真正导入的HTML"]');
  await expect(htmlHost).toHaveAttribute('sandbox', 'allow-scripts');
  const htmlContent = page.frameLocator('iframe[title="真正导入的HTML"]').frameLocator('iframe');
  await expect(htmlContent.getByRole('heading', { name: '保留原始HTML', exact: true })).toBeVisible();
  assert.equal(await page.evaluate(() => window.insideOnly), undefined);
  checks.push('imported original HTML loads through private bytes inside isolated nested preview frames');
  await page.goto(origin + '/settings');
  await page
    .getByRole('navigation', { name: '设置分类', exact: true })
    .getByRole('button', { name: '数据管理', exact: true })
    .click();

  await page.getByRole('button', { name: '导出…', exact: true }).click();
  const exporter = page.getByRole('dialog', { name: '导出 Markdown 与附件', exact: true });
  await exporter.getByRole('checkbox', { name: '真实写作验收', exact: true }).check();
  const downloading = page.waitForEvent('download');
  await exporter.getByRole('button', { name: '下载 ZIP', exact: true }).click();
  const download = await downloading;
  assert.equal(await download.failure(), null);
  const archive = await readFile(await download.path());
  assert.equal(archive.subarray(0, 2).toString(), 'PK');
  assert.ok(archive.includes(Buffer.from('manifest.json')), 'Native archive must include a lossless manifest');
  checks.push('existing export dialog downloads a real ZIP with native manifest and private attachment');

  const { runKnowledgeAcceptance } = await import('./knowledge-acceptance.mjs');
  await runKnowledgeAcceptance({ page, context, call, token, origin, documentId, documentUrl, checks });
  // Concrete-node semantics must survive the real editor and public reader too.
  const semanticEditor = {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { blockId: 'semantic-heading' }, content: [{ type: 'text', text: '默认标题语义' }] },
      {
        type: 'table',
        attrs: { blockId: 'semantic-table' },
        content: [
          {
            type: 'tableRow',
            attrs: { blockId: 'semantic-first' },
            content: [
              {
                type: 'tableCell',
                attrs: { blockId: 'semantic-cell', colspan: 2, rowspan: 2 },
                content: [
                  {
                    type: 'paragraph',
                    attrs: { blockId: 'semantic-paragraph' },
                    content: [{ type: 'text', text: '完整合并格' }],
                  },
                ],
              },
            ],
          },
          { type: 'tableRow', attrs: { blockId: 'semantic-covered' } },
        ],
      },
    ],
  };
  const semanticDocument = await call(
    'POST',
    '/api/v1/documents',
    { title: '节点对象边界验收', content: { schemaVersion: 4, editor: semanticEditor } },
    token,
    201,
  );
  assert.deepEqual(
    (await call('GET', '/api/v1/documents/' + semanticDocument.id, undefined, token)).content.editor,
    semanticEditor,
  );
  await page.goto(origin + '/documents/' + semanticDocument.id);
  await expect(page.getByRole('heading', { name: '默认标题语义', level: 1, exact: true })).toBeVisible();
  const mergedCell = page.getByRole('cell', { name: '完整合并格', exact: true });
  await expect(mergedCell).toHaveAttribute('rowspan', '2');
  await expect(mergedCell).toHaveAttribute('colspan', '2');
  await expect(page.getByRole('table').first().locator('tr')).toHaveCount(2);
  const semanticPost = await call(
    'POST',
    '/api/v1/publishing/posts/drafts',
    {
      sourceDocumentId: semanticDocument.id,
      baseRevision: 0,
      metadata: {
        title: '节点语义发布',
        slug: 'node-objects',
        summary: '具体节点语义',
        tags: [],
        pinned: false,
        coverAssetId: null,
        downloadAssetIds: [],
      },
    },
    token,
  );
  const semanticPreview = await call(
    'POST',
    '/api/v1/publishing/previews',
    { postId: semanticPost.id, baseRevision: semanticPost.revision, sourceRevision: semanticDocument.revision },
    token,
  );
  await call(
    'POST',
    '/api/v1/publishing/publications',
    { previewId: semanticPreview.preview.id, operationId: randomUUID() },
    token,
  );
  assert.equal((await fetch(origin + `/blog/${siteKey}`)).status, 200);
  const semanticReader = await context.newPage();
  await semanticReader.goto(origin + `/blog/${siteKey}/node-objects`);
  await expect(semanticReader.getByRole('heading', { name: '默认标题语义', level: 1, exact: true })).toBeVisible();
  await expect(semanticReader.getByRole('cell', { name: '完整合并格', exact: true })).toHaveAttribute('rowspan', '2');
  await semanticReader.close();
  checks.push(
    'typed heading defaults and fully merged table rows survive real workspace rendering and frozen public reader',
  );

  const { runExtensionAcceptance } = await import('./extension-acceptance.mjs');
  await runExtensionAcceptance({
    page,
    call,
    token,
    origin,
    backend,
    publicPostUrl: origin + `/blog/${siteKey}/real-article`,
    reportDirectory: dirname(process.env.DONTS_TEST_REPORT),
    checks,
  });

  assert.deepEqual(failedBusiness, [], 'Business requests must not fail with server errors');
  assert.ok(
    ![...requests].some(request => /\/workspaces(?:\/|$)|\/auth\/refresh(?:\/|$)/.test(request)),
    'Legacy workspace/refresh endpoints must not be requested',
  );
  await writeFile(
    process.env.DONTS_TEST_REPORT,
    JSON.stringify({ passed: true, checks, requests: [...requests].sort(), directUploadRequests }, null, 2),
    { mode: 0o600, flag: 'wx' },
  );
  console.log(`Passed ${checks.length} real Java/client acceptance groups.`);
} catch (error) {
  await captureScreen('failure-app').catch(() => {});
  await writeFile(
    process.env.DONTS_TEST_REPORT,
    JSON.stringify(
      {
        passed: false,
        checks,
        requests: [...requests].sort(),
        directUploadRequests,
        error: error instanceof Error ? error.message : 'Acceptance failed',
      },
      null,
      2,
    ),
    { mode: 0o600, flag: 'wx' },
  );
  throw error;
} finally {
  for (const child of cliProcesses) child.kill('SIGTERM');
  if (cliDirectory) await rm(cliDirectory, { recursive: true, force: true });
  await context.close();
  await browser.close();
}
