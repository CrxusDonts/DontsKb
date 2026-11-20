import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, expect as playwrightExpect } from '@playwright/test';
import { expectBearerWithoutCookie } from '../tests/e2e/support/credential-safe-assertions.ts';

const expect = playwrightExpect.configure({ timeout: 30000 });
const origin = process.env.DONTS_TEST_ORIGIN,
  evidence = process.env.DONTS_TEST_EVIDENCE,
  conversation = process.env.DONTS_TEST_CODE_CONVERSATION;
assert.equal(new URL(origin).hostname, '127.0.0.1');
assert.ok(evidence && conversation);
const shots = join(evidence, 'screenshots');
await mkdir(shots, { recursive: true });
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
const page = await context.newPage();
page.setDefaultTimeout(30000);
const errors = [];
page.on('pageerror', e => errors.push(e.name + ': ' + e.message));
page.on('request', request => {
  const url = new URL(request.url());
  if (url.pathname.startsWith('/api/v1/agent/') || url.pathname.startsWith('/api/v1/assets/')) {
    expectBearerWithoutCookie(request.headers());
    assert.ok(!url.searchParams.has('token') && !url.searchParams.has('access_token'));
  }
});
const checks = [];
async function snap(name) {
  await page.screenshot({ path: join(shots, name + '.png'), fullPage: true });
}
try {
  await page.goto(origin + '/login?redirect=%2Fagent');
  await page.getByLabel('用户名', { exact: true }).fill(process.env.DONTS_TEST_USERNAME);
  await page.getByLabel('密码', { exact: true }).waitFor();
  await page.evaluate(value => {
    const input = document.querySelector('#login-password');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, process.env.DONTS_TEST_PASSWORD);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.waitForURL(url => url.pathname != '/login');
  await page.goto(origin + '/agent?c=' + conversation);
  // Route selection is owned by the existing Agent list; use its actual link when present.
  const input = page.getByRole('textbox', { name: '给 Agent 发送消息' });
  if (!(await input.isVisible().catch(() => false))) {
    const item = page.locator('a[href*="' + conversation + '"]').first();
    if (await item.isVisible().catch(() => false)) await item.click();
  }
  await expect(input).toBeVisible();
  await expect(page.getByRole('switch', { name: '代码沙箱' })).toHaveCount(0);
  if (process.env.DONTS_TEST_REAL_SANDBOX === 'true') {
    const card =
      process.env.DONTS_TEST_REAL_MODEL === 'true'
        ? page.getByRole('region', { name: /^代码作品 / }).first()
        : page.getByRole('region', { name: '代码作品 可复用绘图脚本' });
    // section with an aria-label has the native region role.
    await expect(card).toBeVisible();
    const artifactTitle = ((await card.getByRole('heading').first().textContent()) || '可复用绘图脚本').trim();
    await expect(card.getByText('已保存 · v2')).toBeVisible();
    await snap('code-desktop-light');
    await card.getByRole('button', { name: '查看源码' }).click();
    await expect(page.getByLabel('源代码')).toContainText('matplotlib');
    await page.getByLabel('源代码').evaluate(node => {
      node.scrollTop = node.scrollHeight;
    });
    if (process.env.DONTS_TEST_REAL_MODEL !== 'true')
      await expect(page.getByLabel('源代码')).toContainText('source preview scroll evidence line 2499');
    assert.equal(await page.getByRole('dialog').evaluate(node => !!node.querySelector('script')), false);
    await snap('code-long-source');
    await page.getByRole('button', { name: 'plot.png', exact: true }).click();
    await expect(page.getByRole('img', { name: 'plot.png' })).toBeVisible();
    await snap('code-image-output');
    await page.getByRole('button', { name: '关闭文件' }).click();
    await expect(card.getByRole('button', { name: '查看源码' })).toBeFocused();
    // Real composer events: rejecting a too-long reuse starter must consume it exactly once.
    await input.fill('长'.repeat(18000));
    await card.getByRole('button', { name: '再次使用' }).click();
    await expect(page.getByRole('alert')).toContainText('18,000');
    await input.fill('我手工保留的草稿');
    await expect(input).toHaveValue('我手工保留的草稿');
    await expect(page.getByRole('switch', { name: '代码沙箱' })).toHaveCount(0);
    await snap('code-composer-oversize-recovered');
    await input.fill('');
    checks.push(
      'real composer oversize reuse consumes starter; trimming preserves exact manual text and no execution mode is exposed',
    );
    const detailsButton = page.getByRole('button', { name: '执行详情', exact: true });
    if (!(await detailsButton.isVisible().catch(() => false))) {
      await page.locator('details summary').first().click();
    }
    await detailsButton.click();
    await expect(page.getByRole('dialog', { name: '任务详情' })).toContainText('执行环境已释放');
    await snap('code-details-closed');
    await page.getByRole('button', { name: '关闭任务详情', exact: true }).click();
    await card.getByRole('button', { name: '再次使用' }).click();
    await expect(page.getByRole('switch', { name: '代码沙箱' })).toHaveCount(0);
    await expect(page.getByText(`代码：${artifactTitle} · v2`)).toBeVisible();
    await page.reload();
    await expect(page.getByText(`代码：${artifactTitle} · v2`)).toBeVisible();
    await page.getByRole('button', { name: '添加附件' }).click();
    await page.getByRole('menuitem', { name: '添加代码作品' }).click();
    await page.getByRole('button', { name: '历史版本' }).click();
    await page.getByRole('button', { name: '选择 v1', exact: true }).click();
    await expect(page.getByText(`代码：${artifactTitle} · v1`)).toBeVisible();
    await context.setOffline(true);
    await page.reload().catch(() => {});
    await context.setOffline(false);
    await page.goto(origin + '/agent?c=' + conversation);
    await expect(page.getByText(`代码：${artifactTitle} · v1`)).toBeVisible();
    await page.goto(origin + '/agent?c=' + process.env.DONTS_TEST_CODE_INITIAL_CONVERSATION);
    const firstCard =
      process.env.DONTS_TEST_REAL_MODEL === 'true'
        ? page.getByRole('region', { name: /^代码作品 / }).first()
        : page.getByRole('region', { name: '代码作品 可复用绘图脚本' });
    await expect(firstCard.getByText('已保存 · v1')).toBeVisible();
    await firstCard.getByRole('button', { name: '发布为技能' }).click();
    await page.getByRole('textbox', { name: '技能名称', exact: true }).fill('preview-code-skill');
    await page.getByRole('button', { name: '确认发布技能', exact: true }).click();
    await expect(page.getByText('发布操作已确认。可在 Agent 设置中查看和撤销技能。')).toBeVisible();
    await page.getByRole('button', { name: '完成', exact: true }).click();
    await page.goto(origin + '/agent?c=' + conversation);
    await card.getByRole('button', { name: '发布为技能' }).click();
    await page.getByRole('textbox', { name: '技能名称', exact: true }).fill('preview-code-skill');
    await expect(page.getByText(/将更新已有技能/)).toBeVisible();
    await snap('code-skill-upgrade');
    await page.getByRole('button', { name: '确认发布技能', exact: true }).click();
    await expect(page.getByText('发布操作已确认。可在 Agent 设置中查看和撤销技能。')).toBeVisible();
    await page.getByRole('button', { name: '完成', exact: true }).click();
    checks.push(
      'real browser explicit skill v1 publication -> same-name reviewed revision -> fixed v2 update with server acknowledgement',
    );
    checks.push(
      'saved v2 card; actual authenticated source/PNG reads; long source scroll; HTML not evaluated; focus restored; draft retains exact selected v1 across reload/offline',
    );
  } else {
    await expect(page.getByRole('switch', { name: '代码沙箱' })).toHaveCount(0);
    await snap('code-unavailable');
    checks.push('ordinary composer has no execution mode or global service-configuration banner');
  }
  for (const dark of [false, true]) {
    await page.evaluate(dark => {
      document.documentElement.classList.toggle('dark', dark);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    }, dark);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(input).toBeVisible();
    await expect
      .poll(async () => {
        const box = await input.boundingBox();
        return !!box && box.y >= 0 && box.y + box.height <= 844;
      })
      .toBe(true);
    await snap('code-narrow-' + (dark ? 'dark' : 'light'));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  }
  checks.push('real browser narrow light/dark; composer remains in viewport; no horizontal overflow');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(origin + '/settings?section=agent&returnTo=/agent');
  await expect(page.getByRole('region', { name: '可复用技能' })).toBeVisible();
  if (process.env.DONTS_TEST_REAL_SANDBOX === 'true') {
    await expect(page.getByText('preview-code-skill', { exact: true })).toBeVisible();
    await snap('code-skill-settings');
    await page.getByRole('button', { name: '查看 preview-code-skill 详情', exact: true }).click();
    await page.getByRole('button', { name: '撤销技能', exact: true }).click();
    await page.getByRole('button', { name: '确认撤销技能', exact: true }).click();
    await expect(page.getByText('把完成的代码作品保存为技能，便于重复使用')).toBeVisible();
    await page.goto(origin + '/agent?c=' + conversation);
    await (process.env.DONTS_TEST_REAL_MODEL === 'true'
      ? page.getByRole('region', { name: /^代码作品 / }).first()
      : page.getByRole('region', { name: '代码作品 可复用绘图脚本' })
    )
      .getByRole('button', { name: '发布为技能' })
      .click();
    await page.getByRole('textbox', { name: '技能名称', exact: true }).fill('preview-code-skill');
    await expect(page.getByText(/将重新启用已撤销技能/)).toBeVisible();
    await snap('code-skill-reactivate');
    await page.getByRole('button', { name: '确认发布技能', exact: true }).click();
    await expect(page.getByText('发布操作已确认。可在 Agent 设置中查看和撤销技能。')).toBeVisible();
    await page.getByRole('button', { name: '完成', exact: true }).click();
    await page.goto(origin + '/settings?section=agent&returnTo=/agent');
    await expect(page.getByText('preview-code-skill', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '查看 preview-code-skill 详情', exact: true }).click();
    await expect(page.getByText(/固定版本 v2/)).toBeVisible();
    checks.push(
      'real browser unified settings revocation -> same-name explicit reactivation with current revoked revision -> fixed v2 server acknowledgement',
    );
  } else await snap('code-skill-settings');
  if (process.env.DONTS_TEST_CODE_CONFLICT) {
    await page.goto(origin + '/agent?c=' + process.env.DONTS_TEST_CODE_CONFLICT);
    await expect(page.getByText(/其他任务已发布新版本/)).toBeVisible();
    await snap('code-version-conflict');
    await expect(page.getByRole('textbox', { name: '给 Agent 发送消息' })).toBeVisible();
  }
  assert.deepEqual(errors, []);
  await writeFile(
    join(evidence, 'sandbox-browser-report.json'),
    JSON.stringify(
      { checks, pageErrors: errors, screenshots: shots, physicalImeVerified: false, realDeviceVerified: false },
      null,
      2,
    ),
  );
} finally {
  await context.close();
  await browser.close();
}
