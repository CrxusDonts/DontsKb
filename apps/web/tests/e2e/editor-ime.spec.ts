import { expect, test } from '@playwright/test';
import type { Editor } from '@tiptap/react';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires the isolated Vite fixture.');

test('WebKit candidate commit preserves text, block identity, undo and normal Enter', async ({ page, browserName }) => {
  test.skip(browserName !== 'webkit', 'Replays a WebKit-specific native DOM mutation.');
  await page.goto('/tests/e2e/fixtures/editor-controls.html');
  const editor = page.getByRole('textbox', { name: '正文编辑器' });
  await editor.evaluate(element => {
    const instance = (element as HTMLElement & { editor: Editor }).editor;
    instance.chain().setContent('<p data-blockid="ime-original"></p>').setMeta('addToHistory', false).run();
    instance.commands.setTextSelection(1);
    instance.view.focus();
    element.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    const paragraph = element.querySelector('p')!;
    paragraph.textContent = "ce'shi";
    window.getSelection()!.setPosition(paragraph.firstChild, 6);
  });
  await expect
    .poll(() => editor.evaluate(element => (element as HTMLElement & { editor: Editor }).editor.state.doc.textContent))
    .toBe("ce'shi");
  // A user may pause to choose a candidate beyond the history grouping delay.
  await page.waitForTimeout(600);
  await editor.evaluate(element => {
    const text = element.querySelector('p')!.firstChild!;
    const range = new StaticRange({ startContainer: text, startOffset: 0, endContainer: text, endOffset: 6 });
    // Replay the native WKWebView sequence observed with Sogou: removing the
    // complete preedit text temporarily removes its paragraph as well.
    const beforeInput = new InputEvent('beforeinput', {
      bubbles: true,
      inputType: 'deleteCompositionText',
      isComposing: true,
    });
    // Untrusted InputEvents expose no native target ranges in these engines.
    Object.defineProperty(beforeInput, 'getTargetRanges', { value: () => [range] });
    element.dispatchEvent(beforeInput);
    element.replaceChildren(document.createElement('br'));
    window.getSelection()!.setPosition(element, 0);
  });
  await expect(editor).toHaveText('');
  await expect(editor.locator('p')).toHaveCount(1);
  await expect(editor.locator('p')).toHaveAttribute('data-blockid', 'ime-original');
  await editor.dispatchEvent('input', { inputType: 'deleteCompositionText', isComposing: true });
  await page.keyboard.insertText('测试');
  await editor.dispatchEvent('compositionend', { data: '测试' });
  await expect(editor).toHaveText('测试');
  await expect(editor.locator('p')).toHaveCount(1);
  await expect(editor.locator('p')).toHaveAttribute('data-blockid', 'ime-original');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(editor).toHaveText('');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(editor).toHaveText('测试');
  await page.keyboard.press('Enter');
  await expect(editor.locator('p')).toHaveCount(2);
});

test('ordinary composition keeps surrounding text, marks and adjacent blocks', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/editor-controls.html');
  const editor = page.getByRole('textbox', { name: '正文编辑器' });
  await editor.evaluate(element => {
    const instance = (element as HTMLElement & { editor: Editor }).editor;
    instance.commands.setContent(
      '<p data-blockid="surrounding"><strong>前ce\'shi后</strong></p><p data-blockid="tail">保留</p>',
    );
    instance.commands.setTextSelection(8);
    instance.view.focus();
    element.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    const text = element.querySelector('strong')!.firstChild!;
    const range = new StaticRange({ startContainer: text, startOffset: 1, endContainer: text, endOffset: 7 });
    const event = new InputEvent('beforeinput', {
      bubbles: true,
      inputType: 'deleteCompositionText',
      isComposing: true,
    });
    Object.defineProperty(event, 'getTargetRanges', { value: () => [range] });
    element.dispatchEvent(event);
    text.textContent = '前后';
    window.getSelection()!.setPosition(text, 1);
  });
  await expect(editor.locator('[data-blockid="surrounding"]')).toHaveText('前后');
  await editor.dispatchEvent('input', { inputType: 'deleteCompositionText', isComposing: true });
  await page.keyboard.insertText('测试');
  await editor.dispatchEvent('compositionend', { data: '测试' });
  await expect(editor.locator('[data-blockid="surrounding"] strong')).toHaveText('前测试后');
  await expect(editor.locator('[data-blockid="tail"]')).toHaveText('保留');
  await expect(editor.locator('p')).toHaveCount(2);
});
