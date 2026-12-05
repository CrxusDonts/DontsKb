import { expect, test } from '@playwright/test';
import { deferred } from '../support/deferred';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires the isolated Vite fixture.');
test.use({ trace: 'off', screenshot: 'off', video: 'off' });

test('cold import dialog can be dismissed before its module arrives', async ({ page }) => {
  const moduleGate = deferred<void>();
  await page.route('**/src/features/imports/import-dialog.tsx*', async route => {
    await moduleGate.promise;
    await route.continue();
  });
  try {
    await page.goto('/tests/e2e/fixtures/page-creation.html?home');
    const trigger = page.getByRole('button', { name: '导入 Markdown' });
    await trigger.click();
    const pending = page.getByRole('dialog', { name: '正在打开导入窗口' });
    await expect(pending).toBeVisible({ timeout: 3000 });
    await page.keyboard.press('Escape');
    await expect(pending).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await trigger.click();
    await expect(pending).toBeVisible();
    moduleGate.resolve();
    const dialog = page.getByRole('dialog', { name: '导入 Markdown 与 HTML' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: '选择文件', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
  } finally {
    moduleGate.resolve();
  }
});

test('a cold tool bridge shows the tool loading surface', async ({ page }) => {
  const bridge = deferred<void>();
  await page.route('**/src/features/tool-plugin/tool-bridge.tsx*', async route => {
    await bridge.promise;
    await route.continue();
  });
  try {
    await page.goto('/tool', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('status', { name: '正在载入扩展工具…' })).toBeVisible({ timeout: 2500 });
  } finally {
    bridge.resolve();
  }
});

for (const width of [1280, 390]) {
  test(`capture selection identifies the pending card and ignores late replies at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 860 });
    await page.addInitScript(() => {
      const origin = location.origin;
      localStorage.setItem(
        'dontskb:backend:session:v1:' + encodeURIComponent(origin),
        JSON.stringify({
          protocol: 'opaque-bearer-v1',
          origin,
          sessionId: 'fixture',
          token: 'fixture-only',
          expiresAt: '2099-01-01T00:00:00Z',
          user: { id: 'fixture', username: 'fixture' },
        }),
      );
    });
    const cards = ['第一张收藏', '第二张收藏'].map((title, i) => ({
      id: 'card-' + i,
      title,
      displayTitle: title,
      rawText: title,
      kind: 'note',
      revision: 1,
      assets: [],
      tags: [],
      entryCount: 0,
      latestEntry: null,
      pinned: false,
      archived: false,
      trashedAt: null,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    }));
    const first = deferred<void>();
    const second = deferred<void>();
    const saveTitle = deferred<void>();
    const filteredList = deferred<void>();
    await page.route('**/api/v1/**', async route => {
      const path = new URL(route.request().url()).pathname;
      let data: unknown = [];
      if (path.endsWith('/auth/me')) data = { id: 'fixture', username: 'fixture' };
      if (path.endsWith('/settings/preferences'))
        data = { theme: 'light', documentFont: 'sans', documentWidth: 'standard' };
      if (path.endsWith('/captures')) {
        const q = new URL(route.request().url()).searchParams.get('q');
        if (q) await filteredList.promise;
        data = { items: q ? cards.filter(item => item.title.includes(q)) : cards, nextCursor: null };
      }
      if (path.endsWith('/captures/tags')) data = { items: [] };
      if (path.endsWith('/captures/stats')) data = { total: 2, pinned: 0, archived: 0, trashed: 0 };
      const card = cards.find(item => path.endsWith('/captures/' + item.id));
      if (card) {
        await (card === cards[0] ? first : second).promise;
        data = { ...card, rawText: card.title + '的正文', entries: [] };
        if (route.request().method() === 'PATCH') {
          await saveTitle.promise;
          data = { ...card, ...route.request().postDataJSON(), revision: 2, entries: [] };
        }
      }
      await route.fulfill({ json: { code: 'success', desc: '成功', data } });
    });
    try {
      await page.goto('/captures');
      await page.getByRole('button', { name: '打开收集：第一张收藏' }).click();
      const pane = width < 1024 ? page.getByRole('dialog') : page.locator('[data-capture-split-pane]');
      await expect(pane.getByRole('status')).toContainText('第一张收藏', { timeout: 2500 });
      await pane.getByRole('button', { name: '下一张卡片 (J)' }).click();
      await expect(pane.getByRole('status')).toContainText('第二张收藏');
      first.resolve();
      await expect(pane.getByRole('textbox', { name: '卡片标题' })).toHaveCount(0);
      second.resolve();
      const title = pane.getByRole('textbox', { name: '卡片标题' });
      await expect(title).toHaveValue('第二张收藏');
      // Return to an already loaded card while its background read is still pending.
      await pane.getByRole('button', { name: '上一张卡片 (K)' }).click();
      await expect(title).toHaveValue('第一张收藏');
      const refresh = deferred<void>();
      await page.route('**/api/v1/captures/card-1', async route => {
        await refresh.promise;
        await route.fallback();
      });
      try {
        const frames = await pane.getByRole('button', { name: '下一张卡片 (J)' }).evaluate(async trigger => {
          (trigger as HTMLElement).click();
          const values: number[] = [];
          const start = performance.now();
          do {
            await new Promise(requestAnimationFrame);
            const destination = document.querySelector('[data-capture-reader]');
            const title = destination?.querySelector<HTMLInputElement>('[aria-label="卡片标题"]');
            if (destination && title?.value === '第二张收藏')
              values.push(Number(getComputedStyle(destination).opacity));
          } while (performance.now() - start < 450);
          return values;
        });
        expect(frames.some(value => value > 0 && value < 1)).toBe(true);
        await expect(title).toBeEditable();
      } finally {
        refresh.resolve();
      }
      await title.fill('修改后的标题');
      await pane.getByRole('button', { name: '上一张卡片 (K)' }).click();
      await expect(pane.getByRole('status', { name: '标题保存状态' })).toContainText('保存中');
      await pane.getByRole('button', { name: /^关闭/ }).first().click();
      if (width < 1024) {
        await pane.evaluate(el => {
          el.addEventListener('animationstart', () => {
            if (el.getAttribute('data-state') === 'closed') {
              document.documentElement.dataset.readerExit = JSON.stringify({
                inert: (el as HTMLElement).inert,
                title: el.querySelector<HTMLInputElement>('[aria-label="卡片标题"]')?.value,
              });
            }
          });
        });
      }
      saveTitle.resolve();
      await expect(pane).toHaveCount(0);
      if (width < 1024) {
        await expect(page.locator('html')).toHaveAttribute(
          'data-reader-exit',
          JSON.stringify({ inert: true, title: '修改后的标题' }),
        );
        await expect(page.locator('[data-slot="dialog-content"]')).toHaveCount(0);
      }

      const filteredRequest = page.waitForRequest(
        req =>
          new URL(req.url()).pathname.endsWith('/captures') && new URL(req.url()).searchParams.get('q') === '第二张',
      );
      await page.getByRole('textbox', { name: '搜索收藏' }).fill('第二张');
      const loading = page.getByRole('status', { name: '正在加载收集内容' });
      await expect(loading).toBeAttached();
      await filteredRequest;
      await expect(loading).toBeAttached();
      await expect(loading.locator('..')).toHaveAttribute('aria-busy', 'true');
      await expect(page.locator('.kb-skeleton')).toHaveCount(0);
      await expect(page.getByRole('button', { name: '打开收集：第一张收藏' })).toBeVisible();
      await expect(page.getByRole('button', { name: '打开收集：修改后的标题' })).toBeVisible();
      filteredList.resolve();
      await expect(loading).toHaveCount(0);
      await expect(page.getByRole('button', { name: '打开收集：第二张收藏' })).toBeVisible();
      await expect(page.getByRole('button', { name: '打开收集：第一张收藏' })).toHaveCount(0);
    } finally {
      first.resolve();
      second.resolve();
      saveTitle.resolve();
      filteredList.resolve();
    }
  });
}
