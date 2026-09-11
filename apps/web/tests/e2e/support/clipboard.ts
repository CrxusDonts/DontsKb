import { expect, type Page } from '@playwright/test';

export async function prepareNativeClipboard(page: Page) {
  if (page.context().browser()?.browserType().name() === 'chromium') {
    await page
      .context()
      .grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(page.url()).origin });
  }
}

/** Seed only owned test fixtures through the real OS clipboard and trusted activation. */
export async function writeNativeClipboard(page: Page, plain: string, html?: string) {
  await prepareNativeClipboard(page);
  await page.evaluate(
    ({ plain, html }) => {
      const button = document.createElement('button');
      button.textContent = 'Seed test clipboard';
      button.style.cssText = 'position:fixed;top:0;left:0;z-index:2147483647';
      button.onclick = async () => {
        try {
          if (html === undefined) await navigator.clipboard.writeText(plain);
          else
            await navigator.clipboard.write([
              new ClipboardItem({
                'text/plain': new Blob([plain], { type: 'text/plain' }),
                'text/html': new Blob([html], { type: 'text/html' }),
              }),
            ]);
          button.dataset.result = 'ok';
        } catch {
          button.dataset.result = 'failed';
        }
      };
      document.body.append(button);
    },
    { plain, html },
  );
  const button = page.getByRole('button', { name: 'Seed test clipboard', exact: true });
  await button.click();
  await expect(button).toHaveAttribute('data-result', 'ok');
  await button.evaluate(element => element.remove());
}

/** Read only a value just copied by this test, using the native browser paste path. */
export async function expectNativeClipboard(page: Page, expected: string) {
  await page.evaluate(() => {
    const input = document.createElement('textarea');
    input.setAttribute('aria-label', 'Verify test clipboard');
    input.style.cssText = 'position:fixed;top:0;left:0;z-index:2147483647';
    document.body.append(input);
  });
  const input = page.getByRole('textbox', { name: 'Verify test clipboard' });
  await input.focus();
  await page.keyboard.press('ControlOrMeta+v');
  await expect(input).toHaveValue(expected);
  await input.evaluate(element => element.remove());
}
