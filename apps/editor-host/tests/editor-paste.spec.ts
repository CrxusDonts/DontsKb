import { expect, test } from '@playwright/test';

const entry =
  process.env.DONTS_EDITOR_TEST_ENTRY ?? new URL('../../flutter_client/assets/editor/index.html', import.meta.url).href;

test('file paste sends its image to the host', async ({ page }) => {
  await page.addInitScript(() => {
    const messages: string[] = [];
    Object.defineProperty(window, '__pasteMessages', { value: messages });
    Object.defineProperty(window, 'webkit', {
      configurable: true,
      value: { messageHandlers: { editor: { postMessage: (value: string) => messages.push(value) } } },
    });
  });
  await page.goto(entry);
  await page.evaluate(() =>
    window.dontskbReceive({
      type: 'open',
      session: 'one',
      content: {
        type: 'doc',
        content: [{ type: 'paragraph', attrs: { blockId: 'original' }, content: [{ type: 'text', text: '原文' }] }],
      },
    }),
  );
  await page.locator('.tiptap p').click();
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.items.add(new File([new Uint8Array([137, 80, 78, 71])], 'screenshot.png', { type: 'image/png' }));
    document
      .querySelector('.tiptap')!
      .dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  const messages = () =>
    page.evaluate(() => (window as unknown as { __pasteMessages: string[] }).__pasteMessages.map(x => JSON.parse(x)));
  await expect.poll(async () => (await messages()).some(m => m.type === 'assetTransferData')).toBe(true);
  const events = await messages();
  const start = events.find(m => m.type === 'assetTransferStart');
  expect(events.find(m => m.type === 'assetTransferData').bytes).toBe('iVBORw==');
  await page.locator('.tiptap p').fill('改动原文');
  await page.evaluate(
    id =>
      window.dontskbReceive({
        type: 'insertTransferredAsset',
        session: 'one',
        requestId: id,
        assetId: 'c3b88ce3-47eb-407a-a878-d12306553e16',
        filename: 'screenshot.png',
        mimeType: 'image/png',
        size: 4,
        image: true,
      }),
    start.requestId,
  );
  await expect(page.locator('.tiptap .native-asset-image')).toHaveCount(1);
  expect((await messages()).some(m => m.type === 'assetTransferInserted')).toBe(true);
  await expect(page.locator('.tiptap p')).toContainText('改动原文');
  // A lost acknowledgement may be retried without creating a second image.
  await page.evaluate(
    id =>
      window.dontskbReceive({
        type: 'insertTransferredAsset',
        session: 'one',
        requestId: id,
        assetId: 'c3b88ce3-47eb-407a-a878-d12306553e16',
        filename: 'screenshot.png',
        mimeType: 'image/png',
        size: 4,
        image: true,
      }),
    start.requestId,
  );
  await expect(page.locator('.tiptap .native-asset-image')).toHaveCount(1);
  expect((await messages()).filter(m => m.type === 'assetTransferInserted')).toHaveLength(2);
  await page.evaluate(() =>
    window.dontskbReceive({
      type: 'open',
      session: 'two',
      content: {
        type: 'doc',
        content: [{ type: 'paragraph', attrs: { blockId: 'new' }, content: [{ type: 'text', text: '新文' }] }],
      },
    }),
  );
  await page.evaluate(
    id =>
      window.dontskbReceive({
        type: 'insertTransferredAsset',
        session: 'one',
        requestId: id,
        assetId: 'c3b88ce3-47eb-407a-a878-d12306553e16',
        filename: 'x.png',
        mimeType: 'image/png',
        size: 4,
        image: true,
      }),
    start.requestId,
  );
  await expect(page.locator('.tiptap .native-asset-image')).toHaveCount(0);
});

test('text paste stays in the editor and cancelled image cannot be inserted', async ({ page }) => {
  await page.addInitScript(() => {
    const messages: string[] = [];
    Object.defineProperty(window, '__pasteMessages', { value: messages });
    Object.defineProperty(window, 'webkit', {
      configurable: true,
      value: { messageHandlers: { editor: { postMessage: (value: string) => messages.push(value) } } },
    });
  });
  await page.goto(entry);
  await page.evaluate(() =>
    window.dontskbReceive({
      type: 'open',
      session: 'one',
      content: {
        type: 'doc',
        content: [{ type: 'paragraph', attrs: { blockId: 'original' }, content: [{ type: 'text', text: '原文' }] }],
      },
    }),
  );
  await page.locator('.tiptap p').click();
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData('text/plain', '普通文本');
    document
      .querySelector('.tiptap')!
      .dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(page.locator('.tiptap')).toContainText('普通文本');
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.items.add(new File([new Uint8Array([137, 80, 78, 71])], 'x.png', { type: 'image/png' }));
    document
      .querySelector('.tiptap')!
      .dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  const messages = () =>
    page.evaluate(() => (window as unknown as { __pasteMessages: string[] }).__pasteMessages.map(x => JSON.parse(x)));
  await expect.poll(async () => (await messages()).some(m => m.type === 'assetTransferData')).toBe(true);
  const id = (await messages()).find(m => m.type === 'assetTransferStart').requestId;
  await page.getByRole('button', { name: '移除上传' }).click();
  await expect
    .poll(async () => (await messages()).some(m => m.type === 'assetTransferCancel' && m.requestId === id))
    .toBe(true);
  await page.evaluate(
    id =>
      window.dontskbReceive({
        type: 'insertTransferredAsset',
        session: 'one',
        requestId: id,
        assetId: 'c3b88ce3-47eb-407a-a878-d12306553e16',
        filename: 'x.png',
        mimeType: 'image/png',
        size: 4,
        image: true,
      }),
    id,
  );
  await expect(page.locator('.tiptap .native-asset-image')).toHaveCount(0);
});

test('Markdown and external HTML use the structured, sanitized fallback', async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, 'webkit', {
      configurable: true,
      value: { messageHandlers: { editor: { postMessage: () => {} } } },
    }),
  );
  await page.goto(entry);
  await page.evaluate(() =>
    window.dontskbReceive({
      type: 'open',
      session: 'one',
      content: { type: 'doc', content: [{ type: 'paragraph', attrs: { blockId: 'original' } }] },
    }),
  );
  await page.locator('.tiptap p').click();
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData('text/plain', '## 标题\n\n- 一项');
    document
      .querySelector('.tiptap')!
      .dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(page.locator('.tiptap h2')).toHaveText('标题');
  await expect(page.locator('.tiptap li')).toContainText('一项');
  await page.evaluate(() =>
    window.dontskbReceive({
      type: 'open',
      session: 'two',
      content: { type: 'doc', content: [{ type: 'paragraph', attrs: { blockId: 'new' } }] },
    }),
  );
  await page.locator('.tiptap p').click();
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData('text/plain', '链接 图片');
    data.setData(
      'text/html',
      '<p><strong>安全</strong><script>alert(1)</script><img src="https://outside.invalid/x" alt="图片"></p>',
    );
    document
      .querySelector('.tiptap')!
      .dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(page.locator('.tiptap strong')).toHaveText('安全');
  await expect(page.locator('.tiptap')).toContainText('图片');
  await expect(page.locator('.tiptap script, .tiptap img')).toHaveCount(0);
});

test('structured clipboard keeps assets only for same origin and account, with fresh block IDs', async ({ page }) => {
  await page.addInitScript(() => {
    const messages: string[] = [];
    Object.defineProperty(window, '__pasteMessages', { value: messages });
    Object.defineProperty(window, 'webkit', {
      configurable: true,
      value: { messageHandlers: { editor: { postMessage: (value: string) => messages.push(value) } } },
    });
  });
  await page.goto(entry);
  const originalId = '51cf0815-b460-4c1d-9e5f-0d4b1dbbc122';
  await page.evaluate(
    ({ originalId }) =>
      window.dontskbReceive({
        type: 'open',
        session: 'source',
        workspaceId: 'account-a',
        origin: 'https://kb.example',
        content: {
          type: 'doc',
          content: [
            {
              type: 'assetImage',
              attrs: {
                blockId: originalId,
                assetId: 'c3b88ce3-47eb-407a-a878-d12306553e16',
                filename: 'image.png',
                mimeType: 'image/png',
                size: 4,
                alt: '示例图片',
              },
            },
            { type: 'paragraph', attrs: { blockId: 'body' }, content: [{ type: 'text', text: '正文' }] },
          ],
        },
      }),
    { originalId },
  );
  await page.locator('.tiptap p').click();
  await page.locator('.tiptap').press('ControlOrMeta+a');
  const copiedText = await page.evaluate(() => {
    const data = new DataTransfer();
    document
      .querySelector('.tiptap')!
      .dispatchEvent(new ClipboardEvent('copy', { clipboardData: data, bubbles: true, cancelable: true }));
    return data.getData('text/html');
  });
  expect(copiedText).toContain('data-dontskb-clipboard');
  const copied = await page.evaluate(
    ({ originalId }) => {
      const payload = JSON.stringify({
        format: 'dontskb-prosemirror-slice',
        transportVersion: 1,
        origin: 'https://kb.example',
        workspaceId: 'account-a',
        contentSchemaVersion: 10,
        slice: {
          content: [
            {
              type: 'assetImage',
              attrs: {
                blockId: originalId,
                assetId: 'c3b88ce3-47eb-407a-a878-d12306553e16',
                filename: 'image.png',
                mimeType: 'image/png',
                size: 4,
                alt: '示例图片',
              },
            },
          ],
          openStart: 0,
          openEnd: 0,
        },
      });
      const marker = document.createElement('div');
      marker.setAttribute('data-dontskb-clipboard', payload);
      marker.textContent = '示例图片';
      return { html: marker.outerHTML, plain: '示例图片', internal: payload };
    },
    { originalId },
  );
  async function pasteInto(session: string, account: string) {
    await page.evaluate(
      ({ session, account }) =>
        window.dontskbReceive({
          type: 'open',
          session,
          workspaceId: account,
          origin: 'https://kb.example',
          content: { type: 'doc', content: [{ type: 'paragraph', attrs: { blockId: 'target' } }] },
        }),
      { session, account },
    );
    await page.locator('.tiptap p').click();
    await page.evaluate(copied => {
      const data = new DataTransfer();
      data.setData('text/html', copied.html);
      data.setData('text/plain', copied.plain);
      if (copied.internal) data.setData('application/x-dontskb-prosemirror-slice+json', copied.internal);
      document
        .querySelector('.tiptap')!
        .dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    }, copied);
  }
  await pasteInto('same', 'account-a');
  await expect(page.locator('.tiptap .native-asset-image')).toHaveCount(1);
  await page.evaluate(() => window.dontskbReceive({ type: 'snapshot', session: 'same', requestId: 12 }));
  const snapshot = await page.evaluate(() =>
    (window as unknown as { __pasteMessages: string[] }).__pasteMessages
      .map(x => JSON.parse(x))
      .find(m => m.type === 'snapshot' && m.requestId === 12),
  );
  expect(snapshot.content.content.find((node: { type: string }) => node.type === 'assetImage').attrs.blockId).not.toBe(
    originalId,
  );
  // Cross-account fallback must not recreate the asset node from an HTML marker.
  await pasteInto('other', 'account-b');
  await expect(page.locator('.tiptap .native-asset-image')).toHaveCount(0);
});

test('pending image follows the original block while edits and caret move elsewhere', async ({ page }) => {
  await page.addInitScript(() => {
    const messages: string[] = [];
    Object.defineProperty(window, '__pasteMessages', { value: messages });
    Object.defineProperty(window, 'webkit', {
      configurable: true,
      value: { messageHandlers: { editor: { postMessage: (value: string) => messages.push(value) } } },
    });
  });
  await page.goto(entry);
  await page.evaluate(() =>
    window.dontskbReceive({
      type: 'open',
      session: 'one',
      content: {
        type: 'doc',
        content: [
          { type: 'paragraph', attrs: { blockId: 'first' }, content: [{ type: 'text', text: '第一段' }] },
          { type: 'paragraph', attrs: { blockId: 'target' }, content: [{ type: 'text', text: '目标段' }] },
        ],
      },
    }),
  );
  await page.locator('.tiptap p').nth(1).click();
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.items.add(new File([new Uint8Array([137, 80, 78, 71])], 'x.png', { type: 'image/png' }));
    document
      .querySelector('.tiptap')!
      .dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  const messages = () =>
    page.evaluate(() => (window as unknown as { __pasteMessages: string[] }).__pasteMessages.map(x => JSON.parse(x)));
  await expect.poll(async () => (await messages()).some(m => m.type === 'assetTransferData')).toBe(true);
  const id = (await messages()).find(m => m.type === 'assetTransferStart').requestId;
  await expect(page.locator('.asset-upload-placeholder + [data-blockid="target"]')).toHaveCount(1);
  await page.locator('.tiptap p').first().fill('第一段已修改');
  await page.locator('.tiptap p').first().press('End');
  const before = await page.evaluate(() => ({
    text: window.getSelection()?.anchorNode?.textContent,
    offset: window.getSelection()?.anchorOffset,
  }));
  await page.evaluate(
    id =>
      window.dontskbReceive({
        type: 'insertTransferredAsset',
        session: 'one',
        requestId: id,
        assetId: 'c3b88ce3-47eb-407a-a878-d12306553e16',
        filename: 'x.png',
        mimeType: 'image/png',
        size: 4,
        image: true,
      }),
    id,
  );
  await expect(page.locator('.tiptap').locator(':scope > *')).toHaveCount(3);
  await expect(page.locator('.tiptap').locator(':scope > *').nth(1)).toHaveClass(/asset-image/);
  const after = await page.evaluate(() => ({
    text: window.getSelection()?.anchorNode?.textContent,
    offset: window.getSelection()?.anchorOffset,
  }));
  expect(after).toEqual(before);
});

test('file drops have independent placeholders and late replies cannot duplicate or revive them', async ({ page }) => {
  await page.addInitScript(() => {
    const messages: string[] = [];
    Object.defineProperty(window, '__pasteMessages', { value: messages });
    Object.defineProperty(window, 'webkit', {
      configurable: true,
      value: { messageHandlers: { editor: { postMessage: (value: string) => messages.push(value) } } },
    });
  });
  await page.goto(entry);
  await page.evaluate(() =>
    window.dontskbReceive({
      type: 'open',
      session: 'one',
      content: {
        type: 'doc',
        content: [{ type: 'paragraph', attrs: { blockId: 'target' }, content: [{ type: 'text', text: '正文' }] }],
      },
    }),
  );
  const box = (await page.locator('.tiptap p').boundingBox())!;
  await page.evaluate(
    ({ x, y }) => {
      for (const name of ['a.txt', 'b.txt']) {
        const data = new DataTransfer();
        data.items.add(new File(['hello'], name, { type: 'text/plain' }));
        document
          .querySelector('.tiptap')!
          .dispatchEvent(
            new DragEvent('drop', { dataTransfer: data, clientX: x, clientY: y, bubbles: true, cancelable: true }),
          );
      }
    },
    { x: box.x + 5, y: box.y + 5 },
  );
  const messages = () =>
    page.evaluate(() => (window as unknown as { __pasteMessages: string[] }).__pasteMessages.map(x => JSON.parse(x)));
  await expect.poll(async () => (await messages()).filter(m => m.type === 'assetTransferData').length).toBe(2);
  const starts = (await messages()).filter(m => m.type === 'assetTransferStart');
  expect(starts.map(m => m.kind)).toEqual(['auto', 'auto']);
  await expect(page.locator('.asset-upload-placeholder')).toHaveCount(2);
  await page.locator('.asset-upload-placeholder').first().getByRole('button', { name: '移除上传' }).click();
  const cancelled = (await messages()).find(m => m.type === 'assetTransferCancel').requestId;
  const active = starts.find(m => m.requestId !== cancelled).requestId;
  for (const id of [cancelled, active, active]) {
    await page.evaluate(
      requestId =>
        window.dontskbReceive({
          type: 'insertTransferredAsset',
          session: 'one',
          requestId,
          assetId: 'c3b88ce3-47eb-407a-a878-d12306553e16',
          filename: 'b.txt',
          mimeType: 'text/plain',
          size: 5,
          image: false,
        }),
      id,
    );
  }
  await expect(page.locator('.tiptap [data-asset-id]')).toHaveCount(1);
  await expect(page.locator('.asset-upload-placeholder')).toHaveCount(0);
});

test('slash image picker preserves the command on cancel and consumes it on acceptance', async ({ page }) => {
  await page.addInitScript(() => {
    const messages: string[] = [];
    Object.defineProperty(window, '__pasteMessages', { value: messages });
    Object.defineProperty(window, 'webkit', {
      configurable: true,
      value: { messageHandlers: { editor: { postMessage: (value: string) => messages.push(value) } } },
    });
  });
  await page.goto(entry);
  await page.evaluate(() =>
    window.dontskbReceive({
      type: 'open',
      session: 'one',
      content: { type: 'doc', content: [{ type: 'paragraph', attrs: { blockId: 'target' } }] },
    }),
  );
  const editor = page.locator('.tiptap');
  const messages = () =>
    page.evaluate(() => (window as unknown as { __pasteMessages: string[] }).__pasteMessages.map(x => JSON.parse(x)));
  await editor.click();
  await page.keyboard.type('/image');
  await page.getByRole('option', { name: /图片/ }).click();
  await expect(editor).toContainText('/image');
  let starts = (await messages()).filter(m => m.type === 'assetTransferStart');
  expect(starts[0]).toMatchObject({ kind: 'image', source: 'picker' });
  await page.evaluate(
    id => window.dontskbReceive({ type: 'cancelAssetTransfer', session: 'one', requestId: id }),
    starts[0].requestId,
  );
  await expect(editor).toContainText('/image');
  await page.keyboard.press('End');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('e');
  await page.getByRole('option', { name: /图片/ }).click();
  starts = (await messages()).filter(m => m.type === 'assetTransferStart');
  await page.evaluate(
    id => window.dontskbReceive({ type: 'assetTransferUploading', session: 'one', requestId: id }),
    starts[1].requestId,
  );
  await expect(editor).not.toContainText('/image');

  await editor.click();
  await page.keyboard.type('/image');
  await page.getByRole('option', { name: /图片/ }).click();
  const late = (await messages()).filter(m => m.type === 'assetTransferStart').at(-1).requestId;
  await editor.evaluate(body => {
    const text = body.querySelector('p')!.firstChild!;
    const at = text.textContent!.indexOf('/image') + 2;
    (body as HTMLElement).focus();
    document.getSelection()!.setBaseAndExtent(text, at, text, at);
  });
  await page.keyboard.insertText('X');
  await page.evaluate(
    id => window.dontskbReceive({ type: 'assetTransferUploading', session: 'one', requestId: id }),
    late,
  );
  await expect(editor).toContainText('/iXmage');
  await expect
    .poll(async () => (await messages()).some(m => m.type === 'assetTransferCancel' && m.requestId === late))
    .toBe(true);
});

test('toolbar opens distinct image and attachment pickers', async ({ page }) => {
  await page.addInitScript(() => {
    const messages: string[] = [];
    Object.defineProperty(window, '__pasteMessages', { value: messages });
    Object.defineProperty(window, 'webkit', {
      configurable: true,
      value: { messageHandlers: { editor: { postMessage: (value: string) => messages.push(value) } } },
    });
  });
  await page.goto(entry);
  await page.evaluate(() =>
    window.dontskbReceive({
      type: 'open',
      session: 'one',
      content: { type: 'doc', content: [{ type: 'paragraph', attrs: { blockId: 'target' } }] },
    }),
  );
  await page.locator('.tiptap').click();
  await page.getByRole('button', { name: '图片', exact: true }).click();
  await page.getByRole('button', { name: '附件', exact: true }).click();
  const starts = await page.evaluate(() =>
    (window as unknown as { __pasteMessages: string[] }).__pasteMessages
      .map(x => JSON.parse(x))
      .filter(m => m.type === 'assetTransferStart'),
  );
  expect(starts.map(m => [m.kind, m.source])).toEqual([
    ['image', 'picker'],
    ['attachment', 'picker'],
  ]);
});
