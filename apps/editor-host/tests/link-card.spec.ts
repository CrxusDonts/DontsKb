import { expect, type Page, test } from '@playwright/test';

const entry = new URL('../../flutter_client/assets/editor/index.html', import.meta.url).href;
const source = 'https://example.invalid/source';
const neighbour = 'mailto:contact@example.invalid';

async function openEditor(page: Page, readOnly = false) {
  await page.goto(entry);
  await page.evaluate(
    ({ source, neighbour, readOnly }) => {
      const link = (href: string) => ({ type: 'link', attrs: { href } });
      Object.defineProperty(window, 'webkit', {
        configurable: true,
        value: {
          messageHandlers: {
            editor: {
              postMessage(json: string) {
                const event = JSON.parse(json);
                if (event.type === 'openLink') document.documentElement.dataset.openedLink = event.href;
              },
            },
          },
        },
      });
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          async writeText(text: string) {
            document.documentElement.dataset.copiedLink = text;
          },
        },
      });
      window.dontskbReceive({
        type: 'open',
        session: 'link-test',
        readOnly,
        content: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              attrs: { blockId: 'link-fixture' },
              content: [
                { type: 'text', text: '外链', marks: [link(source)] },
                { type: 'text', text: '加粗部分', marks: [link(source), { type: 'bold' }] },
                { type: 'text', text: '邮箱', marks: [link(neighbour)] },
              ],
            },
          ],
        },
      });
    },
    { source, neighbour, readOnly },
  );
}

test('clicking a link opens, copies, edits and unlinks its entire mark range', async ({ page }) => {
  await openEditor(page);
  const body = page.locator('.tiptap');
  const document = page.locator('html');
  const card = page.getByRole('dialog', { name: '链接操作' });
  const anchor = body.locator(`a[href="${source}"]`).last();
  await anchor.click();
  await expect(card).toBeVisible();
  await expect(document).not.toHaveAttribute('data-opened-link');
  await card.getByRole('button', { name: '复制链接' }).click();
  await expect(document).toHaveAttribute('data-copied-link', source);
  await expect(card.getByRole('status')).toHaveText('已复制');

  await card.getByRole('button', { name: '编辑' }).click();
  const address = card.getByRole('textbox', { name: '链接地址' });
  await expect(address).toBeFocused();
  await address.fill('javascript:invalid');
  await address.press('Enter');
  await expect(card.getByRole('status')).toHaveText('请输入有效的 HTTP、HTTPS 或邮件链接');
  await expect(anchor).toBeVisible();
  await address.fill('example.invalid/new');
  const updated = 'https://example.invalid/new';
  await address.press('Enter');
  await expect(card).toBeHidden();
  await expect(body).toBeFocused();
  await expect(body.locator(`a[href="${source}"]`)).toHaveCount(0);
  const changed = body.locator(`a[href="${updated}"]`);
  expect((await changed.allTextContents()).join('')).toBe('外链加粗部分');
  await expect(body.locator('strong')).toHaveText('加粗部分');
  await expect(body.locator(`a[href="${neighbour}"]`)).toHaveText('邮箱');

  await changed.last().click();
  await card.getByRole('button', { name: '打开', exact: true }).click();
  await expect(document).toHaveAttribute('data-opened-link', updated);
  await expect(card).toBeHidden();
  await changed.last().click({ position: { x: 6, y: 8 } });
  await card.getByRole('button', { name: '取消链接' }).click();
  await expect(changed).toHaveCount(0);
  await expect(body.locator('p')).toHaveText('外链加粗部分邮箱');
  await expect(body.locator('strong')).toHaveText('加粗部分');
  await expect(body.locator(`a[href="${neighbour}"]`)).toHaveText('邮箱');
  await body.press('ControlOrMeta+z');
  expect((await changed.allTextContents()).join('')).toBe('外链加粗部分');
});

test('link actions respect Escape, composition, freeze and read-only mode', async ({ page }) => {
  await openEditor(page);
  const body = page.locator('.tiptap');
  const card = page.getByRole('dialog', { name: '链接操作' });
  const anchor = body.locator(`a[href="${source}"]`).last();
  await anchor.click();
  await card.getByRole('button', { name: '编辑' }).click();
  const input = card.getByRole('textbox', { name: '链接地址' });
  await input.fill('https://example.invalid/never-saved');
  await input.dispatchEvent('compositionstart');
  await input.press('Enter');
  await expect(card).toBeVisible();
  await expect(anchor).toBeVisible();
  await input.dispatchEvent('compositionend');
  await input.press('Escape');
  await expect(card).toBeHidden();
  await expect(body).toBeFocused();
  await anchor.click();
  await expect(card).toBeVisible();
  await page.evaluate(() =>
    window.dontskbReceive({ type: 'snapshot', session: 'link-test', requestId: 1, freeze: true }),
  );
  await expect(card).toBeHidden();
  await expect(anchor).toBeVisible();

  await openEditor(page, true);
  await body.locator(`a[href="${neighbour}"]`).click();
  await expect(card).toBeHidden();
  await expect(page.locator('html')).toHaveAttribute('data-opened-link', neighbour);
});
