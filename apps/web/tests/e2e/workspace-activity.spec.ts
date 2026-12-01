import { expect, type Page, test } from '@playwright/test';
import { deferred } from '../support/deferred';

const today = '2026-12-02';
const summary = {
  from: '2026-11-03',
  to: today,
  editedPages: 18,
  newCaptures: 42,
  activeDays: 16,
  activeConversations: 12,
  modelRequests: 86,
  knownTokens: 1_280_000,
  unknownRequests: 4,
  topModel: 'Gemini 2.5 Pro',
  days: [{ date: today, editedPages: 2, newCaptures: 3, activeConversations: 1 }],
};

async function openHome(page: Page, { failFirst = false }: { failFirst?: boolean } = {}) {
  await page.clock.setFixedTime(new Date(`${today}T12:00:00Z`));
  await page.addInitScript(() => {
    localStorage.setItem(
      `dontskb:backend:session:v1:${encodeURIComponent(location.origin)}`,
      JSON.stringify({
        protocol: 'opaque-bearer-v1',
        origin: location.origin,
        token: 'workspace-activity-fixture',
        expiresAt: '2099-01-01T00:00:00Z',
        user: { id: 'fixture-account', username: 'donts' },
        sessionId: 'workspace-activity-fixture-session',
      }),
    );
  });
  let summaryRequests = 0;
  let currentDate = today;
  const dayPages: number[] = [];
  await page.route('**/api/v1/**', async route => {
    const url = new URL(route.request().url());
    const reply = (data: unknown) => route.fulfill({ json: { code: 'success', desc: '', data } });
    switch (url.pathname) {
      case '/api/v1/workspace/activity': {
        expect(route.request().headers().authorization).toBe('Bearer workspace-activity-fixture');
        expect(url.searchParams.get('timeZone')).toBe('Asia/Shanghai');
        summaryRequests++;
        if (failFirst && summaryRequests === 1) {
          return route.fulfill({ status: 503, json: { code: 'unavailable', desc: '', data: null } });
        }
        const range = url.searchParams.get('range');
        const data = { ...summary, from: currentDate === today ? summary.from : '2026-11-04', to: currentDate };
        if (range === '7d') {
          return reply({
            ...data,
            from: '2026-11-26',
            editedPages: 0,
            newCaptures: 0,
            activeDays: 0,
            activeConversations: 0,
            modelRequests: 4,
            knownTokens: null,
            unknownRequests: 4,
            topModel: 'Gemini 2.5 Pro',
            days: [],
          });
        }
        if (range === 'all') return reply({ ...data, from: '2021-01-01', editedPages: 93 });
        expect(range).toBe('30d');
        return reply(data);
      }
      case '/api/v1/workspace/activity/day': {
        expect(route.request().headers().authorization).toBe('Bearer workspace-activity-fixture');
        expect(url.searchParams.get('timeZone')).toBe('Asia/Shanghai');
        expect(url.searchParams.get('date')).toBe(today);
        const current = Number(url.searchParams.get('page'));
        dayPages.push(current);
        return reply({
          items:
            current === 1
              ? [
                  { kind: 'document', id: 'page-a', title: '今天的文档' },
                  { kind: 'capture', id: 'capture-a', title: '今天的收集' },
                  { kind: 'conversation', id: 'agent-a', title: '今天的会话' },
                  ...Array.from({ length: 47 }, (_, i) => ({ kind: 'document', id: `page-${i}`, title: `页面 ${i}` })),
                ]
              : [{ kind: 'document', id: 'page-b', title: '另一篇文档' }],
          total: 51,
          page: current,
          pageSize: 50,
        });
      }
      case '/api/v1/auth/me':
        return reply({ id: 'fixture-account', username: 'donts' });
      case '/api/v1/settings/preferences':
        return reply({ theme: 'light', documentFont: 'sans', documentWidth: 'standard' });
      case '/api/v1/document-tree':
        return reply([]);
      case '/api/v1/navigation':
        return reply({ recent: [], favorites: [] });
      case '/api/v1/captures/stats':
        return reply({ total: 0, pinned: 0, archived: 0, trashed: 0 });
      default:
        return reply({ items: [] });
    }
  });
  await page.goto('/');
  return { dayPages, setCurrentDate: (date: string) => (currentDate = date) };
}

test.use({ timezoneId: 'Asia/Shanghai' });

test('workspace activity retries, selects a shared date, and fetches paged links on demand', async ({ page }) => {
  const { dayPages } = await openHome(page, { failFirst: true });
  const activity = page.getByRole('region', { name: '工作区活动' });
  await expect(activity.getByRole('button', { name: '30 天' })).toHaveAttribute('aria-pressed', 'true');
  await expect(activity.getByRole('alert')).toBeVisible();
  await activity.getByRole('button', { name: '重试加载活动' }).click();
  await expect(activity.getByText('1.28M')).toBeVisible();
  await expect(activity.getByText(/常用模型 Gemini 2.5 Pro.*4 次请求用量未知/)).toBeVisible();
  const dates = activity.getByRole('group', { name: '按日期查看工作区活动' });
  const selected = dates.getByRole('button', { name: /^2026 年 12 月 2 日/ });
  await expect(dates.getByRole('button')).toHaveCount(30);
  await expect(selected).toHaveAttribute('aria-pressed', 'true');
  await selected.focus();
  await selected.press('ArrowLeft');
  const yesterday = dates.getByRole('button', { name: /^2026 年 12 月 1 日/ });
  await expect(yesterday).toBeFocused();
  await expect(yesterday).toHaveAttribute('aria-pressed', 'true');
  await expect(activity.getByText('当天没有活动')).toBeVisible();
  await yesterday.press('ArrowRight');
  expect(dayPages).toEqual([]);
  const detail = activity.getByRole('button', { name: '查看当天' });
  await detail.click();
  const dialog = page.getByRole('dialog', { name: '12 月 2 日的活动' });
  await expect(dialog.getByRole('link', { name: /今天的文档/ })).toHaveAttribute('href', '/documents/page-a');
  await expect(dialog.getByRole('link', { name: /今天的收集/ })).toHaveAttribute('href', '/captures/capture-a');
  await expect(dialog.getByRole('link', { name: /今天的会话/ })).toHaveAttribute('href', '/agent?c=agent-a');
  await dialog.getByRole('button', { name: '下一页' }).click();
  await expect(dialog.getByRole('link', { name: /另一篇文档/ })).toBeVisible();
  expect(dayPages).toEqual([1, 2]);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(detail).toBeFocused();
  await activity.getByRole('button', { name: '7 天' }).click();
  await expect(activity.getByText('未知', { exact: true })).toBeVisible();
  await expect(dates.getByRole('button')).toHaveCount(7);
});

test('the home uses a bounded date window and stacks cards on phones', async ({ page }) => {
  await openHome(page);
  const activity = page.getByRole('region', { name: '工作区活动' });
  const dates = activity.getByRole('group', { name: '按日期查看工作区活动' });
  const writing = page.getByRole('region', { name: '继续写作' });
  const captures = page.getByRole('region', { name: '待整理收集' });
  await expect(dates.getByRole('button')).toHaveCount(30);
  expect((await writing.boundingBox())!.y).toBeCloseTo((await captures.boundingBox())!.y, 0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(dates.getByRole('button')).toHaveCount(7);
  expect((await writing.boundingBox())!.x).toBeCloseTo((await captures.boundingBox())!.x, 0);
  expect((await writing.boundingBox())!.y).toBeLessThan((await captures.boundingBox())!.y);
  await activity.getByRole('button', { name: '上一组日期' }).click();
  await expect(dates.getByRole('button', { name: /^2026 年 11 月 25 日/ })).toHaveAttribute('aria-pressed', 'true');
  await activity.getByRole('button', { name: '下一组日期' }).click();
  await expect(dates.getByRole('button', { name: /^2026 年 12 月 2 日/ })).toHaveAttribute('aria-pressed', 'true');
  await activity.getByRole('button', { name: '全部' }).click();
  await expect(activity.getByRole('button', { name: '全部' })).toHaveAttribute('aria-pressed', 'true');
  await expect(dates.getByRole('button')).toHaveCount(7);
  await activity.getByRole('button', { name: '上一组日期' }).click();
  await expect(dates.getByRole('button', { name: /^2026 年 11 月 25 日/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('returning after midnight updates the overview, greeting and default selected day', async ({ page }) => {
  const { setCurrentDate } = await openHome(page);
  const activity = page.getByRole('region', { name: '工作区活动' });
  const dates = activity.getByRole('group', { name: '按日期查看工作区活动' });
  await expect(dates.getByRole('button', { name: /^2026 年 12 月 2 日/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('12 月 2 日 · 星期三')).toBeVisible();

  setCurrentDate('2026-12-03');
  await page.clock.setFixedTime(new Date('2026-12-02T16:01:00Z'));
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));

  await expect(dates.getByRole('button', { name: /^2026 年 12 月 3 日/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('12 月 3 日 · 星期四')).toBeVisible();
});

test('a late response for an earlier range cannot replace the active calendar', async ({ page }) => {
  await openHome(page);
  const activity = page.getByRole('region', { name: '工作区活动' });
  const dates = activity.getByRole('group', { name: '按日期查看工作区活动' });
  await expect(dates.getByRole('button')).toHaveCount(30);
  const hold = deferred<void>();
  const started = deferred<void>();
  await page.route('**/api/v1/workspace/activity?*', async route => {
    if (new URL(route.request().url()).searchParams.get('range') !== '7d') return route.fallback();
    started.resolve();
    await hold.promise;
    await route.fallback();
  });

  try {
    await activity.getByRole('button', { name: '7 天' }).click();
    await started.promise;
    await expect(activity.getByRole('status', { name: '正在加载工作区活动' })).toBeVisible();
    await activity.getByRole('button', { name: '全部' }).click();
    await expect(activity.getByText('93', { exact: true })).toBeVisible();
  } finally {
    hold.resolve();
  }
  await expect(dates.getByRole('button')).toHaveCount(30);
  await expect(activity.getByRole('button', { name: '全部' })).toHaveAttribute('aria-pressed', 'true');
});
