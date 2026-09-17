import { expect, type BrowserContext, type Page, test } from '@playwright/test';

test.use({ trace: 'off', contextOptions: { reducedMotion: 'reduce' } });

async function openInbox(context: BrowserContext, page: Page) {
  await context.addInitScript(() => {
    localStorage.setItem(
      'dontskb:auth:refresh:v1',
      JSON.stringify({
        sessionId: 'composer-modal-fixture',
        refreshToken: 'fixture-refresh',
        refreshExpiresAt: '2099-01-01T00:00:00Z',
      }),
    );
  });
  await context.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    const json = path.endsWith('/auth/refresh')
      ? {
          tokenType: 'Bearer',
          accessToken: 'fixture-access',
          refreshToken: 'fixture-refresh',
          expiresIn: 900,
          refreshExpiresAt: '2099-01-01T00:00:00Z',
        }
      : path.endsWith('/auth/me')
        ? { userId: 'fixture-user', workspaceId: 'fixture-workspace' }
        : path.endsWith('/navigation')
          ? { favorites: [], recent: [] }
          : { items: [], nextCursor: null };
    await route.fulfill({ json });
  });
  await page.goto('/captures');
  await expect(page.getByRole('button', { name: '新建收集', exact: true })).toBeVisible();
}

async function expectModalFocus(page: Page) {
  const dialog = page.getByRole('dialog', { name: '收集', exact: true });
  await expect(dialog).toBeVisible();
  await expect
    .poll(() => dialog.evaluate(element => element.matches(':modal') && element.contains(document.activeElement)))
    .toBe(true);
  return dialog;
}

test('keeps identity loading modal, blocks background focus and returns it to the trigger on Escape', async ({
  context,
  page,
}) => {
  await openInbox(context, page);
  let release!: () => void;
  const gate = new Promise<void>(resolve => {
    release = resolve;
  });
  await page.route('**/api/v1/auth/me', async route => {
    await gate;
    await route.fulfill({ json: { userId: 'fixture-user', workspaceId: 'fixture-workspace' } });
  });
  const trigger = page.getByRole('button', { name: '新建收集', exact: true });
  try {
    await trigger.click();
    await expect(page.getByText('正在确认登录账号…')).toBeVisible();
    await expectModalFocus(page);
    await trigger.evaluate(element => element.focus());
    await expectModalFocus(page);
    await page.keyboard.press('Tab');
    // Native dialog Tab traversal can visit browser chrome (activeElement=body),
    // but the inert page controls must never become the next focus target.
    expect(
      await page.evaluate(
        () =>
          document.activeElement === document.body ||
          Boolean(document.querySelector('.capture-composer')?.contains(document.activeElement)),
      ),
    ).toBe(true);
    await page.keyboard.press('Shift+Tab');
    await expectModalFocus(page);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: '收集', exact: true })).toHaveCount(0);
    await expect(trigger).toBeFocused();
    release();
    await expect(trigger).toBeFocused();
    await expect(page.getByRole('textbox', { name: '收集内容' })).toHaveCount(0);
  } finally {
    release();
  }
});

for (const result of ['ready', 'error'] as const) {
  test(`preserves the same native modal through identity ${result} and restores focus when closed`, async ({
    context,
    page,
  }) => {
    await openInbox(context, page);
    let release!: () => void;
    const gate = new Promise<void>(resolve => {
      release = resolve;
    });
    await page.route('**/api/v1/auth/me', async route => {
      await gate;
      await route.fulfill(
        result === 'ready'
          ? { json: { userId: 'fixture-user', workspaceId: 'fixture-workspace' } }
          : { status: 503, json: { detail: 'fixture unavailable' } },
      );
    });
    const trigger = page.getByRole('button', { name: '新建收集', exact: true });
    try {
      await trigger.click();
      await expect(page.getByText('正在确认登录账号…')).toBeVisible();
      const dialog = await expectModalFocus(page);
      const original = await dialog.elementHandle();
      release();
      if (result === 'ready') await expect(page.getByRole('textbox', { name: '收集内容' })).toBeFocused();
      else await expect(page.getByText('无法确认草稿所属账号，请关闭后重试。')).toBeVisible();
      expect(
        await original!.evaluate(
          element => element.isConnected && element === document.querySelector('.capture-composer'),
        ),
      ).toBe(true);
      await expectModalFocus(page);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog', { name: '收集', exact: true })).toHaveCount(0);
      await expect(trigger).toBeFocused();
    } finally {
      release();
    }
  });
}
