import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { withCaptureFileContext } from './support/capture-file-context';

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

test('clears unmatched mobile inbox filters while preserving the current organization state', async ({
  context,
  page,
}, info) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await openInbox(context, page);
  const search = page.getByRole('searchbox', { name: '搜索收集' });
  await search.fill('找不到的内容');
  await expect(page.getByText('没有找到匹配的卡片')).toBeVisible();
  await page.getByRole('button', { name: '清除筛选', exact: true }).click();
  await expect(search).toHaveValue('');
  await expect(page.getByText('没有未整理的卡片')).toBeVisible();
  expect(new URL(page.url()).searchParams.get('organizationState')).toBe('pending');
  await expect(page.locator('.capture-new-content')).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('mobile-empty.png'), fullPage: true });
  for (const state of ['organized', 'archived']) {
    await page.goto(`/captures?organizationState=${state}`);
    await page.getByRole('button', { name: '查看未整理', exact: true }).click();
    await expect(page.getByText('没有未整理的卡片')).toBeVisible();
    expect(new URL(page.url()).searchParams.get('organizationState')).toBe('pending');
  }
});

test('explains image upload waiting and continues collection after native mobile form submission', async ({
  context,
  page,
  browserName,
  playwright,
  baseURL,
}) => {
  await withCaptureFileContext({ context, page, browserName, playwright, baseURL }, async (context, page) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await openInbox(context, page);
    let release!: () => void;
    const gate = new Promise<void>(resolve => {
      release = resolve;
    });
    await page.route('**/api/v1/assets**', async route => {
      if (new URL(route.request().url()).pathname.endsWith('/config'))
        return route.fulfill({ json: { directUpload: false } });
      await gate;
      await route.fulfill({
        json: {
          id: 'fixture-upload',
          filename: 'reference.png',
          mimeType: 'image/png',
          size: 5,
          sha256: 'a'.repeat(64),
          createdAt: '2026-10-06T00:00:00Z',
        },
      });
    });
    await page.route('**/api/v1/captures/fixture-saved', route =>
      route.fulfill({ status: 503, json: { detail: 'fixture detail temporarily unavailable' } }),
    );
    const submissions: unknown[] = [];
    await page.route('**/api/v1/captures', async route => {
      if (route.request().method() !== 'POST') return route.fallback();
      submissions.push(route.request().postDataJSON());
      await route.fulfill({
        json: {
          captureId: 'fixture-saved',
          revision: 1,
          previewStatus: 'not_requested',
          duplicateUrl: false,
          webPath: '/captures/fixture-saved',
        },
      });
    });
    try {
      await page.getByRole('button', { name: '新建收集', exact: true }).click();
      const content = page.getByRole('textbox', { name: '收集内容' });
      await expect(content).toBeFocused();
      await content.fill('合成收集资料');
      const extras = page.getByRole('button', { name: '标题、备注与图片', exact: true });
      await extras.click();
      await expect(extras).toHaveAttribute('aria-expanded', 'true');
      await page.getByLabel('自定义标题').fill('合成标题');
      await page.getByLabel('备注', { exact: true }).fill('合成备注');
      await page
        .getByLabel('添加图片')
        .setInputFiles({ name: 'reference.png', mimeType: 'image/png', buffer: Buffer.from('image') });
      const waiting = page.getByText('图片上传完成后即可保存，也可以仅保存文字和链接。');
      await expect(waiting).toBeVisible();
      await expect(page.getByRole('button', { name: '保存', exact: true })).toBeDisabled();
      await waiting.scrollIntoViewIfNeeded();
      expect(
        await page.evaluate(
          () =>
            document.querySelector('.capture-composer')!.scrollWidth <=
            document.querySelector('.capture-composer')!.clientWidth,
        ),
      ).toBe(true);
      await page.screenshot({ path: '/private/tmp/fidelity-captures-mobile-upload.png', fullPage: true });
      release();
      await expect(page.getByText('已上传 1 张图片')).toBeVisible();
      await page.getByRole('button', { name: '保存', exact: true }).click();
      await expect(page.getByText('内容已放进收集箱')).toBeVisible();
      await expect(page.getByRole('button', { name: '已保存', exact: true })).toHaveCount(0);
      expect(submissions).toHaveLength(1);
      expect(submissions[0]).toMatchObject({
        rawText: '合成收集资料',
        userTitle: '合成标题',
        note: '合成备注',
        assetIds: ['fixture-upload'],
      });
      await page.getByRole('button', { name: '继续收集', exact: true }).click();
      await expect(content).toHaveValue('');
      await expect(content).toBeFocused();
    } finally {
      release();
    }
  });
});
