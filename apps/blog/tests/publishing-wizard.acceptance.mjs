import assert from 'node:assert/strict';

async function screenshot(page, name, output) {
  await page.locator('dialog').evaluate(async element => {
    await Promise.all(element.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {})));
  });
  await page.screenshot({ path: new URL(name, output).pathname });
}
async function visibleInViewport(locator, height) {
  const box = await locator.boundingBox();
  assert.ok(box && box.y >= 0 && box.y + box.height <= height + 1, 'Control must be in the viewport');
  return box;
}
async function assertFixedControls(page, actionName, height) {
  await page.locator('dialog[open]').evaluate(async element => {
    await Promise.all(element.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {})));
  });
  const close = page.getByRole('button', { name: '关闭', exact: true });
  const action = page.getByRole('button', { name: actionName, exact: true });
  const closeBefore = await visibleInViewport(close, height);
  const actionBefore = await visibleInViewport(action, height);
  const scroll = page.locator('[data-publish-scroll]');
  await scroll.evaluate(element => {
    element.scrollTop = element.scrollHeight;
  });
  assert.ok(
    await scroll.evaluate(element => element.scrollHeight <= element.clientHeight || element.scrollTop > 0),
    'Overflowing step content must scroll independently',
  );
  if (actionName === '保存文章并预览')
    assert.ok(
      await scroll.evaluate(element => element.scrollHeight > element.clientHeight),
      'Long attachment list must exercise a genuinely scrollable step',
    );
  const closeAfter = await visibleInViewport(close, height);
  const actionAfter = await visibleInViewport(action, height);
  assert.ok(Math.abs(closeBefore.y - closeAfter.y) < 1, 'Close must stay fixed while content scrolls');
  assert.ok(Math.abs(actionBefore.y - actionAfter.y) < 1, 'Primary action must stay fixed while content scrolls');
  assert.ok(await page.locator('dialog').evaluate(element => element.scrollWidth <= element.clientWidth));
  assert.equal(await page.locator('dialog').evaluate(element => element.scrollTop), 0, 'Dialog shell must not scroll');
  await scroll.evaluate(element => {
    element.scrollTop = 0;
  });
}
async function assertNotice(page, text, height) {
  const notice = page.locator('[data-blog-notice]');
  await notice.getByText(text, { exact: true }).waitFor();
  assert.equal(await notice.getByRole('alert').count(), 1);
  await visibleInViewport(notice, height);
}
async function toScope(page) {
  await page.getByRole('button', { name: '下一步', exact: true }).click();
  await page.getByRole('button', { name: '保存文章并预览', exact: true }).waitFor();
}
async function prepare(page, body = '初始正文') {
  await toScope(page);
  await page.getByRole('button', { name: '保存文章并预览', exact: true }).click();
  await page.frameLocator('iframe[title="博客发布预览"]').locator('.prose').getByText(body, { exact: true }).waitFor();
  const confirm = page.getByRole('button', { name: '确认发布这个版本', exact: true });
  await confirm.waitFor({ state: 'visible' });
  await page.waitForFunction(
    () =>
      ![...document.querySelectorAll('button')].find(value => value.textContent.includes('确认发布这个版本'))?.disabled,
  );
}
async function open(page, fixture, mode = '') {
  await page.goto(`${fixture}&mode=${mode}`);
  await page.getByRole('button', { name: '发布到博客', exact: true }).click();
  await page.getByLabel('公开标题', { exact: true }).waitFor();
}
async function assertReceipt(page, origin, heading = '文章已发布', slug = 'fixture') {
  await page.getByRole('heading', { name: heading, exact: true }).waitFor();
  assert.equal(await page.getByRole('link', { name: /查看博客文章/ }).getAttribute('href'), `${origin}/blog/${slug}`);
  assert.equal(await page.getByRole('button', { name: '确认发布这个版本', exact: true }).count(), 0);
  assert.equal(await page.getByLabel('公开标题', { exact: true }).count(), 0);
  const done = page.getByRole('button', { name: '完成', exact: true });
  assert.ok(await done.isEnabled());
  await page.waitForFunction(() => document.activeElement?.textContent === '完成');
  const resultBox = await page.getByRole('region', { name: '发布结果', exact: true }).boundingBox();
  const dialogBox = await page.locator('dialog').boundingBox();
  assert.ok(dialogBox.width <= 520 && dialogBox.height < 530, 'Receipt must use a compact content-driven dialog');
  assert.ok(
    Math.abs(resultBox.x + resultBox.width / 2 - dialogBox.x - dialogBox.width / 2) < 1,
    'Receipt must be centered across the whole dialog',
  );
  const url = page.getByLabel('已发布文章网址');
  assert.equal(await url.inputValue(), `${origin}/blog/${slug}`);
  assert.ok(await page.getByRole('button', { name: '复制链接', exact: true }).isEnabled());
  await url.click();
  await page.waitForFunction(() => {
    const input = document.querySelector('input[aria-label="已发布文章网址"]');
    return input?.selectionStart === 0 && input?.selectionEnd === input?.value.length;
  });
  assert.ok(
    await page.locator('dialog').evaluate(element => element.scrollWidth <= element.clientWidth),
    'Long receipt URLs must not overflow horizontally',
  );
  await done.click();
  assert.equal(await page.locator('dialog[open]').count(), 0);
  await page.waitForFunction(() => document.activeElement?.textContent === '发布');
}

export async function publishingWizardAcceptance(page, webBase, origin, output) {
  const fixture = `${webBase}/tests/fixtures/blog-publish.html?blog=${encodeURIComponent(origin)}`;
  const sizes = [
    { width: 320, height: 640 },
    { width: 390, height: 740 },
    { width: 1440, height: 900 },
    { width: 1440, height: 560 },
  ];
  for (const { width, height } of sizes) {
    await page.setViewportSize({ width, height });
    await open(page, `${fixture}&attachments=1`, 'success');
    await page.getByText('AI 已整理发布信息。你在等待期间修改的字段已保留，请检查后预览。').waitFor();
    assert.equal(await page.getByRole('button', { name: '上传封面', exact: true }).count(), 0);
    await assertFixedControls(page, '下一步', height);
    await screenshot(page, `publish-step-1-${width}-${height}.png`, output);
    await page.getByLabel('公开标题', { exact: true }).fill('逐步检查后的标题');
    await page.getByLabel('摘要', { exact: true }).fill('返回步骤后仍须保留的摘要');
    const card = page.getByRole('complementary', { name: '文章卡片示意' });
    await card.getByRole('heading', { name: '逐步检查后的标题', exact: true }).waitFor({ state: 'attached' });
    assert.equal(await card.locator('.publish-article-card p').textContent(), '返回步骤后仍须保留的摘要');
    await page.getByLabel('标签', { exact: true }).fill('产品');
    await page.waitForFunction(() => {
      const button = document.querySelector('button[aria-label="添加标签"]');
      return button instanceof HTMLButtonElement && !button.disabled;
    });
    await page.getByLabel('标签', { exact: true }).press('Enter');
    await toScope(page);
    await assertFixedControls(page, '保存文章并预览', height);
    await screenshot(page, `publish-step-2-${width}-${height}.png`, output);
    assert.ok(!(await page.getByLabel('附件-1.pdf', { exact: true }).isChecked()));
    await page.getByLabel('附件-1.pdf', { exact: true }).check();
    await page
      .getByRole('navigation', { name: '发布步骤' })
      .getByRole('button', { name: /文章信息/ })
      .click();
    assert.equal(await page.getByLabel('公开标题', { exact: true }).inputValue(), '逐步检查后的标题');
    assert.equal(await page.getByLabel('摘要', { exact: true }).inputValue(), '返回步骤后仍须保留的摘要');
    assert.ok(await page.getByRole('button', { name: '移除标签 产品' }).isVisible());
    await toScope(page);
    assert.ok(await page.getByLabel('附件-1.pdf', { exact: true }).isChecked());
    assert.ok(
      !(await page.evaluate(() => window.blogAudit)).some(
        value => ['source-save', 'metadata-save', 'publish'].includes(value) || value.startsWith('prepare:'),
      ),
    );
    await page.getByRole('button', { name: '关闭', exact: true }).click();
    assert.equal(await page.locator('dialog[open]').count(), 0);
    await page.waitForFunction(() => document.activeElement?.textContent === '发布');
  }
  await page.setViewportSize({ width: 320, height: 640 });
  await open(page, `${fixture}&long-url`, 'success');
  await page.getByText('AI 已整理发布信息。你在等待期间修改的字段已保留，请检查后预览。').waitFor();
  await page.getByLabel('公开标题', { exact: true }).fill('知识与思考'.repeat(40));
  await page.getByLabel('摘要', { exact: true }).fill('较长的摘要仍需保持清晰。'.repeat(50));
  await assertFixedControls(page, '下一步', 640);
  await screenshot(page, 'publish-long-information-320.png', output);
  await prepare(page);
  await page.getByRole('button', { name: '确认发布这个版本', exact: true }).click();
  await page.getByRole('heading', { name: '文章已发布', exact: true }).waitFor();
  await screenshot(page, 'publish-long-receipt-320.png', output);
  await assertReceipt(
    page,
    origin,
    '文章已发布',
    'chord-plugin-facets-services-cross-runtime-state-b6da974904654418bfe5191541f83095',
  );
  await page.setViewportSize({ width: 1440, height: 560 });
  await open(page, fixture, 'success');
  await toScope(page);
  await page.route(`${origin}/preview*`, route =>
    route.fulfill({ status: 503, contentType: 'text/html', body: '<p>Isolated preview unavailable</p>' }),
  );
  await page.getByRole('button', { name: '保存文章并预览', exact: true }).click();
  await page.getByText('预览未能加载，请检查博客地址后重新预览。', { exact: true }).waitFor({ timeout: 20_000 });
  await page.getByText('预览加载失败，请返回修改并重新预览。', { exact: true }).waitFor();
  assert.ok(!(await page.getByRole('button', { name: '确认发布这个版本', exact: true }).isEnabled()));
  await assertFixedControls(page, '确认发布这个版本', 560);
  await screenshot(page, 'publish-preview-failed-1440.png', output);
  await page.getByRole('button', { name: '返回修改', exact: true }).click();
  await page.getByRole('button', { name: '关闭', exact: true }).click();
  await page.unroute(`${origin}/preview*`);
  await page.setViewportSize({ width: 390, height: 740 });
  await open(page, fixture);
  await page.getByText('AI 已整理发布信息。你在等待期间修改的字段已保留，请检查后预览。').waitFor();
  // Use a fresh edit to exercise the real SaveController confirmation before preview preparation.
  await page.getByRole('button', { name: '关闭', exact: true }).click();
  await page.getByLabel('文章正文').fill('刚刚输入的中文正文');
  await page.getByRole('button', { name: '发布到博客', exact: true }).click();
  await toScope(page);
  const coverFile = {
    name: 'cover.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0d8AAAAASUVORK5CYII=',
      'base64',
    ),
  };
  await page.locator('dialog input[type=file]').setInputFiles(coverFile);
  await assertNotice(page, '模拟封面上传失败', 740);
  await page.locator('dialog input[type=file]').setInputFiles(coverFile);
  await page.waitForFunction(() => document.querySelector('img[alt="当前封面"]')?.naturalWidth > 0);
  await page.getByRole('button', { name: '移除封面', exact: true }).click();
  // Delay the real iframe document: confirmation must remain disabled until its render acknowledgement.
  let releasePreview;
  const previewGate = new Promise(resolve => {
    releasePreview = resolve;
  });
  await page.route(`${origin}/preview*`, async route => {
    await previewGate;
    await route.continue();
  });
  await page.getByRole('button', { name: '保存文章并预览', exact: true }).click();
  const confirm = page.getByRole('button', { name: '确认发布这个版本', exact: true });
  await confirm.waitFor();
  assert.ok(!(await confirm.isEnabled()), 'Unrendered iframe must not be publishable');
  assert.equal((await page.evaluate(() => window.blogOperations)).length, 0);
  releasePreview();
  await page.frameLocator('iframe[title="博客发布预览"]').locator('.prose').getByText('刚刚输入的中文正文').waitFor();
  await page.waitForFunction(
    () =>
      ![...document.querySelectorAll('button')].find(value => value.textContent.includes('确认发布这个版本'))?.disabled,
  );
  await page.unroute(`${origin}/preview*`);
  assert.ok(await page.getByText('这份附件不会公开', { exact: true }).isVisible());
  await assertFixedControls(page, '确认发布这个版本', 740);
  await screenshot(page, 'publish-step-3-390.png', output);
  const order = await page.evaluate(() => window.blogAudit);
  assert.ok(order.indexOf('source-save') < order.indexOf('metadata-save'));
  assert.ok(order.includes('prepare:2'));
  await confirm.click();
  await assertNotice(page, '模拟响应丢失，请重试', 740);
  assert.ok(!(await page.getByRole('button', { name: '关闭', exact: true }).isEnabled()));
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('dialog[open]').count(), 1);
  const operationIds = await page.evaluate(() => window.blogOperations);
  assert.equal(operationIds.length, 1);
  await screenshot(page, 'publish-result-unknown-390.png', output);
  // A reload must recover the pending request and reuse it, without generating a replacement preview.
  await page.reload();
  await page.getByRole('button', { name: '重试并确认发布结果', exact: true }).waitFor();
  assert.ok(!(await page.getByRole('button', { name: '关闭', exact: true }).isEnabled()));
  // This in-memory fixture loses request history on reload and drops its first response again.
  await page.getByRole('button', { name: '重试并确认发布结果', exact: true }).click();
  await assertNotice(page, '模拟响应丢失，请重试', 740);
  await page.getByRole('button', { name: '重试并确认发布结果', exact: true }).click();
  await page.getByRole('heading', { name: '文章已发布', exact: true }).waitFor();
  const retryIds = await page.evaluate(() => window.blogOperations);
  assert.equal(retryIds.length, 2);
  assert.ok(retryIds.every(value => value === operationIds[0]));
  await page.getByRole('heading', { name: '文章已发布', exact: true }).waitFor();
  await screenshot(page, 'publish-success-390.png', output);
  await assertReceipt(page, origin);
  for (const failure of ['offline', 'conflict']) {
    await open(page, fixture, failure);
    await page.getByRole('button', { name: '关闭', exact: true }).click();
    await page.getByLabel('文章正文').fill('不能直接发布的本机修改');
    await page.getByRole('button', { name: '发布到博客', exact: true }).click();
    await toScope(page);
    await page.getByRole('button', { name: '保存文章并预览', exact: true }).click();
    await page.locator('[data-blog-notice]').getByRole('alert').waitFor();
    await visibleInViewport(page.locator('[data-blog-notice]'), 740);
    assert.ok(!(await page.evaluate(() => window.blogAudit)).some(value => value.startsWith('prepare:')));
  }
  await open(page, fixture, 'ai-unavailable');
  await page.getByText('模拟 AI 暂时不可用').waitFor();
  await page.getByLabel('公开标题', { exact: true }).fill('');
  await page.getByRole('button', { name: '下一步', exact: true }).click();
  await assertNotice(page, '请填写公开标题。', 740);
  assert.ok(await page.getByLabel('公开标题', { exact: true }).evaluate(element => element === document.activeElement));
  assert.ok(!(await page.evaluate(() => window.blogAudit)).includes('metadata-save'));
  await page.getByLabel('公开标题', { exact: true }).fill('可继续发布的文章');
  await prepare(page);
  await open(page, fixture, 'known-rejection');
  await prepare(page);
  await page.getByRole('button', { name: '确认发布这个版本', exact: true }).click();
  await assertNotice(page, '正文已变化，请重新预览', 740);
  assert.equal(await page.getByRole('button', { name: '重试并确认发布结果', exact: true }).count(), 0);
  assert.ok(await page.getByRole('button', { name: '关闭', exact: true }).isEnabled());
  assert.ok(await page.getByRole('button', { name: '保存文章并预览', exact: true }).isEnabled());
  await open(page, fixture, 'source-refresh-failed');
  await prepare(page);
  await page.getByRole('button', { name: '确认发布这个版本', exact: true }).click();
  await page.getByRole('heading', { name: '文章已发布', exact: true }).waitFor();
  assert.equal(await page.getByText('模拟发布后刷新失败', { exact: true }).count(), 0);
  await assertReceipt(page, origin);
  await open(page, fixture, 'updated');
  await prepare(page);
  await page.getByText('查看当前公开版本', { exact: true }).click();
  assert.ok(await page.getByText('上一版公开正文', { exact: true }).isVisible());
  await page.getByRole('button', { name: '返回修改', exact: true }).click();
  await page.getByRole('button', { name: '上一步', exact: true }).click();
  assert.equal(await page.getByLabel('公开标题', { exact: true }).inputValue(), '已公开的文章');
  await prepare(page);
  await page.getByRole('button', { name: '确认发布这个版本', exact: true }).click();
  await assertReceipt(page, origin, '博客文章已更新');
  await open(page, fixture, 'ai-slow');
  await page.getByLabel('摘要', { exact: true }).fill('等待 AI 期间自己的修改');
  await page.getByText('AI 已整理发布信息。你在等待期间修改的字段已保留，请检查后预览。').waitFor();
  assert.equal(await page.getByLabel('摘要', { exact: true }).inputValue(), '等待 AI 期间自己的修改');
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark';
  });
  await screenshot(page, 'publish-wizard-dark-390.png', output);
  await page.goto(`${fixture}&mode=load-failed`);
  await page.getByRole('button', { name: '发布到博客', exact: true }).click();
  await assertNotice(page, '模拟发布信息读取失败', 740);
  await page.getByRole('button', { name: '重新读取发布信息', exact: true }).waitFor();
  await open(page, fixture, 'origin-missing');
  await toScope(page);
  await page.getByRole('button', { name: '保存文章并预览', exact: true }).click();
  await assertNotice(page, '博客地址尚未配置，请先到设置 → 博客中完成站点设置。', 740);
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await open(page, fixture, 'success');
    await page.evaluate(() => {
      document.documentElement.dataset.theme = 'dark';
    });
    await page.getByText('AI 已整理发布信息。你在等待期间修改的字段已保留，请检查后预览。').waitFor();
    await screenshot(page, `publish-dark-step-1-${width}.png`, output);
    await toScope(page);
    await screenshot(page, `publish-dark-step-2-${width}.png`, output);
    await page.getByRole('button', { name: '保存文章并预览', exact: true }).click();
    await page
      .frameLocator('iframe[title="博客发布预览"]')
      .locator('.prose')
      .getByText('初始正文', { exact: true })
      .waitFor();
    await page.waitForFunction(
      () =>
        ![...document.querySelectorAll('button')].find(value => value.textContent.includes('确认发布这个版本'))
          ?.disabled,
    );
    await screenshot(page, `publish-dark-step-3-${width}.png`, output);
    await page.getByRole('button', { name: '确认发布这个版本', exact: true }).click();
    await page.getByRole('heading', { name: '文章已发布', exact: true }).waitFor();
    await screenshot(page, `publish-dark-success-${width}.png`, output);
    await assertReceipt(page, origin);
  }
  console.log(
    'Publishing wizard acceptance passed: three steps; 320/390/1440px and short viewport; fixed controls; save order; true iframe readiness; cover retry; guarded same-operation recovery; known rejection; authoritative success and done focus.',
  );
}

export async function publishingDesignCapture(page, webBase, origin, output) {
  await page.setViewportSize({ width: 1280, height: 900 });
  const fixture = `${webBase}/tests/fixtures/blog-publish.html?blog=${encodeURIComponent(origin)}&attachment-count=3`;
  await open(page, fixture, 'success');
  await page.getByText('AI 已整理发布信息。你在等待期间修改的字段已保留，请检查后预览。').waitFor();
  await page.getByLabel('公开标题', { exact: true }).fill('为知识留一片生长的空间');
  await page
    .getByLabel('摘要', { exact: true })
    .fill(
      '在信息洪流中搭建个人知识花园，关注沉淀而非囤积。通过轻量的块级节点与双向链接，让碎片思考逐渐形成可以复用的结构。',
    );
  await screenshot(page, 'B02-information.png', output);
  await toScope(page);
  await screenshot(page, 'B03-scope.png', output);
  await page.getByLabel('附件-1.pdf', { exact: true }).check();
  await page.getByRole('button', { name: '保存文章并预览', exact: true }).click();
  await page.getByText('预览已加载，可以确认发布。', { exact: true }).waitFor();
  await screenshot(page, 'B04-preview.png', output);
  await page.getByRole('button', { name: '确认发布这个版本', exact: true }).click();
  await page.getByRole('heading', { name: '文章已发布', exact: true }).waitFor();
  await screenshot(page, 'B05-success.png', output);
  await assertReceipt(page, origin);
  await open(page, fixture);
  await toScope(page);
  await page.getByRole('button', { name: '保存文章并预览', exact: true }).click();
  await page.getByText('预览已加载，可以确认发布。', { exact: true }).waitFor();
  await page.getByRole('button', { name: '确认发布这个版本', exact: true }).click();
  await page.getByRole('heading', { name: '发布结果待确认', exact: true }).waitFor();
  const box = await page.locator('dialog').boundingBox();
  assert.ok(box.width <= 520 && box.height < 560, 'Pending outcome must also be compact');
  await screenshot(page, 'B05-pending.png', output);
  await page.getByRole('button', { name: '重试并确认发布结果', exact: true }).click();
  await assertReceipt(page, origin);
}

export async function tagLookupAcceptance(page, webBase, origin) {
  await open(
    page,
    `${webBase}/tests/fixtures/blog-publish.html?blog=${encodeURIComponent(origin)}`,
    'tag-lookup-pending',
  );
  await page.getByText('AI 已整理发布信息。你在等待期间修改的字段已保留，请检查后预览。').waitFor();
  const input = page.getByLabel('标签', { exact: true });
  await input.fill('智能工具');
  await input.press('Enter');
  assert.equal(await input.inputValue(), '智能工具');
  assert.equal(await page.getByRole('button', { name: '移除标签 智能工具' }).count(), 0);
  await page.waitForFunction(() => typeof window.releaseTagLookup === 'function');
  await input.press('Enter');
  assert.equal(await input.inputValue(), '智能工具');
  assert.equal(await page.getByRole('button', { name: '移除标签 智能工具' }).count(), 0);
  await page.evaluate(() => window.releaseTagLookup());
  await page.getByRole('button', { name: '使用已有标签 智能工具' }).waitFor();
  await input.press('Enter');
  await page.getByRole('button', { name: '移除标签 智能工具' }).waitFor();
  await toScope(page);
  await page.getByRole('button', { name: '保存文章并预览', exact: true }).click();
  await page.waitForFunction(() => window.savedBlogMetadata);
  assert.ok(
    (await page.evaluate(() => window.savedBlogMetadata.tags)).some(
      tag => tag.name === '智能工具' && tag.slug === 'ai-tools',
    ),
  );
  console.log(
    'Tag lookup browser acceptance passed: immediate Enter and pending response preserve input; canonical 51st tag slug is saved.',
  );
}
