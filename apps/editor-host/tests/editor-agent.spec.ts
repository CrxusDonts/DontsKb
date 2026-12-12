import { expect, type Page, test } from '@playwright/test';

const entry = new URL('../../flutter_client/assets/editor/index.html', import.meta.url).href;

async function writingFixture(page: Page, agentEnabled = true, text = '当前段落') {
  const messages: Record<string, unknown>[] = [];
  await page.exposeFunction('captureWritingEvent', (detail: string) => messages.push(JSON.parse(detail)));
  await page.addInitScript(() => {
    Object.defineProperty(window, 'webkit', {
      configurable: true,
      value: {
        messageHandlers: {
          editor: {
            postMessage: (detail: string) =>
              (window as unknown as { captureWritingEvent: (detail: string) => void }).captureWritingEvent(detail),
          },
        },
      },
    });
  });
  await page.goto(entry);
  await page.evaluate(
    ({ agentEnabled, text }) =>
      window.dontskbReceive({
        type: 'open',
        session: 'writing',
        agentEnabled,
        content: {
          type: 'doc',
          content: [
            { type: 'paragraph', attrs: { blockId: 'first' }, content: [{ type: 'text', text }] },
            { type: 'paragraph', attrs: { blockId: 'empty' } },
          ],
        },
      }),
    { agentEnabled, text },
  );
  return () => messages.filter(event => event.type === 'askAgent');
}

test('the writing slash command opens the Agent and sends presets only with a source paragraph', async ({ page }) => {
  const requests = await writingFixture(page);
  const first = page.locator('[data-blockid="first"]');
  const empty = page.locator('[data-blockid="empty"]');
  await first.click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' /ai');
  await expect(page.getByRole('option', { name: /问 AI 写作/ })).toBeVisible();
  await page.getByRole('button', { name: '总结解释' }).click();
  await expect(first).toHaveText('当前段落 ');
  await expect.poll(requests).toEqual([
    expect.objectContaining({
      text: '当前段落',
      prompt: expect.stringContaining('总结'),
      autoSend: true,
      excerptId: expect.any(Number),
    }),
  ]);

  await empty.click();
  await page.keyboard.insertText('／ai');
  await page.getByRole('button', { name: '扩写补充' }).click();
  await expect.poll(requests).toHaveLength(2);
  expect(requests()[1]).toMatchObject({ text: '', prompt: expect.stringContaining('扩写'), autoSend: false });
  expect(requests()[1]).not.toHaveProperty('excerptId');
  await expect(empty).toHaveText('');

  await empty.click();
  await page.keyboard.insertText('/ai');
  await page.keyboard.press('Enter');
  await expect.poll(requests).toHaveLength(3);
  expect(requests()[2]).toMatchObject({ text: '', autoSend: false });
  expect(requests()[2]).not.toHaveProperty('prompt');
});

test('the writing slash command stays hidden when Agent is unavailable', async ({ page }) => {
  const requests = await writingFixture(page, false);
  await page.locator('[data-blockid="empty"]').click();
  await page.keyboard.insertText('/ai');
  await expect(page.getByRole('option', { name: /问 AI 写作/ })).toHaveCount(0);
  expect(requests()).toHaveLength(0);
});

test('a custom writing instruction retains the selected range and waits for composition', async ({ page }) => {
  const requests = await writingFixture(page);
  const first = page.locator('[data-blockid="first"]');
  const open = page.locator('summary[aria-label="选区询问 Agent"]');
  await first.click({ position: { x: 1, y: 10 } });
  await page.keyboard.press('Shift+ArrowRight');
  await open.click();
  const input = page.getByRole('textbox', { name: '向 AI 输入处理指令' });
  await expect(input).toBeFocused();
  await input.fill('用一行解释');
  await input.dispatchEvent('compositionstart');
  await input.press('Enter');
  expect(requests()).toHaveLength(0);
  await expect(input).toBeVisible();
  await input.dispatchEvent('compositionend');
  await input.press('Enter');
  await expect.poll(requests).toEqual([
    expect.objectContaining({
      text: '当',
      prompt: '用一行解释',
      autoSend: true,
      excerptId: expect.any(Number),
    }),
  ]);
  await expect(first).toHaveText('当前段落');
});

test('the writing panel stays inside a short, narrow editor', async ({ page }) => {
  await page.setViewportSize({ width: 350, height: 420 });
  await writingFixture(page, true, `${'前文内容 '.repeat(22)}选择结尾`);
  await page.locator('[data-blockid="first"]').evaluate(block => {
    (block.closest('.tiptap') as HTMLElement).focus();
    const text = block.firstChild!;
    const end = text.textContent!.length;
    const range = document.createRange();
    range.setStart(text, end - 2);
    range.setEnd(text, end);
    const selection = getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  await page.locator('summary[aria-label="选区询问 Agent"]').click();
  const input = page.getByRole('textbox', { name: '向 AI 输入处理指令' });
  await expect(input).toBeFocused();
  const panel = input.locator('xpath=ancestor::div[contains(@class,"selection-panel")]');
  const insideWindow = () =>
    panel.evaluate(node => {
      const { left, top, right, bottom } = node.getBoundingClientRect();
      return left >= 0 && top >= 0 && right <= window.innerWidth && bottom <= window.innerHeight;
    });
  await expect.poll(insideWindow).toBe(true);
  await page.setViewportSize({ width: 320, height: 330 });
  await expect.poll(insideWindow).toBe(true);
  await input.press('ArrowDown');
  await expect(page.getByRole('button', { name: '附加选区' })).toBeFocused();
});

test('the block menu offers redraw only for a supported diagram', async ({ page }) => {
  const events: Record<string, unknown>[] = [];
  await page.exposeFunction('captureAgentEvent', (detail: string) => events.push(JSON.parse(detail)));
  await page.addInitScript(() => {
    Object.defineProperty(window, 'webkit', {
      configurable: true,
      value: {
        messageHandlers: {
          editor: {
            postMessage: (detail: string) =>
              (window as unknown as { captureAgentEvent: (detail: string) => void }).captureAgentEvent(detail),
          },
        },
      },
    });
  });
  await page.goto(entry);
  await page.evaluate(() =>
    window.dontskbReceive({
      type: 'open',
      session: 'draw-test',
      agentEnabled: true,
      content: {
        type: 'doc',
        content: [
          { type: 'paragraph', attrs: { blockId: 'plain' }, content: [{ type: 'text', text: '普通正文' }] },
          {
            type: 'codeBlock',
            attrs: { blockId: 'diagram', language: 'mermaid' },
            content: [{ type: 'text', text: 'flowchart LR\n A --> B' }],
          },
        ],
      },
    }),
  );
  const menu = page.locator('#block-menu-toggle');
  const redraw = page.getByRole('button', { name: '让 Agent 重画此图' });
  await page.locator('[data-blockid="plain"]').click();
  await menu.click();
  await expect(redraw).toHaveCount(0);
  await page.keyboard.press('Escape');
  const diagram = page.locator('[data-blockid="diagram"]');
  const sourceButton = diagram.getByRole('button', { name: '查看源码' });
  if (await sourceButton.isVisible()) await sourceButton.click();
  await diagram.locator('code').click();
  await menu.click();
  await redraw.click();
  await expect
    .poll(() => events.filter(event => event.type === 'askAgentDiagram'))
    .toEqual([expect.objectContaining({ session: 'draw-test', blockId: 'diagram' })]);
});

test('asks about selected text and uses a preset for the current block', async ({ page }) => {
  await page.addInitScript(() => {
    document.addEventListener('record-editor-message', event => {
      const target = document.querySelector('#test-agent-messages');
      if (target) target.textContent += `${(event as CustomEvent<string>).detail}\n`;
    });
    Object.defineProperty(window, 'webkit', {
      configurable: true,
      value: {
        messageHandlers: {
          editor: {
            postMessage: (detail: string) => {
              document.dispatchEvent(new CustomEvent('record-editor-message', { detail }));
            },
          },
        },
      },
    });
  });
  await page.goto(entry);
  await page.evaluate(() => {
    const log = document.createElement('pre');
    log.id = 'test-agent-messages';
    log.hidden = true;
    document.body.append(log);
    window.dontskbReceive({
      type: 'open',
      session: 'article',
      agentEnabled: true,
      content: {
        type: 'doc',
        content: [
          { type: 'paragraph', attrs: { blockId: 'p1' }, content: [{ type: 'text', text: '第一段' }] },
          { type: 'paragraph', attrs: { blockId: 'p2' }, content: [{ type: 'text', text: '第二段' }] },
        ],
      },
    });
  });
  const first = page.locator('[data-blockid="p1"]');
  await first.click({ position: { x: 2, y: 10 } });
  await page.keyboard.press('Shift+ArrowRight');
  await page.locator('summary[aria-label="选区询问 Agent"]').click();
  await page.getByRole('button', { name: '附加选区' }).click();
  const requests = async () =>
    (await page.locator('#test-agent-messages').textContent())!
      .trim()
      .split('\n')
      .map(line => JSON.parse(line))
      .filter(event => event.type === 'askAgent');
  await expect.poll(requests).toEqual([expect.objectContaining({ session: 'article', text: '第', autoSend: false })]);
  await page.locator('[data-blockid="p2"]').click();
  await page.locator('#block-menu-toggle').click();
  await page.getByRole('button', { name: '润色此块' }).click();
  await expect.poll(requests).toEqual([
    expect.objectContaining({ session: 'article', text: '第', autoSend: false }),
    expect.objectContaining({
      session: 'article',
      text: '第二段',
      prompt: expect.stringContaining('润色'),
      autoSend: true,
    }),
  ]);

  const excerpt = (await requests())[0];
  expect(excerpt.excerptId).toEqual(expect.any(Number));
  await first.click({ position: { x: 2, y: 10 } });
  await page.keyboard.insertText('前');
  await page.evaluate(excerptId => {
    for (let times = 0; times < 2; times++) {
      window.dontskbReceive({
        type: 'insertAgentAnswer',
        session: 'article',
        requestId: 92,
        mode: 'replace',
        excerptId,
        markdown: '**改写**',
      });
    }
  }, excerpt.excerptId);
  await expect(first).toHaveText('前改写一段');
  await expect(first.locator('strong')).toHaveText('改写');
  await expect(page.locator('[data-blockid="p2"]')).toHaveText('第二段');
  await page.evaluate(excerptId => {
    window.dontskbReceive({
      type: 'insertAgentAnswer',
      session: 'article',
      requestId: 93,
      mode: 'replace',
      excerptId,
      markdown: '不应覆盖',
    });
    window.dontskbReceive({
      type: 'insertAgentAnswer',
      session: 'article',
      requestId: 94,
      mode: 'append',
      markdown: '## 文末',
    });
  }, excerpt.excerptId);
  await expect(page.locator('#test-agent-messages')).toContainText('"result":"staleSelection"');
  await expect(page.locator('.tiptap h2')).toHaveText('文末');
  await expect(first).toHaveText('前改写一段');

  const second = page.locator('[data-blockid="p2"]');
  await second.click({ position: { x: 2, y: 10 } });
  await page.keyboard.press('ArrowRight');
  await expect
    .poll(() =>
      second.evaluate(element => {
        const selection = window.getSelection();
        return selection?.anchorNode && element.contains(selection.anchorNode) ? selection.anchorOffset : -1;
      }),
    )
    .toBe(1);
  await page.evaluate(() => {
    window.dontskbReceive({
      type: 'insertAgentAnswer',
      session: 'article',
      requestId: 95,
      mode: 'cursor',
      markdown: '光标处',
    });
    window.dontskbReceive({ type: 'snapshot', session: 'article', requestId: 96, freeze: true });
    window.dontskbReceive({
      type: 'insertAgentAnswer',
      session: 'article',
      requestId: 97,
      mode: 'append',
      markdown: '冻结期间不插入',
    });
  });
  await expect(page.locator('#test-agent-messages')).toContainText('"requestId":95,"result":"inserted"');
  await expect(second).toHaveText('第光标处二段');
  await expect(page.locator('#test-agent-messages')).toContainText('"requestId":97,"result":"unavailable"');
  await expect(page.locator('.tiptap')).not.toContainText('冻结期间不插入');
});
