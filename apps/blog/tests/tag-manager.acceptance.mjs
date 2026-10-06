import assert from 'node:assert/strict';
async function settle(page) {
  await page.locator('dialog[open]').evaluate(async dialog => {
    await Promise.all(dialog.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {})));
  });
}
async function openTags(page, fixture, mode = 'tags') {
  await page.goto(`${fixture}&mode=${mode}`);
  await page.getByRole('button', { name: '博客', exact: true }).click();
  await page.getByLabel('站点名称', { exact: true }).waitFor();
  await page.getByLabel('站点名称', { exact: true }).fill('跨分区保留的站点草稿');
  await page.getByRole('tab', { name: '标签管理', exact: true }).click();
  await page.getByRole('button', { name: '重命名 AI', exact: true }).waitFor();
  await page.getByRole('tablist', { name: '博客管理' }).evaluate(async element => {
    await Promise.all(element.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {})));
  });
}
export async function tagManagerAcceptance(page, webBase, origin, output) {
  const fixture = `${webBase}/tests/fixtures/blog-settings.html?blog=${encodeURIComponent(origin)}`;
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await openTags(page, fixture);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: new URL(`settings-tags-${width}.png`, output).pathname, fullPage: true });
    await page.getByRole('button', { name: '关联文章 AI', exact: true }).click();
    const inspect = page.getByRole('dialog', { name: '关联文章 · AI', exact: true });
    await inspect.waitFor();
    assert.equal(await inspect.getByRole('listitem').count(), 2);
    await inspect.getByRole('button', { name: '关闭标签管理', exact: true }).click();
    await page.getByRole('button', { name: '重命名 AI', exact: true }).click();
    const rename = page.getByRole('dialog', { name: '重命名标签 · AI', exact: true });
    await rename.getByLabel('标签名称', { exact: true }).fill('智能工具');
    assert.ok(!(await page.evaluate(() => window.settingsAudit)).some(entry => entry.path.endsWith('/tags/changes')));
    await settle(page);
    await page.screenshot({ path: new URL(`settings-tags-rename-${width}.png`, output).pathname, fullPage: true });
    await rename.getByRole('button', { name: '确认修改草稿', exact: true }).click();
    await page
      .getByRole('status')
      .getByText('已更新 2 篇文章的发布草稿。重新发布这些文章后，博客标签才会更新。', { exact: true })
      .waitFor();
    await page.getByRole('button', { name: '合并 智能工具', exact: true }).click();
    const merge = page.getByRole('dialog', { name: '合并标签 · 智能工具', exact: true });
    await merge.getByRole('combobox', { name: '合并到', exact: true }).click();
    await merge.getByRole('option', { name: '写作', exact: true }).click();
    await merge.getByRole('button', { name: '确认修改草稿', exact: true }).click();
    await page.getByRole('button', { name: '关联文章 写作', exact: true }).click();
    const merged = page.getByRole('dialog', { name: '关联文章 · 写作', exact: true });
    assert.equal(await merged.getByRole('listitem').count(), 3);
    await merged.getByRole('button', { name: '关闭标签管理', exact: true }).click();
    assert.equal(await page.getByRole('button', { name: '重命名 智能工具', exact: true }).count(), 0);
    await page.getByRole('button', { name: '移除 写作', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: '确认修改草稿', exact: true }).click();
    await page.getByText('发布文章时添加标签，会在这里统一管理。', { exact: true }).waitFor();
    const audit = await page.evaluate(() => window.settingsAudit);
    const writes = audit.filter(entry => entry.path.endsWith('/tags/changes'));
    assert.equal(writes.length, 3);
    assert.equal(writes[0].body.replacement.slug, 'ai');
    assert.equal(writes[0].body.replacement.name, '智能工具');
    assert.equal(writes[1].body.replacement.slug, 'writing');
    assert.equal(writes[2].body.replacement, null);
    assert.equal(writes[2].body.posts.length, 3);
    assert.ok(!audit.some(entry => entry.path.endsWith('/publications') || entry.method === 'PUT'));
    await page.getByRole('tab', { name: '站点资料', exact: true }).click();
    assert.equal(await page.getByLabel('站点名称', { exact: true }).inputValue(), '跨分区保留的站点草稿');
  }
  await openTags(page, fixture, 'tag-refresh-delayed');
  await page.getByRole('button', { name: '重新读取标签', exact: true }).click();
  await page.waitForFunction(() => typeof window.releaseTagRead === 'function');
  assert.equal(await page.getByRole('tab', { name: '文章管理', exact: true }).isEnabled(), false);
  assert.equal(await page.getByRole('tab', { name: '站点资料', exact: true }).isEnabled(), false);
  await page.evaluate(() => window.releaseTagRead());
  await page.getByRole('status').getByText('已重新读取标签，请核对当前文章后继续。', { exact: true }).waitFor();
  await page.getByRole('tab', { name: '文章管理', exact: true }).click();
  assert.equal(await page.getByRole('button', { name: '撤回', exact: true }).isEnabled(), true);
  await page.setViewportSize({ width: 390, height: 740 });
  await openTags(page, fixture, 'tag-conflict');
  await page.getByRole('button', { name: '重命名 AI', exact: true }).click();
  const failed = page.getByRole('dialog', { name: '重命名标签 · AI', exact: true });
  await failed.getByLabel('标签名称', { exact: true }).fill('保留名称');
  await failed.getByRole('button', { name: '确认修改草稿', exact: true }).click();
  await failed.getByRole('alert').waitFor();
  assert.equal(await failed.getByLabel('标签名称', { exact: true }).inputValue(), '保留名称');
  assert.equal(await failed.getByRole('button', { name: '确认修改草稿', exact: true }).isEnabled(), false);
  assert.equal(
    (await page.evaluate(() => window.settingsAudit)).filter(entry => entry.path.endsWith('/tags/changes')).length,
    1,
  );
  await failed.getByRole('button', { name: '重新读取标签', exact: true }).click();
  await failed.getByRole('status').waitFor();
  await failed.getByRole('button', { name: '确认修改草稿', exact: true }).click();
  await page.getByRole('button', { name: '重命名 保留名称', exact: true }).waitFor();
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark';
  });
  await page.waitForFunction(
    () =>
      ![...document.querySelectorAll('button')].find(button => button.textContent.includes('重新读取标签'))?.disabled,
  );
  await page.locator('[data-blog-settings]').evaluate(async element => {
    await Promise.all(element.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {})));
  });
  await page.screenshot({ path: new URL('settings-tags-dark-390.png', output).pathname, fullPage: true });
  await page.getByRole('button', { name: '合并 保留名称', exact: true }).click();
  await page.getByRole('combobox', { name: '合并到', exact: true }).click();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('dialog[open]').count(), 1, 'Select Escape must not close the manager dialog');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('dialog[open]').count(), 0);
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '合并 保留名称');
  console.log(
    'Blog tag manager browser acceptance passed: 320/390/1440px, shared controls, exact draft scope, rename/merge/remove, conflict refresh, preserved site draft, no public mutations, dark mode and keyboard focus.',
  );
}
