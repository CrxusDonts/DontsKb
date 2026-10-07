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
    await inspect.getByRole('listitem').nth(1).waitFor();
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
    await merged.getByRole('listitem').nth(2).waitFor();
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

export async function paginationAcceptance(page, webBase, origin) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${webBase}/tests/fixtures/blog-settings.html?blog=${encodeURIComponent(origin)}&mode=pagination`);
  await page.getByRole('button', { name: '博客', exact: true }).click();
  await page.getByLabel('站点名称', { exact: true }).waitFor();
  await page.getByRole('tab', { name: '文章管理', exact: true }).click();
  await page.getByText('共 1005 篇 · 第 1 页', { exact: true }).waitFor();
  await page
    .getByRole('navigation', { name: '文章管理分页' })
    .getByRole('button', { name: '下一页', exact: true })
    .click();
  await page.getByText('分页文章 51', { exact: true }).waitFor();
  await page.getByLabel('搜索博客文章', { exact: true }).fill('最后一篇');
  await page.getByText('最后一篇来源已删除', { exact: true }).waitFor();
  assert.equal(await page.getByRole('link', { name: '打开来源', exact: true }).count(), 0);
  await page.getByRole('tab', { name: '标签管理', exact: true }).click();
  await page.getByRole('button', { name: '关联文章 批量标签', exact: true }).getByText('1005 篇文章').waitFor();
  await page.getByRole('button', { name: '重命名 批量标签', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '重命名标签 · 批量标签', exact: true });
  await dialog.getByText(/本批 1000 篇文章/).waitFor();
  await dialog.getByLabel('标签名称', { exact: true }).fill('新的批量标签');
  await dialog.getByRole('button', { name: '确认修改草稿', exact: true }).click();
  await dialog.getByText(/本批 5 篇文章/).waitFor();
  await dialog.getByRole('button', { name: '确认修改草稿', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: '重命名 新的批量标签', exact: true }).waitFor();
  await page.getByRole('tab', { name: '文章管理', exact: true }).click();
  await page.getByRole('button', { name: '撤回', exact: true }).click();
  await page.getByRole('button', { name: '撤回文章', exact: true }).click();
  await page.getByText('文章已撤回。', { exact: true }).waitFor();
  await page.getByRole('list', { name: '博客文章' }).getByText('已撤回', { exact: true }).waitFor();
  const withdrawal = (await page.evaluate(() => window.settingsAudit)).find(entry =>
    entry.path.endsWith('/withdrawals'),
  );
  assert.equal(withdrawal.body.baseRevision, 4, 'Later-page receipt must carry the revision from tag changes');
  const changes = (await page.evaluate(() => window.settingsAudit)).filter(entry =>
    entry.path.endsWith('/tags/changes'),
  );
  assert.deepEqual(
    changes.map(entry => entry.body.posts.length),
    [1000, 5],
  );
  assert.equal(new Set(changes.flatMap(entry => entry.body.posts.map(post => post.id))).size, 1005);
  console.log(
    'Blog 1005-post browser acceptance passed: paging, server search, deleted-source withdrawal, exact tag count and 1000+5 rename batches.',
  );
}
