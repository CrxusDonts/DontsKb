import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires the in-memory Vite fixture.');

for (const width of [1440, 375]) {
  test.describe(`creation at ${width}px`, () => {
    test.use({ hasTouch: width < 720 });
    test(`creation keeps page information visible with a slow follow-up read at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 812 });
      await page.goto('/tests/e2e/fixtures/page-creation.html');
      const title = page.getByRole('textbox', { name: '页面标题' });
      await expect(page.getByRole('textbox', { name: '页面标题' })).toHaveValue('原页面');
      await expect(page.getByRole('textbox', { name: '正文编辑器' })).toHaveAttribute('contenteditable', 'true');
      if (width < 720) await page.getByRole('button', { name: '打开侧栏' }).click();
      const create = page.getByRole('button', { name: '新建页面', exact: true });
      const nav = page.getByRole('region', { name: '页面', exact: true });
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
      await expect(title).toHaveValue('');
      await expect(title).toBeEnabled();
      await expect(title).toBeFocused();
      await title.press('Enter');
      await expect(page.getByRole('textbox', { name: '正文编辑器' })).toBeFocused();
      await title.click();
      await expect(title).toBeFocused();
      await expect(title).not.toHaveCSS('outline-width', '0px');
      await expect(title).not.toHaveCSS('box-shadow', 'none');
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
      if (width < 720) await page.getByRole('button', { name: '打开侧栏' }).click();
      const parent = page.locator('[data-page-id="fixture-parent"]');
      await parent.getByRole('button', { name: '页面操作：原页面', exact: true }).click();
      const addChild = page.getByRole('menuitem', { name: '新建子页面', exact: true });
      if (width < 720) {
        await expect.poll(async () => (await addChild.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
      await addChild.click();
      await expect(title).toHaveValue('');
      if (width < 720) await page.getByRole('button', { name: '打开侧栏' }).click();
      await expect(parent.getByRole('button', { name: '折叠页面：原页面' })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
  });
}

test('unknown creation outcome keeps the original page and allows a retry', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/page-creation.html?fail-create');
  const title = page.getByRole('textbox', { name: '页面标题' });
  await expect(page.getByRole('textbox', { name: '页面标题' })).toHaveValue('原页面');
  await page.getByRole('button', { name: '新建页面', exact: true }).click();
  await expect(
    page.getByRole('region', { name: '页面', exact: true }).getByRole('alert').filter({ hasText: '创建结果尚未确认' }),
  ).toContainText('创建结果尚未确认，请重试。');
  await expect(page.getByRole('textbox', { name: '页面标题' })).toHaveValue('原页面');
  await page.getByRole('button', { name: '新建页面', exact: true }).click();
  await expect(title).toHaveValue('');
});

test('a new article accepts writing immediately and title Enter returns to the body without interrupting composition', async ({
  page,
}) => {
  await page.goto('/tests/e2e/fixtures/page-creation.html');
  await expect(page.getByRole('textbox', { name: '页面标题' })).toHaveValue('原页面');
  await page.keyboard.press('ControlOrMeta+k');
  await page.getByRole('combobox').fill('HTML');
  await expect(page.getByRole('option', { name: '打开 HTML 文件', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  const more = page.getByRole('button', { name: '页面操作：原页面', exact: true });
  await more.click();
  await expect(page.getByRole('menuitem', { name: '新建子页面', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(more).toBeFocused();
  await page.getByRole('button', { name: '新建页面', exact: true }).click();
  const editor = page.getByRole('textbox', { name: '正文编辑器' });
  const title = page.getByRole('textbox', { name: '页面标题' });
  // Closing the old page menu may focus the old title before creation finishes.
  await expect(title).toHaveValue('');
  await expect(page.locator('.editor-slot')).toHaveAttribute('aria-busy', 'false');
  await expect(editor).toHaveAttribute('contenteditable', 'true');
  await expect(title).toBeFocused();
  await title.press('Enter');
  await expect(editor).toBeFocused();
  await page.keyboard.type('Start writing');
  await expect(editor).toContainText('Start writing');
  await expect(title).toHaveValue('');
  await expect(title).toHaveAttribute('placeholder', '未命名页面');
  await title.fill('我的文章');
  await title.dispatchEvent('compositionstart');
  await title.press('Enter');
  await expect(title).toBeFocused();
  await title.dispatchEvent('compositionend');
  await title.dispatchEvent('keydown', { key: 'Enter', isComposing: true, keyCode: 229 });
  await expect(title).toBeFocused();
  // A separate Enter follows the composition commit frame.
  await title.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())));
  await title.press('Enter');
  await expect(editor).toBeFocused();
});
