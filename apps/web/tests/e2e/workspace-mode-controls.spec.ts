import { expect, test } from '@playwright/test';

test.use({ trace: 'off' });
for (const width of [375, 768, 1024, 1440])
  for (const theme of ['light', 'dark'] as const)
    test(`${width}px ${theme} quiet toolbar segments preserve interaction at 200 percent text`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await page.goto('/tests/e2e/fixtures/editor-controls.html?view-mode&code-reading');
      await page.locator('html').evaluate((node, value) => node.setAttribute('data-theme', value), theme);
      if (width < 720) {
        const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
        await expect(editor).toHaveAttribute('contenteditable', 'true');
        await page.getByLabel('更多页面操作').click();
        await page.getByRole('button', { name: '完成编辑，返回浏览', exact: true }).click();
        await expect(editor).toHaveAttribute('contenteditable', 'false');
        await page.evaluate(() => {
          document.documentElement.style.fontSize = '200%';
        });
        await page.getByLabel('更多页面操作').click();
        const edit = page.getByRole('button', { name: '编辑页面', exact: true });
        await expect(edit).toBeInViewport();
        await edit.click();
        await expect(editor).toHaveAttribute('contenteditable', 'true');
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await page.screenshot({ path: testInfo.outputPath(`mode-${width}-${theme}-text200.png`) });
        return;
      }
      const group = page.getByRole('group', { name: '页面模式', exact: true });
      const browse = group.getByRole('button', { name: '浏览', exact: true });
      const edit = group.getByRole('button', { name: '编辑', exact: true });
      const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
      await expect(edit).toHaveAttribute('aria-pressed', 'true');
      await page.screenshot({ path: testInfo.outputPath(`mode-${width}-${theme}-normal.png`) });
      const controls = page.locator('.view-mode-switch:visible');
      for (const control of await controls.all()) {
        const radius = await control.evaluate(node => parseFloat(getComputedStyle(node).borderRadius));
        expect(radius).toBeLessThanOrEqual(8);
        for (const button of await control.getByRole('button').all()) {
          const rect = await button.boundingBox();
          expect(rect!.height).toBeGreaterThanOrEqual(width <= 600 ? 44 : 32);
          expect(rect!.width).toBeGreaterThanOrEqual(44);
          expect(await button.evaluate(node => getComputedStyle(node).transform)).toBe('none');
        }
      }
      const before = await group.boundingBox();
      await browse.focus();
      await page.keyboard.press('Space');
      await expect(editor).toHaveAttribute('contenteditable', 'false');
      await expect(browse).toBeFocused();
      expect(await group.boundingBox()).toEqual(before);
      await edit.focus();
      await page.keyboard.press('Enter');
      await expect(editor).toHaveAttribute('contenteditable', 'true');
      expect(await group.boundingBox()).toEqual(before);
      const buttons = page.locator('.view-mode-switch:visible button');
      const baseline = await buttons.evaluateAll(nodes =>
        nodes.map(node => parseFloat(getComputedStyle(node).fontSize)),
      );
      await buttons.evaluateAll(
        (nodes, sizes) =>
          nodes.forEach((node, index) => {
            (node as HTMLElement).style.fontSize = `${sizes[index]! * 2}px`;
          }),
        baseline,
      );
      await expect
        .poll(() => buttons.evaluateAll(nodes => nodes.map(node => parseFloat(getComputedStyle(node).fontSize))))
        .toEqual(baseline.map(value => value * 2));
      await browse.focus();
      await page.keyboard.press('Space');
      await expect(browse).toBeFocused();
      await expect(editor).toHaveAttribute('contenteditable', 'false');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await expect(edit).toBeInViewport();
      for (const button of await page.locator('.workspace-topbar button:visible').all()) {
        const box = await button.boundingBox();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(width);
      }
      for (const control of await controls.all())
        expect(await control.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
      expect(await browse.evaluate(node => getComputedStyle(node).outlineStyle)).not.toBe('none');
      await page.screenshot({ path: testInfo.outputPath(`mode-${width}-${theme}-text200.png`) });
    });
