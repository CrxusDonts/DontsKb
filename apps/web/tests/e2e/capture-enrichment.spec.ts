import { expect, type Page, test } from '@playwright/test';
import { captureFixture } from '../unit/features/captures/capture-fixture';
test.use({ trace: 'off' });
async function setup(page: Page, unavailable = false) {
  let completed = false,
    started = !unavailable;
  const capture = captureFixture({
    id: '00000000-0000-4000-8000-000000000001',
    displayTitle: '待整理材料',
    userTitle: null,
    enrichment: { status: 'summarizing', title: null, summary: null, errorCode: null },
  });
  const ready = {
    status: 'ready',
    title: '网页主题',
    summary: '网页原文的核心内容',
    errorCode: null,
    result: {
      title: '网页主题',
      summary: '网页原文的核心内容',
      suggestions: ['与已有的技术笔记关联'],
      limitations: '正文已截断，摘要基于保留内容。',
    },
    body: {
      text: '提取的原文内容\n'.repeat(100),
      url: 'https://example.com/article',
      fetchedAt: '2026-10-07T00:00:00Z',
      provider: 'tavily',
      truncated: true,
    },
    updatedAt: '2026-10-07T00:00:00Z',
  };
  await page.addInitScript(() => {
    localStorage.setItem(
      'dontskb:auth:refresh:v1',
      JSON.stringify({ refreshToken: 'fixture-only', refreshExpiresAt: '2099-01-01T00:00:00Z' }),
    );
  });
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/auth/me')) return route.fulfill({ json: { userId: 'actor-1', workspaceId: 'workspace-1' } });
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
    if (path.endsWith('/enrichment/retry')) {
      started = true;
      return route.fulfill({ json: { ...ready, status: 'pending', body: null, result: null } });
    }
    const summary = completed
      ? { status: ready.status, title: ready.title, summary: ready.summary, errorCode: null }
      : started
        ? capture.enrichment
        : { status: 'unavailable', title: null, summary: null, errorCode: 'agent_failed' };
    if (path.endsWith('/enrichment'))
      return route.fulfill({
        json: {
          enrichment: completed
            ? ready
            : {
                ...ready,
                status: started ? 'summarizing' : 'unavailable',
                errorCode: started ? null : 'agent_failed',
                body: null,
                result: null,
              },
        },
      });
    if (path === '/api/v1/captures')
      return route.fulfill({ json: { items: [{ ...capture, enrichment: summary }], nextCursor: null } });
    if (path === `/api/v1/captures/${capture.id}`)
      return route.fulfill({
        json: {
          ...capture,
          displayTitle: completed ? ready.title : capture.displayTitle,
          enrichment: summary,
          documentLinks: [],
        },
      });
    if (path.endsWith('/documents/tree')) return route.fulfill({ json: { items: [] } });
    if (path.endsWith('/preferences'))
      return route.fulfill({
        json: { theme: 'system', readingFont: 'sans', readingWidth: 'standard', initialized: true },
      });
    return route.fulfill({ json: [] });
  });
  return {
    finish: () => {
      completed = true;
    },
  };
}
for (const width of [375, 1440])
  test(`${width}px AI results update without clearing an unsaved note`, async ({ page }, info) => {
    const state = await setup(page);
    await page.setViewportSize({ width, height: 960 });
    await page.goto('/captures/00000000-0000-4000-8000-000000000001');
    await expect(page.getByRole('heading', { level: 1, name: '待整理材料' })).toBeVisible();
    await page.getByRole('textbox', { name: '我的备注' }).fill('我还没有保存的理解');
    state.finish();
    await expect(page.getByText('网页原文的核心内容', { exact: true }).last()).toBeVisible();
    await expect(page.getByRole('textbox', { name: '我的备注' })).toHaveValue('我还没有保存的理解');
    await expect(page.getByText('与已有的技术笔记关联')).toBeVisible();
    await page.getByText('网页正文 · 已截断', { exact: true }).click();
    await expect(page.getByText(/保留前 40,000 字符/)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ animations: 'disabled', path: info.outputPath('capture-ai-detail.png') });
  });

test('retry reactivates an idle detail query and publishes its generated title', async ({ page }) => {
  const state = await setup(page, true);
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto('/captures/00000000-0000-4000-8000-000000000001');
  await expect(page.getByRole('heading', { level: 1, name: '待整理材料' })).toBeVisible();
  await page.getByRole('button', { name: '重试 AI 处理' }).click();
  await expect(page.getByLabel('AI 处理').getByText('正在生成摘要')).toBeVisible();
  state.finish();
  await expect(page.getByRole('heading', { level: 1, name: '网页主题' })).toBeVisible();
});
