import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import { diagramSources } from './public-fixture.mjs';

export async function codeControlsAcceptance(page, base, output) {
  await page.addInitScript(() => {
    window.readerClipboard = { text: null, fail: false };
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        async writeText(text) {
          if (window.readerClipboard.fail) throw new DOMException('Denied', 'NotAllowedError');
          window.readerClipboard.text = text;
        },
      },
    });
  });
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${base}/blog/rich-content`);
    await page.evaluate(() => {
      localStorage.setItem('blog-theme', 'light');
      document.documentElement.dataset.theme = 'light';
    });
    const source = page.locator('[data-fixture-diagram="flowchart"] details');
    await expect(source).toHaveCount(1);
    const summary = source.locator('summary');
    const plain = page.locator('[data-fixture-code]').locator('..');
    const initial = await Promise.allSettled([
      expect(summary).toHaveCSS('display', 'flex'),
      expect(plain.getByRole('button', { name: '复制代码', exact: true })).toHaveCount(1),
    ]);
    const failures = initial.filter(result => result.status === 'rejected').map(result => result.reason);
    if (failures.length)
      throw new AggregateError(failures, 'Disclosure arrow and code copy controls must be available');
    const collapsedArrow = await summary.evaluate(element => {
      const arrow = getComputedStyle(element, '::after');
      return { width: arrow.width, height: arrow.height, border: arrow.borderRightWidth, transform: arrow.transform };
    });
    assert.equal(collapsedArrow.width, '7px');
    assert.equal(collapsedArrow.height, '7px');
    assert.ok(Number.parseFloat(collapsedArrow.border) > 0, 'The disclosure arrow needs a visible stroke');
    await summary.focus();
    await page.keyboard.press('Enter');
    await expect(source).toHaveAttribute('data-expanded', 'true');
    await expect
      .poll(() => summary.evaluate(element => getComputedStyle(element, '::after').transform))
      .not.toBe(collapsedArrow.transform);
    const copy = source.locator('.code-copy-button');
    await expect(copy).toBeVisible();
    await copy.click();
    await expect(copy).toHaveText('已复制');
    await expect.poll(() => page.evaluate(() => window.readerClipboard.text)).toBe(diagramSources.flowchart);
    assert.equal(await source.evaluate(element => element.open), true, 'Copying must not collapse the source');
    const buttonBox = await copy.boundingBox();
    assert.ok(buttonBox.width >= 44 && buttonBox.height >= 44);
    await source.screenshot({ path: new URL(`code-source-${width}.png`, output).pathname });

    const ordinaryCopy = plain.locator('.code-copy-button');
    await ordinaryCopy.click();
    await expect
      .poll(() => page.evaluate(() => window.readerClipboard.text))
      .toBe('export const published: boolean = true;');
    await expect(plain.locator('code .hljs-keyword').first()).toBeVisible();
    await page.evaluate(() => {
      window.readerClipboard.fail = true;
    });
    await ordinaryCopy.click();
    await expect(ordinaryCopy).toHaveText('重试复制');
    await expect(plain.getByRole('status')).toContainText('复制失败');
    await page.evaluate(() => {
      window.readerClipboard.fail = false;
    });
    await ordinaryCopy.click();
    await expect(ordinaryCopy).toHaveText('已复制');
    await page.getByRole('button', { name: '切换主题' }).click();
    await source.screenshot({ path: new URL(`code-source-dark-${width}.png`, output).pathname });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

    await page.goto(`${base}/blog/quiet-writing`);
    const unmarked = page.locator('.prose pre').locator('..');
    await unmarked.getByRole('button', { name: '复制代码', exact: true }).click();
    await expect
      .poll(() => page.evaluate(() => window.readerClipboard.text))
      .toBe('const publish = async (preview) => {\n  return confirm(preview);\n};');
    await expect(page.locator('.prose .code-block')).toHaveCount(1);
  }
  await page.evaluate(() => {
    localStorage.setItem('blog-theme', 'light');
    document.documentElement.dataset.theme = 'light';
  });
  console.log(
    'Code controls passed: disclosure arrow, keyboard, Mermaid/plain/highlighted source copy, failure/retry, light/dark, 320/390/1440px.',
  );
}
