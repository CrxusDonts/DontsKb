import { expect, test } from '@playwright/test';
import { contrastRatio, expectNoHorizontalOverflow, setTextScale } from './support/pure-style';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');

for (const preference of ['reduced-transparency', 'forced-colors'] as const) {
  test(`Workspace frost respects ${preference}`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Chromium CDP supports both accessibility media preferences');
    const session = await page.context().newCDPSession(page);
    await session.send('Emulation.setEmulatedMedia', {
      features: [
        preference === 'reduced-transparency'
          ? { name: 'prefers-reduced-transparency', value: 'reduce' }
          : { name: 'forced-colors', value: 'active' },
      ],
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/tests/e2e/fixtures/editor-controls.html?typography');
    for (const selector of ['.page-tree', '.workspace-topbar']) {
      const surface = page.locator(selector);
      await expect(surface).toBeVisible();
      const style = await surface.evaluate(node => {
        const css = getComputedStyle(node);
        return { background: css.backgroundColor, blur: css.backdropFilter };
      });
      expect(style.blur).toBe('none');
      expect(style.background).toMatch(/^rgb\(/);
    }
    await page.getByRole('textbox', { name: '页面标题' }).focus();
    await expect(page.getByRole('textbox', { name: '页面标题' })).toBeFocused();
    await session.detach();
  });
}

for (const theme of ['light', 'dark']) {
  test(`Pure ${theme} form boundaries, text and focus remain distinguishable`, async ({ page }) => {
    await page.goto('/tests/e2e/fixtures/component-system.html');
    await page.evaluate(value => {
      document.documentElement.dataset.theme = value;
    }, theme);
    for (const control of [
      page.getByRole('textbox', { name: '标题' }),
      page.getByRole('textbox', { name: '备注' }),
      page.getByRole('combobox', { name: '类型', exact: true }),
      page.getByRole('button', { name: '打开整理弹窗' }),
    ]) {
      const style = await control.evaluate(node => {
        const css = getComputedStyle(node);
        return { text: css.color, surface: css.backgroundColor, border: css.borderTopColor };
      });
      expect(contrastRatio(style.text, style.surface), 'normal control text').toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(style.border, style.surface), 'necessary control boundary').toBeGreaterThanOrEqual(3);
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(40);
      await control.focus();
      const focus = await control.evaluate(node => {
        const css = getComputedStyle(node);
        return { outline: css.outlineColor, width: css.outlineWidth, surface: css.backgroundColor };
      });
      expect(parseFloat(focus.width)).toBeGreaterThanOrEqual(2);
      await expect
        .poll(
          async () => {
            const colors = await control.evaluate(node => {
              const css = getComputedStyle(node);
              return { outline: css.outlineColor, surface: css.backgroundColor };
            });
            return contrastRatio(colors.outline, colors.surface);
          },
          { message: 'visible settled focus' },
        )
        .toBeGreaterThanOrEqual(3);
    }
    const select = page.getByRole('combobox', { name: '类型', exact: true });
    await select.click();
    await page.getByRole('option', { name: '想法', exact: true }).click();
    await select.click();
    const selected = await page.getByRole('option', { name: '想法', exact: true }).evaluate(node => {
      const css = getComputedStyle(node);
      return { text: css.color, surface: css.backgroundColor };
    });
    expect(contrastRatio(selected.text, selected.surface)).toBeGreaterThanOrEqual(4.5);
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 320, height: 900 });
    await setTextScale(page, 2);
    await expectNoHorizontalOverflow(page);
    await expect(page.getByText('请填写标题')).toBeVisible();
  });
}

for (const preferredWidth of [null, 480]) {
  test(`Pure writing keeps default and stored navigation usable (${preferredWidth ?? 'default'})`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(value => {
      if (value === null) localStorage.removeItem('dontskb:page-tree-width');
      else localStorage.setItem('dontskb:page-tree-width', String(value));
    }, preferredWidth);
    await page.goto('/tests/e2e/fixtures/editor-controls.html?long-title');
    const navigation = page.getByRole('navigation', { name: '页面列表' });
    await expect.poll(async () => (await navigation.boundingBox())!.width).toBe(preferredWidth ?? 236);
    const editor = page.locator('.document-editor-content');
    await expect(editor).toBeVisible();
    expect((await editor.boundingBox())!.width).toBeGreaterThanOrEqual(320);
    expect(
      await editor.evaluate(
        node => parseFloat(getComputedStyle(node).lineHeight) / parseFloat(getComputedStyle(node).fontSize),
      ),
    ).toBeCloseTo(1.8);
    await setTextScale(page, 2);
    await expectNoHorizontalOverflow(page);
    await expect(page.getByRole('textbox', { name: '页面标题' })).toBeVisible();
  });
}

for (const theme of ['light', 'dark']) {
  test(`Pure ${theme} assistant supports 200 percent text without hiding the composer`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 900 });
    await page.goto('/tests/e2e/fixtures/agent-citation.html?panel');
    await page.evaluate(value => {
      document.documentElement.dataset.theme = value;
    }, theme);
    const panel = page.locator('.agent-panel');
    await expect(panel).toBeVisible();
    await setTextScale(page, 2);
    expect(await panel.evaluate(node => parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(28);
    const composer = page.getByRole('textbox', { name: '给助手的问题' });
    await composer.fill('保持我的补充要求');
    await expect(composer).toBeInViewport();
    await expect(page.getByRole('button', { name: '发送', exact: true })).toBeInViewport();
    await expectNoHorizontalOverflow(page);
    await expect(composer).toHaveValue('保持我的补充要求');
  });
}

test('Pure login errors and scaled title stay readable at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto('/tests/e2e/fixtures/pure-login.html');
  await setTextScale(page, 2);
  expect(await page.locator('h1').evaluate(node => parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(
    52,
  );
  await page.getByLabel('邮箱', { exact: true }).fill('fixture@example.invalid');
  await page.getByLabel('密码', { exact: true }).fill('fixture-only');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByLabel('密码', { exact: true })).toBeFocused();
  await expectNoHorizontalOverflow(page);
});

test('Pure search remains navigable with 200 percent text at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto('/tests/e2e/fixtures/ui-overlays.html');
  await setTextScale(page, 2);
  await page.getByRole('button', { name: '打开搜索检查' }).focus();
  await page.getByRole('button', { name: '打开搜索检查' }).press('Enter');
  const dialog = page.getByRole('dialog', { name: '搜索知识库' });
  await expect(dialog.getByRole('option')).toHaveCount(2);
  await expectNoHorizontalOverflow(page);
  const input = dialog.getByRole('combobox', { name: '搜索页面和卡片' });
  await input.focus();
  await input.press('ArrowDown');
  await expect(dialog.getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
  await input.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: '打开搜索检查' })).toBeFocused();
});

test('Pure settings keep long model names and save reachable at 320px and 200 percent text', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.addInitScript(() => {
    localStorage.setItem(
      'dontskb:auth:refresh:v1',
      JSON.stringify({ refreshToken: 'fixture-only', refreshExpiresAt: '2099-01-01T00:00:00Z' }),
    );
  });
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/auth/refresh'))
      return route.fulfill({
        json: {
          tokenType: 'Bearer',
          accessToken: 'fixture-only',
          expiresIn: 900,
          refreshToken: 'fixture-only',
          refreshExpiresAt: '2099-01-01T00:00:00Z',
        },
      });
    if (path.endsWith('/auth/me')) return route.fulfill({ json: { userId: 'fixture', workspaceId: 'fixture' } });
    if (path.endsWith('/settings') && route.request().method() === 'GET')
      return route.fulfill({
        json: {
          encryptionAvailable: true,
          updatedAt: null,
          connections: [
            {
              id: 'fixture',
              name: '测试模型服务',
              baseUrl: 'https://example.invalid',
              protocol: 'responses',
              enabled: true,
              apiKeyConfigured: true,
              models: [
                {
                  id: 'fixture-model',
                  name: '很长的模型名称用于验证文字放大与选择器换行'.repeat(3),
                  enabled: true,
                  supportsImages: true,
                  supportsReasoning: false,
                  contextWindow: 32768,
                  maxOutputTokens: 4096,
                },
              ],
            },
          ],
          defaultModelId: 'fixture-model',
          tavily: {
            enabled: false,
            apiKeyConfigured: false,
            searchDepth: 'basic',
            maxResults: 5,
            includeDomains: [],
            excludeDomains: [],
          },
          langfuse: {
            enabled: false,
            baseUrl: 'https://example.invalid',
            publicKeyConfigured: false,
            secretKeyConfigured: false,
            captureContent: false,
          },
        },
      });
    return route.fulfill({ status: 400, json: { message: 'Fixture forbids business writes' } });
  });
  await page.goto('/settings');
  await page.getByRole('button', { name: 'AI 与助手', exact: true }).click();
  const model = page.getByRole('combobox', { name: '默认模型', exact: true });
  await expect(model).toHaveValue(/很长的模型名称/);
  await setTextScale(page, 2);
  await model.click();
  await expect(page.getByRole('listbox')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(model).toBeFocused();
  await expectNoHorizontalOverflow(page);
  await page.getByRole('button', { name: '保存更改', exact: true }).scrollIntoViewIfNeeded();
  await expect(page.getByRole('button', { name: '保存更改', exact: true })).toBeInViewport();
});

test('Pure export keeps page selection and Escape available at 320px and 200 percent text', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto('/tests/e2e/fixtures/editor-controls.html?export-dialog');
  await setTextScale(page, 2);
  await page.getByRole('button', { name: '选择要导出的页面' }).focus();
  await page.getByRole('button', { name: '选择要导出的页面' }).press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await dialog.getByRole('checkbox').first().check();
  await expect(dialog.getByRole('checkbox').first()).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: '选择要导出的页面' })).toBeFocused();
});

for (const width of [320, 375, 768, 1024, 1440, 1920]) {
  for (const theme of ['light', 'dark']) {
    test(`Pure visual matrix writing and assistant ${width}px ${theme}`, async ({ page }, info) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme: theme as 'light' | 'dark', reducedMotion: 'reduce' });
      for (const [view, url] of [
        ['writing', '/tests/e2e/fixtures/editor-controls.html?typography'],
        ['assistant', '/tests/e2e/fixtures/agent-citation.html?panel'],
      ]) {
        await page.goto(url!);
        await page.evaluate(value => {
          document.documentElement.dataset.theme = value;
        }, theme);
        await expect(page.locator(view === 'writing' ? '.document-editor-content' : '.agent-panel')).toBeVisible();
        await expectNoHorizontalOverflow(page);
        if (view === 'writing')
          await expect
            .poll(async () => {
              return page
                .locator('.document-editor-content p')
                .first()
                .evaluate(node => getComputedStyle(node).color);
            })
            .toBe(theme === 'dark' ? 'rgb(238, 234, 226)' : 'rgb(28, 31, 30)');
        await page.screenshot({ animations: 'disabled', path: info.outputPath(`${view}-${width}-${theme}.png`) });
      }
    });
  }
}

test('Pure long assistant model keeps the entire send button reachable at 320px and 200 percent text', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto('/tests/e2e/fixtures/agent-citation.html?panel&model-name=claude-sonnet-4-20250514');
  await setTextScale(page, 2);
  await page.getByRole('textbox', { name: '给助手的问题' }).fill('继续保留草稿并确认操作可达');
  const send = page.getByRole('button', { name: '发送', exact: true });
  await expect(send).toBeInViewport({ ratio: 1 });
  const model = page.getByRole('combobox', { name: '选择助手模型' });
  await expect(model).toHaveAccessibleDescription('claude-sonnet-4-20250514');
  await model.click();
  await expect(page.getByRole('option', { name: 'claude-sonnet-4-20250514', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(model).toBeFocused();
  await expect(send).toBeInViewport({ ratio: 1 });
  await expect(send).toBeEnabled();
  await send.click({ trial: true });
  await expectNoHorizontalOverflow(page);
});
test('Pure search expanded filters keep results and every filter reachable at 320px and 200 percent text', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto('/tests/e2e/fixtures/ui-overlays.html');
  await setTextScale(page, 2);
  await page.getByRole('button', { name: '打开搜索检查' }).focus();
  await page.getByRole('button', { name: '打开搜索检查' }).press('Enter');
  const dialog = page.getByRole('dialog', { name: '搜索知识库' });
  await dialog.getByRole('button', { name: '筛选', exact: true }).click();
  await expect(dialog.getByRole('option')).toHaveCount(2);
  // Wheel over the outer scroll area, rather than the nested filter scroller.
  await dialog.locator('.search-dialog-scroll').hover({ position: { x: 4, y: 4 } });
  await page.mouse.wheel(0, 800);
  await expect(dialog.getByRole('option').first()).toBeInViewport();
  await dialog.getByRole('combobox', { name: '筛选更新时间' }).scrollIntoViewIfNeeded();
  await expect(dialog.getByRole('combobox', { name: '筛选更新时间' })).toBeInViewport();
  await dialog.getByRole('combobox', { name: '搜索页面和卡片' }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(dialog.getByRole('option').first()).toBeInViewport();
  await expectNoHorizontalOverflow(page);
});
