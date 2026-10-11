import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      'dontskb:auth:refresh:v1',
      JSON.stringify({
        sessionId: 'nodes-fixture',
        refreshToken: 'fixture-refresh',
        refreshExpiresAt: '2099-01-01T00:00:00Z',
      }),
    ),
  );
  await page.route('**/api/v1/auth/refresh', route =>
    route.fulfill({
      json: {
        tokenType: 'Bearer',
        accessToken: 'fixture-access',
        refreshToken: 'fixture-refresh',
        expiresIn: 900,
        refreshExpiresAt: '2099-01-01T00:00:00Z',
      },
    }),
  );
  await page.route('**/api/v1/assets/config', route =>
    route.fulfill({ json: { directUpload: false, htmlExcludedOrigins: [] } }),
  );
  await page.goto('/tests/e2e/fixtures/nodes-fidelity.html');
  await expect(page.locator('[data-blockid="mermaid"] img')).toBeVisible();
});

const kinds = [
  ['image', '图片'],
  ['drawio', '图表'],
  ['mermaid', 'Mermaid'],
  ['html', 'HTML'],
  ['code', '代码块'],
] as const;

for (const [id, label] of kinds) {
  test(`${label}: sizing includes the whole card and moves the following content`, async ({ page }) => {
    const block = page.locator(`[data-blockid="${id}"]`);
    await block.hover();
    await block.getByLabel(`${label}设置`, { exact: true }).click();
    const settings = block.getByRole('group', { name: `${label}尺寸与对齐` });
    await settings.getByRole('button', { name: '50%', exact: true }).click();
    const height = settings.getByRole('spinbutton', { name: `${label}块高度`, exact: true });
    await height.fill('320');
    await height.press('Enter');
    await block.locator('summary').press('Escape');
    const frame = block.locator('.image-presentation-frame');
    await expect.poll(async () => Math.round((await frame.boundingBox())!.height)).toBe(320);
    const fullWidth = (await block.locator('.image-presentation').boundingBox())!.width;
    expect((await frame.boundingBox())!.width).toBeCloseTo(fullWidth / 2, 0);
    // All visual chrome belongs to the resized rectangle, including image captions and Mermaid's toolbar.
    for (const part of await block
      .locator('.asset-image-caption, .diagram-block-toolbar, .code-block-toolbar, .html-embed-card')
      .all()) {
      const rect = (await part.boundingBox())!;
      const outer = (await frame.boundingBox())!;
      expect(rect.x).toBeGreaterThanOrEqual(outer.x - 1);
      expect(rect.x + rect.width).toBeLessThanOrEqual(outer.x + outer.width + 1);
      expect(rect.y + rect.height).toBeLessThanOrEqual(outer.y + outer.height + 1);
    }
    const before = await block.boundingBox();
    const nextBlock = block.locator('xpath=../following-sibling::*[1]');
    const followingTop = await nextBlock.evaluate(el => el.getBoundingClientRect().y + scrollY);
    const bottom = block.getByRole('button', { name: `拖动调整${label}高度`, exact: true });
    await bottom.focus();
    await bottom.press('ArrowDown');
    await expect.poll(async () => Math.round((await frame.boundingBox())!.height)).toBe(340);
    expect(Math.round((await block.boundingBox())!.height - before!.height)).toBe(20);
    expect(Math.round((await nextBlock.evaluate(el => el.getBoundingClientRect().y + scrollY)) - followingTop)).toBe(
      20,
    );
    await page.getByRole('button', { name: '重新加载文档' }).click();
    await expect.poll(async () => Math.round((await frame.boundingBox())!.height)).toBe(340);
    await block.hover();
    await block.getByLabel(`${label}设置`, { exact: true }).click();
    await settings.getByRole('button', { name: '恢复自动高度', exact: true }).click();
    await expect
      .poll(
        async () =>
          JSON.parse((await page.getByLabel('文档数据').textContent())!).content.find(
            (n: { attrs: { blockId: string } }) => n.attrs.blockId === id,
          ).attrs.blockHeight,
      )
      .toBe(null);
  });
}

for (const viewportWidth of [375, 1280]) {
  test(`small Mermaid keeps its layout settings clickable at ${viewportWidth}px`, async ({ page }) => {
    await page.setViewportSize({ width: viewportWidth, height: 800 });
    const block = page.locator('[data-blockid="mermaid"]');
    const originalIndex = JSON.parse((await page.getByLabel('文档数据').textContent())!).content.findIndex(
      (node: { attrs: { blockId: string } }) => node.attrs.blockId === 'mermaid',
    );
    await block.hover();
    await block.getByLabel('Mermaid设置', { exact: true }).click();
    const panel = block.getByRole('group', { name: 'Mermaid尺寸与对齐' });
    await panel.getByRole('button', { name: '25%', exact: true }).click();
    const preset = panel.getByRole('button', { name: '50%', exact: true });
    await preset.scrollIntoViewIfNeeded();
    await expect
      .poll(() =>
        preset.evaluate(el => {
          const rect = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
        }),
      )
      .toBe(true);
    await preset.click();
    await expect(block.locator('.image-presentation-frame')).toHaveAttribute('style', 'width: 50%;');
    await panel.getByRole('combobox', { name: 'Mermaid对齐' }).click();
    await page.getByRole('option', { name: '居中', exact: true }).click();
    await expect(block.locator('.image-presentation')).toHaveAttribute('data-alignment', 'center');
    await panel.getByRole('button', { name: 'Mermaid上移', exact: true }).click();
    await expect
      .poll(async () =>
        JSON.parse((await page.getByLabel('文档数据').textContent())!).content.findIndex(
          (node: { attrs: { blockId: string } }) => node.attrs.blockId === 'mermaid',
        ),
      )
      .toBe(originalIndex - 1);
  });
}

for (const [id, label] of kinds) {
  test(`${label}: pointer resize saves layout, cancels, reloads and undoes`, async ({ page }) => {
    const block = page.locator(`[data-blockid="${id}"]`);
    const data = page.getByLabel('文档数据');
    const snapshot = async () => JSON.parse((await data.textContent())!);
    const before = await snapshot();
    const handle = block.getByRole('button', { name: `拖动${label}右边调整宽度`, exact: true });
    await handle.scrollIntoViewIfNeeded();
    await handle.hover();
    await expect(handle).toHaveCSS('opacity', '1');
    const box = (await handle.boundingBox())!;
    expect(
      await handle.evaluate(el => {
        const r = el.getBoundingClientRect();
        return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === el;
      }),
    ).toBe(true);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x - 90, box.y + box.height / 2, { steps: 8 });
    // Preview must not generate intermediate document writes.
    expect(await snapshot()).toEqual(before);
    await page.mouse.up();
    await expect
      .poll(
        async () =>
          (await snapshot()).content.find((n: { attrs: { blockId: string } }) => n.attrs.blockId === id).attrs
            .widthPercent,
      )
      .toBeLessThan(100);
    const after = await snapshot();
    const original = before.content.find((n: { attrs: { blockId: string } }) => n.attrs.blockId === id);
    const changed = after.content.find((n: { attrs: { blockId: string } }) => n.attrs.blockId === id);
    expect({ ...changed.attrs, widthPercent: original.attrs.widthPercent }).toEqual(original.attrs);
    expect(changed.content).toEqual(original.content);
    await page.getByRole('button', { name: '撤销测试操作' }).click();
    expect(await snapshot()).toEqual(before);
    await handle.focus();
    await page.keyboard.press('ArrowLeft');
    await expect
      .poll(
        async () =>
          (await snapshot()).content.find((n: { attrs: { blockId: string } }) => n.attrs.blockId === id).attrs
            .widthPercent,
      )
      .toBe(95);
    const saved = await snapshot();
    await handle.scrollIntoViewIfNeeded();
    const nextBox = (await handle.boundingBox())!;
    await page.mouse.move(nextBox.x + nextBox.width / 2, nextBox.y + nextBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(nextBox.x - 80, nextBox.y, { steps: 4 });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    expect(await snapshot()).toEqual(saved);
    await page.getByRole('button', { name: '重新加载文档' }).click();
    await expect(block.locator('.image-presentation-frame')).toHaveAttribute('style', 'width: 95%;');
  });

  test(`${label}: reorder by native drag and buttons preserves the block and is undoable`, async ({ page }) => {
    const block = page.locator(`[data-blockid="${id}"]`);
    const data = page.getByLabel('文档数据');
    await page.setViewportSize({ width: 1280, height: 2600 });
    const before = (await data.textContent())!;
    const ids = () =>
      data.evaluate(el =>
        JSON.parse(el.textContent!).content.map((n: { attrs: { blockId: string } }) => n.attrs.blockId),
      );
    await block.hover();
    await block
      .getByRole('button', { name: `拖动移动${label}`, exact: true })
      .dragTo(page.locator('[data-blockid="intro"]'), { targetPosition: { x: 20, y: 2 } });
    await expect.poll(async () => (await ids()).indexOf(id)).toBe(1);
    const moved = JSON.parse((await data.textContent())!).content.find(
      (n: { attrs: { blockId: string } }) => n.attrs.blockId === id,
    );
    expect(moved).toEqual(
      JSON.parse(before).content.find((n: { attrs: { blockId: string } }) => n.attrs.blockId === id),
    );
    await page.getByRole('button', { name: '撤销测试操作' }).click();
    await expect(data).toHaveText(before);
    const index = JSON.parse(before).content.findIndex((n: { attrs: { blockId: string } }) => n.attrs.blockId === id);
    await block.hover();
    await block.locator('summary').click();
    await block.getByRole('button', { name: `${label}上移`, exact: true }).click();
    await expect.poll(async () => (await ids()).indexOf(id)).toBe(index - 1);
    await page.getByRole('button', { name: '撤销测试操作' }).click();
    await expect(data).toHaveText(before);
    await expect(page.locator('body')).not.toHaveClass(/media-block-dragging/);
  });
}

test('HTML height drag persists once, undo restores and iframe stays interactive', async ({ page }) => {
  const block = page.locator('[data-blockid="html"]');
  await block.scrollIntoViewIfNeeded();
  const frame = block.frameLocator('iframe').frameLocator('iframe');
  await frame.locator('input').focus();
  await page.keyboard.press('ArrowRight');
  const reading = `${await frame.locator('input').inputValue()} ms`;
  await expect(frame.locator('output')).toHaveText(reading);
  const before = (await page.getByLabel('文档数据').textContent())!;
  const handle = block.getByRole('button', { name: '拖动调整HTML高度', exact: true });
  await handle.scrollIntoViewIfNeeded();
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + 100, { steps: 10 });
  await expect(page.getByLabel('文档数据')).toHaveText(before);
  await page.mouse.up();
  await expect
    .poll(
      async () =>
        JSON.parse((await page.getByLabel('文档数据').textContent())!).content.find(
          (n: { type: string }) => n.type === 'htmlEmbed',
        ).attrs.blockHeight,
    )
    .toBeGreaterThan(280);
  await expect(frame.locator('output')).toHaveText(reading);
  await page.getByRole('button', { name: '撤销测试操作' }).click();
  await expect(page.getByLabel('文档数据')).toHaveText(before);
});

for (const [id, label] of kinds) {
  test(`${label}: corner resizes both outer dimensions in one undo step`, async ({ page }) => {
    const block = page.locator(`[data-blockid="${id}"]`);
    const frame = block.locator('.image-presentation-frame');
    const data = page.getByLabel('文档数据');
    const handle = block.getByRole('button', { name: `拖动调整${label}块尺寸`, exact: true });
    await handle.scrollIntoViewIfNeeded();
    const initial = (await data.textContent())!;
    const before = (await frame.boundingBox())!;
    const grip = (await handle.boundingBox())!;
    const direction = (await block.locator('.image-presentation').getAttribute('data-alignment')) === 'right' ? 1 : -1;
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await page.mouse.down();
    await page.mouse.move(grip.x + grip.width / 2 + 100 * direction, grip.y + grip.height / 2 + 100, { steps: 8 });
    await expect(data).toHaveText(initial);
    await page.mouse.up();
    await expect.poll(async () => (await frame.boundingBox())!.width).toBeLessThan(before.width - 80);
    await expect.poll(async () => (await frame.boundingBox())!.height).toBeGreaterThan(before.height + 80);
    await page.getByRole('button', { name: '撤销测试操作' }).click();
    await expect(data).toHaveText(initial);
    await expect.poll(async () => Math.round((await frame.boundingBox())!.height)).toBe(Math.round(before.height));
    await handle.scrollIntoViewIfNeeded();
    const next = (await handle.boundingBox())!;
    await page.mouse.move(next.x + next.width / 2, next.y + next.height / 2);
    await page.mouse.down();
    await page.mouse.move(next.x - 60, next.y + 80, { steps: 4 });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(data).toHaveText(initial);
  });
}

test('narrow layout stays inside the editor and readonly hides adjustment controls', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  for (const id of ['image', 'drawio', 'mermaid', 'html']) {
    const block = page.locator(`[data-blockid="${id}"]`);
    await block.scrollIntoViewIfNeeded();
    // Resize handles straddle the border; measure the visible card, not their intentional hit-area overhang.
    const content = block.locator('.media-block-content');
    expect(await content.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    const row = (await block.boundingBox())!;
    const frame = (await block.locator('.image-presentation-frame').boundingBox())!;
    expect(frame.x).toBeGreaterThanOrEqual(row.x - 1);
    expect(frame.x + frame.width).toBeLessThanOrEqual(row.x + row.width + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.getByRole('button', { name: '切换只读' }).click();
  await expect(page.locator('.image-resize-handle')).toHaveCount(0);
  await expect(page.locator('[data-media-drag-handle]')).toHaveCount(0);
});

test('an in-progress resize cannot write to a replaced target or a readonly document', async ({ page }) => {
  const handle = page.getByRole('button', { name: '拖动图片右边调整宽度', exact: true });
  await handle.scrollIntoViewIfNeeded();
  let box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x - 100, box.y, { steps: 5 });
  // Simulates content arriving while the pointer is held; the gesture itself uses a real pointer.
  await page.getByRole('button', { name: '替换测试目标' }).evaluate((el: HTMLButtonElement) => el.click());
  await expect(page.locator('[data-blockid="replacement-image"] .image-presentation-frame')).toHaveAttribute(
    'style',
    'width: 80%;',
  );
  await page.mouse.up();
  await expect(page.locator('[data-blockid="replacement-image"] .image-presentation-frame')).toHaveAttribute(
    'style',
    'width: 80%;',
  );
  const before = (await page.getByLabel('文档数据').textContent())!;
  await handle.scrollIntoViewIfNeeded();
  box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x - 80, box.y, { steps: 5 });
  await page.getByRole('button', { name: '切换只读' }).evaluate((el: HTMLButtonElement) => el.click());
  await page.mouse.up();
  await expect(page.getByLabel('文档数据')).toHaveText(before);
  await expect(page.locator('[data-blockid="replacement-image"] .image-presentation-frame')).toHaveAttribute(
    'style',
    'width: 80%;',
  );
});

test('settings reopen within a short viewport after editability changes', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 420 });
  const block = page.locator('[data-blockid="image"]');
  await block.hover();
  await block.locator('summary').click();
  await expect(block.locator('.image-settings-panel')).toHaveAttribute('style', /left:/);
  // Simulates a permission change, without an outside click hiding the open-state bug.
  await page.getByRole('button', { name: '切换只读' }).evaluate((el: HTMLButtonElement) => el.click());
  await expect(block.locator('details')).toHaveCount(0);
  await page.getByRole('button', { name: '切换只读' }).evaluate((el: HTMLButtonElement) => el.click());
  await expect(block.locator('details')).not.toHaveAttribute('open');
  await block.locator('summary').scrollIntoViewIfNeeded();
  await block
    .locator('summary')
    .evaluate(el => window.scrollBy(0, el.getBoundingClientRect().bottom - innerHeight + 24));
  await block.hover();
  await block.locator('summary').click();
  const panel = block.locator('.image-settings-panel');
  await expect(panel).toHaveAttribute('style', /left:/);
  await expect
    .poll(async () => {
      const box = (await panel.boundingBox())!;
      return box.y + box.height;
    })
    .toBeLessThanOrEqual(420);
});

test('layout controls take no extra row and remain discoverable by pointer and keyboard', async ({ page }) => {
  const image = page.locator('[data-blockid="image"]');
  await image.scrollIntoViewIfNeeded();
  await page.mouse.move(0, 0);
  const tools = image.getByRole('group', { name: '图片快捷排版' });
  await expect(tools).toHaveCSS('opacity', '0');
  expect(
    await image
      .locator('.image-presentation')
      .evaluate(el =>
        Math.abs(
          el.getBoundingClientRect().height -
            el.querySelector('.image-presentation-frame')!.getBoundingClientRect().height,
        ),
      ),
  ).toBeLessThan(1);
  await image.hover();
  await expect(tools).toHaveCSS('opacity', '1');
  await expect(tools.getByRole('button')).toHaveCount(1);
  const trigger = image.locator('summary');
  await page.mouse.move(0, 0);
  await trigger.focus();
  await expect(tools).toHaveCSS('opacity', '1');
  await page.keyboard.press('Enter');
  await expect(image.getByRole('group', { name: '图片尺寸与对齐' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(image.locator('details')).not.toHaveAttribute('open');
});

test('secondary actions work with keyboard and inside the expanded HTML dialog', async ({ page }) => {
  const mermaid = page.locator('[data-blockid="mermaid"]');
  const trigger = mermaid.getByRole('button', { name: 'Mermaid 更多操作' });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu', { name: 'Mermaid 更多操作' });
  await expect(menu.getByRole('menuitem', { name: '导出 SVG' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('menuitem', { name: '复制代码' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  const html = page.locator('[data-blockid="html"]');
  await html.getByRole('button', { name: '展开 HTML' }).click();
  const dialog = page.getByRole('dialog', { name: /展开 HTML/ });
  await dialog.getByRole('button', { name: 'HTML 更多操作' }).click();
  await dialog.getByRole('menuitem', { name: '暂停预览' }).click();
  await expect(dialog.getByText('预览已暂停', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'HTML 更多操作' }).click();
  await dialog.getByRole('menuitem', { name: '重新运行预览' }).click();
  await expect(dialog.locator('iframe')).toBeVisible();
  await dialog.getByRole('button', { name: '关闭展开 HTML' }).click();
  await expect(dialog).toHaveCount(0);
});

test('minimum media width keeps headers inside the paper', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 900 });
  for (const [id, label] of kinds) {
    const block = page.locator(`[data-blockid="${id}"]`);
    await block.hover();
    await block.locator('summary').click();
    await block.getByRole('spinbutton', { name: `${label}宽度百分比` }).fill('20');
    await page.keyboard.press('Escape');
    await block.locator('.image-presentation-frame').evaluate(el => {
      const ed = el.closest('.document-editor-content') as HTMLElement & { editor: import('@tiptap/react').Editor };
      const id = el.closest('[data-blockid]')!.getAttribute('data-blockid');
      ed.editor.state.doc.descendants((node, pos) => {
        if (node.attrs.blockId === id)
          ed.editor.view.dispatch(
            ed.editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, alignment: 'right' }),
          );
      });
    });
    expect(await block.locator('.media-block-content').evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    expect(await block.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('HTML height accepts sequential typing and saves once on blur', async ({ page }) => {
  const html = page.locator('[data-blockid="html"]');
  await html.hover();
  await html.locator('summary').click();
  const input = html.getByRole('spinbutton', { name: 'HTML块高度' });
  const before = (await page.getByLabel('文档数据').textContent())!;
  await input.focus();
  await page.keyboard.press('Meta+A');
  await input.pressSequentially('600');
  await expect(input).toHaveValue('600');
  await expect(page.getByLabel('文档数据')).toHaveText(before);
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('文档数据')).toContainText('"blockHeight":600');
  await page.getByRole('button', { name: '撤销测试操作' }).click();
  await expect(page.getByLabel('文档数据')).toHaveText(before);
});

for (const viewportWidth of [375, 1280]) {
  test(`whole image frame resizing keeps its caption editable at ${viewportWidth}px`, async ({ page }) => {
    await page.setViewportSize({ width: viewportWidth, height: 800 });
    const image = page.locator('[data-blockid="image"]');
    await image.hover();
    await image.getByLabel('图片设置', { exact: true }).click();
    await image.getByRole('spinbutton', { name: '图片宽度百分比' }).fill('20');
    const height = image.getByRole('spinbutton', { name: '图片块高度' });
    await height.fill('160');
    await height.press('Enter');
    await image.locator('summary').press('Escape');
    const caption = image.getByRole('textbox', { name: '图片说明' });
    await caption.click();
    await caption.press('ControlOrMeta+A');
    await page.keyboard.type('图示 amended');
    await expect(caption).toHaveValue('图示 amended');
    await expect(page.getByLabel('文档数据')).toContainText(' amended');
    expect(Math.round((await image.locator('.image-presentation-frame').boundingBox())!.height)).toBe(160);
  });

  test(`small fixed code and Mermaid remain editable at ${viewportWidth}px`, async ({ page }) => {
    await page.setViewportSize({ width: viewportWidth, height: 800 });
    for (const [id, label] of [
      ['code', '代码块'],
      ['mermaid', 'Mermaid'],
    ] as const) {
      const block = page.locator(`[data-blockid="${id}"]`);
      await block.hover();
      await block.getByLabel(`${label}设置`, { exact: true }).click();
      const panel = block.getByRole('group', { name: `${label}尺寸与对齐` });
      await panel.getByRole('spinbutton', { name: `${label}宽度百分比` }).fill('20');
      const height = panel.getByRole('spinbutton', { name: `${label}块高度` });
      await height.fill('160');
      await height.press('Enter');
      await block.locator('summary').press('Escape');
      if (id === 'mermaid') {
        await block.getByRole('button', { name: 'Mermaid 更多操作' }).click();
        await page.getByRole('menuitem', { name: '查看 Mermaid 源码', exact: true }).click();
      }
      const pre = block.locator('pre');
      await expect(pre).toBeVisible();
      const dimensions = await pre.evaluate(el => ({ height: el.clientHeight, scroll: el.scrollHeight }));
      expect(dimensions.height).toBeGreaterThan(24);
      if (id === 'code') expect(dimensions.scroll).toBeGreaterThan(dimensions.height);
      expect(await block.locator('.media-block-content').evaluate(el => el.scrollHeight <= el.clientHeight + 1)).toBe(
        true,
      );
      await pre.locator('code').click({ position: { x: 8, y: 8 } });
      await page.keyboard.type('edited');
      await expect(page.getByLabel('文档数据')).toContainText('edited');
      if (id === 'mermaid') {
        await block.getByRole('button', { name: 'Mermaid 更多操作' }).click();
        await page.getByRole('menuitem', { name: '查看 Mermaid 图表', exact: true }).click();
        await expect(pre).toBeHidden();
      }
    }
  });
}

test('a short Mermaid block keeps diagram and DSL visible together', async ({ page }) => {
  const block = page.locator('[data-blockid="mermaid"]');
  await block.hover();
  await block.getByLabel('Mermaid设置', { exact: true }).click();
  const height = block.getByRole('spinbutton', { name: 'Mermaid块高度' });
  await height.fill('160');
  await height.press('Enter');
  await block.locator('summary').press('Escape');
  await block.getByRole('button', { name: 'Mermaid 更多操作' }).click();
  await page.getByRole('menuitem', { name: '查看嵌入式 Mermaid DSL 片段', exact: true }).click();
  await expect(block.locator('pre')).toBeVisible();
  expect((await block.locator('img').boundingBox())!.height).toBeGreaterThan(8);
  expect(await block.locator('pre').evaluate(el => el.clientHeight)).toBeGreaterThan(24);
  expect(Math.round((await block.locator('.image-presentation-frame').boundingBox())!.height)).toBe(160);
  const before = await page.getByLabel('文档数据').textContent();
  await block.locator('pre code').click({ position: { x: 8, y: 8 } });
  await page.keyboard.type('X');
  await page.getByRole('button', { name: '撤销测试操作' }).click();
  await expect(page.getByLabel('文档数据')).toHaveText(before!);
});

test('touch layouts keep compact actions visible with full touch targets', async ({ browser }) => {
  const context = await browser.newContext({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 375, height: 812 },
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:8080',
  });
  const page = await context.newPage();
  try {
    await page.route('**/api/v1/assets/config', route =>
      route.fulfill({ json: { directUpload: false, htmlExcludedOrigins: [] } }),
    );
    await page.goto('/tests/e2e/fixtures/nodes-fidelity.html');
    const image = page.locator('[data-blockid="image"]');
    await image.scrollIntoViewIfNeeded();
    const tools = image.getByRole('group', { name: '图片快捷排版' });
    await expect(tools).toHaveCSS('opacity', '1');
    for (const control of [tools.getByRole('button'), tools.locator('summary')]) {
      const box = (await control.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    await tools.locator('summary').tap();
    await expect(image.getByRole('group', { name: '图片尺寸与对齐' })).toBeVisible();
    const panel = image.getByRole('group', { name: '图片尺寸与对齐' });
    await panel.getByRole('spinbutton', { name: '图片宽度百分比' }).fill('20');
    const height = panel.getByRole('spinbutton', { name: '图片块高度' });
    await height.fill('160');
    await height.press('Enter');
    await panel.getByRole('combobox', { name: '图片对齐' }).click();
    await page.getByRole('option', { name: '右对齐', exact: true }).click();
    await image.locator('summary').press('Escape');
    const caption = image.getByRole('textbox', { name: '图片说明' });
    await caption.tap();
    await caption.press('ControlOrMeta+A');
    await page.keyboard.type('touch caption');
    await expect(caption).toHaveValue('touch caption');
    const diagram = page.locator('[data-blockid="drawio"]');
    await diagram.scrollIntoViewIfNeeded();
    await diagram.getByLabel('图表设置', { exact: true }).tap();
    const diagramPanel = diagram.getByRole('group', { name: '图表尺寸与对齐' });
    await diagramPanel.getByRole('spinbutton', { name: '图表宽度百分比' }).fill('20');
    const diagramHeight = diagramPanel.getByRole('spinbutton', { name: '图表块高度' });
    await diagramHeight.fill('160');
    await diagramHeight.press('Enter');
    await diagramPanel.getByRole('combobox', { name: '图表对齐' }).click();
    await page.getByRole('option', { name: '右对齐', exact: true }).click();
    await diagram.locator('summary').press('Escape');
    await diagram.getByRole('button', { name: '在内嵌画板中编辑', exact: true }).tap();
    const diagramEditor = page.getByRole('dialog', { name: '图表编辑器' });
    await expect(diagramEditor).toBeVisible();
    await diagramEditor.getByRole('button', { name: '关闭', exact: true }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  } finally {
    await context.close();
  }
});
