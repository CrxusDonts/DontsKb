import assert from 'node:assert/strict';

async function open(page, fixture, mode = '') {
  await page.goto(`${fixture}&mode=${mode}`);
  await page.getByRole('heading', { name: '通用', exact: true }).waitFor();
  await page.getByRole('button', { name: '博客', exact: true }).click();
  await page.getByLabel('站点名称', { exact: true }).waitFor();
}
async function screenshot(page, name, output) {
  await page.locator('[data-blog-settings]').evaluate(async element => {
    await Promise.all(element.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {})));
  });
  await page.screenshot({ path: new URL(name, output).pathname });
}
async function inViewport(locator, height) {
  const box = await locator.boundingBox();
  assert.ok(box && box.y >= 0 && box.y + box.height <= height + 1, 'Settings action or feedback must remain visible');
}
async function notice(page, text, role = 'alert') {
  const feedback = page.locator('[data-blog-settings-notice]');
  await feedback.getByText(text, { exact: true }).waitFor();
  assert.equal(await feedback.getByRole(role).count(), 1);
  await inViewport(feedback, page.viewportSize().height);
}
async function preview(page, title = 'Donts 的博客') {
  await page.getByRole('button', { name: '下一步', exact: true }).click();
  await page.getByRole('button', { name: '保存草稿并预览', exact: true }).click();
  await page.frameLocator('iframe[title="博客发布预览"]').getByRole('heading', { name: title, exact: true }).waitFor();
  const github = page.frameLocator('iframe[title="博客发布预览"]').getByRole('link', { name: 'GitHub', exact: true });
  assert.equal(await github.locator('svg').getAttribute('data-social-icon'), 'github');
  assert.equal(await github.getAttribute('href'), 'https://github.com/example');
  await page.waitForFunction(
    () =>
      ![...document.querySelectorAll('button')].find(button => button.textContent.includes('确认发布站点资料'))
        ?.disabled,
  );
}
async function receipt(page, origin) {
  await page.getByRole('heading', { name: '站点资料已发布', exact: true }).waitFor();
  assert.equal(await page.getByRole('link', { name: '访问博客', exact: true }).getAttribute('href'), origin);
  assert.equal(await page.getByRole('button', { name: '确认发布站点资料', exact: true }).count(), 0);
  await page.waitForFunction(() => document.activeElement?.textContent === '继续编辑');
}

export async function settingsWizardAcceptance(page, webBase, origin, output) {
  const fixture = `${webBase}/tests/fixtures/blog-settings.html?blog=${encodeURIComponent(origin)}`;
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await open(page, fixture);
    assert.equal(await page.getByRole('tablist', { name: '博客管理' }).getByRole('tab').count(), 3);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.getByLabel('站点名称', { exact: true }).fill('跨页签保留的名称');
    await page.getByRole('button', { name: '下一步', exact: true }).click();
    await page.getByLabel('链接 1 名称', { exact: true }).fill('跨页签保留的链接');
    await page.getByRole('tab', { name: '文章管理', exact: true }).click();
    await page.getByLabel('搜索博客文章', { exact: true }).fill('安静');
    await page.getByRole('heading', { name: '让个人知识库成为思考的花园', exact: true }).waitFor({ state: 'hidden' });
    assert.ok(await page.getByRole('heading', { name: '在安静的写作里整理自己的思路', exact: true }).isVisible());
    await page.getByLabel('搜索博客文章', { exact: true }).fill('');
    await page.getByRole('combobox', { name: '文章状态', exact: true }).click();
    await page.getByRole('option', { name: '已发布', exact: true }).click();
    await page.getByRole('heading', { name: '在安静的写作里整理自己的思路', exact: true }).waitFor({ state: 'hidden' });
    assert.equal(
      await page.getByRole('link', { name: '阅读', exact: true }).getAttribute('href'),
      `${origin}/blog/thinking-garden`,
    );
    assert.equal(
      await page.getByRole('link', { name: '打开来源', exact: true }).getAttribute('href'),
      '/documents/22222222-2222-4222-8222-222222222222',
    );
    await screenshot(page, `settings-articles-${width}.png`, output);
    await page.getByRole('tab', { name: '标签管理', exact: true }).click();
    await page.getByRole('tab', { name: '站点资料', exact: true }).click();
    assert.equal(await page.getByLabel('链接 1 名称', { exact: true }).inputValue(), '跨页签保留的链接');
    await page.getByRole('button', { name: '上一步', exact: true }).click();
    assert.equal(await page.getByLabel('站点名称', { exact: true }).inputValue(), '跨页签保留的名称');
    assert.ok(!(await page.evaluate(() => window.settingsAudit)).some(entry => ['PUT', 'POST'].includes(entry.method)));
    await page.locator('main').evaluate(element => {
      element.scrollTop = element.scrollHeight;
    });
    await inViewport(page.getByRole('button', { name: '下一步', exact: true }), 1000);
    await screenshot(page, `settings-site-step-1-${width}.png`, output);
    await page.getByRole('button', { name: '下一步', exact: true }).click();
    await page.locator('main').evaluate(element => {
      element.scrollTop = element.scrollHeight;
    });
    await inViewport(page.getByRole('button', { name: '保存草稿并预览', exact: true }), 1000);
    await screenshot(page, `settings-site-step-2-${width}.png`, output);
  }
  await page.setViewportSize({ width: 390, height: 1000 });
  await open(page, fixture);
  await page.getByLabel('站点名称', { exact: true }).fill('');
  await page.getByRole('button', { name: '下一步', exact: true }).click();
  await notice(page, '请填写站点名称。');
  assert.ok(await page.getByLabel('站点名称', { exact: true }).evaluate(element => element === document.activeElement));
  await page.getByLabel('站点名称', { exact: true }).fill('更清晰的博客');
  await page.getByRole('button', { name: '重新读取', exact: true }).click();
  await page.getByRole('dialog', { name: '重新读取资料？', exact: true }).waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), '继续编辑');
  await page.keyboard.press('Escape');
  assert.equal(await page.getByLabel('站点名称', { exact: true }).inputValue(), '更清晰的博客');
  const image = {
    name: 'avatar.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0d8AAAAASUVORK5CYII=',
      'base64',
    ),
  };
  await page.locator('input[type=file]').setInputFiles(image);
  await notice(page, '模拟上传失败');
  await page.locator('input[type=file]').setInputFiles(image);
  await page.waitForFunction(() => document.querySelector('img[alt="当前头像"]')?.naturalWidth > 0);
  await page.getByRole('button', { name: '下一步', exact: true }).click();
  await page.getByRole('button', { name: '添加链接', exact: true }).click();
  await page.getByLabel('链接 2 名称', { exact: true }).fill('我的站点');
  await page.getByLabel('链接 2 网址', { exact: true }).fill('https://example.com');
  await page.getByRole('button', { name: '保存草稿', exact: true }).click();
  await notice(page, '草稿已保存，博客尚未更新。', 'status');
  const saved = (await page.evaluate(() => window.settingsAudit)).find(entry => entry.method === 'PUT');
  assert.equal(saved.body.draft.about.content[0].attrs.blockId, 'preserved-about');
  assert.equal(saved.body.draft.links.length, 2);
  assert.ok(!(await page.evaluate(() => window.settingsAudit)).some(entry => entry.path.endsWith('/publications')));
  let release;
  const gate = new Promise(resolve => {
    release = resolve;
  });
  await page.route(`${origin}/preview*`, async route => {
    await gate;
    await route.continue();
  });
  await page.getByRole('button', { name: '保存草稿并预览', exact: true }).click();
  const confirm = page.getByRole('button', { name: '确认发布站点资料', exact: true });
  await confirm.waitFor();
  assert.ok(!(await confirm.isEnabled()));
  release();
  await page
    .frameLocator('iframe[title="博客发布预览"]')
    .getByRole('heading', { name: '更清晰的博客', exact: true })
    .waitFor();
  await page.waitForFunction(
    () =>
      ![...document.querySelectorAll('button')].find(button => button.textContent.includes('确认发布站点资料'))
        ?.disabled,
  );
  await page.unroute(`${origin}/preview*`);
  await screenshot(page, 'settings-site-step-3-390.png', output);
  await page.getByRole('button', { name: '返回修改', exact: true }).click();
  assert.equal(await page.getByLabel('链接 2 名称', { exact: true }).inputValue(), '我的站点');
  await page.waitForFunction(() => document.activeElement?.id === 'blog-about-heading');
  await page.getByRole('button', { name: '保存草稿并预览', exact: true }).click();
  await page
    .frameLocator('iframe[title="博客发布预览"]')
    .getByRole('heading', { name: '更清晰的博客', exact: true })
    .waitFor();
  await page.waitForFunction(
    () =>
      ![...document.querySelectorAll('button')].find(button => button.textContent.includes('确认发布站点资料'))
        ?.disabled,
  );
  await confirm.click();
  await receipt(page, origin);
  await screenshot(page, 'settings-site-success-390.png', output);
  await page.getByRole('button', { name: '继续编辑', exact: true }).click();
  await page.waitForFunction(() => document.activeElement?.id === 'blog-profile-heading');
  await open(page, fixture, 'publish-unknown');
  await preview(page);
  await page.getByRole('button', { name: '确认发布站点资料', exact: true }).click();
  await notice(page, '模拟站点发布响应丢失');
  assert.ok(!(await page.getByRole('tab', { name: '文章管理', exact: true }).isEnabled()));
  assert.ok(!(await page.getByRole('tab', { name: '标签管理', exact: true }).isEnabled()));
  assert.equal(await page.getByRole('button', { name: '返回修改', exact: true }).count(), 0);
  await page.getByRole('button', { name: '重试并确认站点发布结果', exact: true }).click();
  await receipt(page, origin);
  const attempts = (await page.evaluate(() => window.settingsAudit)).filter(entry =>
    entry.path.endsWith('/publications'),
  );
  assert.equal(attempts.length, 2);
  assert.equal(attempts[0].body.operationId, attempts[1].body.operationId);
  await open(page, fixture, 'withdraw-refresh-failed');
  await page.getByRole('tab', { name: '文章管理', exact: true }).click();
  await page.getByRole('button', { name: '撤回', exact: true }).click();
  await page
    .getByRole('dialog', { name: '撤回文章？', exact: true })
    .getByRole('button', { name: '保留文章', exact: true })
    .click();
  assert.ok(!(await page.evaluate(() => window.settingsAudit)).some(entry => entry.path.endsWith('/withdrawals')));
  await page.getByRole('button', { name: '撤回', exact: true }).click();
  await page
    .getByRole('dialog', { name: '撤回文章？', exact: true })
    .getByRole('button', { name: '撤回文章', exact: true })
    .click();
  await notice(page, '文章已撤回。', 'status');
  assert.equal(await page.getByRole('button', { name: '撤回', exact: true }).count(), 0);
  assert.equal(await page.getByRole('link', { name: '阅读', exact: true }).count(), 0);
  assert.equal(await page.getByText('模拟撤回后列表读取失败', { exact: true }).count(), 0);
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await open(page, fixture, 'publish-refresh-failed');
    await page.evaluate(() => {
      document.documentElement.dataset.theme = 'dark';
    });
    await screenshot(page, `settings-site-dark-step-1-${width}.png`, output);
    await preview(page);
    await screenshot(page, `settings-site-dark-step-3-${width}.png`, output);
    await page.getByRole('button', { name: '确认发布站点资料', exact: true }).click();
    await receipt(page, origin);
    assert.equal(await page.getByText('模拟发布后读取失败', { exact: true }).count(), 0);
    await screenshot(page, `settings-site-dark-success-${width}.png`, output);
  }
  console.log(
    'Blog settings wizard acceptance passed: three management tabs and preserved drafts; article search/status; 390/768/1440px; shared confirmations and focus; same-file avatar retry; exact About preservation; true iframe readiness; same-operation unknown retry; authoritative site/withdrawal receipts; dark success.',
  );
}
