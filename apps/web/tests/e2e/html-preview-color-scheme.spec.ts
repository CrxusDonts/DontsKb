import { expect, test } from '@playwright/test';

test.use({ colorScheme: null });

test('HTML 初次打开和切换工作区主题时读取页面外观，并保留输入', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/html-runtime.html');
  const systemDark = await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches);
  const initial = systemDark ? 'light' : 'dark';
  await page.getByLabel('HTML 代码').fill(`
    <style>
      #appearance::after { content: 'light'; }
      @media (prefers-color-scheme: dark) { #appearance::after { content: 'dark'; } }
    </style>
    <output id="appearance"></output><input aria-label="预览内输入">
    <script>
      const media = matchMedia('(prefers-color-scheme: dark)');
      const appearance = document.querySelector('#appearance');
      appearance.dataset.initial = media.matches ? 'dark' : 'light';
      const update = () => { appearance.textContent = media.matches ? 'dark' : 'light'; };
      update();
      media.addEventListener('change', update);
    </script>
  `);
  const chooseTheme = (theme: 'light' | 'dark') =>
    page.getByRole('button', { name: theme === 'dark' ? '深色' : '浅色', exact: true }).click();
  await chooseTheme(initial);
  await page.getByRole('button', { name: '刷新预览' }).click();
  const content = page.frameLocator('iframe').frameLocator('iframe');
  const signal = content.locator('#appearance');
  const input = content.getByRole('textbox', { name: '预览内输入' });
  await expect(signal).toHaveAttribute('data-initial', initial);
  await expect(signal).toHaveText(initial);
  await input.fill('保留输入');
  for (const scheme of ['light', 'dark', 'light'] as const) {
    await chooseTheme(scheme);
    await expect(signal).toHaveText(scheme);
    await expect
      .poll(() => signal.evaluate(el => getComputedStyle(el, '::after').content))
      .toBe(JSON.stringify(scheme));
    await expect(input).toHaveValue('保留输入');
  }
  await page.getByRole('button', { name: '跟随系统' }).click();
  for (const scheme of ['dark', 'light'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
    await expect(signal).toHaveText(scheme);
    await expect(input).toHaveValue('保留输入');
  }
});
