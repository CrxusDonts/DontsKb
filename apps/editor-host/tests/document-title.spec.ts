import { expect, type Page, test } from '@playwright/test';

const entry = new URL('../../flutter_client/assets/editor/index.html', import.meta.url).href;

interface OpenOptions {
  session?: string;
  title?: string;
  showTitle?: boolean;
  readOnly?: boolean;
  paragraphs?: string[];
}

async function openFixture(page: Page, options: OpenOptions = {}) {
  const {
    session = 'title-test',
    title = '初始标题',
    showTitle,
    readOnly = false,
    paragraphs = ['第一段正文', '第二段正文'],
  } = options;
  const events: Record<string, unknown>[] = [];
  await page.exposeFunction('recordTitleHostEvent', (raw: string) => events.push(JSON.parse(raw)));
  await page.addInitScript(() => {
    Object.defineProperty(window, 'webkit', {
      configurable: true,
      value: {
        messageHandlers: {
          editor: {
            postMessage: (raw: string) =>
              (window as unknown as { recordTitleHostEvent: (json: string) => void }).recordTitleHostEvent(raw),
          },
        },
      },
    });
  });
  await page.goto(entry);
  await page.evaluate(
    ({ session, title, showTitle, readOnly, paragraphs }) => {
      window.dontskbReceive({
        type: 'open',
        session,
        title,
        ...(showTitle === undefined ? {} : { showTitle }),
        readOnly,
        content: {
          type: 'doc',
          content: paragraphs.map((text, index) => ({
            type: 'paragraph',
            attrs: { blockId: `block-${index}` },
            ...(text ? { content: [{ type: 'text', text }] } : {}),
          })),
        },
      });
    },
    { session, title, showTitle, readOnly, paragraphs },
  );
  return {
    events,
    byType: (type: string) => events.filter(event => event.type === type),
  };
}

test('integrated title wraps across multiple lines, matches editor width, and follows appearance', async ({ page }) => {
  await page.setViewportSize({ width: 1120, height: 720 });
  await openFixture(page, { title: '' });
  const title = page.locator('#doc-title');
  const body = page.locator('.tiptap');
  await expect(title).toBeVisible();
  await expect(title).toHaveAttribute('placeholder', '无标题');

  const singleHeight = (await title.boundingBox())!.height;
  const titleBox = (await title.boundingBox())!;
  const bodyBox = (await body.boundingBox())!;
  expect(Math.abs(titleBox.width - bodyBox.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(titleBox.x - bodyBox.x)).toBeLessThanOrEqual(1);
  expect(Math.round(titleBox.width)).toBe(680);

  await title.fill(
    '这是一段足够长到会自动换行成多行展示的编辑部温润纸感文档标题，用来验证高度自适应增长和无缝滚动容器排版',
  );
  const wrappedHeight = (await title.boundingBox())!.height;
  expect(wrappedHeight).toBeGreaterThan(singleHeight * 1.6);

  await page.evaluate(() => window.dontskbReceive({ type: 'appearance', theme: 'dark', serif: true, wide: true }));
  const wideTitleBox = (await title.boundingBox())!.width;
  const wideBodyBox = (await body.boundingBox())!.width;
  expect(Math.round(wideTitleBox)).toBe(900);
  expect(Math.abs(wideTitleBox - wideBodyBox)).toBeLessThanOrEqual(1);
  expect(await title.evaluate(el => getComputedStyle(el).fontFamily)).toMatch(/Songti|STSong|Serif|Georgia/i);
  expect(
    await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--kb-paper').trim()),
  ).toBe('#151518');
  expect(
    await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--kb-reading-surface-solid').trim(),
    ),
  ).toBe('#151518');
  expect(
    await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--kb-amber').trim()),
  ).toBe('#e9b45c');
  expect(
    await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--kb-glow').trim()),
  ).toBe('#f3cb84');
});

test('pasting newlines into title normalizes them to spaces while preserving selection', async ({ page }) => {
  const { byType } = await openFixture(page, { title: '前缀 旧词 后缀' });
  const title = page.locator('#doc-title');
  await title.focus();
  await title.evaluate(el => {
    const input = el as HTMLTextAreaElement;
    input.setSelectionRange(3, 5);
    const data = new DataTransfer();
    data.setData('text/plain', '第一行\r\n\r\n第二行\n第三行');
    input.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(title).toHaveValue('前缀 第一行 第二行 第三行 后缀');
  const selection = await title.evaluate(el => {
    const input = el as HTMLTextAreaElement;
    return { start: input.selectionStart, end: input.selectionEnd };
  });
  expect(selection).toEqual({ start: 14, end: 14 });
  await expect
    .poll(() => byType('titleChanged').at(-1))
    .toMatchObject({
      session: 'title-test',
      title: '前缀 第一行 第二行 第三行 后缀',
    });
});

test('Enter and ArrowDown from title focus body start, and ArrowUp from body start focuses title end', async ({
  page,
}) => {
  await openFixture(page, { title: '文档标题', paragraphs: ['第一段正文', '第二段正文'] });
  const title = page.locator('#doc-title');
  const body = page.locator('.tiptap');

  await title.focus();
  await title.evaluate(el => (el as HTMLTextAreaElement).setSelectionRange(2, 2));
  await title.press('Enter');
  await expect(body).toBeFocused();
  await page.keyboard.insertText('开头-');
  await expect(body.locator('p').first()).toHaveText('开头-第一段正文');
  await expect(title).toHaveValue('文档标题');

  // ArrowUp from non-start offset does not jump back to title; moving to start does.
  await body.locator('p').nth(1).click();
  await page.keyboard.press('ArrowUp');
  await expect(body).toBeFocused();

  await page.evaluate(() => window.dontskbReceive({ type: 'focusBody', session: 'title-test' }));
  await expect(body).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(title).toBeFocused();
  const titleSelection = await title.evaluate(el => {
    const input = el as HTMLTextAreaElement;
    return { start: input.selectionStart, end: input.selectionEnd };
  });
  expect(titleSelection).toEqual({ start: 4, end: 4 });

  // ArrowDown at end of title returns to body start.
  await title.press('ArrowDown');
  await expect(body).toBeFocused();
  await page.keyboard.insertText('再');
  await expect(body.locator('p').first()).toHaveText('再开头-第一段正文');
});

test('title IME composition merges composing state, defers Enter/titleChanged, and blocks snapshot freeze', async ({
  page,
}) => {
  const { byType } = await openFixture(page, { title: '草稿' });
  const title = page.locator('#doc-title');
  const body = page.locator('.tiptap');
  await title.focus();
  await title.dispatchEvent('compositionstart');
  await expect.poll(() => byType('composing').at(-1)).toMatchObject({ active: true });

  await title.evaluate(el => {
    const input = el as HTMLTextAreaElement;
    input.value = '草稿zhong';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await title.press('Enter');
  await expect(title).toBeFocused();
  expect(byType('titleChanged')).toHaveLength(0);

  await page.evaluate(() =>
    window.dontskbReceive({ type: 'snapshot', session: 'title-test', requestId: 11, freeze: true }),
  );
  await expect
    .poll(() => byType('snapshot').at(-1))
    .toMatchObject({
      requestId: 11,
      content: null,
      title: null,
    });
  await expect(title).not.toHaveAttribute('readonly', '');

  await title.evaluate(el => {
    const input = el as HTMLTextAreaElement;
    input.value = '草稿中文\n测试';
    input.setSelectionRange(7, 7);
    input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
  });
  await expect.poll(() => byType('composing').at(-1)).toMatchObject({ active: false });
  await expect(title).toHaveValue('草稿中文 测试');
  await expect.poll(() => byType('titleChanged').at(-1)).toMatchObject({ title: '草稿中文 测试' });

  await title.press('Enter');
  await expect(body).toBeFocused();
});

test('freeze, resume, readOnly, showTitle, focusTitle and setTitle obey session and lock rules', async ({ page }) => {
  const { byType } = await openFixture(page, { title: '初始', paragraphs: ['正文'] });
  const title = page.locator('#doc-title');

  // focusTitle respects session matching
  expect(await page.evaluate(() => window.dontskbReceive({ type: 'focusTitle', session: 'wrong-session' }))).not.toBe(
    true,
  );
  expect(await page.evaluate(() => window.dontskbReceive({ type: 'focusTitle', session: 'title-test' }))).toBe(true);
  await expect(title).toBeFocused();

  // setTitle updates externally without echoing titleChanged
  expect(
    await page.evaluate(() =>
      window.dontskbReceive({ type: 'setTitle', session: 'title-test', title: '外部\n同步标题' }),
    ),
  ).toBe(true);
  await expect(title).toHaveValue('外部 同步标题');
  expect(byType('titleChanged')).toHaveLength(0);

  // snapshot with freeze captures content + title atomically and locks title
  await page.evaluate(() =>
    window.dontskbReceive({ type: 'snapshot', session: 'title-test', requestId: 22, freeze: true }),
  );
  await expect
    .poll(() => byType('snapshot').at(-1))
    .toMatchObject({
      requestId: 22,
      title: '外部 同步标题',
      content: expect.objectContaining({ type: 'doc' }),
    });
  expect(await title.evaluate(el => (el as HTMLTextAreaElement).readOnly)).toBe(true);
  expect(await page.evaluate(() => window.dontskbReceive({ type: 'focusTitle', session: 'title-test' }))).toBe(false);

  // resume unlocks title again
  await page.evaluate(() => window.dontskbReceive({ type: 'resume', session: 'title-test' }));
  expect(await title.evaluate(el => (el as HTMLTextAreaElement).readOnly)).toBe(false);
  expect(await page.evaluate(() => window.dontskbReceive({ type: 'focusTitle', session: 'title-test' }))).toBe(true);

  // readOnly preview mode hides title by default when showTitle is omitted or false
  await page.evaluate(() =>
    window.dontskbReceive({
      type: 'open',
      session: 'preview-session',
      readOnly: true,
      title: '预览标题',
      content: {
        type: 'doc',
        content: [{ type: 'paragraph', attrs: { blockId: 'p0' }, content: [{ type: 'text', text: '只读预览' }] }],
      },
    }),
  );
  await expect(title).toBeHidden();

  // readOnly with explicit showTitle: true renders locked title
  await page.evaluate(() =>
    window.dontskbReceive({
      type: 'open',
      session: 'readonly-doc',
      readOnly: true,
      showTitle: true,
      title: '回收站文档',
      content: {
        type: 'doc',
        content: [{ type: 'paragraph', attrs: { blockId: 'p0' }, content: [{ type: 'text', text: '只读正文' }] }],
      },
    }),
  );
  await expect(title).toBeVisible();
  await expect(title).toHaveValue('回收站文档');
  expect(await title.evaluate(el => (el as HTMLTextAreaElement).readOnly)).toBe(true);
  await expect(page.locator('.tiptap')).toHaveAttribute('contenteditable', 'false');
  await title.press('A');
  await expect(title).toHaveValue('回收站文档');
  await page.locator('.tiptap').click();
  await page.keyboard.type('abc');
  await expect(page.locator('.tiptap')).toHaveText('只读正文');
  expect(await page.evaluate(() => window.dontskbReceive({ type: 'focusTitle', session: 'readonly-doc' }))).toBe(false);

  // Editable session with showTitle: false hides title and keeps ArrowUp inside body
  await page.evaluate(() =>
    window.dontskbReceive({
      type: 'open',
      session: 'headless-title',
      readOnly: false,
      showTitle: false,
      title: '隐藏标题',
      content: {
        type: 'doc',
        content: [{ type: 'paragraph', attrs: { blockId: 'p0' }, content: [{ type: 'text', text: '无标题编辑' }] }],
      },
    }),
  );
  await expect(title).toBeHidden();
  await expect(page.locator('.tiptap')).toHaveAttribute('contenteditable', 'true');
  await page.evaluate(() => window.dontskbReceive({ type: 'focusBody', session: 'headless-title' }));
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('.tiptap')).toBeFocused();
});

test('selection toolbar uses Native frosted capsule chrome and amber active styling', async ({ page }) => {
  await openFixture(page, { title: '样式检查', paragraphs: ['琥珀玻璃选区'] });
  const body = page.locator('.tiptap');
  await body.click();
  await body.press('ControlOrMeta+a');
  const toolbar = page.getByRole('group', { name: '文字格式', exact: true });
  await expect(toolbar).toBeVisible();
  await expect(toolbar).toHaveCSS('border-radius', '9999px');
  const bold = toolbar.getByRole('button', { name: '加粗' });
  await bold.click();
  await expect(bold).toHaveAttribute('aria-pressed', 'true');
  await expect(bold).toHaveCSS('height', '28px');
  await expect(bold).toHaveCSS('border-radius', '9999px');
  await expect(bold).toHaveCSS('color', 'rgb(180, 121, 31)');
  await expect(bold).toHaveCSS('background-color', 'rgb(236, 236, 233)');

  // Link popover primary CTA uses Glow fill with dark Ink text in both light & dark appearances.
  await toolbar.getByRole('button', { name: '添加链接' }).click();
  const applyLink = toolbar.getByRole('button', { name: '应用链接' });
  await expect(applyLink).toBeVisible();
  await expect(applyLink).toHaveCSS('background-color', 'rgb(242, 201, 122)');
  await expect(applyLink).toHaveCSS('color', 'rgb(17, 17, 19)');
  await expect(applyLink).toHaveCSS('border-radius', '9999px');

  await page.evaluate(() => window.dontskbReceive({ type: 'appearance', theme: 'dark', serif: false, wide: false }));
  await expect(applyLink).toHaveCSS('background-color', 'rgb(243, 203, 132)');
  await expect(applyLink).toHaveCSS('color', 'rgb(17, 17, 19)');
});

test('Native reading typography, 24-26px block radii, and Glow CTA tokens hold across light and dark themes', async ({
  page,
}) => {
  await openFixture(page, { title: 'Native 块级检查', paragraphs: ['第一段'] });
  await page.evaluate(() => {
    window.dontskbReceive({
      type: 'open',
      session: 'native-blocks',
      readOnly: false,
      title: 'Native 块级检查',
      content: {
        type: 'doc',
        content: [
          { type: 'heading', attrs: { blockId: 'h1', level: 1 }, content: [{ type: 'text', text: '系统字体标题' }] },
          {
            type: 'callout',
            attrs: { blockId: 'co1', kind: 'tip' },
            content: [{ type: 'paragraph', attrs: { blockId: 'p-co' }, content: [{ type: 'text', text: '提示内容' }] }],
          },
          {
            type: 'codeBlock',
            attrs: { blockId: 'cb1', language: 'ts' },
            content: [{ type: 'text', text: 'const accent = "#b4791f";' }],
          },
          {
            type: 'table',
            attrs: { blockId: 't1' },
            content: [
              {
                type: 'tableRow',
                attrs: { blockId: 'tr1' },
                content: [
                  {
                    type: 'tableHeader',
                    attrs: { blockId: 'th1' },
                    content: [
                      { type: 'paragraph', attrs: { blockId: 'p-th' }, content: [{ type: 'text', text: '列' }] },
                    ],
                  },
                ],
              },
              {
                type: 'tableRow',
                attrs: { blockId: 'tr2' },
                content: [
                  {
                    type: 'tableCell',
                    attrs: { blockId: 'td1' },
                    content: [
                      { type: 'paragraph', attrs: { blockId: 'p-td' }, content: [{ type: 'text', text: '值' }] },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    });
    window.dontskbReceive({ type: 'appearance', theme: 'light', serif: false, wide: false });
  });

  // Headings default to system UI font (not serif) and opt into reading serif only when serif: true.
  const heading = page.locator('.tiptap h1');
  await expect(heading).toBeVisible();
  expect(await heading.evaluate(el => getComputedStyle(el).fontFamily)).not.toMatch(/Songti|STSong|Georgia/i);
  await page.evaluate(() => window.dontskbReceive({ type: 'appearance', theme: 'light', serif: true, wide: false }));
  expect(await heading.evaluate(el => getComputedStyle(el).fontFamily)).toMatch(/Songti|STSong|Serif|Georgia/i);

  // All embedded block containers obey Native 24px tile corners (zero 12-18px legacy cards).
  await expect(page.locator('.tiptap aside[data-callout-kind]')).toHaveCSS('border-radius', '24px');
  await expect(page.locator('.tiptap .native-code')).toHaveCSS('border-radius', '24px');
  await expect(page.locator('.tiptap .tableWrapper')).toHaveCSS('border-radius', '24px');

  // Sticky find-replace floating panel uses 26px panel radius and Glow primary Replace button with Ink text.
  await page.evaluate(() => window.dontskbReceive({ type: 'openFindReplace', session: 'native-blocks' }));
  const findPanel = page.locator('#find-replace');
  await expect(findPanel).toBeVisible();
  await expect(findPanel).toHaveCSS('border-radius', '26px');
  await page.locator('#find-query').fill('提示');
  const replaceCurrent = page.locator('#replace-current');
  await expect(replaceCurrent).toBeEnabled();
  await expect(replaceCurrent).toHaveCSS('border-radius', '9999px');
  await expect(replaceCurrent).toHaveText('删除当前');
  await expect(replaceCurrent).not.toHaveCSS('background-color', 'rgb(242, 201, 122)');
  await page.getByRole('textbox', { name: '替换为', exact: true }).fill('说明');
  await expect(replaceCurrent).toHaveText('替换当前');
  await expect(replaceCurrent).toHaveCSS('background-color', 'rgb(242, 201, 122)');
  await expect(replaceCurrent).toHaveCSS('color', 'rgb(17, 17, 19)');
});

test('opening a document with missing blockIds repairs IDs and emits opened without spurious changed events', async ({
  page,
}) => {
  const { byType } = await openFixture(page, { title: '占位标题', paragraphs: ['第一段'] });
  await page.evaluate(() =>
    window.dontskbReceive({
      type: 'open',
      session: 'open-clean-check',
      readOnly: false,
      title: '新文章',
      content: { type: 'doc', content: [{ type: 'paragraph' }] },
    }),
  );
  await expect.poll(() => byType('opened').filter(event => event.session === 'open-clean-check').length).toBe(1);
  expect(byType('error').filter(event => event.session === 'open-clean-check')).toHaveLength(0);
  await page.waitForTimeout(160);
  const cleanChanges = byType('changed').filter(event => event.session === 'open-clean-check');
  expect(cleanChanges).toHaveLength(0);

  const opened = byType('opened').find(event => event.session === 'open-clean-check') as {
    content?: { content?: Array<{ attrs?: { blockId?: string } }> };
  };
  expect(typeof opened.content?.content?.[0]?.attrs?.blockId).toBe('string');

  const body = page.locator('.tiptap');
  await body.click();
  await body.pressSequentially('你好');
  await expect
    .poll(() => byType('changed').filter(event => event.session === 'open-clean-check').length)
    .toBeGreaterThan(0);
});

test('opening a rich schema v4 document ending with non-paragraph blocks emits opened cleanly without changed and tracks snapshot dirty accurately', async ({
  page,
}) => {
  const { byType } = await openFixture(page, { title: '前置标题', paragraphs: ['前置正文'] });
  await page.evaluate(() => {
    window.dontskbReceive({
      type: 'open',
      session: 'open-rich-clean',
      readOnly: false,
      showTitle: true,
      title: '富文本架构页',
      content: {
        type: 'doc',
        content: [
          { type: 'heading', attrs: { blockId: 'h1', level: 1 }, content: [{ type: 'text', text: '一级标题' }] },
          {
            type: 'paragraph',
            attrs: { blockId: 'p1' },
            content: [
              { type: 'text', text: '包含 ' },
              { type: 'text', text: 'inline code', marks: [{ type: 'code', attrs: {} }] },
              { type: 'text', text: ' 与 ' },
              { type: 'text', text: '外链', marks: [{ type: 'link', attrs: { href: 'https://dontskb.test' } }] },
            ],
          },
          {
            type: 'callout',
            attrs: { blockId: 'co1', kind: 'note' },
            content: [{ type: 'paragraph', attrs: { blockId: 'p2' }, content: [{ type: 'text', text: '提示' }] }],
          },
          {
            type: 'codeBlock',
            attrs: { blockId: 'cb1', language: 'ts' },
            content: [{ type: 'text', text: 'const x = 1;' }],
          },
          {
            type: 'table',
            attrs: { blockId: 't1' },
            content: [
              {
                type: 'tableRow',
                attrs: { blockId: 'tr1' },
                content: [
                  {
                    type: 'tableCell',
                    attrs: { blockId: 'td1' },
                    content: [{ type: 'paragraph', attrs: { blockId: 'p4' }, content: [{ type: 'text', text: '格' }] }],
                  },
                ],
              },
            ],
          },
          {
            type: 'orderedList',
            attrs: { blockId: 'ol1' },
            content: [
              {
                type: 'listItem',
                attrs: { blockId: 'li2' },
                content: [
                  { type: 'paragraph', attrs: { blockId: 'p3' }, content: [{ type: 'text', text: '结尾列表项' }] },
                ],
              },
            ],
          },
        ],
      },
    });
    window.dontskbReceive({ type: 'appearance', theme: 'light', serif: false, wide: false });
  });

  await expect.poll(() => byType('opened').filter(event => event.session === 'open-rich-clean').length).toBe(1);
  await page.locator('.tiptap').click();
  await page.waitForTimeout(250);
  expect(byType('changed').filter(event => event.session === 'open-rich-clean')).toHaveLength(0);

  await page.evaluate(() =>
    window.dontskbReceive({ type: 'snapshot', session: 'open-rich-clean', requestId: 501, freeze: false }),
  );
  await expect
    .poll(() => byType('snapshot').find(event => event.requestId === 501))
    .toMatchObject({
      dirty: false,
      title: '富文本架构页',
    });
  const cleanSnapshot = byType('snapshot').find(event => event.requestId === 501) as {
    content: { content: Array<{ type: string }> };
  };
  expect(cleanSnapshot.content.content).toHaveLength(6);
  expect(cleanSnapshot.content.content.at(-1)?.type).toBe('orderedList');

  // Typing immediately marks snapshot dirty even before debounce emits changed.
  await page.locator('h1').click();
  await page.keyboard.type('A');
  await page.evaluate(() =>
    window.dontskbReceive({ type: 'snapshot', session: 'open-rich-clean', requestId: 502, freeze: false }),
  );
  await expect.poll(() => byType('snapshot').find(event => event.requestId === 502)).toMatchObject({ dirty: true });
  await expect
    .poll(() => byType('changed').filter(event => event.session === 'open-rich-clean').length)
    .toBeGreaterThan(0);

  // Undoing back to the baseline emits revert and clears dirty.
  await page.keyboard.press('ControlOrMeta+z');
  await page.evaluate(() =>
    window.dontskbReceive({ type: 'snapshot', session: 'open-rich-clean', requestId: 503, freeze: false }),
  );
  await expect.poll(() => byType('snapshot').find(event => event.requestId === 503)).toMatchObject({ dirty: false });
});

test('opening an invalid document destroys the previous editor and emits error', async ({ page }) => {
  const { byType } = await openFixture(page, { title: '前置标题', paragraphs: ['前置正文'] });
  await page.evaluate(() =>
    window.dontskbReceive({
      type: 'open',
      session: 'invalid-doc',
      readOnly: false,
      title: '坏文档',
      content: { type: 'doc', content: [{ type: 'unknownWidget', attrs: { blockId: 'u1' } }] },
    }),
  );
  await expect.poll(() => byType('error').filter(event => event.session === 'invalid-doc').length).toBe(1);
  expect(byType('opened').filter(event => event.session === 'invalid-doc')).toHaveLength(0);
  await expect(page.locator('#editor-body .tiptap')).toHaveCount(0);
});
