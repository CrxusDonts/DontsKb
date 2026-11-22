import { join } from 'node:path';
import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');
for (const scenario of [
  { name: 'desktop-light', theme: 'light', width: 1280 },
  { name: 'narrow-dark', theme: 'dark', width: 560 },
]) {
  test(`saved article, history and settings ${scenario.name}`, async ({ page }, info) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewportSize({ width: scenario.width, height: 800 });
    await page.goto('/tests/e2e/fixtures/agent-followup.html');
    await page.evaluate(theme => (document.documentElement.dataset.theme = theme), scenario.theme);
    const article = page.getByRole('link', { name: 'MySQL 架构简图' });
    await expect(article).toHaveAttribute('href', '/documents/mysql-article');
    await expect(page.getByRole('button', { name: '查看原提案' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '今天', exact: true })).toHaveAttribute('aria-expanded', 'true');
    const yesterday = page.getByRole('button', { name: '昨天', exact: true });
    await expect(yesterday).toHaveAttribute('aria-expanded', 'false');
    await yesterday.click();
    await expect(page.getByRole('button', { name: '历史对话 1' })).toBeVisible();
    await page.reload();
    await page.evaluate(theme => (document.documentElement.dataset.theme = theme), scenario.theme);
    await expect(yesterday).toHaveAttribute('aria-expanded', 'true');
    await yesterday.click();
    await page.getByRole('searchbox').fill('历史对话 1');
    await expect(page.getByRole('button', { name: '历史对话 1' })).toBeVisible();
    await page.getByRole('searchbox').fill('');
    await expect(yesterday).toHaveAttribute('aria-expanded', 'false');
    const more = page.getByRole('button', { name: '文章操作' });
    await more.click();
    await page.getByRole('menuitem', { name: '查看本次变更' }).click();
    await expect(page.getByRole('region', { name: '审阅文章' })).toBeVisible();
    await expect(page.getByLabel('审阅内容')).toContainText('连接管理');
    await page.keyboard.press('Escape');
    await expect(more).toBeFocused();
    await page.screenshot({
      path: process.env.DONTS_TEST_EVIDENCE
        ? join(process.env.DONTS_TEST_EVIDENCE, `${scenario.name}.png`)
        : info.outputPath('agent.png'),
    });
    await page.getByRole('button', { name: '设置', exact: true }).click();
    if (scenario.width < 840) {
      await page.getByRole('combobox', { name: '设置分类' }).click();
      await expect(page.getByRole('option', { name: '回收站' })).toBeVisible();
      await page.keyboard.press('Escape');
    } else {
      await expect(page.getByRole('button', { name: '回收站', exact: true })).toBeVisible();
    }
    await page.getByRole('button', { name: '账户与设置' }).click();
    await page.getByRole('menuitem', { name: '回收站' }).click();
    await expect(page.getByRole('heading', { name: '回收站', exact: true })).toBeVisible();
    if (scenario.width < 840) {
      await expect(page.getByRole('combobox', { name: '设置分类' })).toHaveText('回收站');
    } else {
      await expect(page.getByRole('button', { name: '回收站', exact: true })).toHaveAttribute('aria-current', 'page');
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(false);
    expect(errors).toEqual([]);
  });
}
