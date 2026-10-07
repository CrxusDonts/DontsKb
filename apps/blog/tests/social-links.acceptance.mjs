import assert from 'node:assert/strict';

export const socialLinksFixture = [
  { label: '代码仓库', url: 'https://github.com/CrxusDonts', icon: 'github' },
  { label: 'B 站', url: 'https://space.bilibili.com/123', icon: 'bilibili' },
  { label: '知乎', url: 'https://www.zhihu.com/people/example', icon: 'zhihu' },
  { label: '微博', url: 'https://weibo.com/example', icon: 'sinaweibo' },
  { label: 'YouTube', url: 'https://youtu.be/example', icon: 'youtube' },
  { label: 'X', url: 'https://twitter.com/example', icon: 'x' },
  { label: 'Telegram', url: 'https://t.me/example', icon: 'telegram' },
  { label: '邮箱', url: 'https://mail.google.com/', icon: 'email' },
  { label: 'Discord', url: 'https://discord.gg/example', icon: 'discord' },
  { label: '一个名字很长的个人站点 Github', url: 'https://github.com.evil.example', icon: 'link' },
];

export async function socialLinksAcceptance(browser, base, output) {
  for (const width of [320, 390, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, javaScriptEnabled: false });
    const page = await context.newPage();
    try {
      for (const path of ['/', '/about']) {
        await page.goto(`${base}${path}`);
        await page.locator('main').evaluate(async element => {
          await Promise.all(
            element.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {})),
          );
        });
        const links = page.locator('.socials a');
        assert.equal(await links.count(), socialLinksFixture.length);
        assert.equal(await links.first().locator('svg').count(), 1, 'Homepage links should include local SVGs');
        for (const expected of socialLinksFixture) {
          const link = page.getByRole('link', { name: expected.label, exact: true });
          assert.equal(await link.getAttribute('href'), expected.url);
          const svg = link.locator('svg');
          assert.equal(await svg.count(), 1, `${expected.label} should have a local SVG icon`);
          assert.equal(await svg.getAttribute('data-social-icon'), expected.icon);
          assert.equal(await svg.getAttribute('aria-hidden'), 'true');
          assert.equal(await svg.getAttribute('focusable'), 'false');
          assert.ok((await svg.locator('path').getAttribute('d')).length > 10);
          const box = await link.boundingBox();
          assert.ok(
            box.width >= 43.99 && box.height >= 43.99,
            `${width}${path} ${expected.label}: ${JSON.stringify(box)}`,
          );
        }
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        assert.equal(await page.locator('.socials img').count(), 0);
        await page.screenshot({
          path: new URL(`social-icons-${path === '/' ? 'home' : 'about'}-${width}.png`, output).pathname,
        });
      }
    } finally {
      await context.close();
    }
  }
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  try {
    await page.goto(base);
    await page.getByRole('button', { name: '切换主题', exact: true }).click();
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    const github = page.getByRole('link', { name: '代码仓库', exact: true });
    await page.keyboard.press('Tab');
    assert.ok(await github.evaluate(element => element.matches(':focus-visible')));
    for (const link of await page.locator('.socials a').all()) {
      assert.ok(
        await link.evaluate(element => {
          const svg = element.querySelector('svg');
          const color = getComputedStyle(element).color;
          const icon = getComputedStyle(svg);
          return svg.getAttribute('fill') === 'none' ? icon.stroke === color : icon.fill === color;
        }),
      );
    }
    await page.screenshot({ path: new URL('social-icons-home-dark.png', output).pathname });
  } finally {
    await context.close();
  }
  console.log(
    'Social icons passed: hostname recognition and aliases, generic fallback, preserved accessible names, local SVGs, home/About at 320/390/1440px, no-JS, dark theme and keyboard focus.',
  );
}
