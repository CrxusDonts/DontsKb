import { expect, test } from '@playwright/test';
test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires the in-memory Vite fixture.');

for (const width of [1440, 375]) {
  test(`creation keeps page information visible with a slow follow-up read at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await page.goto('/tests/e2e/fixtures/page-creation.html');
    const title = page.getByRole('textbox', { name: '页面标题' });
    await expect(title).toHaveValue('原页面');
    await expect(title).toBeEnabled();
    if (width < 720) await page.getByRole('button', { name: '展开页面列表' }).click();
    const create = page.getByRole('button', { name: '新建页面', exact: true });
    const nav = page.getByRole('navigation', { name: '页面列表' });
    await expect(nav.getByRole('button', { name: '新建子页面', exact: true })).toHaveCount(0);
    await page.evaluate(() => {
      const state = { loadingFlash: false };
      Object.assign(window, { creationFrames: state });
      const observer = new MutationObserver(() => {
        if ([...document.querySelectorAll('[role="status"]')].some(el => el.textContent === '正在加载文档…'))
          state.loadingFlash = true;
      });
      observer.observe(document.getElementById('root')!, { subtree: true, childList: true, characterData: true });
    });
    await create.click();
    await expect(create).toBeDisabled();
    await expect(title).toHaveValue('未命名页面');
    await expect(title).toBeEnabled();
    await expect(page.getByRole('textbox', { name: '正文编辑器' })).toHaveAttribute('contenteditable', 'true');
    await expect
      .poll(() =>
        page
          .locator('.document-editor-content p')
          .first()
          .evaluate(el => getComputedStyle(el, '::before').content),
      )
      .toContain('输入 /');
    expect(
      await page.evaluate(
        () => (window as unknown as { creationFrames: { loadingFlash: boolean } }).creationFrames.loadingFlash,
      ),
    ).toBe(false);
    if (width < 720) await page.getByRole('button', { name: '展开页面列表' }).click();
    const parent = page.locator('[data-page-id="fixture-parent"]');
    await parent.hover();
    const addChild = parent.getByRole('button', { name: '在「原页面」下新建子页面' });
    await expect(addChild).toHaveCSS('opacity', '1');
    if (width < 720) expect((await addChild.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await addChild.click();
    await expect(title).toHaveValue('未命名页面');
    if (width < 720) await page.getByRole('button', { name: '展开页面列表' }).click();
    await expect(parent.getByRole('button', { name: '折叠页面：原页面' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

test('creation failure keeps the original page and allows a retry', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/page-creation.html?fail-create');
  const title = page.getByRole('textbox', { name: '页面标题' });
  await expect(title).toBeEnabled();
  await page.getByRole('button', { name: '新建页面', exact: true }).click();
  await expect(page.getByRole('navigation').getByRole('alert')).toContainText('创建页面失败');
  await expect(title).toHaveValue('原页面');
  await page.getByRole('button', { name: '新建页面', exact: true }).click();
  await expect(title).toHaveValue('未命名页面');
});
