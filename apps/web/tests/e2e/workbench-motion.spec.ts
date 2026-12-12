import { expect, type Locator, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixtures.');

const fixture = '/tests/e2e/fixtures/workbench-motion.html';
const card = (index: number) => '[data-capture-card="note-' + index + '"] [data-capture-open]';

test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', route =>
    route.fulfill({ json: { code: 'success', desc: '成功', data: { id: 'demo', username: 'demo' } } }),
  );
});

function transitions(el: Locator) {
  return el.evaluate(node =>
    Object.fromEntries(
      node
        .getAnimations()
        .flatMap(a => (a instanceof CSSTransition ? [[a.transitionProperty, a.effect?.getTiming().duration]] : [])),
    ),
  );
}

function settle(el: Locator) {
  return el.evaluate(node => Promise.all(node.getAnimations().map(a => a.finished.then(() => undefined))));
}

test('open from a card, flip in place and return to the current card', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 850 });
  await page.goto(fixture);
  const trigger = page.locator(card(2));
  await trigger.focus();
  await page.keyboard.press('Enter');
  const reader = page.locator('[data-slot="dialog-content"]');
  expect(await transitions(reader)).toMatchObject({ transform: 400, 'clip-path': 400 });
  const source = (await trigger.boundingBox())!;
  const start = await reader.evaluate(el => {
    const animations = el.getAnimations();
    for (const a of animations) {
      a.pause();
      a.currentTime = 0;
    }
    const top = el.getBoundingClientRect().top;
    for (const a of animations) a.play();
    return top;
  });
  expect(Math.abs(start - source.y)).toBeLessThan(2);
  await settle(reader);
  await expect(reader.locator('[data-capture-reader]')).toBeVisible();
  await page.keyboard.press('j');
  await expect(reader).toHaveAccessibleName(/笔记 3/);
  expect(await transitions(reader)).toEqual({});
  await page.keyboard.press('Escape');
  await expect(reader).toHaveAttribute('inert', '');
  expect(await transitions(reader)).toMatchObject({ transform: 400, 'clip-path': 400 });
  await expect(reader).toHaveCount(0);
  await expect(page.locator(card(3))).toBeFocused();
});

test('an interrupted card returns from the current position and reduced motion releases focus', async ({ page }) => {
  await page.setViewportSize({ width: 880, height: 850 });
  await page.goto(fixture);
  const trigger = page.locator(card(2));
  await trigger.click();
  const reader = page.locator('[data-slot="dialog-content"]');
  const distance = await reader.evaluate(el => {
    for (const a of el.getAnimations()) {
      a.pause();
      a.currentTime = 60;
    }
    const transform = new DOMMatrix(getComputedStyle(el).transform);
    return Math.hypot(transform.m41, transform.m42);
  });
  expect(distance).toBeGreaterThan(5);
  await page.keyboard.press('Escape');
  await expect(reader).toHaveAttribute('data-state', 'closed');
  expect(
    await reader.evaluate(el => {
      const transform = new DOMMatrix(getComputedStyle(el).transform);
      return Math.hypot(transform.m41, transform.m42);
    }),
  ).toBeGreaterThanOrEqual(distance - 1);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(reader).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await page.keyboard.press('Enter');
  expect(await transitions(reader)).toEqual({});
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  expect(await transitions(reader)).toEqual({});
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
});

test('a desktop split reserves its final width and retains keyboard focus across column changes', async ({ page }) => {
  await page.setViewportSize({ width: 1040, height: 850 });
  await page.goto(fixture);
  const wall = page.locator('[data-capture-layout="masonry"]');
  const trigger = page.locator(card(2));
  await expect(wall).toHaveAttribute('data-masonry-columns', '3');
  await wall.evaluate(el => {
    const changes = [el.getAttribute('data-masonry-columns')];
    new MutationObserver(() => {
      changes.push(el.getAttribute('data-masonry-columns'));
      el.setAttribute('data-observed', changes.join(','));
    }).observe(el, { attributeFilter: ['data-masonry-columns'] });
  });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const panel = page.locator('[data-slot="inline-side-panel-surface"]');
  await expect(wall).toHaveAttribute('data-masonry-columns', '1');
  await settle(panel);
  await expect(trigger).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(wall).toHaveAttribute('data-masonry-columns', '3');
  await expect(page.locator('[data-shell-layout-transition]')).toHaveAttribute('inert', '');
  await expect(panel.locator('[aria-label="关闭"]')).toHaveCount(1);
  await settle(panel);
  await expect(panel.locator('[aria-label="关闭"]')).toHaveCount(0);
  await expect(wall).toHaveAttribute('data-observed', '3,1,3');
  await expect(trigger).toBeFocused();
  await page.keyboard.press('Enter');
  await settle(panel);
  await page.keyboard.press('j');
  await expect(page.locator('[data-capture-card="note-3"]')).toHaveAttribute('data-active', 'true');
  await panel.getByRole('button', { name: '关闭', exact: true }).click();
  await expect(page.locator(card(3))).toBeFocused();
});

test('the full image travels with the viewer and returns focus to its own control', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/rich-media.html');
  await page.getByRole('button', { name: '选中图片：示例图片', exact: true }).click();
  const open = page.getByRole('button', { name: '查看原图', exact: true });
  await open.click();
  const viewer = page.locator('.image-viewer');
  const image = viewer.locator('[data-shared-media]');
  expect(await transitions(image)).toMatchObject({ transform: 400 });
  await settle(viewer);
  await page.keyboard.press('Escape');
  expect(await transitions(image)).toMatchObject({ transform: 400 });
  await expect(viewer).toHaveCount(0);
  await expect(open).toBeFocused();
  await open.click();
  await settle(viewer);
  await page.keyboard.press('=');
  await expect(image).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  await expect(open).toBeFocused();
});

for (const [name, slot] of [
  ['助手工作区', 'sheet-content'],
  ['重命名对话', 'dialog-content'],
] as const) {
  test(name + ' uses one interruptible surface entrance', async ({ page }) => {
    await page.goto(fixture);
    const trigger = page.getByRole('button', { name, exact: true });
    await trigger.click();
    const surface = page.locator('[data-slot="' + slot + '"]');
    const start = await surface.evaluate(el => {
      const animations = el.getAnimations();
      for (const a of animations) {
        a.pause();
        a.currentTime = 20;
      }
      const style = getComputedStyle(el);
      return {
        native: animations.length > 0 && animations.every(a => a instanceof CSSTransition),
        x: new DOMMatrix(style.transform).m41,
        opacity: Number(style.opacity),
      };
    });
    expect(start.native).toBe(true);
    await page.keyboard.press('Escape');
    const exit = await surface.evaluate(el => {
      const style = getComputedStyle(el);
      return { x: new DOMMatrix(style.transform).m41, opacity: Number(style.opacity) };
    });
    if (slot === 'sheet-content') {
      expect(start.x).toBeGreaterThan(0);
      expect(exit.x).toBeGreaterThanOrEqual(start.x - 1);
    } else {
      expect(start.opacity).toBeLessThan(1);
      expect(exit.opacity).toBeLessThanOrEqual(start.opacity + 0.01);
    }
    await expect(surface).toHaveCount(0);
  });
}
