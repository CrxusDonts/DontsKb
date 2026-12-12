import { expect, type Page, test } from '@playwright/test';

test.use({ colorScheme: null });

const entry = new URL('../../flutter_client/assets/editor/index.html', import.meta.url).href;
const attrs = {
  blockId: 'html-block',
  assetId: 'f3aa46ab-4034-46d7-a342-47cd22db5350',
  filename: 'example.html',
  mimeType: 'text/html',
  size: 52,
  title: '内嵌的页面',
  caption: '测试说明',
  height: 420,
  blockHeight: null,
  externalResources: false,
};

async function open(page: Page) {
  const events: Record<string, unknown>[] = [];
  await page.exposeFunction('recordHtmlEvent', (raw: string) => events.push(JSON.parse(raw)));
  await page.addInitScript(() => {
    Object.defineProperty(window, 'webkit', {
      configurable: true,
      value: {
        messageHandlers: {
          editor: {
            postMessage: (raw: string) =>
              (window as unknown as { recordHtmlEvent: (raw: string) => void }).recordHtmlEvent(raw),
          },
        },
      },
    });
  });
  await page.goto(entry);
  await page.evaluate(() =>
    window.dontskbReceive({
      type: 'open',
      session: 'html-session',
      content: { type: 'doc', content: [{ type: 'paragraph', attrs: { blockId: 'anchor' } }] },
    }),
  );
  return events;
}

test('HTML insertion removes the slash command only on commit and edits the same block', async ({ page }) => {
  const events = await open(page);
  const editor = page.locator('.tiptap');
  await editor.click();
  await page.keyboard.type('/html');
  await page.getByRole('option', { name: /HTML/ }).click();
  const opens = () => events.filter(event => event.type === 'htmlOpen');
  await expect.poll(opens).toHaveLength(1);
  await expect(editor).toContainText('/html');
  await page.evaluate(
    ({ requestId, attributes }) =>
      window.dontskbReceive({
        type: 'htmlApply',
        session: 'html-session',
        requestId,
        attributes,
      }),
    { requestId: opens()[0].requestId as number, attributes: attrs },
  );
  const block = editor.locator('[data-blockid="html-block"]');
  await expect(block).toContainText('内嵌的页面');
  await expect(editor).not.toContainText('/html');
  await block.getByRole('button', { name: '编辑 HTML' }).click();
  await expect.poll(opens).toHaveLength(2);
  expect(opens()[1]).toMatchObject({ mode: 'edit', initial: attrs });
  await page.evaluate(
    ({ requestId, attributes }) =>
      window.dontskbReceive({
        type: 'htmlApply',
        session: 'html-session',
        requestId,
        attributes,
      }),
    { requestId: opens()[1].requestId as number, attributes: { ...attrs, title: '标题已更新' } },
  );
  await expect(block).toContainText('标题已更新');
  await expect(editor.locator('.html-card')).toHaveCount(1);
  await block.getByRole('button', { name: '查看 HTML 源码' }).click();
  await expect
    .poll(() => events.filter(event => event.type === 'viewHtmlSource'))
    .toEqual([expect.objectContaining({ assetId: attrs.assetId })]);
});

test('full-width slash insertion is committed once when the host retries', async ({ page }) => {
  const events = await open(page);
  const editor = page.locator('.tiptap');
  await editor.click();
  await page.keyboard.type('／html');
  await page.getByRole('option', { name: /HTML/ }).click();
  const opens = () => events.filter(event => event.type === 'htmlOpen');
  await expect.poll(opens).toHaveLength(1);
  await page.evaluate(
    ({ requestId, attributes }) => {
      const message = { type: 'htmlApply', session: 'html-session', requestId, attributes };
      window.dontskbReceive(message);
      window.dontskbReceive(message);
    },
    { requestId: opens()[0].requestId as number, attributes: attrs },
  );
  await expect(editor.locator('.html-card')).toHaveCount(1);
  await expect.poll(() => events.filter(event => event.type === 'htmlApplied' && event.ok === true)).toHaveLength(2);
  await expect(editor).not.toContainText('／html');
});

test('a dropped HTML file preloads a private authoring session and a cancelled session rejects its late result', async ({
  page,
}) => {
  const events = await open(page);
  const editor = page.locator('.tiptap');
  await editor.click();
  await editor.evaluate(root => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(['<!doctype html><title>Dropped</title>'], 'drag.htm', { type: 'text/html' }));
    const box = root.getBoundingClientRect();
    root.dispatchEvent(
      new DragEvent('drop', {
        bubbles: true,
        cancelable: true,
        dataTransfer: transfer,
        clientX: box.left + 4,
        clientY: box.top + 10,
      }),
    );
  });
  const opens = () => events.filter(event => event.type === 'htmlOpen');
  await expect
    .poll(opens)
    .toEqual([expect.objectContaining({ mode: 'insert', filename: 'drag.htm', bytes: expect.any(String) })]);
  await page.evaluate(
    ({ requestId, attributes }) => {
      window.dontskbReceive({ type: 'htmlCancel', session: 'html-session', requestId });
      window.dontskbReceive({ type: 'htmlApply', session: 'html-session', requestId, attributes });
    },
    { requestId: opens()[0].requestId as number, attributes: attrs },
  );
  await expect
    .poll(() => events.filter(event => event.type === 'htmlApplied'))
    .toEqual([expect.objectContaining({ ok: false, reason: 'stale' })]);
  await expect(editor.locator('.html-card')).toHaveCount(0);
});

test('nearby HTML runs inline, keeps edits local to its sandbox and drops obsolete reads', async ({ page }) => {
  const events = await open(page);
  const { caption: _caption, ...withoutCaption } = attrs;
  const content = [
    ...Array.from({ length: 90 }, (_, i) => ({
      type: 'paragraph',
      attrs: { blockId: `before-${i}` },
      content: [{ type: 'text', text: `正文 ${i}` }],
    })),
    { type: 'htmlEmbed', attrs: { ...withoutCaption, widthPercent: 75, blockHeight: 330 } },
    { type: 'paragraph', attrs: { blockId: 'after' }, content: [{ type: 'text', text: '后续正文' }] },
  ];
  await page.evaluate(
    content =>
      window.dontskbReceive({
        type: 'open',
        session: 'inline',
        origin: 'https://api.example.test',
        content: { type: 'doc', content },
      }),
    content,
  );
  const block = page.locator('.html-card');
  await expect(block).toBeAttached();
  const reads = () => events.filter(event => event.type === 'readInlineHtml');
  await expect(block.locator('iframe')).toHaveCount(0);
  expect(reads()).toHaveLength(0);
  await block.scrollIntoViewIfNeeded();
  await expect.poll(reads).toHaveLength(1);
  const deliver = (id: number) =>
    page.evaluate(
      requestId =>
        window.dontskbReceive({
          type: 'inlineHtml',
          session: 'inline',
          requestId,
          source: '<button onclick="this.textContent=2">1</button>',
          origin: 'https://api.example.test',
        }),
      id,
    );
  await deliver(reads()[0].requestId as number);
  const wrapper = block.locator('iframe');
  const guest = wrapper.contentFrame().frameLocator('iframe');
  await expect(wrapper).toHaveAttribute('sandbox', 'allow-scripts');
  await expect(guest.getByRole('button', { name: '1' })).toBeVisible();
  const systemDark = await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches);
  const nextTheme: 'light' | 'dark' = systemDark ? 'light' : 'dark';
  await page.evaluate(theme => {
    window.dontskbReceive({ type: 'appearance', theme, serif: false, wide: false });
  }, nextTheme);
  await expect
    .poll(() => guest.locator('body').evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches))
    .toBe(!systemDark);
  await guest.getByRole('button').click();
  await expect(guest.getByRole('button', { name: '2' })).toBeVisible();
  expect(await wrapper.evaluate(el => el.getBoundingClientRect().height)).toBe(330);
  await block.getByRole('button', { name: '放大预览' }).click();
  await expect.poll(() => events.filter(event => event.type === 'previewHtml')).toHaveLength(1);
  await page.locator('[data-blockid="after"]').click();
  await page.keyboard.press('End');
  await page.keyboard.type('!');
  await expect(page.locator('[data-blockid="after"]')).toHaveText('后续正文!');
  const mountedSource = await wrapper.getAttribute('src');
  for (let scroll = 0; scroll < 2; scroll++) {
    await page.locator('[data-blockid="before-0"]').scrollIntoViewIfNeeded();
    await expect(block).not.toBeInViewport();
    await expect(wrapper).toHaveAttribute('src', mountedSource!);
    await block.scrollIntoViewIfNeeded();
    await expect(guest.getByRole('button', { name: '2' })).toBeVisible();
  }
  expect(reads()).toHaveLength(1);

  await page.evaluate(() => {
    window.dontskbReceive({ type: 'invalidateInlineHtml', session: 'inline' });
    window.dontskbReceive({ type: 'resumeInlineHtml', session: 'inline' });
  });
  await expect.poll(reads).toHaveLength(2);
  await page.evaluate(() => window.dontskbReceive({ type: 'invalidateInlineHtml', session: 'inline' }));
  await expect
    .poll(() => events.filter(event => event.type === 'cancelInlineHtmlRead'))
    .toEqual([expect.objectContaining({ requestId: reads()[1].requestId })]);
  await deliver(reads()[1].requestId as number);
  await expect(wrapper).toHaveCount(0);
  await page.evaluate(() => window.dontskbReceive({ type: 'resumeInlineHtml', session: 'inline' }));
  await expect.poll(reads).toHaveLength(3);
  await deliver(reads()[2].requestId as number);
  await expect(guest.getByRole('button', { name: '1' })).toBeVisible();
  await expect(page.locator('[data-blockid="after"]')).toHaveText('后续正文!');
});

test('inline preview grants only discovered external origins and revokes them when a document closes', async ({
  page,
}) => {
  const events = await open(page);
  await page.route('https://cdn.example.test/diagram.js', route =>
    route.fulfill({
      contentType: 'application/javascript',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: "document.body.dataset.rendered = 'yes';",
    }),
  );
  const apiReads: string[] = [];
  page.on('request', request => {
    if (request.url().startsWith('https://api.example.test/')) apiReads.push(request.url());
  });
  await page.evaluate(
    attributes =>
      window.dontskbReceive({
        type: 'open',
        session: 'external',
        readOnly: true,
        content: { type: 'doc', content: [{ type: 'htmlEmbed', attrs: attributes }] },
      }),
    { ...attrs, externalResources: true },
  );
  const reads = () => events.filter(e => e.type === 'readInlineHtml');
  await expect.poll(reads).toHaveLength(1);
  await page.evaluate(
    requestId =>
      window.dontskbReceive({
        type: 'inlineHtml',
        session: 'external',
        requestId,
        origin: 'https://api.example.test',
        source:
          '<img src="https://api.example.test/restricted.png"><script src="https://cdn.example.test/diagram.js"></script>',
      }),
    reads()[0].requestId as number,
  );
  const frame = page.frameLocator('.html-card iframe').frameLocator('iframe');
  await expect(frame.locator('body')).toHaveAttribute('data-rendered', 'yes');
  expect(apiReads).toEqual([]);
  await expect(page.getByRole('button', { name: '编辑 HTML' })).toHaveCount(0);
  const grants = () => events.filter(e => e.type === 'inlineHtmlOrigins');
  expect(grants()).toEqual([expect.objectContaining({ origins: ['https://cdn.example.test'] })]);
  await page.evaluate(() =>
    window.dontskbReceive({
      type: 'open',
      session: 'other',
      content: { type: 'doc', content: [{ type: 'paragraph', attrs: { blockId: 'elsewhere' } }] },
    }),
  );
  await expect.poll(grants).toHaveLength(2);
  expect(grants()[1]).toMatchObject({ instanceId: grants()[0].instanceId, origins: [] });
  await expect(page.locator('iframe')).toHaveCount(0);
});
