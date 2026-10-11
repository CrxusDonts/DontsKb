import { expect, type Page, test } from '@playwright/test';
import type { Capture } from '../../src/features/captures/capture-api';
import type {
  BatchInput,
  MergeInput,
  MergePreview,
  MergeReceipt,
} from '../../src/features/captures/capture-workflow-api';
import { captureFixture } from '../unit/features/captures/capture-fixture';

test.use({ trace: 'off' });
async function setup(page: Page) {
  const cards: Capture[] = Array.from({ length: 4 }, (_, index) =>
    captureFixture({
      id: `00000000-0000-4000-8000-00000000000${index}`,
      displayTitle: `资料 ${index + 1}`,
      rawText: `原文材料 ${index + 1}`,
      kind: 'note',
      sourceUrl: null,
      previewTitle: null,
      previewDescription: null,
      organization: { linkedDocumentCount: 0, generatedDocumentCount: 0, trashedDocumentCount: 0 },
    }),
  );
  const requests: { path: string; body: unknown }[] = [];
  const previews = new Map<string, MergePreview>();
  const receipts = new Map<string, MergeReceipt>();
  const batches = new Map<string, unknown>();
  let loseConfirm = false;
  let loseBatch = false;
  let aiPoll = 0;
  await page.addInitScript(() => {
    localStorage.setItem(
      'dontskb:auth:refresh:v1',
      JSON.stringify({ refreshToken: 'fixture-only', refreshExpiresAt: '2099-01-01T00:00:00Z' }),
    );
    localStorage.setItem('dontskb:page-tree-collapsed', 'false');
  });
  await page.route('**/api/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (request.method() === 'POST') requests.push({ path, body: request.postDataJSON() });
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
    if (path === '/api/v1/captures')
      return route.fulfill({
        json: {
          items: cards.filter(
            card =>
              card.organizationState === (url.searchParams.get('organizationState') ?? 'pending') &&
              (!url.searchParams.get('kind') || card.kind === url.searchParams.get('kind')) &&
              (!url.searchParams.get('source') || card.source === url.searchParams.get('source')),
          ),
          nextCursor: null,
        },
      });
    if (path.endsWith('/documents/tree'))
      return route.fulfill({
        json: {
          items: [
            { id: '00000000-0000-4000-8000-000000000010', title: '研究', parentId: null },
            {
              id: '00000000-0000-4000-8000-000000000011',
              title: '资料',
              parentId: '00000000-0000-4000-8000-000000000010',
            },
          ],
        },
      });
    if (path.endsWith('/captures/merge-preview')) {
      const input = request.postDataJSON() as MergeInput;
      const preview = {
        ...input,
        digest: 'a'.repeat(64),
        markdown: input.items
          .map(
            (item, i) =>
              `## ${i + 1}. ${cards.find(card => card.id === item.id)!.displayTitle}\n\n${cards.find(card => card.id === item.id)!.rawText}`,
          )
          .join('\n\n'),
      };
      previews.set(input.clientOperationId, preview);
      return route.fulfill({ json: preview });
    }
    if (path.endsWith('/captures/merge-confirm')) {
      const input = request.postDataJSON();
      let receipt = receipts.get(input.clientOperationId);
      if (!receipt) {
        const preview = previews.get(input.clientOperationId)!;
        receipt = {
          clientOperationId: input.clientOperationId,
          documentId: 'merged-page',
          webPath: '/documents/merged-page',
          items: preview.items.map(item => {
            const card = cards.find(row => row.id === item.id)!;
            card.organizationState = 'organized';
            card.revision++;
            return { id: card.id, revision: card.revision, organizationState: card.organizationState };
          }),
        };
        receipts.set(input.clientOperationId, receipt);
      }
      if (loseConfirm) {
        loseConfirm = false;
        return route.abort('failed');
      }
      return route.fulfill({ json: receipt });
    }
    if (path.endsWith('/captures/batch')) {
      const input = request.postDataJSON() as BatchInput;
      let receipt = batches.get(input.clientOperationId);
      if (!receipt) {
        receipt = {
          clientOperationId: input.clientOperationId,
          items: input.items.map(item => {
            const card = cards.find(row => row.id === item.id)!;
            if (input.action === 'archive') {
              card.archivedFrom = card.organizationState as 'pending' | 'organized';
              card.organizationState = 'archived';
            } else if (input.action === 'restore') {
              card.organizationState = card.archivedFrom!;
              card.archivedFrom = null;
            } else card.organizationState = 'organized';
            card.revision++;
            return { id: card.id, revision: card.revision, organizationState: card.organizationState };
          }),
        };
        batches.set(input.clientOperationId, receipt);
      }
      if (loseBatch) {
        loseBatch = false;
        return route.abort('failed');
      }
      return route.fulfill({ json: receipt });
    }
    if (path.endsWith('/captures/organization-suggestions')) {
      const { clientOperationId } = request.postDataJSON();
      return route.fulfill({
        json: {
          clientOperationId,
          conversationId: 'conversation-1',
          runId: 'run-1',
          status: 'running',
          markdown: null,
        },
      });
    }
    if (/organization-suggestions\/.+\/adopt$/.test(path)) {
      const id = path.split('/').at(-2)!;
      const preview = {
        ...previews.get(id)!,
        clientOperationId: 'adopted-preview',
        markdown: '## 整理建议\n\nAI 主题结构\n\n# 原始资料\n\n' + previews.get(id)!.markdown,
      };
      previews.set(preview.clientOperationId, preview);
      return route.fulfill({ json: preview });
    }
    if (/organization-suggestions\/.+$/.test(path)) {
      aiPoll++;
      return route.fulfill({
        json: {
          clientOperationId: path.split('/').at(-1),
          conversationId: 'conversation-1',
          runId: 'run-1',
          status: 'completed',
          markdown: '## AI 主题结构\n\n可采用的整理建议',
        },
      });
    }
    const id = path.split('/').at(-1);
    const card = cards.find(row => row.id === id);
    if (card) return route.fulfill({ json: { ...card, documentLinks: [] } });
    return route.fulfill({ json: [] });
  });
  return {
    cards,
    requests,
    receipts,
    loseConfirm: () => {
      loseConfirm = true;
    },
    loseBatch: () => {
      loseBatch = true;
    },
    aiPoll: () => aiPoll,
  };
}
const choose = async (page: Page, count = 2) => {
  for (let index = 1; index <= count; index++)
    await page.getByRole('checkbox', { name: `选择卡片：资料 ${index}`, exact: true }).check();
  const button = page.getByRole('button', { name: '整理选中', exact: true });
  if (await button.isVisible()) await button.click();
};
for (const width of [320, 375, 768, 1024, 1440])
  test(`${width}px native workbench selection, merge preview and retained result`, async ({ page }, info) => {
    const state = await setup(page);
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: width === 375 ? 'dark' : 'light' });
    await page.goto('/captures');
    await choose(page);
    await expect(page.getByRole('heading', { name: '整理 2 张卡片' })).toBeVisible();
    await page.getByRole('button', { name: '合并为一个页面' }).click();
    await page.getByRole('textbox', { name: '整理页面标题' }).fill('可用的知识');
    await page.getByRole('button', { name: '下移 资料 1', exact: true }).click();
    await page.getByRole('button', { name: '预览原文合并' }).click();
    await expect(page.getByRole('heading', { name: '确认整理页' })).toBeVisible();
    await expect(page.getByRole('button', { name: '移出 资料 1', exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: '下移 资料 2', exact: true })).toBeDisabled();
    await expect(
      page.getByRole('complementary', { name: '整理操作与详情' }).getByText('原文材料 1', { exact: true }),
    ).toBeVisible();
    expect(state.receipts.size).toBe(0);
    const preview = state.requests.find(row => row.path.endsWith('/merge-preview'))!.body as MergeInput;
    expect(preview.items.map(item => item.id)).toEqual([state.cards[1]!.id, state.cards[0]!.id]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ animations: 'disabled', path: info.outputPath('workbench-preview.png') });
    await page.getByRole('button', { name: '确认生成页面', exact: true }).click();
    await expect(page.getByRole('link', { name: '打开整理页面 →' })).toHaveAttribute('href', '/documents/merged-page');
    await page.getByRole('button', { name: '继续整理' }).click();
    await expect(page.getByRole('link', { name: '打开卡片：资料 3' })).toBeVisible();
  });
test('unknown batch outcome keeps the exact operation and frozen versions until replay', async ({ page }) => {
  const state = await setup(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/captures');
  await choose(page);
  state.loseBatch();
  await page.getByRole('button', { name: '归档选中卡片' }).click();
  await expect(page.getByRole('button', { name: '重试同一操作' })).toBeVisible();
  await expect(page.getByRole('button', { name: '返回卡片流' })).toBeDisabled();
  await page.getByRole('button', { name: '重试同一操作' }).click();
  await expect(page.getByText('2 张卡片已归档。')).toBeVisible();
  const bodies = state.requests.filter(row => row.path.endsWith('/batch')).map(row => row.body);
  expect(bodies).toHaveLength(2);
  expect(bodies[1]).toEqual(bodies[0]);
  await page.getByRole('combobox', { name: '整理状态', exact: true }).click();
  await page.getByRole('option', { name: '已归档', exact: true }).click();
  await choose(page);
  await page.getByRole('button', { name: '恢复选中卡片' }).click();
  expect(state.cards.slice(0, 2).every(card => card.organizationState === 'pending')).toBe(true);
});
test('unknown merged-page outcome retries the same confirmed preview without a second page', async ({ page }) => {
  const state = await setup(page);
  await page.goto('/captures');
  await choose(page);
  await page.getByRole('button', { name: '合并为一个页面' }).click();
  await page.getByRole('button', { name: '预览原文合并' }).click();
  state.loseConfirm();
  await page.getByRole('button', { name: '确认生成页面' }).click();
  await expect(page.getByRole('button', { name: '重试同一预览' })).toBeVisible();
  await expect(page.getByRole('button', { name: '返回调整' })).toBeDisabled();
  await page.getByRole('button', { name: '重试同一预览' }).click();
  await expect(page.getByRole('heading', { name: '整理完成' })).toBeVisible();
  expect(state.receipts.size).toBe(1);
  const bodies = state.requests.filter(row => row.path.endsWith('/merge-confirm')).map(row => row.body);
  expect(bodies[1]).toEqual(bodies[0]);
});
test('AI suggestions stay drafts until adopted, previewed and confirmed with original materials', async ({ page }) => {
  const state = await setup(page);
  await page.goto('/captures');
  await choose(page);
  await page.getByRole('button', { name: '合并为一个页面' }).click();
  await page.getByRole('button', { name: '生成 AI 整理建议' }).click();
  await expect(page.getByText('正在生成整理建议…')).toBeVisible();
  await expect(page.getByRole('button', { name: '采用建议并预览' })).toBeVisible();
  expect(state.aiPoll()).toBeGreaterThan(0);
  expect(state.receipts.size).toBe(0);
  await page.getByRole('button', { name: '采用建议并预览' }).click();
  await expect(
    page.getByRole('complementary', { name: '整理操作与详情' }).getByText('原文材料 1', { exact: true }),
  ).toBeVisible();
  await expect(page.getByText('AI 主题结构', { exact: true })).toBeVisible();
  expect(state.receipts.size).toBe(0);
  await page.getByRole('button', { name: '确认生成页面' }).click();
  await expect(page.getByRole('heading', { name: '整理完成' })).toBeVisible();
  await expect(page.getByRole('button', { name: '继续整理' })).toBeEnabled();
  await page.getByRole('button', { name: '继续整理' }).click();
  await expect(page.getByRole('link', { name: '打开卡片：资料 3' })).toBeVisible();
});

test('viewing another card retains checked materials when returning to batch actions', async ({ page }) => {
  await setup(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/captures');
  await choose(page);
  await page.getByRole('link', { name: '打开卡片：资料 3' }).click();
  await expect(page.getByRole('heading', { name: '资料 3', level: 1, exact: true })).toBeVisible();
  await expect(page.locator('input[aria-label="选择卡片：资料 1"]')).toBeChecked();
  await expect(page.locator('input[aria-label="选择卡片：资料 2"]')).toBeChecked();
  await page.getByRole('button', { name: '整理选中', exact: true }).click();
  await expect(page.getByRole('heading', { name: '整理 2 张卡片' })).toBeVisible();
});

test('adopted AI preview can return to editable merge settings', async ({ page }) => {
  await setup(page);
  await page.goto('/captures');
  await choose(page);
  await page.getByRole('button', { name: '合并为一个页面' }).click();
  await page.getByRole('button', { name: '生成 AI 整理建议' }).click();
  await page.getByRole('button', { name: '采用建议并预览' }).click();
  await page.getByRole('button', { name: '返回调整' }).click();
  await expect(page.getByRole('textbox', { name: '整理页面标题' })).toBeEnabled();
});

test('unknown single-card archive replays the frozen command without requiring checked cards', async ({ page }) => {
  const state = await setup(page);
  await page.goto(`/captures/${state.cards[0]!.id}`);
  state.loseBatch();
  await page.getByRole('button', { name: '归档', exact: true }).click();
  await expect(page.getByRole('button', { name: '重试同一操作' })).toBeVisible();
  await page.getByRole('button', { name: '重试同一操作' }).click();
  await expect(page.getByText('1 张卡片已归档。', { exact: true })).toBeVisible();
  const bodies = state.requests.filter(row => row.path.endsWith('/batch')).map(row => row.body);
  expect(bodies).toHaveLength(2);
  expect(bodies[1]).toEqual(bodies[0]);
});

test('switching from a dirty detail to checked materials requires a departure decision', async ({ page }) => {
  await setup(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/captures');
  await choose(page);
  await page.getByRole('link', { name: '打开卡片：资料 3' }).click();
  await page.getByLabel('我的备注').fill('保留未保存的备注');
  await page.getByRole('button', { name: '整理选中', exact: true }).click();
  await expect(page.getByRole('button', { name: '继续编辑', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '继续编辑', exact: true }).click();
  await expect(page.getByLabel('我的备注')).toHaveValue('保留未保存的备注');
});

test('an in-flight workflow command disables detail inputs until its receipt returns', async ({ page }) => {
  const state = await setup(page);
  let release!: () => void;
  const paused = new Promise<void>(resolve => {
    release = resolve;
  });
  await page.route('**/api/v1/captures/batch', async route => {
    await paused;
    await route.fallback();
  });
  await page.goto(`/captures/${state.cards[0]!.id}`);
  await page.getByRole('button', { name: '归档', exact: true }).click();
  await expect(page.getByLabel('我的备注')).toBeDisabled();
  await expect(page.getByLabel('我的标题')).toBeDisabled();
  release();
  await expect(page.getByText('1 张卡片已归档。', { exact: true })).toBeVisible();
});

test('discarding an AI draft releases the selection and permits ordinary merge preview', async ({ page }) => {
  await setup(page);
  await page.goto('/captures');
  await choose(page);
  await page.getByRole('button', { name: '合并为一个页面' }).click();
  await page.getByRole('button', { name: '生成 AI 整理建议' }).click();
  await expect(page.getByRole('button', { name: '采用建议并预览' })).toBeVisible();
  await page.getByRole('button', { name: '放弃此建议', exact: true }).click();
  await page.getByRole('textbox', { name: '整理页面标题' }).fill('手动整理');
  await page.getByRole('button', { name: '预览原文合并' }).click();
  await expect(page.getByRole('heading', { name: '确认整理页' })).toBeVisible();
});

for (const width of [1280, 1440, 1920]) {
  test(`Stitch workbench keeps its inspector proportioned at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 1000 });
    await setup(page);
    await page.goto('/captures');
    await expect(page.getByText('把收集变成知识', { exact: true })).toBeVisible();
    const inspector = page.locator('.capture-workbench-inspector');
    const inspectorBox = (await inspector.boundingBox())!;
    const streamBox = (await page.locator('.capture-workbench-stream').boundingBox())!;
    expect(streamBox.width).toBeCloseTo(((inspectorBox.width + streamBox.width + 48) * 7) / 12 - 24, 0);
    expect(inspectorBox.x - streamBox.x - streamBox.width).toBeCloseTo(24, 0);
    if (width === 1280) {
      expect(streamBox.x).toBe(288);
      expect(streamBox.width).toBeCloseTo(550, 0);
      expect(inspectorBox.width).toBeCloseTo(386, 0);
    }
    expect(await inspector.evaluate(node => parseFloat(getComputedStyle(node).borderTopWidth))).toBe(1);
    expect(await page.locator('.collection-canvas h1').count()).toBe(0);
    const card = page.locator('.capture-card').first();
    expect(await card.evaluate(node => getComputedStyle(node).backgroundColor)).toBe('rgb(255, 255, 255)');
    await page.getByRole('checkbox', { name: '选择卡片：资料 1' }).check();
    await expect(page.getByText('已选择 1 张卡片', { exact: false })).toBeVisible();
    expect(await card.evaluate(node => getComputedStyle(node).backgroundColor)).toBe('rgb(255, 255, 255)');
    expect(await card.evaluate(node => getComputedStyle(node, '::before').width)).toBe('5px');
    expect(await page.locator('.capture-selection-bar').evaluate(node => getComputedStyle(node).position)).toBe(
      'fixed',
    );
    await page.screenshot({ animations: 'disabled', path: info.outputPath(`capture-selected-${width}.png`) });
  });
}

for (const width of [320, 375, 768, 1024, 1440, 1920]) {
  for (const theme of ['light', 'dark']) {
    test(`Pure visual matrix captures ${width}px ${theme}`, async ({ page }, info) => {
      await setup(page);
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme: theme as 'light' | 'dark', reducedMotion: 'reduce' });
      await page.goto('/captures');
      await expect(page.getByRole('link', { name: '打开卡片：资料 1' })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ animations: 'disabled', path: info.outputPath(`captures-${width}-${theme}.png`) });
      await choose(page);
      await expect(page.getByRole('heading', { name: '整理 2 张卡片' })).toBeVisible();
      if (width === 320) {
        await page.evaluate(() => {
          document.documentElement.style.fontSize = '200%';
        });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      }
      await page.screenshot({ animations: 'disabled', path: info.outputPath(`capture-batch-${width}-${theme}.png`) });
    });
  }
}

test('Stitch capture selection remains legible with forced colors and reduced transparency', async ({
  page,
  browserName,
}, info) => {
  test.skip(browserName !== 'chromium', 'Reduced transparency emulation requires Chromium CDP');
  await setup(page);
  await page.goto('/captures');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [
      { name: 'forced-colors', value: 'active' },
      { name: 'prefers-reduced-transparency', value: 'reduce' },
      { name: 'prefers-reduced-motion', value: 'reduce' },
    ],
  });
  await page.getByRole('checkbox', { name: '选择卡片：资料 1', exact: true }).check();
  const toolbar = page.getByRole('group', { name: '批量整理操作' });
  await expect(toolbar).toBeVisible();
  expect(await toolbar.evaluate(node => getComputedStyle(node).backdropFilter)).toBe('none');
  expect(
    await page
      .locator('.capture-card')
      .first()
      .evaluate(node => getComputedStyle(node).outlineWidth),
  ).toBe('2px');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ animations: 'disabled', path: info.outputPath('capture-forced-colors.png') });
});
