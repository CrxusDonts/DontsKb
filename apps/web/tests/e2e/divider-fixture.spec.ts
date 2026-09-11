import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');
for (const kind of ['paragraph', 'heading', 'bulletList']) {
  for (const offset of [0, 2, 4]) {
    test(`${kind} divider at ${offset} preserves surrounding text and one undo restores it`, async ({ page }) => {
      await page.goto(`/tests/e2e/fixtures/divider.html?kind=${kind}`);
      const editor = page.getByRole('textbox', { name: '正文编辑器' });
      await editor.click();
      await editor.evaluate((element, position) => {
        const text = element.querySelector('p, h2')?.firstChild;
        if (!text) throw new Error('Missing fixture text');
        const range = document.createRange();
        range.setStart(text, position);
        range.collapse(true);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        document.dispatchEvent(new Event('selectionchange'));
      }, offset);
      await page.keyboard.type('/divider');
      await expect(page.getByRole('listbox', { name: '插入块' })).toBeVisible();
      await expect(editor).toHaveText('前文后文'.slice(0, offset) + '/divider' + '前文后文'.slice(offset));
      // Separate typing from command history, so undo must restore the slash range too.
      await page.waitForTimeout(600);
      await page.keyboard.press('Enter');
      await expect(editor.locator('hr')).toHaveCount(1);
      await expect(editor).toHaveText('前文后文');
      const snapshot = JSON.parse((await page.getByLabel('文档数据').textContent()) ?? '{}');
      const ids: string[] = [];
      const collect = (node: { attrs?: { blockId?: string }; content?: unknown[] }) => {
        if (node.attrs?.blockId) ids.push(node.attrs.blockId);
        for (const child of node.content ?? []) collect(child as typeof node);
      };
      collect(snapshot);
      expect(new Set(ids).size).toBe(ids.length);
      if (kind === 'bulletList') await expect(editor.locator('li p').first()).toBeVisible();
      await page.keyboard.press('ControlOrMeta+z');
      await expect(editor.locator('hr')).toHaveCount(0);
      await expect(editor).toHaveText(`前文后文`.slice(0, offset) + '/divider' + '前文后文'.slice(offset));
      await expect(editor.locator(kind === 'heading' ? 'h2' : kind === 'bulletList' ? 'li p' : 'p')).toHaveCount(1);
    });
  }
}
