import assert from 'node:assert/strict';
import { expect } from '@playwright/test';

export async function mobilePostRowsAcceptance(browser, base) {
  const context = await browser.newContext({ viewport: { width: 320, height: 844 } });
  try {
    const page = await context.newPage();
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(base);
      await page.evaluate(() =>
        Promise.all(document.getAnimations().map(animation => animation.finished.catch(() => undefined))),
      );
      for (const row of await page.locator('.post-row').all()) {
        const time = await row.locator('time').boundingBox();
        const arrow = await row.locator('.motion-arrow').boundingBox();
        assert.ok(
          Math.abs(time.y + time.height / 2 - arrow.y - arrow.height / 2) < 2,
          `Mobile post date and arrow share a row at ${width}px: ${JSON.stringify({ time, arrow })}`,
        );
        assert.ok(arrow.x >= time.x + time.width - 1, 'Date and arrow do not overlap');
      }
    }
    console.log('Mobile post row acceptance passed: dates and arrows share one row at 320/390px.');
  } finally {
    await context.close();
  }
}

export async function motionDrawerRaceAcceptance(browser, base) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  try {
    const page = await context.newPage();
    await page.goto(`${base}/blog/motion-reading`);
    const openToc = page.getByRole('button', { name: '打开文章目录' });
    await openToc.evaluate(opener => {
      opener.click();
      document.querySelector('dialog[open] button[aria-label="关闭文章目录"]').click();
      opener.click();
    });
    await page.waitForTimeout(50);
    await expect(page.getByRole('dialog', { name: '文章目录' })).toBeVisible();
    await expect(openToc).toHaveAttribute('aria-expanded', 'true');
    assert.equal(await page.evaluate(() => document.body.style.overflow), 'hidden');
    await openToc.evaluate(() => {
      document.querySelector('dialog[open] button[aria-label="关闭文章目录"]').click();
      dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
      dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    });
    await page.waitForTimeout(50);
    await expect(page.getByRole('dialog', { name: '文章目录' })).not.toBeVisible();
    await expect(openToc).toHaveAttribute('aria-expanded', 'false');
    assert.notEqual(await page.evaluate(() => document.body.style.overflow), 'hidden');
    console.log(
      'Pure drawer race acceptance passed: immediate reopen keeps scroll lock and ARIA; close plus persisted lifecycle restores both.',
    );
  } finally {
    await context.close();
  }
}

export async function motionDisclosureAcceptance(browser, base) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const page = await context.newPage();
    await page.goto(`${base}/blog/motion-reading`);
    const outer = page.locator('[data-fixture-fold="outer"]');
    const inner = page.locator('[data-fixture-fold="inner"]');
    await expect(outer).not.toHaveAttribute('open');
    await expect(inner).not.toHaveAttribute('open');
    await page.getByRole('button', { name: '打开文章目录' }).click();
    await page.getByRole('dialog', { name: '文章目录' }).getByRole('link', { name: '折叠章节' }).click();
    await expect(outer).toHaveAttribute('open');
    await expect(inner).toHaveAttribute('open');
    await expect(page.locator('#motion-folded')).toBeFocused();
    await expect(page.locator('#motion-folded')).toBeInViewport();
    await expect(page.getByRole('dialog', { name: '文章目录' })).not.toBeVisible();

    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(`${base}/blog/motion-reading`);
    await page
      .locator('#motion-3')
      .evaluate(heading => scrollTo({ top: heading.getBoundingClientRect().top + scrollY - 100, behavior: 'instant' }));
    await expect(page.locator('.toc a[aria-current="location"]')).toHaveAttribute('href', '#motion-3');
    await expect(page.locator('#motion-folded')).not.toBeVisible();
    console.log(
      'Pure nested disclosure acceptance passed: directory reveals both ancestors and focuses heading; closed headings cannot steal current chapter.',
    );
  } finally {
    await context.close();
  }
}

async function scrollTo(page, top) {
  await page.evaluate(value => window.scrollTo({ top: value, behavior: 'instant' }), top);
}

async function loaded(image) {
  await image.scrollIntoViewIfNeeded();
  await expect.poll(() => image.evaluate(element => element.complete && element.naturalWidth > 0)).toBe(true);
}

async function navigationTargets(page) {
  for (const target of [
    page.getByRole('link', { name: '搜索文章', exact: true }),
    page.getByRole('button', { name: '切换主题' }),
  ]) {
    await expect(target).toBeInViewport();
    const rect = await target.boundingBox();
    assert.ok(rect.width >= 44 && rect.height >= 44, 'Search and theme retain 44px touch targets');
  }
}

async function instrument(context) {
  await context.addInitScript(() => {
    window.pureMotionAnimations = [];
    window.pureMotionEntrances = [];
    const record = (element, animation) => {
      window.pureMotionAnimations.push({
        tag: element.tagName,
        target: element.className,
        media: Boolean(element.closest('.media-dialog')),
        duration: animation.effect.getTiming().duration,
        frames: animation.effect
          .getKeyframes()
          .map(({ transform, opacity, height, width }) => ({ transform, opacity, height, width })),
      });
    };
    addEventListener('animationstart', event => {
      if (event.animationName === 'pure-enter') window.pureMotionEntrances.push(event.target.className);
      for (const animation of event.target.getAnimations()) record(event.target, animation);
    });
    addEventListener('transitionrun', event => {
      for (const animation of event.target.getAnimations()) record(event.target, animation);
    });
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...args) {
      const animation = animate.apply(this, args);
      record(this, animation);
      return animation;
    };
  });
}

function hasMovement(record) {
  return (
    record.duration > 0 &&
    ['transform', 'opacity', 'height', 'width'].some(property =>
      record.frames.some(frame => frame[property] !== undefined && frame[property] !== record.frames[0]?.[property]),
    )
  );
}

async function percentage(page) {
  return Number(await page.locator('.reading-progress').getAttribute('aria-valuenow'));
}

export async function pureMotionAcceptance(browser, base, output) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await instrument(context);
  try {
    const page = await context.newPage();
    await page.goto(base);
    const menu = page.getByRole('button', { name: '展开导航', exact: true });
    await expect(menu).toBeVisible();
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
    await navigationTargets(page);
    await menu.click();
    const closeMenu = page.getByRole('button', { name: '关闭导航', exact: true });
    await expect(closeMenu).toHaveAttribute('aria-expanded', 'true');
    await expect(
      page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '归档', exact: true }),
    ).toBeVisible();
    await navigationTargets(page);
    await closeMenu.click();
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.evaluate(() =>
      Promise.all(document.getAnimations().map(animation => animation.finished.catch(() => undefined))),
    );
    await page.screenshot({ path: new URL('motion-mobile-home.png', output).pathname, fullPage: true });

    await page.goto(`${base}/blog/motion-reading`);
    const openToc = page.getByRole('button', { name: '打开文章目录', exact: true });
    await expect(openToc).toBeVisible();
    await openToc.click();
    const tocDialog = page.getByRole('dialog', { name: '文章目录', exact: true });
    await expect(tocDialog).toBeVisible();
    await expect(tocDialog.getByRole('link', { name: '深层章节 5' })).toBeVisible();
    await expect(tocDialog.getByRole('link', { name: '深层章节 6' })).toBeVisible();
    await expect(tocDialog.getByRole('link', { name: '阅读章节 3' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(tocDialog).not.toBeVisible();
    await expect(openToc).toBeFocused();
    await openToc.click();
    await tocDialog.getByRole('button', { name: '关闭文章目录' }).click();
    await expect(tocDialog).not.toBeVisible();
    await expect(openToc).toBeFocused();
    await openToc.click();
    await tocDialog.getByRole('link', { name: '阅读章节 3' }).click();
    await expect(tocDialog).not.toBeVisible();
    await expect(page).toHaveURL(/#motion-3$/);
    const thirdHeading = page.locator('#motion-3');
    await expect(thirdHeading).toBeFocused();
    await expect(thirdHeading).toBeInViewport();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: new URL('motion-mobile-reading.png', output).pathname });

    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(`${base}/blog/motion-reading`);
    await expect(openToc).not.toBeVisible();
    const header = page.locator('.site-header');
    await expect(header).toHaveAttribute('data-scrolled', 'false');
    await scrollTo(page, 600);
    await expect(header).toHaveAttribute('data-scrolled', 'true');
    await expect(header).toHaveAttribute('data-visible', 'false');
    await expect.poll(() => header.evaluate(element => element.getBoundingClientRect().bottom)).toBeLessThanOrEqual(1);
    await scrollTo(page, 450);
    await expect(header).toHaveAttribute('data-visible', 'true');
    const search = page.getByRole('link', { name: '搜索文章', exact: true });
    await search.focus();
    await scrollTo(page, 900);
    await expect(header).toHaveAttribute('data-visible', 'true');
    await expect(search).toBeInViewport();
    await page.evaluate(() => document.activeElement.blur());

    await page
      .locator('#motion-3')
      .evaluate(element =>
        window.scrollTo({ top: element.getBoundingClientRect().top + scrollY - 100, behavior: 'instant' }),
      );
    await expect(page.locator('.toc a[aria-current="location"]')).toHaveAttribute('href', '#motion-3');
    const beforeGrowth = await percentage(page);
    assert.ok(beforeGrowth > 0 && beforeGrowth < 100);
    await page.locator('.prose').evaluate(prose => {
      const content = document.createElement('div');
      content.dataset.fixtureGrowth = 'true';
      content.textContent = '配图加载和正文延长后，阅读百分比应重新计算。';
      content.style.height = '1800px';
      prose.append(content);
    });
    await expect.poll(() => percentage(page)).toBeLessThan(beforeGrowth);
    await page
      .locator('#motion-depth-6')
      .evaluate(element =>
        window.scrollTo({ top: element.getBoundingClientRect().top + scrollY - 100, behavior: 'instant' }),
      );
    await expect(page.locator('.toc a[aria-current="location"]')).toHaveAttribute('href', '#motion-depth-6');
    const back = page.getByRole('button', { name: /回到顶部/ });
    await expect(back).toBeVisible();
    await back.click();
    await expect.poll(() => page.evaluate(() => scrollY)).toBeLessThan(5);
    await expect(header).toHaveAttribute('data-scrolled', 'false');
    await page.screenshot({ path: new URL('motion-desktop-reading.png', output).pathname });

    const details = page.locator('[data-fixture-details]');
    await details.locator('summary').scrollIntoViewIfNeeded();
    const closedHeight = (await details.boundingBox()).height;
    await details.locator('summary').click();
    await expect(details).toHaveAttribute('open');
    await expect.poll(async () => (await details.boundingBox()).height).toBeGreaterThan(closedHeight + 20);
    await details.locator('summary').click();
    await expect(details).not.toHaveAttribute('open');
    await expect.poll(async () => (await details.boundingBox()).height).toBeLessThanOrEqual(closedHeight + 1);
    const detailAnimations = await page.evaluate(() =>
      window.pureMotionAnimations.filter(record => record.tag === 'DETAILS'),
    );
    assert.ok(
      detailAnimations.filter(hasMovement).length >= 2,
      'Native details visibly animate both expanding and collapsing',
    );

    const media = page.locator('[data-fixture-media="motion"]');
    await loaded(media.locator('img'));
    const opener = media.getByRole('button');
    await opener.click();
    const viewer = page.locator('dialog.media-dialog[open]');
    await expect(viewer).toBeVisible();
    await loaded(viewer.locator('img'));
    const initial = (await viewer.locator('img').boundingBox()).width;
    await viewer.getByRole('button', { name: '放大', exact: true }).click();
    await expect.poll(async () => (await viewer.locator('img').boundingBox()).width).toBeGreaterThan(initial);
    await viewer.getByRole('button', { name: '关闭大图' }).click();
    await expect(viewer).toHaveCount(0);
    await expect(opener).toBeFocused();
    const mediaAnimations = await page.evaluate(() => window.pureMotionAnimations.filter(record => record.media));
    assert.ok(mediaAnimations.filter(hasMovement).length >= 3, 'Viewer entrance, zoom and exit have actual motion');

    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await expect.poll(() => page.evaluate(() => window.pureMotionEntrances.length)).toBeGreaterThan(0);
    await expect(page.locator('.hero h1')).toBeVisible();
    const arrow = page.locator('.motion-arrow').first();
    const stem = arrow.locator('.arrow-stem');
    const beforeHover = await stem.evaluate(element => getComputedStyle(element).transform);
    await arrow.hover();
    await expect.poll(() => stem.evaluate(element => getComputedStyle(element).transform)).not.toBe(beforeHover);
    console.log(
      'Pure motion normal-browser acceptance passed: staged entrance, mobile menu/TOC, scroll header and keyboard focus, desktop chapter/progress, dynamic content height, back-to-top, hover arrow, animated details and media viewer.',
    );
  } finally {
    await context.close();
  }

  const reduced = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  await instrument(reduced);
  try {
    const page = await reduced.newPage();
    await page.goto(`${base}/blog/motion-reading`);
    await page.getByRole('button', { name: '打开文章目录' }).click();
    await expect(page.getByRole('dialog', { name: '文章目录' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: '打开文章目录' })).toBeFocused();
    const details = page.locator('[data-fixture-details]');
    await details.locator('summary').click();
    await expect(details).toHaveAttribute('open');
    const media = page.locator('[data-fixture-media="motion"]');
    await loaded(media.locator('img'));
    await media.getByRole('button').click();
    await expect(page.locator('dialog.media-dialog[open]')).toBeVisible();
    await page.getByRole('button', { name: '关闭大图' }).click();
    await expect(page.locator('dialog.media-dialog')).toHaveCount(0);
    assert.ok(
      !(await page.evaluate(() => window.pureMotionAnimations)).some(record => record.duration > 50),
      'Reduced motion removes lengthy scripted movement',
    );
    assert.equal(
      await page.evaluate(
        () =>
          document
            .getAnimations()
            .filter(
              animation => animation.playState === 'running' && Number(animation.effect.getTiming().duration) > 50,
            ).length,
      ),
      0,
    );
    await page.screenshot({ path: new URL('motion-reduced.png', output).pathname, fullPage: true });
  } finally {
    await reduced.close();
  }

  const noScript = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
  try {
    const page = await noScript.newPage();
    await page.goto(`${base}/blog/motion-reading`);
    await expect(
      page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: 'Blog', exact: true }),
    ).toBeVisible();
    const toc = page.locator('.mobile-toc');
    await expect(toc.locator('summary')).toBeVisible();
    await toc.locator('summary').click();
    await expect(toc.getByRole('link', { name: '阅读章节 3' })).toBeVisible();
    await toc.getByRole('link', { name: '阅读章节 3' }).click();
    await expect(page).toHaveURL(/#motion-3$/);
    await expect(page.locator('#motion-3')).toBeInViewport();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: new URL('motion-no-js.png', output).pathname, fullPage: true });
  } finally {
    await noScript.close();
  }
  console.log(
    'Pure reduced-motion and no-JS acceptance passed: navigation, inline directory, reading and accessible closing remain usable.',
  );
}
