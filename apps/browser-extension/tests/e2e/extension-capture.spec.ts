import { mkdtemp } from 'node:fs/promises';
import { createServer, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { type BrowserContext, chromium, expect, type Page, test, type Worker } from '@playwright/test';
import type { CaptureJob } from '../../src/capture-queue';

let context: BrowserContext, worker: Worker, popup: Page, origin: string, pageOrigin: string, extensionId: string;
const captures: Record<string, unknown>[] = [];
const paths: string[] = [];
let revoked = false,
  failing = false,
  delay = 0,
  approved = false;
test.describe.configure({ mode: 'serial' });
const json = (res: ServerResponse, data: unknown, status = 200) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(
    JSON.stringify(
      status >= 400
        ? { code: (data as { code: string }).code, desc: '请求未完成', data: null }
        : { code: 'success', desc: '成功', data },
    ),
  );
};
const accessToken = crypto.randomUUID(),
  refreshToken = crypto.randomUUID();
const server = createServer(async (req, res) => {
  const path = new URL(req.url!, 'http://localhost').pathname;
  paths.push(path);
  if (path === '/api/v1/auth/device/authorize')
    return json(res, {
      deviceCode: 'd'.repeat(43),
      userCode: 'ABCD-2345',
      verificationUri: `${origin}/authorize-device`,
      verificationUriComplete: `${origin}/authorize-device?user_code=ABCD-2345`,
      expiresIn: 600 as const,
      interval: 5 as const,
    });
  if (path === '/api/v1/auth/device/token' && !approved) return json(res, { code: 'authorization_pending' }, 428);
  if (path === '/approve') {
    approved = true;
    res.end('已确认授权');
    return;
  }
  if (path === '/authorize-device') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end('<form action="/approve"><button>Approve device</button></form>');
    return;
  }
  if (path === '/api/v1/auth/device/token')
    return json(res, {
      tokenType: 'Bearer',
      token: accessToken,
      user: { id: 'test-user', username: 'alice' },
      expiresAt: '2099-01-01T00:00:00Z',
    });
  if (path === '/api/v1/auth/me') return json(res, { id: 'test-user', username: 'test-workspace' });
  if (path === '/api/v1/auth/refresh' || (path === '/api/v1/captures' && revoked))
    return json(res, { code: 'SESSION_REVOKED', status: 401, title: 'Revoked' }, 401);
  if (path === '/api/v1/captures') {
    let body = '';
    for await (const part of req) body += part;
    captures.push(JSON.parse(body));
    if (failing) {
      req.socket.destroy();
      return;
    }
    if (delay) await new Promise(r => setTimeout(r, delay));
    const input = JSON.parse(body);
    return json(
      res,
      {
        id: input.clientOperationId,
        revision: 1,
        capture: {
          id: input.clientOperationId,
          kind: input.rawText ? 'quote' : 'link',
          rawText: input.rawText ?? '',
          sourceUrl: input.sourceUrl ?? null,
          sourceHostname: input.sourceUrl ? new URL(input.sourceUrl).hostname : null,
          title: input.title ?? null,
          displayTitle: input.title ?? input.clientSnapshot?.title ?? '链接',
          pinned: false,
          archived: false,
          revision: 1,
          assets: [],
          tags: (input.tags ?? []).map((name: string) => ({ name, origin: 'user' })),
          snapshot: input.sourceUrl
            ? {
                status:
                  input.clientSnapshot?.readableMarkdown && !input.clientSnapshot?.coverImageUrl ? 'ready' : 'pending',
                origin: 'extension',
                title: input.clientSnapshot?.title ?? null,
                description: input.clientSnapshot?.description ?? null,
                siteName: input.clientSnapshot?.siteName ?? null,
                author: input.clientSnapshot?.author ?? null,
                coverAssetId: null,
                coverWidth: null,
                coverHeight: null,
                readableMarkdown: input.clientSnapshot?.readableMarkdown ?? null,
                hasReadableContent: Boolean(input.clientSnapshot?.readableMarkdown),
                errorCode: null,
                fetchedAt: null,
              }
            : null,
          enrichment: {
            status: 'pending',
            summary: null,
            imageCaption: null,
            modelName: null,
            errorCode: null,
            enrichedAt: null,
          },
          entryCount: input.entry ? 1 : 0,
          entries: input.entry
            ? [
                {
                  id: crypto.randomUUID(),
                  body: input.entry,
                  createdAt: '2026-11-21T00:00:00Z',
                  updatedAt: '2026-11-21T00:00:00Z',
                },
              ]
            : [],
          trashedAt: null,
          createdAt: '2026-11-21T00:00:00Z',
          updatedAt: '2026-11-21T00:00:00Z',
        },
      },
      201,
    );
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(
    path === '/plain'
      ? '<title>没有元数据</title><p>简单网页</p>'
      : '<title>普通文章</title><meta name="description" content="文章简介"><meta property="og:site_name" content="测试站点"><meta name="author" content="测试作者"><meta property="og:image" content="https://cdn.example.com/cover.png"><article><h1>普通文章</h1><p id="quote">值得留下的关键摘录</p></article><input value="private-form"><script>localStorage.setItem("private","page-secret")</script>',
  );
});
async function message<T = unknown>(type: string, extra: Record<string, unknown> = {}): Promise<T> {
  if (['CAPTURE_CURRENT_PAGE', 'RETRY_JOB'].includes(type) && !extra.expected) {
    const status = await message<{ server: string; identity: { id: string; username: string } }>('GET_STATUS');
    extra = { ...extra, expected: { server: status.server, identity: status.identity } };
  }
  return popup.evaluate(
    async value => {
      const reply = await chrome.runtime.sendMessage(value);
      if (!reply.ok) throw new Error(reply.errorCode);
      return reply.data;
    },
    { type, ...extra },
  );
}
async function openFor(article: Page) {
  await article.bringToFront();
  const pending = context.waitForEvent('page');
  // The exact production popup document can also run as an extension tab. Keep
  // the article active while it initializes so its real DOM is the capture target.
  await worker.evaluate(() =>
    chrome.tabs.create({ url: chrome.runtime.getURL('src/popup/index.html'), active: false }),
  );
  popup = await pending;
  await popup.waitForLoadState();
  await popup.setViewportSize({ width: 380, height: 600 });
  return popup;
}
test.beforeAll(async () => {
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('fixture unavailable');
  origin = `http://127.0.0.1:${address.port}`;
  pageOrigin = origin;
  const extension = resolve('dist');
  context = await chromium.launchPersistentContext(await mkdtemp(join(tmpdir(), 'dontskb-extension-e2e-')), {
    channel: 'chromium',
    headless: true,
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  extensionId = new URL(worker.url()).hostname;
  popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/src/popup/index.html`);
});
test.afterAll(async () => {
  await context?.close();
  server.closeAllConnections();
  await new Promise<void>(done => server.close(() => done()));
});
test('real MV3 permission, device auth and current-page capture', async () => {
  const settings = await context.newPage();
  await settings.goto('chrome://extensions');
  await settings.evaluate(
    async ({ id, host }) => {
      await (
        chrome as unknown as { developerPrivate: { addHostPermission(id: string, host: string): Promise<void> } }
      ).developerPrivate.addHostPermission(id, host);
    },
    { id: extensionId, host: `${origin}/*` },
  );
  await settings.evaluate(
    async ({ id, host }) => {
      await (
        chrome as unknown as { developerPrivate: { addHostPermission(id: string, host: string): Promise<void> } }
      ).developerPrivate.addHostPermission(id, host);
    },
    { id: extensionId, host: `${pageOrigin}/*` },
  );
  await settings.close();
  await popup.getByLabel('你的 DontsApp 服务器').fill(origin);
  await popup.getByRole('button', { name: '连接收集箱' }).click();
  await expect(popup.getByText('请在打开的页面确认授权。确认码', { exact: false })).toBeVisible({ timeout: 10000 });
  let approval: Page | undefined;
  await expect
    .poll(() => {
      approval = context.pages().find(page => page.url().includes('/authorize-device'));
      return Boolean(approval);
    })
    .toBe(true);
  if (!approval) throw new Error('approval page missing');
  await approval.getByRole('button', { name: 'Approve device' }).click();
  await expect
    .poll(
      async () => {
        const status = await message<{ state: string }>('GET_STATUS');
        if (status.state === 'active') return 'active';
        const diagnostic = await worker.evaluate(async () => {
          const a = (await chrome.storage.local.get('dontskb.java.v1.auth'))['dontskb.java.v1.auth'] as {
            login?: { nextPollAt: number };
            errorCode: string;
          };
          return { now: Date.now(), next: a.login?.nextPollAt, error: a.errorCode };
        });
        return JSON.stringify({ state: status.state, diagnostic, paths });
      },
      { timeout: 40000 },
    )
    .toBe('active');
  await popup.close();
  const article = await context.newPage();
  await article.goto(`${pageOrigin}/article`);
  await openFor(article);
  await expect(popup.getByRole('heading', { name: '普通文章', exact: true })).toBeVisible();
  await expect(popup.getByText('已提取网页正文快照')).toBeVisible();
  await popup.getByLabel('追记（可选）').fill('稍后阅读');
  await popup.getByLabel('标签（可选）').fill('阅读, 精选');
  await popup.getByRole('button', { name: '收藏', exact: true }).click();
  await expect(popup.getByRole('button', { name: '打开卡片', exact: true })).toBeVisible();
  expect(captures[0]).toMatchObject({
    rawText: '',
    sourceUrl: `${pageOrigin}/article`,
    entry: '稍后阅读',
    tags: ['阅读', '精选'],
    clientSnapshot: {
      title: '普通文章',
      description: '文章简介',
      siteName: '测试站点',
      author: '测试作者',
      coverImageUrl: 'https://cdn.example.com/cover.png',
      readableMarkdown: '# 普通文章\n\n值得留下的关键摘录',
    },
  });
  expect(captures[0]).not.toHaveProperty('source');
  expect(captures[0]).not.toHaveProperty('note');
  expect(captures[0]).not.toHaveProperty('userTitle');
});
test('no metadata fallback, keyboard order, light/dark and reduced-motion layout', async () => {
  await popup.close();
  const article = await context.newPage();
  await article.goto(`${pageOrigin}/plain`);
  await openFor(article);
  await expect(popup.getByText('没有元数据', { exact: true })).toBeVisible();
  const entry = popup.getByLabel('追记（可选）');
  await expect(entry).toBeFocused();
  await popup.keyboard.press('Tab');
  await expect(popup.getByLabel('标签（可选）')).toBeFocused();
  await popup.keyboard.press('Tab');
  await expect(popup.getByRole('button', { name: '收藏', exact: true })).toBeFocused();
  const button = popup.getByRole('button', { name: '收藏', exact: true });
  const before = await button.boundingBox();
  expect(before!.height).toBeGreaterThanOrEqual(44);
  expect(await entry.evaluate(el => getComputedStyle(el).fontSize)).toBe('16px');
  const tokenColor = (token: string) =>
    popup.evaluate(token => {
      const probe = document.createElement('span');
      probe.style.color = `var(--kb-${token})`;
      document.body.append(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    }, token);
  const connection = popup.getByRole('button', { name: '连接设置' });
  await connection.click();
  const body = popup.locator('[data-slot="disclosure-body"]');
  await expect(body).toHaveAttribute('data-state', 'open');
  await expect(body.getByRole('button', { name: '退出连接' })).toBeVisible();
  await connection.click();
  await expect(body).toBeHidden();
  await expect(popup.locator('main')).toHaveCSS('background-color', await tokenColor('canvas'));
  await expect(button).toHaveCSS('background-color', await tokenColor('glow'));
  await popup.screenshot({
    path: resolve('test-results/redesign/extension-380-light.png'),
    animations: 'disabled',
  });
  await popup.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await expect(popup.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(popup.locator('main')).toHaveCSS('background-color', await tokenColor('canvas'));
  await expect(popup.getByRole('heading', { name: 'DontsApp', exact: true })).toHaveCSS(
    'color',
    await tokenColor('fg'),
  );
  await expect(popup.getByRole('heading', { name: '没有元数据', exact: true }).locator('..')).toHaveCSS(
    'background-color',
    await tokenColor('glass'),
  );
  await expect(button).toHaveCSS('background-color', await tokenColor('glow'));
  expect(await button.evaluate(el => parseFloat(getComputedStyle(el).transitionDuration))).toBeLessThanOrEqual(0.00001);
  await popup.screenshot({
    path: resolve('test-results/redesign/extension-380-dark.png'),
    animations: 'disabled',
  });
  await button.click();
  await expect(popup.getByRole('button', { name: '已收藏', exact: true })).toBeVisible();
  const after = await popup.getByRole('button', { name: '已收藏', exact: true }).boundingBox();
  expect(after!.width).toBe(before!.width);
  expect(after!.height).toBe(before!.height);
  const own = captures.find(item => item.sourceUrl === `${pageOrigin}/plain`)!;
  expect((own.clientSnapshot as { title: string }).title).toBe('没有元数据');
  expect(own).not.toHaveProperty('browserPreview');
  expect(own).not.toHaveProperty('source');
});
test('network uncertainty survives popup closure and explicit retry preserves exact request', async () => {
  await popup.close();
  failing = true;
  const article = await context.newPage();
  await article.goto(`${pageOrigin}/offline`);
  await openFor(article);
  await popup.getByRole('button', { name: '收藏', exact: true }).click();
  await expect
    .poll(async () => (await message<{ state: string }[]>('LIST_JOBS'))[0]?.state, { timeout: 20000 })
    .toBe('unknown');
  const [saved] = await message<{ id: string; input: Record<string, unknown> }[]>('LIST_JOBS');
  const initial = JSON.stringify(saved!.input);
  await popup.close();
  failing = false;
  await openFor(article);
  const row = popup.getByRole('region', { name: '最近收集' }).locator('li').filter({ hasText: '结果待确认' });
  await row.getByRole('button', { name: '重试', exact: true }).click();
  await expect
    .poll(async () => (await message<{ state: string }>('GET_JOB', { id: saved!.id })).state)
    .toBe('succeeded');
  const sent = captures.filter(item => item.clientOperationId === saved!.input.clientOperationId);
  expect(sent.length).toBeGreaterThanOrEqual(2);
  expect(sent.every(item => JSON.stringify(item) === initial)).toBe(true);
});
test('background completes delayed save after popup closes and retains receipt', async () => {
  await popup.close();
  delay = 2000;
  const article = await context.newPage();
  await article.goto(`${pageOrigin}/delayed`);
  await openFor(article);
  await popup.getByRole('button', { name: '收藏', exact: true }).click();
  await expect.poll(async () => (await message<{ state: string }[]>('LIST_JOBS'))[0]?.state).toBe('sending');
  await popup.close();
  await expect
    .poll(() =>
      worker.evaluate(async () => {
        const q = (await chrome.storage.local.get('dontskb.java.v1.captureQueue'))['dontskb.java.v1.captureQueue'] as {
          jobs: CaptureJob[];
        };
        return q.jobs.at(-1)!.state;
      }),
    )
    .toBe('succeeded');
  delay = 0;
  await openFor(article);
  await expect(
    popup.getByRole('region', { name: '最近收集' }).locator('li').first().getByRole('button', { name: '打开卡片' }),
  ).toBeVisible();
});
test('real selected DOM text goes through trusted popup transport, queue and badge', async () => {
  await popup.close();
  const article = await context.newPage();
  await article.goto(`${pageOrigin}/selection`);
  await article.locator('#quote').evaluate(el => {
    const r = document.createRange();
    r.selectNodeContents(el);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(r);
  });
  const selected = await article.evaluate(() => getSelection()!.toString());
  // The menu listener/handler is covered in unit tests. This real-browser path
  // carries an actual DOM selection through the same public input and queue.
  await openFor(article);
  await message('CAPTURE_CURRENT_PAGE', {
    input: {
      clientOperationId: crypto.randomUUID(),
      rawText: selected,
      sourceUrl: article.url(),
      clientSnapshot: { title: await article.title() },
    },
  });
  await expect
    .poll(() =>
      worker.evaluate(
        async () =>
          (
            (await chrome.storage.local.get('dontskb.java.v1.captureQueue'))['dontskb.java.v1.captureQueue'] as {
              jobs: CaptureJob[];
            }
          ).jobs.at(-1)!.state,
      ),
    )
    .toBe('succeeded');
  expect(captures.at(-1)).toMatchObject({ rawText: selected, sourceUrl: article.url() });
  expect(await worker.evaluate(() => chrome.action.getBadgeText({}))).toBe('✓');
});
test('old popup binding is rejected after a background account switch without creating a job', async () => {
  const old = await message<{ server: string; identity: { id: string; username: string } }>('GET_STATUS');
  const expected = { server: old.server, identity: old.identity };
  const before = await worker.evaluate(
    async () =>
      (
        (await chrome.storage.local.get('dontskb.java.v1.captureQueue'))['dontskb.java.v1.captureQueue'] as {
          jobs: CaptureJob[];
        }
      ).jobs.length,
  );
  await worker.evaluate(async () => {
    const session = (await chrome.storage.local.get('dontskb.java.v1.session'))['dontskb.java.v1.session'] as Record<
      string,
      unknown
    >;
    await chrome.storage.local.set({
      'dontskb.java.v1.session': { ...session, user: { id: 'other-user', username: 'other-account' } },
    });
  });
  try {
    await expect(
      message('CAPTURE_CURRENT_PAGE', {
        expected,
        input: {
          clientOperationId: crypto.randomUUID(),
          rawText: 'private frozen content',
          sourceUrl: `${pageOrigin}/stale`,
        },
      }),
    ).rejects.toThrow('CAPTURE_BINDING_MISMATCH');
    expect(
      await worker.evaluate(
        async () =>
          (
            (await chrome.storage.local.get('dontskb.java.v1.captureQueue'))['dontskb.java.v1.captureQueue'] as {
              jobs: CaptureJob[];
            }
          ).jobs.length,
      ),
    ).toBe(before);
  } finally {
    await worker.evaluate(async identity => {
      const session = (await chrome.storage.local.get('dontskb.java.v1.session'))['dontskb.java.v1.session'] as Record<
        string,
        unknown
      >;
      await chrome.storage.local.set({ 'dontskb.java.v1.session': { ...session, user: identity } });
    }, old.identity);
  }
});
test('revoking host access shows permission recovery and leaves session and original queue intact', async () => {
  const before = await message<{ id: string }[]>('LIST_JOBS');
  await worker.evaluate(async origin => {
    await chrome.permissions.remove({ origins: [`${origin}/*`] });
  }, origin);
  await expect(popup.getByRole('button', { name: '重新允许访问' })).toBeVisible();
  expect((await message<{ state: string }>('GET_STATUS')).state).toBe('permission_missing');
  // Native permission sheet is not automatable headlessly. Restore its precise
  // grant through Chrome's own extension settings; no wildcard site grant.
  const settings = await context.newPage();
  await settings.goto('chrome://extensions');
  await settings.evaluate(
    async ({ id, host }) => {
      await (
        chrome as unknown as { developerPrivate: { addHostPermission(id: string, host: string): Promise<void> } }
      ).developerPrivate.addHostPermission(id, host);
    },
    { id: extensionId, host: `${origin}/*` },
  );
  await settings.close();
  if (popup.isClosed()) {
    const article = context.pages().find(page => page.url().includes('/selection'))!;
    await openFor(article);
  }
  await popup.getByRole('button', { name: '重新允许访问' }).click();
  await expect.poll(async () => (await message<{ state: string }>('GET_STATUS')).state).toBe('active');
  expect((await message<{ id: string }[]>('LIST_JOBS')).map(job => job.id)).toEqual(before.map(job => job.id));
});
test('local/sync and webpage isolation hold, remote revocation preserves pending capture', async () => {
  const safe = await worker.evaluate(
    async ({ access, refresh }) => {
      const local = JSON.stringify(await chrome.storage.local.get(null));
      const sync = JSON.stringify(await chrome.storage.sync.get(null));
      const session = JSON.stringify(await chrome.storage.session.get(null));
      const permissions = await chrome.permissions.getAll();
      const manifest = chrome.runtime.getManifest();
      return {
        trustedOpaquePersisted: local.includes(access),
        noSyncCredential: !sync.includes(access) && !sync.includes(refresh),
        noLegacyRefresh: !local.includes(refresh) && !session.includes(refresh),
        noFullSiteGrant: !(permissions.origins ?? []).some(
          origin => origin === '<all_urls>' || origin.includes('://*'),
        ),
        noScripts: !manifest.content_scripts,
      };
    },
    { access: accessToken, refresh: refreshToken },
  );
  expect(Object.values(safe).every(Boolean)).toBe(true);
  const article = context.pages().find(page => page.url().includes('/selection'))!;
  expect(await article.evaluate(() => !('storage' in (window.chrome ?? {})))).toBe(true);
  expect(
    await worker.evaluate(async () => {
      const tab = (await chrome.tabs.query({ active: true, currentWindow: true }))[0]!;
      const result = await chrome.scripting.executeScript({
        target: { tabId: tab.id! },
        func: async () => {
          try {
            await chrome.storage.local.get(null);
            return false;
          } catch {
            return true;
          }
        },
      });
      return result[0]?.result;
    }),
  ).toBe(true);
  const reply = JSON.stringify(await message('GET_STATUS'));
  expect(reply.includes(accessToken) || reply.includes(refreshToken)).toBe(false);
  await popup.close();
  revoked = true;
  await article.goto(`${pageOrigin}/revoked`);
  await openFor(article);
  await popup.getByRole('button', { name: '收藏', exact: true }).click();
  await expect.poll(async () => (await message<{ state: string }>('GET_STATUS')).state).not.toBe('active');
  expect(
    await worker.evaluate(async () => {
      const job = (
        (await chrome.storage.local.get('dontskb.java.v1.captureQueue'))['dontskb.java.v1.captureQueue'] as {
          jobs: CaptureJob[];
        }
      ).jobs.at(-1)!;
      return job.input.sourceUrl?.endsWith('/revoked') && job.state === 'queued' && job.errorCode === 'LOGIN_REQUIRED';
    }),
  ).toBe(true);
});

test('Pure popup follows system theme and keeps scaled text inside its viewport', async () => {
  await popup.setViewportSize({ width: 380, height: 900 });
  await popup.emulateMedia({ colorScheme: 'dark' });
  await popup.goto(`chrome-extension://${extensionId}/src/popup/index.html`);
  await expect(popup.locator('html')).toHaveAttribute('data-theme', 'dark');
  await popup.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  expect(
    await popup.locator('h1').evaluate(node => parseFloat(getComputedStyle(node).fontSize)),
  ).toBeGreaterThanOrEqual(30);
  expect(await popup.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(380);
  await popup.screenshot({ path: resolve('test-results/redesign/extension-380-dark-200.png') });
  await popup.emulateMedia({ colorScheme: 'light' });
  await expect(popup.locator('html')).toHaveAttribute('data-theme', 'light');
});
