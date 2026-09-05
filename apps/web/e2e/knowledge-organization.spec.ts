import { expect, test, type Locator, type Page } from '@playwright/test';

const desktopViewport = { width: 1600, height: 1000 };

test.use({ viewport: desktopViewport });

function savedDocument(page: Page, documentId: string, finalText: string) {
  return page.waitForResponse((response) => (
    response.request().method() === 'PATCH'
      && new URL(response.url()).pathname === `/api/v1/documents/${documentId}`
      && response.request().postData()?.includes(finalText) === true
      && response.status() === 200
  ));
}

async function createPage(page: Page, title: string, parentId: string | null) {
  const created = page.waitForResponse((response) => (
    response.request().method() === 'POST'
      && new URL(response.url()).pathname === '/api/v1/documents'
      && response.status() === 201
  ));
  await page.getByRole('button', { name: 'Create new page', exact: true }).click();
  const response = await created;
  const document = await response.json() as { id: string; parentId: string | null };
  expect(document.parentId).toBe(parentId);
  await expect(page).toHaveURL(new RegExp(`/documents/${document.id}$`));
  const titleEditor = page.getByRole('textbox', { name: '页面标题', exact: true });
  await expect(titleEditor).toHaveValue('Untitled');
  await titleEditor.fill(title);
  return document.id;
}

async function typePadding(editor: Locator, start: number) {
  // Numeric-only paragraphs keep fuzzy search from matching the padding, and put
  // the addressed block below the fold with room below it for centered scrolling.
  for (let index = start; index < start + 24; index += 1) {
    await editor.pressSequentially(String(index).padStart(8, '0'));
    await editor.press('Enter');
  }
}

async function blockIdOf(block: Locator) {
  await expect(block).toHaveAttribute('data-blockid', /\S+/);
  return (await block.getAttribute('data-blockid'))!;
}

async function rowIndentation(row: Locator) {
  return row.evaluate((element) => Number.parseFloat(getComputedStyle(element).paddingInlineStart));
}

async function expectBlockJump(page: Page, documentId: string, blockId: string, text: string) {
  await expect(page).toHaveURL((url) => (
    url.pathname === `/documents/${documentId}`
      && url.searchParams.get('block') === blockId
      && !url.searchParams.has('q')
  ));
  const block = page.getByRole('textbox', { name: 'Document editor', exact: true })
    .locator('[data-blockid]').filter({ hasText: text });
  await expect(block).toHaveCount(1);
  await expect(block).toHaveAttribute('data-blockid', blockId);
  await expect(block).toHaveClass(/\bblock-target-flash\b/);
  await expect(block).toBeInViewport({ ratio: 1 });
  await expect.poll(async () => {
    const box = await block.boundingBox();
    return box === null ? Infinity : Math.abs(box.y + box.height / 2 - desktopViewport.height / 2);
  }).toBeLessThan(80);
  // A visible block at the top would not prove that navigation actually scrolled.
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
  await expect(block).not.toHaveClass(/\bblock-target-flash\b/, { timeout: 4_000 });
}

async function searchAndJump(
  page: Page,
  query: string,
  title: string,
  matchLabel: string,
  documentId: string,
  blockId: string,
  blockText: string,
) {
  await page.goto('/');
  await expect(page.getByRole('list', { name: 'Workspace pages', exact: true })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+k');
  const dialog = page.getByRole('dialog', { name: '搜索知识库', exact: true });
  const input = dialog.getByRole('combobox', { name: '搜索页面', exact: true });
  await expect(input).toBeFocused();
  await input.fill(query);
  await expect(page).toHaveURL((url) => url.searchParams.get('q') === query);
  const result = dialog.getByRole('option', { name: `${title} ${blockText} ${matchLabel}`, exact: true });
  await expect(result).toBeVisible();
  // These fixtures intentionally put title/tag terms in the addressed body block
  // too, so all three result kinds must carry a non-null sourceBlockId.
  await result.click();
  await expect(dialog).toBeHidden();
  await expectBlockJump(page, documentId, blockId, blockText);
}

async function latestVersionSnapshot(page: Page, documentId: string) {
  const listed = await page.request.get(`/api/v1/documents/${documentId}/versions?limit=20`);
  expect(listed.ok()).toBe(true);
  const pageBody = await listed.json() as { items: Array<{ id: string; revision: number }> };
  expect(pageBody.items.length).toBeGreaterThan(0);
  const version = pageBody.items[0]!;
  const fetched = await page.request.get(`/api/v1/documents/${documentId}/versions/${version.id}`);
  expect(fetched.ok()).toBe(true);
  return fetched.json() as Promise<{ revision: number; content: Record<string, unknown> }>;
}

test('persists the page tree, tags, links, backlinks, and all three search jumps through the real stack', async ({ page }) => {
  test.setTimeout(120_000);
  const email = process.env.E2E_EMAIL;
  const password = process.env.E2E_PASSWORD;
  if (email === undefined || password === undefined) {
    throw new Error('E2E_EMAIL and E2E_PASSWORD are required.');
  }
  expect(page.viewportSize()).toEqual(desktopViewport);
  const runId = Date.now().toString(36);
  const chineseBody = `星河孤帆云海${runId}`;
  const architectureText = `Architecture：${chineseBody}`;
  const sourceText = '知识库与 TypeScript 的来源：Architecture';

  await page.goto('/login');
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  const signedIn = page.waitForResponse((response) => (
    new URL(response.url()).pathname === '/api/auth/sign-in/email'
      && response.request().method() === 'POST'
      && response.status() === 200
  ));
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await signedIn;
  await expect(page).toHaveURL('/');

  const tree = page.getByRole('list', { name: 'Workspace pages', exact: true });
  const architectureRow = tree.getByRole('button', { name: 'Architecture', exact: true });
  const notesRow = tree.getByRole('button', { name: 'TypeScript notes', exact: true });
  // Fixed titles are the acceptance contract. Use a fresh disposable test
  // workspace rather than silently picking an old duplicate from a prior run.
  await expect(architectureRow).toHaveCount(0);
  await expect(notesRow).toHaveCount(0);

  const architectureId = await createPage(page, 'Architecture', null);
  const editor = page.getByRole('textbox', { name: 'Document editor', exact: true });
  await editor.click();
  await typePadding(editor, 100);
  await editor.pressSequentially(architectureText);
  const architectureBlockId = await blockIdOf(editor.locator('p').filter({ hasText: architectureText }));
  await editor.press('Enter');
  await typePadding(editor, 200);
  const architectureEnd = `end-${runId}-a`;
  const architectureSaved = savedDocument(page, architectureId, architectureEnd);
  await editor.pressSequentially(architectureEnd);
  await architectureSaved;
  await expect(page.getByLabel('Save status', { exact: true })).toHaveText('已保存');

  const notesId = await createPage(page, 'TypeScript notes', architectureId);
  await page.getByRole('tab', { name: 'Show properties', exact: true }).click();
  const tagInput = page.getByRole('combobox', { name: '添加标签', exact: true });
  for (const tag of ['TypeScript', '知识库']) {
    await tagInput.fill(tag);
    const tagsSaved = page.waitForResponse((response) => (
      response.request().method() === 'PUT'
        && new URL(response.url()).pathname === `/api/v1/documents/${notesId}/tags`
        && response.status() === 200
    ));
    await tagInput.press('Enter');
    await tagsSaved;
    await expect(page.getByRole('button', { name: `移除标签：${tag}`, exact: true })).toBeEnabled();
  }

  await editor.click();
  await typePadding(editor, 300);
  await editor.pressSequentially('知识库与 TypeScript 的来源：');
  await editor.pressSequentially('[[Architecture');
  const linkPicker = page.getByRole('listbox', { name: 'Link to page', exact: true });
  await expect(linkPicker.getByRole('option', { name: 'Architecture', exact: true })).toBeVisible();
  await editor.press('Enter');
  await expect(linkPicker).toBeHidden();
  await expect(editor.getByRole('link', { name: 'Architecture', exact: true }))
    .toHaveAttribute('href', `/documents/${architectureId}`);
  const sourceBlockId = await blockIdOf(editor.locator('p').filter({ hasText: sourceText }));
  await editor.press('Enter');
  await typePadding(editor, 400);
  const notesEnd = `end-${runId}-b`;
  const notesSaved = savedDocument(page, notesId, notesEnd);
  await editor.pressSequentially(notesEnd);
  await notesSaved;
  await expect(page.getByLabel('Save status', { exact: true })).toHaveText('已保存');

  await page.goto('/');
  await page.reload();
  await architectureRow.click();
  await expect(page.getByRole('textbox', { name: '页面标题', exact: true })).toHaveValue('Architecture');
  await expect(editor.locator('p').filter({ hasText: architectureText })).toHaveAttribute('data-blockid', architectureBlockId);
  await notesRow.click();
  await expect(page.getByRole('textbox', { name: '页面标题', exact: true })).toHaveValue('TypeScript notes');
  await expect(editor.getByRole('link', { name: 'Architecture', exact: true })).toHaveAttribute('href', `/documents/${architectureId}`);
  await page.getByRole('tab', { name: 'Show properties', exact: true }).click();
  await expect(page.getByRole('button', { name: '移除标签：TypeScript', exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: '移除标签：知识库', exact: true })).toBeEnabled();

  const rootIndent = await rowIndentation(architectureRow);
  expect(await rowIndentation(notesRow)).toBe(rootIndent + 18);
  const handle = tree.getByRole('button', { name: '移动页面：TypeScript notes', exact: true });
  await handle.scrollIntoViewIfNeeded();
  const handleBox = await handle.boundingBox();
  const targetBox = await architectureRow.boundingBox();
  expect(handleBox).not.toBeNull();
  expect(targetBox).not.toBeNull();
  const moved = page.waitForResponse((response) => (
    response.request().method() === 'POST'
      && new URL(response.url()).pathname === `/api/v1/documents/${notesId}/move`
  ));
  await page.mouse.move(handleBox!.x + handleBox!.width / 2, handleBox!.y + handleBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(handleBox!.x + handleBox!.width / 2 - 40, targetBox!.y + targetBox!.height / 2, { steps: 12 });
  await expect(handle).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.up();
  const moveResponse = await moved;
  expect(moveResponse.status()).toBe(200);
  expect(moveResponse.request().postDataJSON()).toMatchObject({ targetParentId: null, beforeDocumentId: architectureId });
  await expect.poll(() => rowIndentation(notesRow)).toBe(rootIndent);
  await page.reload();
  await expect(architectureRow).toBeVisible();
  await expect(notesRow).toBeVisible();
  expect(await rowIndentation(notesRow)).toBe(await rowIndentation(architectureRow));
  const [notesBox, architectureBox] = await Promise.all([notesRow.boundingBox(), architectureRow.boundingBox()]);
  expect(notesBox!.y).toBeLessThan(architectureBox!.y);

  await architectureRow.click();
  await expect(page.getByRole('textbox', { name: '页面标题', exact: true })).toHaveValue('Architecture');
  await page.getByRole('tab', { name: 'Show backlinks', exact: true }).click();
  await page.getByRole('list', { name: 'Backlinks', exact: true })
    .getByRole('button', { name: 'TypeScript notes', exact: true }).click();
  await expectBlockJump(page, notesId, sourceBlockId, sourceText);

  await searchAndJump(page, 'Architecture', 'Architecture', '标题命中', architectureId, architectureBlockId, architectureText);
  await searchAndJump(page, '知识库', 'TypeScript notes', '标签命中', notesId, sourceBlockId, sourceText);
  await searchAndJump(page, chineseBody, 'Architecture', '正文命中', architectureId, architectureBlockId, architectureText);

  await page.goto(`/documents/${notesId}`);
  for (const viewport of [{ width: 768, height: 768 }, { width: 375, height: 812 }]) {
    await page.setViewportSize(viewport);
    await page.getByRole('button', { name: 'Expand page context', exact: true }).click();
    await page.getByRole('tab', { name: 'Show properties', exact: true }).click();
    await expect(page.getByRole('combobox', { name: '添加标签', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Collapse page context', exact: true }).click();
    if (viewport.width < 720) {
      await page.getByRole('button', { name: 'Expand pages', exact: true }).click();
    }
    await page.getByRole('button', { name: 'Search pages', exact: true }).click();
    await expect(page.getByRole('combobox', { name: '搜索页面', exact: true })).toBeFocused();
    await page.getByRole('button', { name: '关闭搜索', exact: true }).click();
    await expect(page.getByRole('dialog', { name: '搜索知识库', exact: true })).toBeHidden();
  }
});

test('checkpoints autosaved pages on browser Back and Forward without rolling back the live revision', async ({ page }) => {
  test.setTimeout(60_000);
  const email = process.env.E2E_EMAIL;
  const password = process.env.E2E_PASSWORD;
  if (email === undefined || password === undefined) {
    throw new Error('E2E_EMAIL and E2E_PASSWORD are required.');
  }
  const runId = Date.now().toString(36);
  const titleA = `Traversal A ${runId}`;
  const titleB = `Traversal B ${runId}`;
  const bodyB = `saved-before-back-${runId}`;
  const bodyC = `saved-before-forward-${runId}`;

  await page.goto('/login');
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  const signedIn = page.waitForResponse((response) => (
    new URL(response.url()).pathname === '/api/auth/sign-in/email'
      && response.request().method() === 'POST'
      && response.status() === 200
  ));
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await signedIn;

  const documentA = await createPage(page, titleA, null);
  await savedDocument(page, documentA, titleA);
  const documentB = await createPage(page, titleB, documentA);
  await savedDocument(page, documentB, titleB);
  const editor = page.getByRole('textbox', { name: 'Document editor', exact: true });
  const savedB = savedDocument(page, documentB, bodyB);
  await editor.click();
  await editor.pressSequentially(bodyB);
  await savedB;

  await page.evaluate(() => window.history.back());
  await expect(page).toHaveURL(`/documents/${documentA}`);
  await expect(page.getByRole('textbox', { name: '页面标题', exact: true })).toHaveValue(titleA);
  const versionB = await latestVersionSnapshot(page, documentB);
  expect(JSON.stringify(versionB.content)).toContain(bodyB);

  const savedC = savedDocument(page, documentA, bodyC);
  await editor.click();
  await editor.pressSequentially(bodyC);
  await savedC;
  await page.evaluate(() => window.history.forward());
  await expect(page).toHaveURL(`/documents/${documentB}`);
  await expect(page.getByRole('textbox', { name: '页面标题', exact: true })).toHaveValue(titleB);
  const versionC = await latestVersionSnapshot(page, documentA);
  expect(JSON.stringify(versionC.content)).toContain(bodyC);

  const liveBeforeEditResponse = await page.request.get(`/api/v1/documents/${documentB}`);
  expect(liveBeforeEditResponse.ok()).toBe(true);
  const liveBeforeEdit = await liveBeforeEditResponse.json() as { revision: number };
  const finalTitle = `Traversal B after Forward ${runId}`;
  const savedAfterForward = page.waitForResponse((response) => (
    response.request().method() === 'PATCH'
      && new URL(response.url()).pathname === `/api/v1/documents/${documentB}`
      && response.request().postData()?.includes(finalTitle) === true
  ));
  await page.getByRole('textbox', { name: '页面标题', exact: true }).fill(finalTitle);
  const finalSaveResponse = await savedAfterForward;
  expect(finalSaveResponse.status()).toBe(200);
  expect(finalSaveResponse.request().postDataJSON()).toMatchObject({ baseRevision: liveBeforeEdit.revision });
});
