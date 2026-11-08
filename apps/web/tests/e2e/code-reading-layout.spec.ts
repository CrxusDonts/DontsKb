import { expect, test } from '@playwright/test';
import { expectNativeClipboard, prepareNativeClipboard } from './support/clipboard';
import { contrastRatio, expectNoHorizontalOverflow } from './support/pure-style';

function controlColors(input: Element) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#fff';
  context.fillRect(0, 0, 1, 1);
  const ancestors: Element[] = [];
  for (let node: Element | null = input; node; node = node.parentElement) ancestors.push(node);
  for (const node of ancestors.reverse()) {
    context.fillStyle = getComputedStyle(node).backgroundColor;
    context.fillRect(0, 0, 1, 1);
  }
  const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
  return { text: getComputedStyle(input).color, background: `rgb(${r}, ${g}, ${b})` };
}

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');

test('wraps and collapses code without losing text, and preserves native editing and undo', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/editor-controls.html?code-reading');
  const block = page.getByRole('group', { name: '代码块', exact: true });
  const source = block.locator('pre code');
  const original = await source.textContent();
  await page.getByRole('button', { name: '自动换行', exact: true }).click();
  await expect(source).toHaveCSS('white-space', 'pre-wrap');
  await page.getByRole('button', { name: '收起代码', exact: true }).click();
  await expect(source).toBeHidden();
  await expect(block.locator('pre code')).toHaveText(original!);
  await page.getByRole('button', { name: '展开代码', exact: true }).click();
  await expect(source).toBeVisible();
  await page.keyboard.type('EDIT');
  await expect(source).toContainText('EDIT');
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
  await expect(source).toHaveText(original!);
  await page.setViewportSize({ width: 375, height: 812 });
  await block.scrollIntoViewIfNeeded();
  const bounds = await block.boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(375);
  await expect(block.getByRole('button', { name: '复制代码' })).toBeVisible();
});

test('scrolled code controls remain behind the sticky editor toolbar', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 700 });
  await page.goto('/tests/e2e/fixtures/editor-controls.html?code-reading');
  await expect(page.locator('.editor-toolbar-host')).toHaveCSS('background-color', /^rgb\(/);
  await page.evaluate(() => {
    const trigger = document.querySelector('.code-block-toolbar [data-state]')!.getBoundingClientRect();
    const toolbar = document.querySelector('.editor-toolbar-host')!.getBoundingClientRect();
    document.querySelector('main')!.scrollBy(0, trigger.top + trigger.height / 2 - toolbar.top - toolbar.height / 2);
  });
  await expect
    .poll(() =>
      page.evaluate(() => {
        const trigger = document.querySelector('.code-block-toolbar [data-state]')!.getBoundingClientRect();
        return Boolean(
          document
            .elementFromPoint(trigger.x + trigger.width / 2, trigger.y + trigger.height / 2)
            ?.closest('.editor-toolbar-host'),
        );
      }),
    )
    .toBe(true);
  await page.getByRole('button', { name: '加粗', exact: true }).click({ trial: true });
  await page.locator('.editor-toolbar-host').screenshot({ path: testInfo.outputPath('scrolled-code-toolbar.png') });
});

for (const theme of ['light', 'dark']) {
  for (const width of [375, 1280]) {
    test(`code control surfaces stay readable in ${theme} at ${width}px`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/tests/e2e/fixtures/editor-controls.html?code-reading');
      await page.evaluate(theme => {
        document.documentElement.dataset.theme = theme;
      }, theme);
      const block = page.getByRole('group', { name: '代码块', exact: true });
      const source = block.locator('pre code');
      const original = await source.textContent();
      const language = block.getByRole('combobox', { name: '代码语言' });
      const trigger = block.locator('.code-block-toolbar [data-state]').first();
      await expect
        .poll(async () => {
          const colors = await language.evaluate(controlColors);
          return contrastRatio(colors.text, colors.background);
        })
        .toBeGreaterThanOrEqual(4.5);
      await language.fill('Shell');
      const option = page.getByRole('option', { name: 'Shell / Bash', exact: true });
      await expect(option).toBeInViewport();
      await option.click();
      await expect(language).toHaveValue('Shell / Bash');
      await expect(source).toHaveText(original!);
      await language.press('ArrowDown');
      await expect(page.getByRole('listbox', { name: '代码语言候选项' })).toBeVisible();
      await language.press('Escape');
      await expect(language).toBeFocused();
      await expect(language).toHaveAttribute('aria-expanded', 'false');
      const pre = block.locator('pre');
      expect(await pre.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
      await pre.evaluate(el => {
        el.scrollLeft = el.scrollWidth;
      });
      expect(await pre.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
      const wrap = block.getByRole('button', { name: '自动换行', exact: true });
      await wrap.click();
      await expect(source).toHaveCSS('white-space', 'pre-wrap');
      await page.mouse.move(0, 0);
      await expect(wrap).toHaveAttribute('aria-pressed', 'true');

      await expect.poll(() => wrap.evaluate(el => getComputedStyle(el).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
      await expect
        .poll(async () => {
          const selected = await wrap.evaluate(controlColors);
          return contrastRatio(selected.text, selected.background);
        })
        .toBeGreaterThanOrEqual(4.5);
      await prepareNativeClipboard(page);
      await block.getByRole('button', { name: '复制代码' }).click();
      await expect(block.getByRole('button', { name: '复制代码' })).toHaveText('已复制');
      await expectNativeClipboard(page, original!);
      await expectNoHorizontalOverflow(page);
      await expect(trigger).toBeVisible();
      await block.screenshot({ path: testInfo.outputPath('readable-code-controls.png') });
    });
  }
}
