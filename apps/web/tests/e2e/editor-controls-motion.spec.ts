import { expect, type Locator, type Page, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Uses the isolated writing fixture.');

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test.describe(`editing controls with ${reducedMotion} motion`, () => {
    async function openEditor(page: Page, content: 'table' | 'empty') {
      await page.emulateMedia({ reducedMotion });
      await page.goto(`/tests/e2e/fixtures/editor-controls.html?${content}`);
      // Inspect the actual hit targets halfway through entrance, including the fixed table sub-menu.
      await page.addStyleTag({
        content: `:is(.selection-toolbar, .table-toolbar, .table-more-actions, .block-menu, #slash-menu,
          #internal-link-menu, .link-hover-card, .link-hover-card form) {
          animation-play-state: paused !important; animation-delay: -55ms !important;
        }`,
      });
      return page.getByRole('textbox', { name: '正文编辑器' });
    }

    async function expectAnchoredEntrance(surface: Locator) {
      await expect(surface).toBeVisible();
      const appearance = await surface.evaluate(el => {
        const style = getComputedStyle(el);
        return { opacity: Number(style.opacity), transform: style.transform, animation: style.animationName };
      });
      expect(appearance.transform).toBe('none');
      if (reducedMotion === 'reduce') {
        expect(appearance.animation).toBe('none');
        expect(appearance.opacity).toBe(1);
      } else {
        expect(appearance.opacity).toBeGreaterThan(0);
        expect(appearance.opacity).toBeLessThan(1);
      }
    }

    test('table actions stay attached to their trigger during entrance and release the keyboard', async ({ page }) => {
      const editor = await openEditor(page, 'table');
      const cell = editor.getByRole('cell', { name: 'MinIO' });
      await cell.click();
      const toolbar = page.getByRole('group', { name: '表格操作' });
      await expectAnchoredEntrance(toolbar);
      const more = toolbar.getByText('更多', { exact: true });
      await more.click();
      const panel = toolbar.locator('.table-more-actions');
      await expectAnchoredEntrance(panel);
      const triggerBox = (await more.boundingBox())!;
      await expect
        .poll(async () => {
          const box = (await panel.boundingBox())!;
          return Math.abs(box.x + box.width - triggerBox.x - triggerBox.width);
        })
        .toBeLessThan(2);
      await page.keyboard.press('Escape');
      await expect(panel).toBeHidden();
      await expect(more).toBeFocused();
      await cell.click();
      await page.keyboard.type('X');
      await expect(cell).toContainText('X');
    });

    test('block and command menus track keyboard changes and dismiss into the current edit', async ({ page }) => {
      const editor = await openEditor(page, 'empty');
      const paragraph = editor.locator(':scope > p').last();
      await paragraph.hover();
      const grip = page.getByRole('button', { name: '块操作', exact: true });
      await grip.click();
      const block = page.getByRole('menu', { name: '块操作菜单' });
      await expectAnchoredEntrance(block);
      await expect(block.getByRole('menuitem', { name: '在上方插入块' })).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await expect(block.getByRole('menuitem', { name: '在下方插入块' })).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(grip).toBeFocused();
      await paragraph.click();
      await page.keyboard.type('/');
      const slash = page.getByRole('listbox', { name: '插入块' });
      await expectAnchoredEntrance(slash);
      const entrance = await slash.evaluateHandle(el => el.getAnimations()[0]);
      await page.keyboard.type('heading');
      await page.keyboard.press('ArrowDown');
      await expect(slash.getByRole('option', { selected: true })).toContainText('二级标题');
      expect(await slash.evaluate((el, first) => el.getAnimations()[0] === first, entrance)).toBe(true);
      await page.keyboard.press('Escape');
      await expect(slash).toHaveCount(0);
      await page.keyboard.press('Enter');
      await page.keyboard.type('[[');
      const links = page.getByRole('listbox', { name: '链接到页面' });
      await expectAnchoredEntrance(links);
      await page.keyboard.press('Escape');
      await page.keyboard.type('continue');
      await expect(links).toHaveCount(0);
      await expect(paragraph).toHaveText('[[continue');
      await expect(editor).toBeFocused();
    });

    test('selection and link editing preserve the selected text and restore keyboard focus', async ({ page }) => {
      const editor = await openEditor(page, 'empty');
      // Keep the initial link popover in its exit until the next URL field owns focus.
      const leavingSelector = '[data-slot="popover-content"][aria-label="编辑链接"][data-state="closed"]';
      await page.addStyleTag({ content: `${leavingSelector} { animation-play-state: paused !important; }` });
      const paragraph = editor.locator(':scope > p').last();
      await paragraph.click();
      await page.keyboard.type('writing');
      for (let i = 0; i < 'writing'.length; i++) await page.keyboard.press('Shift+ArrowLeft');
      const toolbar = page.getByRole('toolbar', { name: '文字格式' });
      await expectAnchoredEntrance(toolbar);
      await toolbar.getByRole('button', { name: '添加链接' }).click();
      await page.getByRole('textbox', { name: '链接地址' }).fill('https://example.test');
      await page.getByRole('button', { name: '应用链接' }).click();
      const anchor = paragraph.getByRole('link');
      await expect(anchor).toHaveText('writing');
      await page.keyboard.press('ArrowRight');
      await anchor.click();
      const card = page.getByRole('dialog', { name: '链接操作' });
      await expectAnchoredEntrance(card);
      const edit = card.getByRole('button', { name: '编辑', exact: true });
      await edit.click();
      const input = card.getByRole('textbox', { name: '链接地址' });
      await expectAnchoredEntrance(card.locator('form'));
      await expect(input).toBeFocused();
      if (reducedMotion === 'no-preference') {
        const leaving = page.locator(leavingSelector);
        await leaving.evaluate(el => el.getAnimations().forEach(animation => animation.finish()));
        await expect(leaving).toHaveCount(0);
      }
      await page.keyboard.type('https://discard.test');
      await expect(input).toHaveValue('https://discard.test');
      await card.getByRole('button', { name: '取消', exact: true }).press('Enter');
      await expect(edit).toBeFocused();
      await expect(anchor).toHaveAttribute('href', 'https://example.test');
      await page.keyboard.press('Escape');
      await expect(card).toHaveCount(0);
      await expect(editor).toBeFocused();
      await page.keyboard.type('X');
      await expect(paragraph).toContainText('X');
    });
  });
}
