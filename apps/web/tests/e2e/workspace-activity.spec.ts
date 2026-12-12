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

async function openHome(
  page: Page,
  {
    failFirst = false,
    longTitles = false,
    summaryFields = {},
    theme = 'light',
  }: {
    failFirst?: boolean;
    longTitles?: boolean;
    summaryFields?: Record<string, unknown>;
    theme?: 'light' | 'dark';
  } = {},
) {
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
  let newCard: { id: string; kind: string; rawText: string; createdAt: string; tags: never[] } | undefined;
  let currentDate = today;
  const dayPages: number[] = [];
  const documentTitle = 'Workspace activity and model usage '.repeat(5).trim();
  const parentTitle = 'ArchitectureDesignNotes'.repeat(8);
  const captureTitle = 'A reference with a long title for later '.repeat(4).trim();
  const timestamp = '2026-10-14T10:00:00Z';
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
        const data = {
          ...summary,
          ...summaryFields,
          from: currentDate === today ? summary.from : '2026-11-04',
          to: currentDate,
        };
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
        return reply({ theme, documentFont: 'sans', documentWidth: 'standard' });
      case '/api/v1/document-tree':
        return reply(
          longTitles
            ? [
                { id: 'parent', title: parentTitle, parentId: null, position: 0 },
                { id: 'long-page', title: documentTitle, parentId: 'parent', position: 0 },
              ]
            : [],
        );
      case '/api/v1/navigation':
        return reply({
          recent: longTitles
            ? [{ id: 'long-page', title: documentTitle, updatedAt: timestamp, visitedAt: today + 'T11:57:00Z' }]
            : [],
          favorites: [],
        });
      case '/api/v1/captures':
        if (route.request().method() === 'POST') {
          const { rawText } = route.request().postDataJSON();
          newCard = { id: 'created', kind: 'note', rawText, createdAt: today + 'T12:00:00Z', tags: [] };
          return reply({ id: newCard.id, capture: newCard });
        }
        expect(url.searchParams.get('view')).toBe('recent');
        expect(url.searchParams.get('limit')).toBe('3');
        if (newCard) return reply({ items: [newCard], nextCursor: null });
        return reply({
          items: longTitles
            ? [{ id: 'long-capture', kind: 'link', title: captureTitle, createdAt: timestamp, tags: [] }]
            : [],
          nextCursor: null,
        });
      case '/api/v1/captures/stats':
        return reply({ total: newCard || longTitles ? 1 : 0, pinned: 0, archived: 0, trashed: 0 });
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
  await expect(activity.getByText('已记录 Token')).toBeVisible();
  await expect(activity.getByText('1.28M')).toBeVisible();
  await expect(activity.getByText('常用模型 Gemini 2.5 Pro')).toBeVisible();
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
  await expect(activity.getByText(/Token|未知/)).toHaveCount(0);
  await expect(dates.getByRole('button')).toHaveCount(7);
});

test('the home uses a bounded date window and stacks cards on phones', async ({ page }) => {
  await openHome(page);
  const activity = page.getByRole('region', { name: '工作区活动' });
  const dates = activity.getByRole('group', { name: '按日期查看工作区活动' });
  const writing = page.getByRole('region', { name: '继续写作' });
  const captures = page.getByRole('region', { name: '最近收集' });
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

test('long recent titles and ancestor paths stay within the writing column', async ({ page }) => {
  await openHome(page, { longTitles: true });
  const writing = page.getByRole('region', { name: '继续写作' });
  const captures = page.getByRole('region', { name: '最近收集' });
  const panel = writing.locator('[data-slot="list-panel"]');
  const card = writing.getByRole('button', { name: /Workspace activity and model usage/ });
  const capture = captures.getByRole('link', { name: /A reference with a long title/ });
  await expect(card).toBeVisible();
  await expect(capture).toBeVisible();

  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await card.scrollIntoViewIfNeeded();
    const sectionBox = (await writing.boundingBox())!;
    const cardBox = (await card.boundingBox())!;
    const captureBox = (await capture.boundingBox())!;
    const panelBox = (await panel.boundingBox())!;
    expect(panelBox.x + panelBox.width, `writing panel edge at ${width}px`).toBeCloseTo(
      sectionBox.x + sectionBox.width,
      0,
    );
    // The button fills the panel's content box, inside its glass border.
    const border = await panel.evaluate(element => parseFloat(getComputedStyle(element).borderRightWidth));
    expect(cardBox.x + cardBox.width).toBeCloseTo(panelBox.x + panelBox.width - border, 0);
    expect(await panel.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    if (width >= 1024) {
      expect(cardBox.x + cardBox.width).toBeLessThan(captureBox.x);
    } else {
      expect(cardBox.y + cardBox.height).toBeLessThan(captureBox.y);
      expect(captureBox.x + captureBox.width).toBeLessThanOrEqual(width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
    await expect(card.locator('time')).toBeInViewport({ ratio: 1 });
  }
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

test('recorded tokens reflect the selected range, including a measured zero', async ({ page }) => {
  await openHome(page, { summaryFields: { unknownRequests: 0 } });
  const activity = page.getByRole('region', { name: '工作区活动' });
  await expect(activity.getByText('已记录 Token')).toBeVisible();
  await expect(activity.getByText('1.28M')).toBeVisible();
  await page.route('**/api/v1/workspace/activity?*', route =>
    route.fulfill({
      json: {
        code: 'success',
        desc: '',
        data: {
          ...summary,
          knownTokens: 0,
          modelRequests: 0,
          unknownRequests: 0,
          topModel: null,
        },
      },
    }),
  );
  await activity.getByRole('button', { name: '全部' }).click();
  await expect(
    activity
      .locator('div')
      .filter({ has: page.locator('> dt', { hasText: '已记录 Token' }) })
      .locator('dd'),
  ).toHaveText('0');
  await expect(activity.getByText(/常用模型/)).toHaveCount(0);
});

test('missing fields are omitted while measured daily counts remain visible', async ({ page }) => {
  await openHome(page, {
    summaryFields: {
      editedPages: null,
      newCaptures: null,
      activeDays: null,
      activeConversations: 0,
      modelRequests: null,
      knownTokens: 42,
      unknownRequests: null,
      topModel: null,
      days: [{ date: today, editedPages: 0, activeConversations: 1 }],
    },
  });
  const activity = page.getByRole('region', { name: '工作区活动' });
  await expect(activity.getByRole('heading', { name: 'Agent 用量' })).toBeVisible();
  await expect(activity.getByRole('heading', { name: '写作与收集' })).toHaveCount(0);
  await expect(activity.getByText(/未知|NaN|模型请求尝试|常用模型/)).toHaveCount(0);
  await expect(activity.getByText('已记录 Token')).toBeVisible();
  await expect(activity.getByText('42', { exact: true })).toBeVisible();
  await expect(activity.getByText('编辑 0 篇 · 会话 1 个', { exact: true })).toBeVisible();
  await expect(activity.getByRole('button', { name: /^2026 年 12 月 2 日/ })).not.toHaveAccessibleName(/收集/);
});

test('selected date and statistics stay directly above the heatmap on narrow and wide screens', async ({ page }) => {
  await openHome(page, { theme: 'dark' });
  const timeline = page.getByRole('group', { name: '活动轨迹', exact: true });
  const dates = timeline.getByRole('group', { name: '按日期查看工作区活动' });
  for (const width of [1440, 375]) {
    await page.setViewportSize({ width, height: 812 });
    await dates.getByRole('button', { name: /^2026 年 12 月 1 日/ }).click();
    await expect(timeline.locator('time')).toHaveText('12 月 1 日');
    await expect(timeline.getByText('当天没有活动')).toBeInViewport();
    await dates.getByRole('button', { name: /^2026 年 12 月 2 日/ }).click();
    const stats = timeline.getByText('编辑 2 篇 · 收集 3 条 · 会话 1 个');
    await expect(stats).toBeInViewport();
    const summaryBox = (await stats.boundingBox())!;
    const heatmapBox = (await dates.boundingBox())!;
    const totalsBox = (await page.getByRole('group', { name: '所选范围合计' }).boundingBox())!;
    expect(totalsBox.y).toBeGreaterThanOrEqual(heatmapBox.y + heatmapBox.height);
    expect(heatmapBox.y - (summaryBox.y + summaryBox.height)).toBeGreaterThanOrEqual(0);
    expect(heatmapBox.y - (summaryBox.y + summaryBox.height)).toBeLessThan(40);
    await expect(timeline.getByRole('button', { name: '查看当天' })).toBeInViewport();
  }
});

test('failed refreshes retain the last measured summary and allow a retry', async ({ page }) => {
  await openHome(page);
  const activity = page.getByRole('region', { name: '工作区活动' });
  await expect(activity.getByText('编辑 2 篇 · 收集 3 条 · 会话 1 个')).toBeVisible();
  await activity.getByRole('button', { name: '7 天' }).click();
  await expect(activity.getByText('当天没有活动')).toBeVisible();
  await page.route(
    '**/api/v1/workspace/activity?*',
    route => route.fulfill({ status: 503, json: { code: 'unavailable', desc: '', data: null } }),
    { times: 1 },
  );
  await activity.getByRole('button', { name: '30 天' }).click();
  await expect(activity.getByRole('alert')).toContainText('工作区活动刷新失败。');
  await expect(activity.getByText('编辑 2 篇 · 收集 3 条 · 会话 1 个')).toBeVisible();
  await activity.getByRole('button', { name: '重试加载活动' }).click();
  await expect(activity.getByRole('alert')).toHaveCount(0);
});

for (const width of [1280, 390, 320]) {
  test(`home gives actions and the last visit priority over analytics at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 320 ? 640 : 800 });
    await openHome(page, { longTitles: true });
    const writing = page.getByRole('region', { name: '继续写作' });
    const last = writing.getByRole('button', { name: /Workspace activity/ });
    await expect(last).toBeInViewport({ ratio: 1 });
    await expect(last.locator('time')).toHaveText('3 分钟前');
    await expect(page.getByRole('group', { name: '快捷操作' })).toBeInViewport({ ratio: 1 });
    const activity = page.getByRole('region', { name: '工作区活动' });
    expect((await last.boundingBox())!.y).toBeLessThan((await activity.boundingBox())!.y);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

for (const [width, label] of [
  [390, '随手记'],
  [1280, '快速收集'],
] as const) {
  test(`home ${label} keeps the workspace in place and refreshes saved cards at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await openHome(page);
    const trigger = page.getByRole('button', { name: label, exact: true });
    await expect(page.getByText(/暂无收集卡片/)).toBeVisible();
    const ready = deferred<void>();
    await page.route('**/api/v1/auth/me', async route => {
      await ready.promise;
      await route.fallback();
    });
    await trigger.click();
    const dialog = page.getByRole('dialog', { name: '收集', exact: true });
    try {
      await expect(dialog).toBeVisible();
      await expect(page).toHaveURL(/\/$/);
    } finally {
      ready.resolve();
    }
    const input = dialog.getByRole('textbox', { name: '收集内容' });
    await expect(input).toBeFocused();
    await input.fill('重新思考阅读顺序');
    await input.press('Escape');
    await page.getByRole('button', { name: '保留草稿并关闭' }).click();
    await expect(trigger).toBeFocused();
    await trigger.click();
    await expect(input).toHaveValue('重新思考阅读顺序');
    await dialog.getByRole('button', { name: '保存', exact: true }).click();
    await expect(dialog.getByText('内容已放进收集箱')).toBeVisible();
    await dialog.getByRole('button', { name: '关闭收集' }).click();
    await expect(trigger).toBeFocused();
    await expect(page.getByRole('link', { name: /重新思考阅读顺序/ })).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
  });
}

test('home capture and scrim fade out together without flashing back before focus returns', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.setViewportSize({ width: 1280, height: 800 });
  await openHome(page);
  const trigger = page.getByRole('button', { name: '快速收集', exact: true });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: '收集', exact: true });
  await expect(dialog.getByRole('textbox', { name: '收集内容' })).toBeFocused();
  // Stretch the same transition for sampling on busy machines that may skip a 110ms exit.
  await page.addStyleTag({
    content: '[data-slot="dialog-content"], [data-slot="dialog-overlay"] { --kb-dur-fast: 420ms; }',
  });
  const frames = await dialog.evaluate(async element => {
    const overlay = document.querySelector('[data-slot="dialog-overlay"]')!;
    await Promise.all(element.getAnimations().map(animation => animation.finished));
    element.querySelector<HTMLButtonElement>('[aria-label="关闭收集"]')!.click();
    const samples = [];
    const start = performance.now();
    do {
      await new Promise(requestAnimationFrame);
      if (!element.isConnected) break;
      samples.push({
        content: Number(getComputedStyle(element).opacity),
        scrim: Number(getComputedStyle(overlay).opacity),
      });
    } while (performance.now() - start < 1200);
    return samples;
  });
  expect(
    frames.some(({ content, scrim }) => content < 1 && scrim < 1 && content > 0 && scrim > 0),
    JSON.stringify(frames),
  ).toBe(true);
  for (const [i, frame] of frames.entries()) {
    if (i > 0) expect(frame.content).toBeLessThanOrEqual(frames[i - 1]!.content + 0.01);
  }
  await expect(trigger).toBeFocused();
});

test('restoring motion leaves the open capture and home card in place', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1280, height: 800 });
  await openHome(page);
  await page.getByRole('button', { name: '快速收集', exact: true }).click();
  const input = page.getByRole('textbox', { name: '收集内容' });
  await expect(input).toBeFocused();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const active = await page
    .locator('[data-slot="dialog-content"], [data-slot="dialog-overlay"], .kb-panel-enter')
    .evaluateAll(async elements => {
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      return elements.filter(el => el.getAnimations().length).map(el => el.getAttribute('data-slot') ?? 'card');
    });
  expect(active).toEqual([]);
  await expect(input).toBeFocused();

  // Changing the preference during exit must still unmount the modal and release focus.
  await page.addStyleTag({
    content:
      '@media (prefers-reduced-motion: no-preference) { [data-slot="dialog-content"][data-state="closed"] { animation-duration: 5s !important; } }',
  });
  await input.press('Escape');
  await expect(page.locator('[data-slot="dialog-content"]')).toHaveAttribute('data-state', 'closed');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('[data-slot="dialog-content"], [data-slot="dialog-overlay"]')).toHaveCount(0);
  const trigger = page.getByRole('button', { name: '快速收集', exact: true });
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(input).toBeFocused();
  await input.press('Escape');
  await expect(trigger).toBeFocused();
});

test('capture keeps global shortcuts out and returns to the same caret after cancelling a close', async ({ page }) => {
  await openHome(page);
  await page.getByRole('button', { name: '快速收集', exact: true }).click();
  const input = page.getByRole('textbox', { name: '收集内容' });
  await input.fill('原来想法');
  await input.evaluate(el => (el as HTMLTextAreaElement).setSelectionRange(2, 2));
  await input.press('Control+k');
  await expect(page.getByRole('dialog', { name: '命令面板' })).toHaveCount(0);
  await expect(input).toBeFocused();
  await input.press('Escape');
  const leave = page.getByRole('dialog', { name: '有修改尚未保存' });
  await expect(leave).toBeVisible();
  await leave.getByRole('button', { name: '继续收集' }).click();
  await expect(input).toBeFocused();
  await page.keyboard.insertText('的');
  await expect(input).toHaveValue('原来的想法');
});

test('capture ignores Escape during composition, but accepts a subsequent deliberate Escape', async ({ page }) => {
  await openHome(page);
  await page.getByRole('button', { name: '快速收集', exact: true }).click();
  const input = page.getByRole('textbox', { name: '收集内容' });
  await input.fill('记录');
  await input.dispatchEvent('compositionstart');
  await input.press('Escape');
  await input.dispatchEvent('compositionend');
  await input.dispatchEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 229, isComposing: true });
  const leave = page.getByRole('dialog', { name: '有修改尚未保存' });
  await expect(leave).toHaveCount(0);
  await expect(input).toBeFocused();
  await input.press('Escape');
  await expect(leave).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('记录');
});
