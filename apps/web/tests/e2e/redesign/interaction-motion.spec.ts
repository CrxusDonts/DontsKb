import { expect, type Locator, test } from '@playwright/test';

async function sampleMotion(locator: Locator, property: 'transform' | 'height') {
  return locator.evaluate((element, property) => {
    const animation = element
      .getAnimations()
      .find(item =>
        item instanceof CSSTransition
          ? item.transitionProperty === property
          : (item.effect as KeyframeEffect).getKeyframes().some(frame => property in frame),
      );
    if (!animation?.effect) throw new Error('Expected a running ' + property + ' animation');
    animation.pause();
    const duration = Number(animation.effect.getTiming().duration);
    const sample = (fraction: number) => {
      animation.currentTime = duration * fraction;
      const style = getComputedStyle(element);
      return property === 'height' ? parseFloat(style.height) : new DOMMatrix(style.transform).m41;
    };
    const samples = [sample(0), sample(0.5), sample(0.99)];
    animation.finish();
    return samples;
  }, property);
}

test('tab underlines and segmented selections travel between options with a stable keyboard target', async ({
  page,
}) => {
  await page.goto('/dev/design-system');
  const tab = page.getByRole('tab', { name: '目录', exact: true });
  const list = page.getByRole('tablist').filter({ has: tab });
  await tab.focus();
  await page.keyboard.press('ArrowRight');
  const active = page.getByRole('tab', { name: '引用', exact: true });
  await expect(active).toBeFocused();
  const [start, middle, end] = await sampleMotion(list.locator('[data-slot="selection-indicator"]'), 'transform');
  expect(middle!).toBeGreaterThan(start!);
  expect(middle!).toBeLessThan(end!);

  const wide = page.getByRole('radio', { name: '宽', exact: true });
  await wide.click();
  const mark = page
    .locator('[data-slot="segmented"]')
    .filter({ has: wide })
    .locator('[data-slot="selection-indicator"]');
  const [from, between, to] = await sampleMotion(mark, 'transform');
  expect(between!).toBeGreaterThan(from!);
  expect(between!).toBeLessThan(to!);
});

test('right sheet enters and leaves through the same edge, returning focus to the opener', async ({ page }) => {
  await page.goto('/dev/design-system');
  const trigger = page.getByRole('button', { name: '打开侧边抽屉' });
  await trigger.click();
  const sheet = page.locator('[data-slot="sheet-content"]');
  const [offscreen, halfway, visible] = await sampleMotion(sheet, 'transform');
  expect(halfway!).toBeGreaterThan(visible!);
  expect(halfway!).toBeLessThan(offscreen!);
  await page.keyboard.press('Escape');
  const [initial, leaving, gone] = await sampleMotion(sheet, 'transform');
  expect(leaving!).toBeGreaterThan(initial!);
  expect(leaving!).toBeLessThan(gone!);
  await expect(sheet).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test('Escape reverses a partly opened drawer without snapping it fully open', async ({ page }) => {
  await page.goto('/dev/design-system');
  const trigger = page.getByRole('button', { name: '打开侧边抽屉' });
  await trigger.click();
  const sheet = page.locator('[data-slot="sheet-content"]');
  const halfway = await sheet.evaluate(el => {
    const arrival = el
      .getAnimations()
      .find(animation =>
        animation instanceof CSSTransition
          ? animation.transitionProperty === 'transform'
          : animation instanceof CSSAnimation,
      )!;
    arrival.pause();
    arrival.currentTime = Number(arrival.effect!.getTiming().duration) * 0.12;
    return new DOMMatrix(getComputedStyle(el).transform).m41;
  });
  expect(halfway).toBeGreaterThan(0);
  await page.keyboard.press('Escape');
  const leaving = await sheet.evaluate(el => new DOMMatrix(getComputedStyle(el).transform).m41);
  expect(leaving).toBeGreaterThanOrEqual(halfway - 1);
  await expect(sheet).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test('reduced motion settles the current sheet and tab immediately', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/dev/design-system');
  await page.getByRole('tab', { name: '引用', exact: true }).click();
  const panel = page.getByRole('tabpanel', { name: '引用' });
  await expect(panel).toBeVisible();
  expect(await panel.evaluate(element => element.getAnimations().length)).toBe(0);
  await page.getByRole('button', { name: '打开侧边抽屉' }).click();
  const sheet = page.getByRole('dialog', { name: '页面详情' });
  await expect(sheet).toHaveCSS('transform', 'none');
  expect(await sheet.evaluate(element => element.getAnimations().length)).toBe(0);
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
});

test('execution settings unfold and fold in place, with closed fields immediately inert', async ({ page }) => {
  test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires the in-memory settings fixture.');
  await page.goto('/tests/e2e/fixtures/execution-settings.html');
  await page.getByRole('button', { name: '展开执行限制' }).click();
  const body = page.locator('[data-slot="disclosure-body"]');
  const [start, middle, end] = await sampleMotion(body, 'height');
  expect(middle!).toBeGreaterThan(start!);
  expect(middle!).toBeLessThan(end!);
  await page.getByRole('button', { name: '收起执行限制' }).click();
  await expect(body).toHaveAttribute('inert', '');
  const [open, closing, closed] = await sampleMotion(body, 'height');
  expect(closing!).toBeLessThan(open!);
  expect(closing!).toBeGreaterThan(closed!);
  await expect(body).toBeHidden();
});

test('closing an expanding disclosure starts from the visible height', async ({ page }) => {
  test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires the in-memory settings fixture.');
  await page.goto('/tests/e2e/fixtures/execution-settings.html');
  await page.getByRole('button', { name: '展开执行限制' }).click();
  const body = page.locator('[data-slot="disclosure-body"]');
  const interrupted = await body.evaluate(el => {
    const animation = el.getAnimations()[0]!;
    animation.pause();
    animation.currentTime = 30;
    return el.getBoundingClientRect().height;
  });
  expect(interrupted).toBeGreaterThan(0);
  await page.getByRole('button', { name: '收起执行限制' }).click();
  const [from] = await sampleMotion(body, 'height');
  expect(from).toBeCloseTo(interrupted, 0);
  await expect(body).toBeHidden();
});
