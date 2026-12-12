import { expect, type Locator, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Uses the in-memory document fixture.');

async function sampleToggle(trigger: Locator) {
  return trigger.evaluate(async button => {
    const main = document.querySelector<HTMLElement>('.workspace-main main')!;
    const block = main.querySelector<HTMLElement>('[data-blockid="paragraph-16-1"]')!;
    const top = block.getBoundingClientRect().top;
    const widths = new Set<number>();
    const offsets = new Set<number>();
    let drift = 0;
    let transformed = false;
    let clipped = false;
    (button as HTMLElement).click();
    const start = performance.now();
    do {
      await new Promise(requestAnimationFrame);
      const rect = block.getBoundingClientRect();
      widths.add(rect.width);
      offsets.add(rect.left);
      drift = Math.max(drift, Math.abs(rect.top - top));
      transformed ||= getComputedStyle(main).transform !== 'none';
      clipped ||= main.scrollWidth > main.clientWidth;
    } while (performance.now() - start < 420);
    return { widths: [...widths], positions: offsets.size, drift, transformed, clipped };
  });
}

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`rail toggles lay out long paragraphs once and keep the reading position with ${reducedMotion}`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion });
    await page.setViewportSize({ width: 1280, height: 850 });
    await page.goto('/tests/e2e/fixtures/page-creation.html?outline&reading-motion');
    const editor = page.getByRole('textbox', { name: '正文编辑器' });
    await expect(editor).toBeEditable();
    const anchor = editor.locator('[data-blockid="paragraph-16-1"]');
    const originalWidth = await anchor.evaluate(block => {
      const main = block.closest('main')!;
      main.scrollTop += block.getBoundingClientRect().top - main.getBoundingClientRect().top + 3;
      return block.getBoundingClientRect().width;
    });
    const details = await sampleToggle(page.getByRole('button', { name: '展开页面详情', exact: true }));
    expect(details.widths[0]).toBeLessThan(originalWidth);
    const sidebar = await sampleToggle(page.getByRole('button', { name: '折叠侧栏', exact: true }));
    expect(sidebar.widths[0]).toBe(originalWidth);
    const closed = await sampleToggle(page.getByRole('button', { name: '收起页面详情', exact: true }));
    for (const change of [details, sidebar, closed]) {
      expect(change.widths).toHaveLength(1);
      expect(change.drift).toBeLessThanOrEqual(1);
      expect(change.transformed).toBe(false);
      expect(change.clipped).toBe(false);
      if (reducedMotion === 'reduce') expect(change.positions).toBe(1);
      else expect(change.positions).toBeGreaterThan(1);
    }
  });
}

test('toggling details and dragging the divider keep the selected text in place', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.goto('/tests/e2e/fixtures/page-creation.html?outline&reading-motion');
  const editor = page.getByRole('textbox', { name: '正文编辑器' });
  await expect(editor).toBeEditable();
  const block = editor.locator('[data-blockid="paragraph-16-1"]');
  await block.evaluate(node => node.scrollIntoView({ block: 'center' }));
  await block.click({ position: { x: 120, y: 90 } });
  for (let step = 0; step < 7; step++) await page.keyboard.press('Shift+ArrowRight');
  await expect(page.getByRole('toolbar', { name: '文字格式' })).toBeVisible();
  const selection = () =>
    page.evaluate(() => {
      const selected = document.getSelection()!;
      const end = selected.getRangeAt(0).cloneRange();
      end.collapse(false);
      return { text: selected.toString(), top: end.getBoundingClientRect().top };
    });
  const initial = await selection();
  expect(initial.text.length).toBeGreaterThan(0);
  await editor.press('Control+Shift+i');
  const divider = page.getByRole('separator', { name: '调整右侧面板宽度' });
  await expect(divider).toBeInViewport();
  await expect
    .poll(() => divider.evaluate(el => el.closest('[data-slot="inline-side-panel-surface"]')!.getAnimations().length))
    .toBe(0);
  const bounds = (await divider.boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + 200);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width / 2 - 78, bounds.y + 200, { steps: 5 });
  await page.mouse.up();
  await expect(divider).toHaveAttribute('aria-valuenow', '418');
  const after = await selection();
  expect(after.text).toBe(initial.text);
  expect(Math.abs(after.top - initial.top)).toBeLessThanOrEqual(1);
  await expect(editor).toBeFocused();
  await page.keyboard.insertText('继续输入');
  await expect(block).toContainText('继续输入');
});
