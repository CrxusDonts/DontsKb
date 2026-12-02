import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from '@playwright/test';
import { assertToolDetailLoaded } from './agent-execution-evidence.mjs';

test('an expanded loading item is not evidence of visible input and output', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent('<details open><summary>了解文章格式</summary><p role="status">正在读取详情…</p></details>');
    const detail = page.locator('details');
    await assert.rejects(assertToolDetailLoaded(detail, 100));
    await detail.evaluate(element => {
      element.querySelector('p').remove();
      element.insertAdjacentHTML(
        'beforeend',
        '<h4>参数</h4><pre>{"family":"all"}</pre><h4>结果</h4><pre>{"supported":true}</pre>',
      );
    });
    await assertToolDetailLoaded(detail);
  } finally {
    await browser.close();
  }
});
