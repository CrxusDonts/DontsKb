import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires the in-memory Vite fixture.');

for (const width of [1440, 833]) {
  test(`sidebar resizes, persists and resets at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await page.goto('/tests/e2e/fixtures/editor-controls.html?deep-tree');
    const sidebar = page.getByRole('navigation', { name: '页面列表' });
    const separator = page.getByRole('separator', { name: '调整页面列表宽度' });
    await expect(separator).toBeVisible();
    expect(
      await separator.evaluate(el => {
        const rect = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(rect.right - 1, 400));
      }),
    ).toBe(true);
    const bounds = (await separator.boundingBox())!;
    await page.mouse.move(bounds.x + bounds.width / 2, 400);
    await page.mouse.down();
    await page.mouse.move(bounds.x + bounds.width / 2 + 70, 400, { steps: 8 });
    await page.mouse.up();
    await expect.poll(async () => (await sidebar.boundingBox())!.width).toBeCloseTo(358, 0);
    await page.reload();
    await expect.poll(async () => (await sidebar.boundingBox())!.width).toBeCloseTo(358, 0);
    await separator.focus();
    await page.keyboard.press('Home');
    await expect(separator).toHaveAttribute('aria-valuenow', '220');
    await page.keyboard.press('ArrowRight');
    await expect(separator).toHaveAttribute('aria-valuenow', '230');
    const cancelBounds = (await separator.boundingBox())!;
    await page.mouse.move(cancelBounds.x + cancelBounds.width / 2, 400);
    await page.mouse.down();
    await page.mouse.move(cancelBounds.x + cancelBounds.width / 2 + 60, 400, { steps: 5 });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(separator).toHaveAttribute('aria-valuenow', '230');
    await separator.dblclick();
    await expect.poll(async () => (await sidebar.boundingBox())!.width).toBeCloseTo(288, 0);
    await page.getByRole('button', { name: '收起页面列表' }).click();
    await expect(separator).toHaveCount(0);
    await page.getByRole('button', { name: '展开页面列表' }).click();
    await expect.poll(async () => (await sidebar.boundingBox())!.width).toBeCloseTo(288, 0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

for (const width of [1440, 375, 667]) {
  test(`deep tree stays within the sidebar and scrolls vertically at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 667 ? 375 : 812 });
    await page.goto('/tests/e2e/fixtures/editor-controls.html?deep-tree');
    if (width < 720) await page.getByRole('button', { name: '展开页面列表' }).click();
    const scroll = page.getByRole('region', { name: '页面树滚动区域' });
    const heading = page.getByRole('button', { name: '搜索页面' });
    await expect.poll(async () => (await heading.boundingBox())?.x ?? -1).toBeGreaterThanOrEqual(8);
    // Wait for the drawer entrance before comparing positions.
    await heading.click({ trial: true });
    const before = await heading.boundingBox();
    await expect(scroll).toBeVisible();
    await expect(scroll.locator('[data-page-id="tree-8"]')).toHaveCount(1);
    await expect(scroll).toHaveCSS('scrollbar-width', 'none');
    expect(await scroll.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await scroll.hover();

    const label = scroll.locator('[data-page-id="tree-8"] .page-link span');
    expect((await label.boundingBox())!.width).toBeGreaterThan(24);
    await page.mouse.wheel(0, 600);
    await expect.poll(() => scroll.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    if (width !== 667) expect(await heading.boundingBox()).toEqual(before);
    else {
      // Landscape permits the whole sidebar to scroll so its tree and footer remain reachable.
      await page.locator('.page-tree').evaluate(el => {
        el.scrollTop = 0;
      });
      await expect(heading).toBeInViewport();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (width < 720) await expect(page.getByRole('separator', { name: '调整页面列表宽度' })).toHaveCount(0);
  });
}

for (const width of [1440, 833]) {
  test(`navigation preserves the warm sidebar through loading and failure at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await page.goto('/tests/e2e/fixtures/page-creation.html?sidebar');
    await expect(page.getByRole('textbox', { name: '页面标题' })).toHaveValue('开始使用 DontsKb');
    const sidebar = page.getByRole('navigation', { name: '页面列表' });
    await sidebar.evaluate(el => {
      el.dataset.mountMarker = 'original';
    });
    const scroll = page.getByRole('region', { name: '页面树滚动区域' });
    await page.getByRole('button', { name: '折叠页面：知识工作区', exact: true }).click();
    const requestCount = await page.evaluate(() => document.documentElement.dataset.treeRequests);
    const destination = sidebar.getByRole('button', { name: '工程笔记', exact: true });
    const label = destination;
    const labelWidth = (await label.boundingBox())!.width;
    expect(labelWidth).toBeGreaterThan(200);
    await destination.hover();
    expect((await label.boundingBox())!.width).toBe(labelWidth);
    await expect(destination.locator('..').locator('..').getByRole('button')).toHaveCount(2);

    await destination.click();
    await expect(page.getByText('正在加载文档…', { exact: true })).toBeVisible();
    await expect(sidebar).toHaveAttribute('data-mount-marker', 'original');
    await expect(sidebar.getByRole('button', { name: '展开页面：知识工作区', exact: true })).toBeVisible();
    await expect(page.getByRole('textbox', { name: '页面标题' })).toHaveValue('工程笔记');
    expect(await page.evaluate(() => document.documentElement.dataset.treeRequests)).toBe(requestCount);
    await expect(sidebar).toHaveAttribute('data-mount-marker', 'original');
    await scroll.evaluate(el => {
      el.scrollTop = 100;
    });
    const fail = sidebar.getByRole('button', { name: '加载失败的页面', exact: true });
    await fail.click();
    const position = await scroll.evaluate(el => el.scrollTop);
    await expect(page.getByText('无法加载此文档。', { exact: true })).toBeVisible();
    await expect(sidebar).toHaveAttribute('data-mount-marker', 'original');
    expect(await scroll.evaluate(el => el.scrollTop)).toBe(position);
    await expect(sidebar.getByRole('button', { name: '展开页面：知识工作区', exact: true })).toBeVisible();
    await sidebar.getByRole('button', { name: '阅读与摘录', exact: true }).click();
    await expect(page.getByRole('textbox', { name: '页面标题' })).toHaveValue('阅读与摘录');
    await expect(sidebar).toHaveAttribute('data-mount-marker', 'original');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

test('tree keyboard navigation separates focus, activation and expansion', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/page-creation.html?sidebar');
  await expect(page.getByRole('textbox', { name: '页面标题' })).toHaveValue('开始使用 DontsKb');
  const item = page.getByRole('treeitem', { name: '产品与设计', exact: true });
  await item.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('treeitem', { name: '知识工作区', exact: true })).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: '页面标题' })).toHaveValue('开始使用 DontsKb');
  await page.keyboard.press('ArrowRight');
  await expect(item).toBeFocused();
  await expect(page.getByRole('treeitem', { name: '知识工作区', exact: true })).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('treeitem', { name: '灵感与参考', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: '页面标题' })).toHaveValue('灵感与参考');
  const moving = page.getByRole('treeitem', { name: '工程笔记', exact: true });
  const tree = page.getByRole('tree', { name: '工作区页面', exact: true });
  const before = await tree
    .locator('[data-page-id]')
    .evaluateAll(rows => rows.map(row => row.getAttribute('data-page-id')));
  await moving.focus();
  await page.keyboard.press('Space');
  await expect(moving).toHaveAttribute('data-dragging', 'true');
  await page.keyboard.press('ArrowUp');
  await expect(tree.locator('[data-drop-target]')).toHaveCount(1);
  await page.keyboard.press('Space');
  await expect(moving).toHaveAttribute('data-dragging', 'false');
  await expect
    .poll(() => tree.locator('[data-page-id]').evaluateAll(rows => rows.map(row => row.getAttribute('data-page-id'))))
    .not.toEqual(before);
  await expect(page.getByRole('textbox', { name: '页面标题' })).toHaveValue('灵感与参考');
});

test('pointer dragging reparents a leaf and sidebar collapse retains branches', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/page-creation.html?sidebar');
  await expect(page.getByRole('textbox', { name: '页面标题' })).toHaveValue('开始使用 DontsKb');
  const tree = page.getByRole('tree', { name: '工作区页面', exact: true });
  const row = tree.getByRole('treeitem', { name: '工程笔记', exact: true });
  await row.hover();
  const handle = row.getByRole('button', { name: '工程笔记', exact: true });
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 12, box.y + box.height / 2, { steps: 6 });
  await expect(row).toHaveAttribute('data-dragging', 'true');
  await page.mouse.move(box.x + box.width / 2 + 14, box.y + box.height / 2, { steps: 2 });
  await expect(tree.getByRole('treeitem', { name: '产品与设计', exact: true })).toHaveAttribute(
    'data-drop-target',
    'inside',
  );
  await page.mouse.up();
  await expect(row).toHaveAttribute('aria-level', '2');
  await expect(page.getByRole('textbox', { name: '页面标题' })).toHaveValue('开始使用 DontsKb');
  await page.getByRole('button', { name: '折叠页面：产品与设计', exact: true }).click();
  await page.getByRole('button', { name: '收起页面列表', exact: true }).click();
  await page.getByRole('button', { name: '展开页面列表', exact: true }).click();
  await expect(page.getByRole('button', { name: '展开页面：产品与设计', exact: true })).toBeVisible();
  await expect(row).toHaveCount(0);
});

for (const width of [1440, 390])
  test(`page context menu targets the invoked row at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await page.goto('/tests/e2e/fixtures/page-creation.html?sidebar');
    if (width < 720) await page.getByRole('button', { name: '展开页面列表' }).click();
    const row = page.getByRole('treeitem', { name: '工程笔记', exact: true });
    await row.click({ button: 'right' });
    const menu = page.getByRole('menu', { name: '页面操作：工程笔记' });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: '打开页面' })).toBeFocused();
    await expect(page.getByRole('textbox', { name: '页面标题' })).toHaveValue('开始使用 DontsKb');
    await page.keyboard.press('Escape');
    await expect(row).toBeFocused();
    await expect(menu).toHaveCount(0);
    await page.keyboard.press('Shift+F10');
    await menu.getByRole('menuitem', { name: '打开页面' }).click();
    await expect(page.getByRole('textbox', { name: '页面标题' })).toHaveValue('工程笔记');
  });

test('page more button opens the same menu on a narrow layout', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 812 });
  await page.goto('/tests/e2e/fixtures/page-creation.html?sidebar');
  await page.getByRole('button', { name: '展开页面列表' }).click();
  const trigger = page.getByRole('button', { name: '页面操作：工程笔记', exact: true });
  await trigger.click();
  const menu = page.getByRole('menu', { name: '页面操作：工程笔记' });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: '新建子页面' })).toBeVisible();
  await expect
    .poll(() =>
      menu.evaluate(element => {
        const bounds = element.getBoundingClientRect();
        return (
          bounds.left >= 8 && bounds.right <= innerWidth - 8 && bounds.top >= 8 && bounds.bottom <= innerHeight - 8
        );
      }),
    )
    .toBe(true);
  await menu.getByRole('menuitem', { name: '移动页面', exact: true }).click();
  await expect(menu.getByRole('menuitem', { name: '移动到：工程笔记', exact: true })).toHaveCount(0);
  await menu.getByRole('menuitem', { name: '移动到：产品与设计', exact: true }).click();
  await expect(page.getByRole('treeitem', { name: '工程笔记', exact: true })).toHaveAttribute('aria-level', '2');
  await expect(menu).toHaveCount(0);
  await expect(trigger).toBeFocused();
});
