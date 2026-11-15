import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from '@playwright/test';
import { assertDiagramRendered } from './agent-diagram-evidence.mjs';

test('navigation SVG cannot satisfy saved Mermaid evidence', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(
      '<nav><svg width="30" height="30"><rect width="30" height="30"/></svg></nav><section id="editor"></section>',
    );
    await assert.rejects(assertDiagramRendered(page.locator('#editor'), 100));
    await page.locator('#editor').evaluate(element => {
      const image = document.createElement('img');
      image.alt = 'Mermaid 图表';
      image.src =
        'data:image/svg+xml,' +
        encodeURIComponent(
          '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><rect width="120" height="80" fill="green"/></svg>',
        );
      element.append(image);
    });
    await assertDiagramRendered(page.locator('#editor'));
  } finally {
    await browser.close();
  }
});
