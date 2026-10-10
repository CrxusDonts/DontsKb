import { expect, test } from '@playwright/test';

// Run against a Vite dev server; this fixture never signs in or writes daily data.
test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires the Vite source fixture (E2E_LAYOUT_FIXTURE=true).');
for (const width of [1440, 375]) {
  test(`long page names use a stable row and a dismissible tooltip at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await page.goto('/tests/e2e/fixtures/editor-controls.html?long-title');
    if (width < 720) await page.getByRole('button', { name: '展开页面列表' }).click();
    const row = page.locator('[data-page-id="fixture"]');
    const name = row.locator('.page-link span');
    await expect(name).toContainText('测试长一些的页面名字');
    await expect(name).toHaveCSS('white-space', 'nowrap');
    expect(
      await name.evaluate(el => {
        const scroll = el.closest('.page-tree-scroll')!;
        return el.getBoundingClientRect().right > scroll.getBoundingClientRect().right;
      }),
    ).toBe(true);
    const link = row.locator('.page-link');
    await link.hover({ trial: true });
    const before = await name.boundingBox();
    await link.hover();
    const tooltip = page.getByRole('tooltip');
    await expect(tooltip.locator('strong')).toHaveText(await name.innerText());
    await expect(tooltip).toBeVisible();
    expect(await name.boundingBox()).toEqual(before);
    const bounds = (await tooltip.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    await tooltip.hover();
    await expect(tooltip).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(tooltip).toHaveCount(0);
    await expect(row).toBeVisible();
    await page.keyboard.press('Tab');
    await link.focus();
    await expect(link).toBeFocused();
    await expect(tooltip).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(tooltip).toHaveCount(0);
    await page.mouse.move(width - 10, 600);
    if (width < 720) await expect(page.getByRole('button', { name: '展开页面列表' })).toBeVisible();
    const title = page.getByRole('textbox', { name: '页面标题' });
    for (const nextWidth of [width, 833, 375]) {
      await page.setViewportSize({ width: nextWidth, height: 812 });
      await expect
        .poll(() =>
          title.evaluate(el => el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1),
        )
        .toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
  });
}

test('short page names do not show a redundant tooltip', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/editor-controls.html');
  const link = page.locator('.page-link');
  await link.hover();
  // Wait beyond the intentional hover delay before asserting absence.
  await page.waitForTimeout(450);
  await expect(page.getByRole('tooltip')).toHaveCount(0);
});

for (const width of [1440, 375]) {
  test(`empty fenced code block does not overlay its toolbar with a paragraph hint at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await page.goto('/tests/e2e/fixtures/editor-controls.html?empty');
    const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
    await expect(editor.locator('p')).toHaveText('');
    await editor.locator('p').click();
    await expect(editor).toBeFocused();
    await page.keyboard.type('```');
    await page.keyboard.press('Enter');
    const codeBlock = editor.getByRole('group', { name: '代码块', exact: true });
    await expect(codeBlock).toBeVisible();
    // Decorations live on the React node-view wrapper, outside the toolbar.
    await expect
      .poll(() =>
        editor
          .locator('[data-placeholder]')
          .evaluateAll(elements =>
            elements
              .filter(el => el.contains(document.querySelector('.code-block-toolbar')))
              .some(el => !['none', 'normal', '""'].includes(getComputedStyle(el, '::before').content)),
          ),
      )
      .toBe(false);
    await page.keyboard.type('const answer = 42;');
    await expect(codeBlock.locator('code')).toHaveText('const answer = 42;');
    await page.keyboard.press('Escape');
    // exitCode inserts a paragraph before the editor's existing trailing paragraph.
    const paragraph = editor.locator('p[data-placeholder]');
    await expect(paragraph).toHaveText('');
    await expect.poll(() => paragraph.evaluate(el => getComputedStyle(el, '::before').content)).toContain('输入 /');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 833, height: 790 },
  { width: 375, height: 812 },
  { width: 667, height: 375 },
]) {
  test(`block controls and menu remain usable at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/tests/e2e/fixtures/editor-controls.html');
    const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
    const paragraph = editor.locator('p').last();
    await expect(paragraph).toHaveText('Last paragraph');
    await paragraph.hover();
    const grip = page.getByRole('button', { name: '块操作', exact: true });
    await expect(grip).toBeVisible();
    const bounds = await page.locator('.block-controls').boundingBox();
    const main = await page.locator('.workspace-main').boundingBox();
    expect(bounds!.x).toBeGreaterThanOrEqual(main!.x);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual((await editor.boundingBox())!.x + 1);
    await grip.click();
    const menu = page.getByRole('menu', { name: '块操作菜单' });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: '在上方插入块', exact: true })).toBeFocused();
    if (viewport.width < 720) {
      expect(
        Math.round(
          (await menu.getByRole('menuitem', { name: '在上方插入块', exact: true }).boundingBox())!.height * 100,
        ) / 100,
      ).toBeGreaterThanOrEqual(44);
    }
    await expect
      .poll(async () => {
        const box = (await menu.boundingBox())!;
        return (
          box.x >= 7 &&
          box.y >= 7 &&
          box.x + box.width <= viewport.width - 7 &&
          box.y + box.height <= viewport.height - 7
        );
      })
      .toBe(true);
    await page.keyboard.press('End');
    const remove = menu.getByRole('menuitem', { name: '删除块', exact: true });
    await expect(remove).toBeFocused();
    await expect(remove).toBeInViewport();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(grip).toBeFocused();

    await paragraph.hover();
    await grip.click();
    await menu.getByRole('menuitem', { name: '复制块', exact: true }).click();
    await expect(editor.locator('p')).toHaveText(['First paragraph', 'Last paragraph', 'Last paragraph']);
    await expect(editor).toBeFocused();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(editor.locator('p')).toHaveText(['First paragraph', 'Last paragraph']);
    await paragraph.hover();
    await grip.click();
    await menu.getByRole('menuitem', { name: '一级标题', exact: true }).click();
    const heading = editor.getByRole('heading', { level: 1 });
    await expect(heading).toHaveText('Last paragraph');
    expect(await heading.evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeLessThan(
      await page.getByRole('textbox', { name: '页面标题' }).evaluate(el => parseFloat(getComputedStyle(el).fontSize)),
    );
    await expect(editor).toBeFocused();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(editor.locator('p')).toHaveText(['First paragraph', 'Last paragraph']);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(editor).toHaveCSS('outline-style', 'none');
  });
}

test('narrow panels dismiss with Escape and outside clicks without losing editor content', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/tests/e2e/fixtures/editor-controls.html');
  await page.getByRole('button', { name: '展开页面列表', exact: true }).click();
  await expect(page.getByRole('button', { name: '收起页面列表', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: '展开页面列表', exact: true })).toBeFocused();
  await page.getByLabel('更多页面操作', { exact: true }).click();
  await page.getByRole('button', { name: '展开页面详情', exact: true }).click();
  await page.locator('.workspace-drawer-backdrop').click({ position: { x: 10, y: 250 } });
  await expect(page.getByRole('complementary', { name: '页面详情' })).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: '正文编辑器', exact: true })).toContainText('First paragraph');
});

test.describe('touch controls', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 375, height: 812 } });
  test('offers block actions after tapping a paragraph without hover', async ({ page }) => {
    await page.goto('/tests/e2e/fixtures/editor-controls.html');
    await page.getByRole('textbox', { name: '正文编辑器', exact: true }).locator('p').last().tap();
    const grip = page.getByRole('button', { name: '块操作', exact: true });
    await expect(grip).toBeVisible();
    await grip.tap();
    await expect(page.getByRole('menu', { name: '块操作菜单' })).toBeVisible();
    await page.getByRole('textbox', { name: '页面标题' }).tap();
    await expect(page.getByRole('menu', { name: '块操作菜单' })).toHaveCount(0);
  });
});

for (const width of [1440, 375]) {
  test(`Chinese creation entries and context keyboard navigation at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await page.goto('/tests/e2e/fixtures/editor-controls.html');
    if (width < 720) await page.getByRole('button', { name: '展开页面列表', exact: true }).click();
    await page.getByRole('button', { name: '新建文章', exact: true }).click();
    await expect(page.getByLabel('创建位置', { exact: true })).toHaveText('工作区顶层');
    await page.getByRole('button', { name: '页面操作：交互检查', exact: true }).click();
    await page.getByRole('menuitem', { name: '新建子页面', exact: true }).click();
    await expect(page.getByLabel('创建位置', { exact: true })).toHaveText('当前页面下');
    await page.getByRole('button', { name: '折叠工作区页面', exact: true }).click();
    await expect(page.getByRole('tree', { name: '工作区页面', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: '展开工作区页面', exact: true }).click();
    await expect(page.getByRole('tree', { name: '工作区页面', exact: true })).toBeVisible();
    if (width < 720) await page.getByRole('button', { name: '收起页面列表', exact: true }).click();
    if (width < 720) await page.getByLabel('更多页面操作', { exact: true }).click();
    await page.getByRole('button', { name: '展开页面详情', exact: true }).click();
    const backlinks = page.getByRole('tab', { name: '反向链接', exact: true });
    await backlinks.click();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('tab', { name: '属性', exact: true })).toBeFocused();
    await page.keyboard.press('Home');
    await expect(page.getByRole('tab', { name: '目录', exact: true })).toBeFocused();
    expect((await backlinks.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(
      await backlinks.locator('span').evaluate(el => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return range.getClientRects().length;
      }),
    ).toBe(1);
    await expect(page.getByRole('tabpanel', { name: '目录', exact: true })).toBeVisible();
    await page.keyboard.press('End');
    await expect(page.getByRole('tab', { name: '历史', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('tab', { name: '目录', exact: true })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('tabpanel', { name: '目录', exact: true })).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
