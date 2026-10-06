import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import { summary } from './public-fixture.mjs';

const result = index => ({
  ...summary,
  id: `77777777-7777-4777-8777-${String(index).padStart(12, '0')}`,
  slug: index === 1 ? 'rich-content' : `search-result-${index}`,
  title: `搜索结果 ${index}`,
  summary: `第 ${index} 篇文章的真实摘要。`,
  readingMinutes: 3,
});
const resultPage = (items, page = 1, total = items.length) => ({ items, page, total });
async function open(page) {
  const url = page.url();
  const trigger = page.getByRole('link', { name: '搜索文章', exact: true });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: '搜索文章', exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('寻找一段文字')).toBeFocused();
  assert.equal(page.url(), url, 'Header search preserves the reading URL');
  return dialog;
}
async function close(page, dialog) {
  await dialog.getByRole('button', { name: '关闭搜索', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole('link', { name: '搜索文章', exact: true })).toBeFocused();
  assert.notEqual(await page.evaluate(() => document.body.style.overflow), 'hidden');
}

export async function searchDialogAcceptance(browser, base, output, api) {
  // Exercise the real anonymous same-origin SSR bridge before controlling UI requests.
  const beforeEmpty = api.requests.length;
  const empty = await fetch(`${base}/search/results.json?q=%20%20&page=0`);
  assert.equal(empty.status, 200);
  assert.equal(empty.headers.get('cache-control'), 'no-store');
  assert.deepEqual((await empty.json()).items, []);
  assert.equal(api.requests.length, beforeEmpty, 'Blank searches never reach the API');
  const bridge = await fetch(`${base}/search/results.json?q=${encodeURIComponent('  中文 思考  ')}&page=1`);
  assert.equal(bridge.status, 200);
  assert.equal(bridge.headers.get('cache-control'), 'no-store');
  assert.equal((await bridge.json()).total, 2);
  assert.equal(api.requests.at(-1).q, '中文 思考');
  assert.equal(api.requests.at(-1).authorization, undefined);
  assert.equal(api.requests.at(-1).cookie, undefined);
  await fetch(`${base}/search/results.json?q=${'a'.repeat(120)}&page=-10`);
  assert.equal(api.requests.at(-1).q.length, 100);
  assert.equal(api.requests.at(-1).page, '1');
  await fetch(`${base}/search/results.json?q=中文&page=999999`);
  assert.ok(Number(api.requests.at(-1).page) <= 10_000, 'Public pagination has a finite upper bound');
  api.setMode('unavailable');
  try {
    const failed = await fetch(`${base}/search/results.json?q=中文`);
    assert.equal(failed.status, 503);
    assert.equal(failed.headers.get('cache-control'), 'no-store');
    assert.match(failed.headers.get('content-type'), /application\/json/);
    await failed.json();
  } finally {
    api.setMode('normal');
  }

  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const requests = [];
  let releaseOld;
  let releaseClose;
  let retries = 0;
  await context.route(`${base}/search/results.json?*`, async route => {
    const request = route.request();
    const url = new URL(request.url());
    const q = url.searchParams.get('q');
    const page = Number(url.searchParams.get('page') ?? 1);
    requests.push({ q, page, time: Date.now(), headers: request.headers() });
    if (q === '旧查询')
      await new Promise(resolve => {
        releaseOld = resolve;
      });
    if (q === '关闭中的查询')
      await new Promise(resolve => {
        releaseClose = resolve;
      });
    if (q === '失败重试' && retries++ === 0) {
      await route.fulfill({ status: 503, json: { error: 'fixture unavailable' } });
      return;
    }
    let items = q === '没有结果' ? [] : [result(1), result(2)];
    let total = items.length;
    if (q === '分页示例') {
      items = page === 1 ? Array.from({ length: 20 }, (_, index) => result(index + 1)) : [result(21)];
      total = 21;
    }
    if (q === '旧查询') {
      items = [{ ...result(3), title: '迟到的旧结果' }];
      total = 1;
    }
    if (q === '新查询') {
      items = [{ ...result(4), title: '最新查询结果' }];
      total = 1;
    }
    try {
      await route.fulfill({ json: resultPage(items, page, total) });
    } catch {
      // An aborted request may already be gone before its deliberately late fixture response.
    }
  });
  try {
    const page = await context.newPage();
    await page.goto(`${base}/blog/quiet-writing`);
    const originalUrl = page.url();
    let dialog = await open(page);
    const input = dialog.getByLabel('寻找一段文字');
    await expect(dialog.getByText(/输入.*搜索|输入.*文字|输入.*关键词/)).toBeVisible();
    assert.equal(requests.length, 0);
    await input.fill('  中文 思考  ');
    await page.waitForTimeout(100);
    assert.equal(requests.length, 0, 'Typing is debounced');
    await expect(dialog.getByText('找到 2 篇文章')).toBeVisible();
    assert.equal(requests.at(-1).q, '中文 思考');
    assert.equal(requests.at(-1).headers.authorization, undefined);
    await expect(dialog.getByText('第 1 篇文章的真实摘要。')).toBeVisible();
    await expect(dialog.getByText(/3\s*分钟/).first()).toBeVisible();
    await expect(dialog.getByText(/2026|Oct|10月/).first()).toBeVisible();
    const first = dialog.getByRole('link', { name: /搜索结果 1/ });
    const second = dialog.getByRole('link', { name: /搜索结果 2/ });
    await input.press('ArrowDown');
    await expect(first).toBeFocused();
    await first.press('ArrowUp');
    await expect(second).toBeFocused();
    await second.press('ArrowDown');
    await expect(first).toBeFocused();
    await input.focus();
    await page.keyboard.press('Shift+Tab');
    assert.ok(
      await dialog.evaluate(element => element.contains(document.activeElement)),
      'Tab remains in native modal',
    );
    await page.keyboard.press('Tab');
    assert.ok(await dialog.evaluate(element => element.contains(document.activeElement)));
    for (let step = 0; step < 6; step++) {
      await page.keyboard.press('Tab');
      const focused = await dialog.evaluate(element => ({
        inside: element.contains(document.activeElement),
        tag: document.activeElement?.tagName,
        className: document.activeElement?.className,
        documentFocused: document.hasFocus(),
      }));
      assert.ok(focused.inside, `Tab wraps within the modal at step ${step}: ${JSON.stringify(focused)}`);
    }
    await dialog.getByRole('button', { name: '关闭搜索', exact: true }).focus();
    await page.keyboard.press('Shift+Tab');
    await expect(second).toBeFocused();
    await input.focus();
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    await expect(page.getByRole('link', { name: '搜索文章', exact: true })).toBeFocused();
    assert.equal(page.url(), originalUrl);
    const countBeforeReopen = requests.length;
    await page.keyboard.press('Control+k');
    await expect(dialog).toBeVisible();
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('  中文 思考  ');
    await expect.poll(() => requests.length).toBeGreaterThan(countBeforeReopen);
    await close(page, dialog);
    await page.keyboard.press('Meta+k');
    await expect(dialog).toBeVisible();
    await input.fill('');
    await page.waitForTimeout(300);
    const compositionRequests = requests.length;
    await input.evaluate(element => {
      element.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
      element.value = '中文输入';
      element.dispatchEvent(new InputEvent('input', { bubbles: true, data: '中文输入', isComposing: true }));
    });
    await page.waitForTimeout(350);
    assert.equal(requests.length, compositionRequests, 'Composition updates do not issue requests');
    await input.evaluate(element =>
      element.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '中文输入' })),
    );
    await expect.poll(() => requests.at(-1)?.q).toBe('中文输入');

    await input.fill('旧查询');
    await expect.poll(() => Boolean(releaseOld)).toBe(true);
    await expect(dialog.getByRole('status').filter({ hasText: /搜索/ })).toBeVisible();
    await input.fill('新查询');
    await expect(dialog.getByRole('link', { name: /最新查询结果/ })).toBeVisible();
    releaseOld();
    await page.waitForTimeout(100);
    await expect(dialog.getByRole('link', { name: /迟到的旧结果/ })).toHaveCount(0);
    await input.fill('关闭中的查询');
    await expect.poll(() => Boolean(releaseClose)).toBe(true);
    await close(page, dialog);
    releaseClose();
    const beforeCloseReopen = requests.length;
    dialog = await open(page);
    await expect(input).toHaveValue('关闭中的查询');
    await expect.poll(() => requests.length).toBeGreaterThan(beforeCloseReopen);
    releaseClose();
    await expect(dialog.getByText('找到 2 篇文章')).toBeVisible();
    await input.fill('没有结果');
    await expect(dialog.getByText(/没有找到|未找到|没有匹配/)).toBeVisible();
    await input.fill('失败重试');
    await expect(dialog.getByRole('alert')).toBeVisible();
    await dialog.getByRole('button', { name: /重试/ }).click();
    await expect(dialog.getByText('找到 2 篇文章')).toBeVisible();
    await input.fill('分页示例');
    await expect(dialog.getByText('找到 21 篇文章')).toBeVisible();
    await expect(dialog.getByRole('link', { name: /搜索结果/ })).toHaveCount(20);
    await dialog.getByRole('button', { name: '加载更多', exact: true }).click();
    await expect(dialog.getByRole('link', { name: /搜索结果/ })).toHaveCount(21);
    assert.equal(requests.at(-1).page, 2);
    await expect(dialog.getByRole('button', { name: '加载更多', exact: true })).not.toBeVisible();
    await input.fill('中文 思考');
    await expect(dialog.getByText('找到 2 篇文章')).toBeVisible();
    await input.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(`${base}/blog/rich-content`);
    await expect(dialog).not.toBeVisible();

    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(base);
      dialog = await open(page);
      await dialog.getByLabel('寻找一段文字').fill('中文 思考');
      await expect(dialog.getByText('找到 2 篇文章')).toBeVisible();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      const box = await dialog.boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= width + 1 && box.y >= 0 && box.y + box.height <= 845);
      await dialog.evaluate(element =>
        Promise.all(element.getAnimations().map(animation => animation.finished.catch(() => undefined))),
      );
      await page.screenshot({ path: new URL(`search-dialog-${width}.png`, output).pathname });
      await close(page, dialog);
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    dialog = await open(page);
    const box = await dialog.boundingBox();
    assert.ok(box.x > 5, 'Desktop dialog leaves a reachable backdrop');
    await page.mouse.click(box.x / 2, box.y + 30);
    await expect(dialog).not.toBeVisible();
    await expect(page.getByRole('link', { name: '搜索文章', exact: true })).toBeFocused();
    console.log(
      'Search dialog browser acceptance passed: URL/focus, debounce, synthetic Chinese composition ordering, anonymous bridge, stale/closed requests, keyboard results, retry, pagination, mobile layout and backdrop.',
    );
  } finally {
    releaseOld?.();
    releaseClose?.();
    await context.close();
  }
  const reduced = await browser.newContext({ reducedMotion: 'reduce' });
  try {
    const page = await reduced.newPage();
    await page.goto(base);
    const dialog = await open(page);
    assert.ok(
      !(
        await dialog.evaluate(element =>
          element.getAnimations().map(animation => Number(animation.effect.getTiming().duration)),
        )
      ).some(duration => duration > 50),
    );
    await close(page, dialog);
    await page.goto(`${base}/preview`);
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('dialog', { name: '搜索文章', exact: true })).toHaveCount(0);
  } finally {
    await reduced.close();
  }
  const noJs = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 320, height: 844 } });
  try {
    const page = await noJs.newPage();
    await page.goto(base);
    await page.getByRole('link', { name: '搜索文章', exact: true }).click();
    await expect(page).toHaveURL(`${base}/search`);
    await page.locator('.search-form').getByLabel('寻找一段文字').fill('中文 思考');
    await page.getByRole('button', { name: '搜索 →', exact: true }).click();
    await expect(page).toHaveURL(/\/search\?q=/);
    await expect(page.getByText('找到 2 篇文章')).toBeVisible();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  } finally {
    await noJs.close();
  }
  console.log(
    'Search fallback and reduced-motion acceptance passed: no-JS form remains functional; reduced motion opens and closes accessibly.',
  );
}

export async function pagingFocusAcceptance(browser, base) {
  const context = await browser.newContext();
  let mode = 'success';
  let retryCount = 0;
  let release;
  await context.route(`${base}/search/results.json?*`, async route => {
    const page = Number(new URL(route.request().url()).searchParams.get('page'));
    if (page === 2 && mode === 'failed' && retryCount++ === 0) {
      await route.fulfill({ status: 503, json: {} });
      return;
    }
    if (page === 2 && mode === 'slow')
      await new Promise(resolve => {
        release = resolve;
      });
    const items =
      page === 1 ? Array.from({ length: 20 }, (_, index) => result(index + 1)) : mode === 'empty' ? [] : [result(21)];
    await route.fulfill({ json: resultPage(items, page, mode === 'empty' && page === 2 ? 20 : 21) });
  });
  try {
    const page = await context.newPage();
    const start = async () => {
      await page.goto(base);
      const dialog = await open(page);
      await dialog.getByLabel('寻找一段文字').fill('分页焦点');
      await expect(dialog.getByRole('link', { name: /搜索结果/ })).toHaveCount(20);
      return dialog;
    };
    let dialog = await start();
    await dialog.getByRole('button', { name: '加载更多', exact: true }).press('Enter');
    await expect(dialog.getByRole('link', { name: /搜索结果 21/ })).toBeFocused();
    await expect(dialog.getByRole('button', { name: '加载更多', exact: true })).not.toBeVisible();
    mode = 'failed';
    dialog = await start();
    await dialog.getByRole('button', { name: '加载更多', exact: true }).press('Enter');
    await expect(dialog.getByRole('button', { name: /重试/ })).toBeFocused();
    await dialog.getByRole('button', { name: /重试/ }).press('Enter');
    await expect(dialog.getByRole('link', { name: /搜索结果 21/ })).toBeFocused();
    mode = 'empty';
    dialog = await start();
    await dialog.getByRole('button', { name: '加载更多', exact: true }).press('Enter');
    await expect(dialog.getByRole('button', { name: '加载更多', exact: true })).not.toBeVisible();
    await expect(dialog.getByLabel('寻找一段文字')).toBeFocused();
    mode = 'slow';
    dialog = await start();
    await dialog.getByRole('button', { name: '加载更多', exact: true }).press('Enter');
    await expect.poll(() => Boolean(release)).toBe(true);
    await dialog.getByLabel('寻找一段文字').focus();
    release();
    await expect(dialog.getByRole('link', { name: /搜索结果 21/ })).toBeVisible();
    await expect(dialog.getByLabel('寻找一段文字')).toBeFocused();
    console.log(
      'Search paging keyboard focus passed: final results, failure/retry, empty page and user-moved focus remain accessible.',
    );
  } finally {
    release?.();
    await context.close();
  }
}
