import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');

const SCREENSHOT_DIR = process.env.DONTS_AUDIT_SCREENSHOTS || '';

async function waitForMotionSettle(page: import('@playwright/test').Page) {
  await page.evaluate(
    () =>
      new Promise<void>(resolve => {
        setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())), 450);
      }),
  );
}

test('captures full end-to-end visual & alignment audit across all 11 Agent conversation cases (dark desktop)', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1360, height: 960 });
  await page.goto('/tests/e2e/fixtures/agent-conversation-audit.html?theme=dark');
  await waitForMotionSettle(page);

  // Case 1: idle thinking
  const case1 = page.locator('article[data-row-key="t-idle"]');
  await expect(case1.getByText('思考中', { exact: true })).toBeVisible();
  await expect(case1.getByText('尚无工具调用记录。')).toHaveCount(0);

  // Case 2: active steps + streaming thinking
  const case2 = page.locator('article[data-row-key="t-active-steps"]');
  await expect(case2.getByRole('button', { name: /发现工具.*文档目录与附件/ })).toBeVisible();
  await expect(case2.locator('[data-part="progress-rail"]')).toBeVisible();

  // Case 3: waiting_confirmation stays collapsed by default (no empty panel!) + TaskFiles (8) + pending UserInputCard aligned
  const case3 = page.locator('article[data-row-key="t-wait"]');
  const case3Progress = case3.getByRole('group', { name: '执行步骤' });
  const case3Files = case3.getByRole('region', { name: '任务产物' });
  const case3Ask = case3.locator('[data-slot="ask-card"]');
  await expect(case3.getByText('详细调用记录暂未同步。')).toHaveCount(0);
  await expect(case3Files).toBeVisible();
  await expect(case3Files.getByRole('button', { name: /^打开产物 / })).toHaveCount(8);
  await expect(case3Ask).toBeVisible();
  const c3p = (await case3Progress.boundingBox())!;
  const c3f = (await case3Files.boundingBox())!;
  const c3a = (await case3Ask.boundingBox())!;
  expect(Math.abs(c3p.x - c3f.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(c3f.x - c3a.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(Math.min(c3f.width, 580) - c3a.width)).toBeLessThanOrEqual(1);

  // Case 4: replied UserInputCard + TaskFiles (8) + thinking alignment
  const case4 = page.locator('article[data-row-key="t-replied"]');
  const case4Progress = case4.getByRole('group', { name: '执行步骤' });
  const case4Files = case4.getByRole('region', { name: '任务产物' });
  const case4Ask = case4.locator('[data-slot="ask-card"]');
  await expect(case4Files).toBeVisible();
  await expect(case4Ask.getByText('已回复')).toBeVisible();
  const c4p = (await case4Progress.boundingBox())!;
  const c4f = (await case4Files.boundingBox())!;
  const c4a = (await case4Ask.boundingBox())!;
  expect(Math.abs(c4p.x - c4f.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(c4f.x - c4a.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(Math.min(c4f.width, 580) - c4a.width)).toBeLessThanOrEqual(1);

  // Case 5: expand completed multi-step & wait for animation settle
  const case5 = page.locator('article[data-row-key="t-complete"]');
  await case5.locator('[data-slot="chain-of-thought-trigger"]').click();
  await expect(case5.getByRole('button', { name: '展开更早步骤' })).toBeVisible();
  await expect(case5.getByRole('button', { name: '过程与耗时' })).toBeVisible();
  await case5.getByRole('button', { name: '过程与耗时' }).click();

  const inspector = page.locator('[data-audit-inspector]');
  await expect(inspector.getByRole('tab', { name: '执行过程' })).toHaveAttribute('aria-selected', 'true');
  // Inspector header must say 执行过程 (never 执行轨迹)
  await expect(inspector.getByText('执行轨迹')).toHaveCount(0);
  // Click a span in TraceWaterfall to also inspect the step detail card (humanized Chinese title)
  await inspector.locator('[data-span-id="item:c-1"]').click();
  await expect(inspector.getByText('输入摘要：文章附件')).toBeVisible();
  await expect(inspector.getByRole('region', { name: '步骤详情' }).getByText('发现工具')).toBeVisible();

  await waitForMotionSettle(page);

  if (SCREENSHOT_DIR) {
    await page.screenshot({ path: `${SCREENSHOT_DIR}/after-dark-desktop-full.png`, fullPage: true });
    await case3.screenshot({ path: `${SCREENSHOT_DIR}/after-dark-case3-waiting.png` });
    await case4.screenshot({ path: `${SCREENSHOT_DIR}/after-dark-case4-replied.png` });
    await case5.screenshot({ path: `${SCREENSHOT_DIR}/after-dark-case5-completed.png` });
    await page.locator('article[data-row-key="t-blocked"]').screenshot({
      path: `${SCREENSHOT_DIR}/after-dark-case7-blocked.png`,
    });
    await page.locator('article[data-row-key="t-proposals"]').screenshot({
      path: `${SCREENSHOT_DIR}/after-dark-case8-proposals.png`,
    });
    await page.locator('article[data-row-key="t-mcp-schedule"]').screenshot({
      path: `${SCREENSHOT_DIR}/after-dark-case9-mcp-schedule.png`,
    });
    await page.locator('article[data-row-key="t-failed-step"]').screenshot({
      path: `${SCREENSHOT_DIR}/after-dark-case10-failed.png`,
    });
    await page.locator('article[data-row-key="t-queued"]').screenshot({
      path: `${SCREENSHOT_DIR}/after-dark-case11-queued.png`,
    });
    await inspector.screenshot({ path: `${SCREENSHOT_DIR}/after-dark-inspector.png` });
  }
});

test('captures light desktop, narrow mobile (390px), and dark editor selection + topbar save states', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1360, height: 960 });
  await page.goto('/tests/e2e/fixtures/agent-conversation-audit.html?theme=light');
  const case5 = page.locator('article[data-row-key="t-complete"]');
  await case5.locator('[data-slot="chain-of-thought-trigger"]').click();
  await expect(case5.getByRole('button', { name: '过程与耗时' })).toBeVisible();
  await waitForMotionSettle(page);
  if (SCREENSHOT_DIR) {
    await page.screenshot({ path: `${SCREENSHOT_DIR}/after-light-desktop-full.png`, fullPage: true });
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/tests/e2e/fixtures/agent-conversation-audit.html?theme=dark&compact=1');
  const case5Mobile = page.locator('article[data-row-key="t-complete"]');
  await case5Mobile.locator('[data-slot="chain-of-thought-trigger"]').click();
  await expect(case5Mobile.getByRole('button', { name: '过程与耗时' })).toBeVisible();
  await waitForMotionSettle(page);
  const hasOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(hasOverflow).toBe(false);
  if (SCREENSHOT_DIR) {
    await page.screenshot({ path: `${SCREENSHOT_DIR}/after-dark-mobile-full.png`, fullPage: true });
  }
  await case5Mobile.getByRole('button', { name: '过程与耗时' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await waitForMotionSettle(page);
  if (SCREENSHOT_DIR) {
    await page.screenshot({ path: `${SCREENSHOT_DIR}/after-dark-mobile-sheet.png` });
  }

  // Editor dark-mode showcase: visible topbar breadcrumbs + right-anchored save status + warm amber selection
  await page.setViewportSize({ width: 1360, height: 820 });
  await page.goto('/tests/e2e/fixtures/agent-conversation-audit.html?theme=dark&view=editor');
  await expect(page.getByLabel('保存状态')).toHaveText('已保存');
  await page.evaluate(() => {
    const prose = document.querySelector('[data-audit-editor-prose]');
    if (!prose) return;
    const range = document.createRange();
    range.selectNodeContents(prose);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  });
  if (SCREENSHOT_DIR) {
    await page.screenshot({ path: `${SCREENSHOT_DIR}/after-editor-dark-saved.png` });
    await page.locator('[data-pick-save="saving"]').click();
    await page.screenshot({ path: `${SCREENSHOT_DIR}/after-editor-dark-saving.png` });
  }
});
