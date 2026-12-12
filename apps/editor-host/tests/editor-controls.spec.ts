import { expect, type Page, test } from '@playwright/test';

const editorEntry = new URL('../../flutter_client/assets/editor/index.html', import.meta.url).href;
const firstBlock = '7c41b335-ff82-488b-b3cc-58aae63ba225';

async function openDocument(page: Page, { readOnly = false, texts = ['Alpha alpha Alpha'] } = {}) {
  await page.goto(editorEntry);
  await page.waitForFunction(() => typeof window.dontskbReceive === 'function');
  await page.evaluate(
    ({ readOnly, texts, firstBlock }) => {
      window.dontskbReceive({
        type: 'open',
        session: 'test',
        readOnly,
        content: {
          type: 'doc',
          content: texts.map((text, index) => ({
            type: 'paragraph',
            attrs: { blockId: index === 0 ? firstBlock : `paragraph-${index}` },
            ...(text ? { content: [{ type: 'text', text }] } : {}),
          })),
        },
      });
    },
    { readOnly, texts, firstBlock },
  );
}

for (const width of [375, 1280]) {
  test(`resume writing after the active match at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 720 });
    await openDocument(page);
    const body = page.locator('.tiptap');
    const query = page.getByRole('textbox', { name: '查找', exact: true });
    const edit = page.getByRole('button', { name: '在此编辑' });
    await body.press('ControlOrMeta+f');
    await expect(edit).toBeDisabled();
    await query.fill('Alpha');
    await query.press('Enter');
    await expect(page.getByLabel('查找结果')).toHaveText('2 / 3');
    await query.dispatchEvent('compositionstart');
    await query.press('ControlOrMeta+Enter');
    await expect(query).toBeFocused();
    await query.dispatchEvent('compositionend');
    await expect(page.getByLabel('查找结果')).toHaveText('2 / 3');
    await expect(edit).toBeInViewport();
    if (width < 640) await edit.click();
    else await query.press('ControlOrMeta+Enter');
    await expect(query).toBeHidden();
    await expect(body).toBeFocused();
    await page.keyboard.insertText('补充');
    await expect(body).toHaveText('Alpha alpha补充 Alpha');
    await body.press('ControlOrMeta+z');
    await expect(body).toHaveText('Alpha alpha Alpha');
  });
}

test.describe('narrow find controls', () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 530 } });
  test('keeps actions visible and names empty replacements as deletions', async ({ page }) => {
    await openDocument(page, { texts: ['Alpha + Alpha'] });
    const body = page.locator('.tiptap');
    await body.press('ControlOrMeta+f');
    const panel = page.getByRole('region', { name: '查找与替换' });
    await page.getByRole('textbox', { name: '查找', exact: true }).fill('Alpha');
    await expect(page.getByRole('button', { name: '删除当前' })).toBeVisible();
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await expect(page.getByRole('button', { name: '在此编辑' })).toBeInViewport({ ratio: 1 });
    await page.getByRole('button', { name: '全部删除' }).tap();
    await expect(body).toHaveText(' + ');
    await expect(panel).toContainText('已删除 2 处，可撤销');
    await page.getByRole('button', { name: '关闭查找替换' }).tap();
    await body.press('ControlOrMeta+z');
    await expect(body).toHaveText('Alpha + Alpha');
  });
});

test('search navigates matches and replace-all has a single undo', async ({ page }) => {
  await openDocument(page);
  const body = page.locator('.tiptap');
  const query = page.getByRole('textbox', { name: '查找', exact: true });
  const result = page.getByLabel('查找结果');
  await body.focus();
  await body.press('Meta+f');
  await expect(query).toBeFocused();
  await query.fill('Alpha');
  await expect(result).toHaveText('1 / 3');
  await query.press('Enter');
  await expect(result).toHaveText('2 / 3');
  await query.press('Shift+Enter');
  await expect(result).toHaveText('1 / 3');
  await page.getByRole('checkbox', { name: '区分大小写' }).check();
  await expect(result).toHaveText('1 / 2');
  await page.getByRole('textbox', { name: '替换为' }).fill('Delta');
  await page.getByRole('button', { name: '全部替换' }).click();
  await expect(body).toHaveText('Delta alpha Delta');
  await expect(body.locator('p')).toHaveAttribute('data-blockid', firstBlock);
  await page.getByRole('button', { name: '关闭查找替换' }).click();
  await expect(body).toBeFocused();
  await body.press('ControlOrMeta+z');
  await expect(body).toHaveText('Alpha alpha Alpha');
});

for (const reducedMotion of ['reduce', 'no-preference'] as const) {
  test(`search keeps the controls and the active line visible in long documents with ${reducedMotion} motion`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion });
    await page.setViewportSize({ width: 375, height: 700 });
    await openDocument(page, {
      texts: ['起点', ...Array.from({ length: 36 }, (_, i) => `第 ${i} 段`), '落点 A', '落点 B'],
    });
    const body = page.locator('.tiptap');
    const query = page.getByRole('textbox', { name: '查找', exact: true });
    await body.focus();
    await body.press('ControlOrMeta+f');
    await query.fill('落点');
    const hit = body.locator('.find-and-replace-result-current');
    expect(await hit.evaluate(el => el.getAnimations().some(a => a.id === 'kb-find-arrival'))).toBe(false);
    await query.press('Enter');
    expect(await hit.evaluate(el => el.getAnimations().some(a => a.id === 'kb-find-arrival'))).toBe(
      reducedMotion === 'no-preference',
    );
    await expect(query).toBeFocused();
    await expect(query).toBeInViewport();
    await expect(hit).toBeInViewport();
    const panel = (await page.getByRole('region', { name: '查找与替换' }).boundingBox())!;
    expect((await hit.boundingBox())!.y).toBeGreaterThan(panel.y + panel.height);
    await query.press('Escape');
    await expect(body).toBeFocused();
  });
}

test('the host cannot open a writable search panel in a read-only session', async ({ page }) => {
  await openDocument(page, { readOnly: true });
  expect(await page.evaluate(() => window.dontskbReceive({ type: 'openFindReplace', session: 'test' }))).toBe(false);
  await expect(page.getByRole('textbox', { name: '查找', exact: true })).toBeHidden();
});

test('opening search from the host focuses the query and uses the editor selection', async ({ page }) => {
  await openDocument(page, { texts: ['Alpha', 'Beta'] });
  const body = page.locator('.tiptap');
  await body
    .locator('p')
    .first()
    .dblclick({ position: { x: 12, y: 12 } });
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('Alpha');

  const open = (session: string) =>
    page.evaluate(session => window.dontskbReceive({ type: 'openFindReplace', session }), session);
  const query = page.getByRole('textbox', { name: '查找', exact: true });
  expect(await open('previous')).not.toBe(true);
  await expect(query).toBeHidden();
  expect(await open('test')).toBe(true);
  await expect(query).toBeFocused();
  await expect(query).toHaveValue('Alpha');
  await query.press('Escape');
  await expect(body).toBeFocused();
});

test('outline can reveal a block while preserving selection and document content', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 320 });
  const texts = Array.from({ length: 30 }, (_, index) => `段落 ${index}`);
  await openDocument(page, { texts });
  const body = page.locator('.tiptap');
  await body.focus();
  const before = await page.evaluate(() => {
    const selection = getSelection();
    return { text: selection?.anchorNode?.textContent, offset: selection?.anchorOffset };
  });
  const target = body.locator('[data-blockid="paragraph-25"]');
  await expect(target).not.toBeInViewport();
  await page.evaluate(() => window.dontskbReceive({ type: 'focusBlock', session: 'test', blockId: 'paragraph-25' }));
  await expect(target).toBeInViewport();
  await expect(body.locator('p')).toHaveText(texts);
  const after = await page.evaluate(() => {
    const selection = getSelection();
    return { text: selection?.anchorNode?.textContent, offset: selection?.anchorOffset };
  });
  expect(after).toEqual(before);
});

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`block menu movement keeps the caret and indicates the destination with ${reducedMotion} motion`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion });
    await openDocument(page, { texts: ['First', 'Middle', 'Last'] });
    const body = page.locator('.tiptap');
    const moved = body.locator('[data-blockid="paragraph-1"]');
    const caret = () =>
      page.evaluate(() => {
        const selection = getSelection();
        return [
          selection?.anchorNode?.parentElement?.closest('[data-blockid]')?.getAttribute('data-blockid'),
          selection?.anchorOffset,
        ];
      });
    await moved.click();
    await page.keyboard.press('End');
    const before = await caret();
    expect(before).toEqual(['paragraph-1', 6]);
    await page.locator('#block-menu-toggle').click();
    await page.getByRole('button', { name: '下移块', exact: true }).click();
    await expect(body.locator(':scope > p')).toHaveText(['First', 'Last', 'Middle']);
    await expect(moved).toHaveClass(/block-move-target/);
    await expect(moved).toHaveCSS('outline-style', 'solid');
    await expect(moved).toHaveCSS('animation-name', reducedMotion === 'reduce' ? 'none' : 'block-move-arrival');
    expect(await caret()).toEqual(before);
    await page.keyboard.press('ControlOrMeta+z');
    await expect(body.locator(':scope > p')).toHaveText(['First', 'Middle', 'Last']);
    await expect(body.locator('.block-move-target')).toHaveCount(0);
  });
}

test('title handoff moves focus to the first editable position in the current session', async ({ page }) => {
  await openDocument(page, { texts: ['第一段', '第二段'] });
  const title = page.locator('#focus-test-title');
  await page.evaluate(() => {
    const field = document.createElement('input');
    field.id = 'focus-test-title';
    document.body.prepend(field);
    field.focus();
  });
  const request = (session: string) =>
    page.evaluate(session => window.dontskbReceive({ type: 'focusBody', session }), session);
  expect(await request('previous')).not.toBe(true);
  await expect(title).toBeFocused();
  expect(await request('test')).toBe(true);
  const body = page.locator('.tiptap');
  await expect(body).toBeFocused();
  await page.keyboard.insertText('正文开头：');
  await expect(body.locator('p')).toHaveText(['正文开头：第一段', '第二段']);
  await expect(body.locator('p').first()).toHaveAttribute('data-blockid', firstBlock);
  await title.focus();
  await page.evaluate(() => window.dontskbReceive({ type: 'snapshot', session: 'test', requestId: 1, freeze: true }));
  expect(await request('test')).toBe(false);
  await expect(title).toBeFocused();
});

test('table operations add rows and columns, toggle headers and undo a deletion', async ({ page }) => {
  await openDocument(page);
  await page.locator('.tiptap').focus();
  await page.getByRole('button', { name: '表格', exact: true }).click();
  const table = page.locator('.tiptap table');
  await table.locator('tr').first().locator('th').first().click();
  const toolbar = page.getByRole('group', { name: '表格操作' });
  await toolbar.getByRole('button', { name: '下方插入行' }).click();
  await expect(table.locator('tr')).toHaveCount(4);
  await toolbar.getByRole('button', { name: '右侧插入列' }).click();
  await expect(table.locator('tr').first().locator('th, td')).toHaveCount(4);
  const more = toolbar.getByText('更多', { exact: true });
  await more.click();
  await toolbar.getByRole('button', { name: '切换表头行' }).click();
  await expect(table.locator('tr').first().locator('th')).toHaveCount(0);
  await more.click();
  await toolbar.getByRole('button', { name: '删除表格', exact: true }).click();
  await expect(table).toHaveCount(0);
  await page.locator('.tiptap').press('ControlOrMeta+z');
  await expect(table.locator('tr')).toHaveCount(4);
});

test('block actions preserve identity when converting or moving an existing block', async ({ page }) => {
  await openDocument(page, { texts: ['原段落', '第二段'] });
  const body = page.locator('.tiptap');
  await body.getByText('第二段').click();
  const actions = page.getByRole('button', { name: '块操作' });
  await actions.click();
  await page.getByRole('button', { name: '二级标题' }).click();
  const heading = body.getByRole('heading', { name: '第二段', level: 2 });
  await expect(heading).toHaveAttribute('data-blockid', 'paragraph-1');
  await actions.click();
  await page.getByRole('button', { name: '上移块' }).click();
  await expect(body.locator(`[data-blockid="${firstBlock}"], [data-blockid="paragraph-1"]`)).toHaveText([
    '第二段',
    '原段落',
  ]);
  await actions.click();
  await page.getByRole('button', { name: '复制块' }).click();
  await expect(body.getByRole('heading', { name: '第二段', level: 2 })).toHaveCount(2);
  await expect(body.locator('[data-blockid="paragraph-1"]')).toHaveCount(1);
});

for (const [query, label, language] of [
  ['chart', '数据图表', 'dontskb-chart'],
  ['metrics', '指标卡', 'dontskb-metrics'],
  ['timeline', '时间线', 'dontskb-timeline'],
  ['tabs', '分栏视图', 'dontskb-tabs'],
]) {
  test(`native slash command creates ${language} with its original block identity`, async ({ page }) => {
    await openDocument(page, { texts: [''] });
    const body = page.locator('.tiptap');
    await body.click();
    await page.keyboard.type('/' + query);
    const option = page.getByRole('option', { name: new RegExp(label!) });
    await expect(option).toBeVisible();
    if (query === 'metrics') await page.keyboard.press('Enter');
    else await option.click();
    const block = body.locator(`[data-language="${language}"][data-blockid="${firstBlock}"]`);
    await expect(block).toHaveCount(1);
    expect(JSON.parse((await block.locator('code').textContent()) ?? '')).toEqual(expect.any(Object));
    await body.press('ControlOrMeta+z');
    await expect(body.locator('p').first()).toHaveAttribute('data-blockid', firstBlock);
  });
}
