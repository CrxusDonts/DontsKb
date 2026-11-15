import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, expect as playwrightExpect } from '@playwright/test';
import { assertDiagramRendered } from './agent-diagram-evidence.mjs';
import { assertToolDetailLoaded } from './agent-execution-evidence.mjs';

// Real-provider runner only. No API interception, trace, HAR or credentials in evidence.
const expect = playwrightExpect.configure({ timeout: 30000 });
const origin = process.env.DONTS_TEST_ORIGIN;
assert.equal(new URL(origin).hostname, '127.0.0.1');
const evidence = process.env.DONTS_TEST_EVIDENCE;
const conversation = process.env.DONTS_TEST_MYSQL_CONVERSATION;
const task = process.env.DONTS_TEST_MYSQL_TASK;
const run = process.env.DONTS_TEST_MYSQL_RUN;
assert.ok(evidence && conversation && task && /^[1-3]$/.test(run));
const screenshots = join(evidence, 'screenshots');
await mkdir(screenshots, { recursive: true });
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', error => errors.push(error.name));
page.on('request', request => {
  const url = new URL(request.url());
  assert.ok(!url.searchParams.has('token') && !url.searchParams.has('access_token'));
});
try {
  await page.goto(origin + '/login?redirect=%2Fagent');
  await page.getByLabel('用户名', { exact: true }).fill(process.env.DONTS_TEST_USERNAME);
  await page.getByLabel('密码', { exact: true }).waitFor();
  await page.evaluate(value => {
    const input = document.querySelector('#login-password');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, process.env.DONTS_TEST_PASSWORD);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page
    .waitForURL(url => url.pathname !== '/login')
    .catch(async () => {
      await page.locator('#login-password').fill('');
      throw new Error('Login failed; credential cleared');
    });
  await page.goto(origin + '/agent?c=' + conversation);
  const row = page.getByRole('log').locator(`[data-row-key="${task}"]`);
  await expect(row).toHaveAttribute('data-state', 'waiting_confirmation');
  const steps = row.getByRole('group', { name: '执行步骤', exact: true });
  await steps.locator('summary').first().click();
  await row.getByRole('button', { name: '执行详情', exact: true }).click();
  const taskDetails = page.getByRole('dialog', { name: '任务详情', exact: true });
  const outputUsage = taskDetails.getByRole('group', { name: '输出用量', exact: true });
  await expect(outputUsage).toContainText('保留额度');
  await expect(outputUsage).toContainText('用量未知');
  await expect(outputUsage).not.toContainText('已核对输出');
  await page.screenshot({ path: join(screenshots, `mysql-${run}-usage.png`), animations: 'disabled' });
  await taskDetails.getByRole('button', { name: '关闭任务详情', exact: true }).click();
  await expect(steps).not.toContainText('详细调用记录暂未同步');
  // Expand a real per-call item, so the capture includes its input/output or diagnostic.
  const call = steps.locator('details details').first();
  await expect(call).toHaveCount(1);
  await call.locator('summary').first().click();
  await assertToolDetailLoaded(call);
  await call.scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(screenshots, `mysql-${run}-tools.png`), animations: 'disabled' });
  await row.getByRole('button', { name: '查看并确认', exact: true }).click();
  const review = page.getByRole('region', { name: '审阅文章', exact: true });
  const content = review.getByRole('region', { name: '候选正文预览', exact: true });
  await expect(content).toBeVisible();
  await expect(review.getByRole('button', { name: '创建文章', exact: true })).toBeEnabled();
  await assertDiagramRendered(content);
  await expect(review).not.toContainText('源码 SHA-256');
  await expect(review).not.toContainText('已通过服务端语法检查');
  for (const [name, width, height, theme] of [
    ['desktop-light', 1440, 1000, 'light'],
    ['desktop-dark', 1440, 1000, 'dark'],
    ['mobile-light', 390, 844, 'light'],
    ['mobile-dark', 390, 844, 'dark'],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(value => {
      document.documentElement.dataset.theme = value;
    }, theme);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await expect
      .poll(() =>
        review.evaluate((element, theme) => {
          const rgb = getComputedStyle(element).backgroundColor.match(/\d+/g)?.map(Number) ?? [];
          const brightness = (rgb[0] + rgb[1] + rgb[2]) / 3;
          return rgb.length >= 3 && (theme === 'light' ? brightness > 180 : brightness < 100);
        }, theme),
      )
      .toBe(true);
    await page.screenshot({ path: join(screenshots, `mysql-${run}-review-${name}.png`), animations: 'disabled' });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await review.getByRole('button', { name: '创建文章', exact: true }).click();
  await expect(row).toHaveAttribute('data-state', 'completed', { timeout: 180000 });
  if (await review.isVisible()) await review.getByRole('button', { name: '返回对话', exact: true }).click();
  await expect(row.getByRole('link', { name: '打开文章', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('log').locator(`[data-row-key="${task}"]`)).toHaveAttribute('data-state', 'completed');
  await page.screenshot({ path: join(screenshots, `mysql-${run}-completed-reload.png`), animations: 'disabled' });
  await page
    .getByRole('log')
    .locator(`[data-row-key="${task}"]`)
    .getByRole('link', { name: '打开文章', exact: true })
    .click();
  const editor = page.locator('[contenteditable="true"]').first();
  await expect(editor).toBeVisible();
  await assertDiagramRendered(editor);
  await page.screenshot({ path: join(screenshots, `mysql-${run}-article.png`), animations: 'disabled' });
  await editor.getByRole('button', { name: '放大查看：Mermaid 图表', exact: true }).first().click();
  const viewer = page.getByRole('dialog', { name: 'Mermaid 图表', exact: true });
  await expect(viewer).toBeVisible();
  for (const theme of ['light', 'dark']) {
    await page.evaluate(value => {
      document.documentElement.dataset.theme = value;
    }, theme);
    await expect
      .poll(() =>
        viewer.evaluate((element, theme) => {
          const surface = getComputedStyle(element).backgroundColor;
          const canvas = getComputedStyle(element.querySelector('.image-viewer-canvas')).backgroundColor;
          const channels = surface.match(/\d+/g)?.map(Number) ?? [];
          const brightness = (channels[0] + channels[1] + channels[2]) / 3;
          return canvas === surface && (theme === 'light' ? brightness > 180 : brightness < 100);
        }, theme),
      )
      .toBe(true);
    await page.screenshot({ path: join(screenshots, `mysql-${run}-viewer-${theme}.png`), animations: 'disabled' });
  }
  await viewer.getByRole('button', { name: '关闭查看器', exact: true }).click();
  assert.deepEqual(errors, []);
  await writeFile(
    join(evidence, `mysql-browser-${run}.json`),
    JSON.stringify(
      {
        realJava: true,
        realModel: true,
        realRenderer: 'E2B',
        interceptedApi: false,
        checks: [
          'real retained output allowance and unknown usage',
          'actual tool details',
          'one review surface with real diagram',
          'light/dark desktop/390px',
          'real confirmation and completed reload',
          'saved native article diagram and light/dark viewer surface',
        ],
        pageErrors: errors,
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
