import assert from 'node:assert/strict';
import { expect } from '@playwright/test';

export async function blockFrameAcceptance(page, base) {
  await page.addInitScript(() => {
    window.readerClipboard = { text: null, fail: false };
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        async writeText(text) {
          if (window.readerClipboard.fail) throw new DOMException('Denied', 'NotAllowedError');
          window.readerClipboard.text = text;
        },
      },
    });
  });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${base}/blog/block-sizing`);
    const mermaid = page.locator('.mermaid-figure[data-block-height="400"]');
    await expect(mermaid.locator('img')).toBeVisible();
    for (const height of [320, 480, 640, 400]) {
      const frame = page.locator(`[data-block-height="${height}"]`);
      await expect(frame).toHaveCount(1);
      assert.ok(
        Math.abs((await frame.boundingBox()).height - height) < 1,
        `The complete public frame must retain ${height}px`,
      );
    }
    const code = page.locator('.code-block[data-block-height="640"]');
    await expect(code.getByRole('button', { name: '复制代码', exact: true })).toBeVisible();
    assert.equal(await code.locator('pre').evaluate(pre => pre.scrollHeight > pre.clientHeight), true);
    await code.locator('pre').evaluate(pre => {
      pre.scrollTop = pre.scrollHeight;
    });
    await expect(code.locator('code')).toContainText('const line79 = 79;');
    for (const figure of await page.locator('figure[data-block-height]').all()) {
      await expect(figure.locator('img')).toHaveCSS('object-fit', 'contain');
    }
    await mermaid.locator('summary').click();
    await expect(mermaid.locator('code')).toHaveText(
      'flowchart TD\n  Capture[收集资料] --> Review[审阅内容]\n  Review --> Publish[确认发布]',
    );
    await expect(page.locator('[data-after-sized-blocks]')).toBeVisible();
    const minimum = {
      image: page.locator('figure[data-fixture-block="image-min"]'),
      drawio: page.locator('figure[data-fixture-block="drawio-min"]'),
      code: page.locator('.code-block:has(pre[data-fixture-block="code-min"])'),
      mermaid: page.locator('.mermaid-figure:has(pre[data-fixture-block="mermaid-min"])'),
    };
    for (const [kind, frame] of Object.entries(minimum)) {
      await expect(frame).toHaveCount(1);
      const geometry = await frame.evaluate(element => {
        const box = element.getBoundingClientRect();
        return {
          height: box.height,
          width: box.width,
          parentWidth: element.parentElement.getBoundingClientRect().width,
        };
      });
      assert.ok(Math.abs(geometry.height - 160) < 1, `${kind} minimum whole frame must stay 160px high`);
      assert.ok(
        Math.abs(geometry.width - geometry.parentWidth * 0.2) < 1,
        `${kind} minimum whole frame must stay 20% wide`,
      );
      console.log(
        `Minimum ${kind} at ${width}px viewport: ${geometry.width.toFixed(2)} x ${geometry.height.toFixed(2)}px.`,
      );
    }
    const minCopy = minimum.code.getByRole('button', { name: '复制代码', exact: true });
    await expect(minCopy).toBeVisible();
    const copyBounds = await minCopy.boundingBox();
    const minBounds = await minimum.code.boundingBox();
    assert.ok(copyBounds.width >= 44 && copyBounds.height >= 44, 'Minimum code keeps a 44px copy target');
    assert.ok(
      copyBounds.x >= minBounds.x && copyBounds.x + copyBounds.width <= minBounds.x + minBounds.width + 1,
      'Copy entry must remain inside the 20% frame',
    );
    await minCopy.click();
    await expect
      .poll(() => page.evaluate(() => window.readerClipboard.text))
      .toBe(Array.from({ length: 80 }, (_, i) => `const line${i} = ${i};`).join('\n'));
    const minPre = minimum.code.locator('pre');
    const viewport = await minPre.evaluate(pre => ({ height: pre.clientHeight, scrollHeight: pre.scrollHeight }));
    assert.ok(
      viewport.height >= 32 && viewport.scrollHeight > viewport.height,
      '160px code keeps a usable scrolling content region',
    );
    await minPre.evaluate(pre => {
      pre.scrollTop = pre.scrollHeight;
      pre.scrollLeft = pre.scrollWidth;
    });
    await expect(minPre.locator('code')).toContainText('const line79 = 79;');
    for (const figure of [minimum.image, minimum.drawio, minimum.mermaid]) {
      await expect(figure.locator('img')).toHaveCSS('object-fit', 'contain');
      await expect(figure.locator('.media-open')).toBeVisible();
      assert.ok(
        (await figure.locator('.media-open').boundingBox()).height >= 20,
        'Minimum media frames must retain a non-zero image entrance',
      );
      await figure.locator('.media-open').click();
      await expect(page.locator('.media-dialog')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.locator('.media-dialog')).not.toBeVisible();
    }
    await minimum.mermaid.locator('summary').click();
    await expect(minimum.mermaid.locator('details')).toHaveAttribute('open', '');
    await expect(minimum.mermaid.locator('details code')).toHaveText(
      'flowchart TD\n  Capture[收集资料] --> Review[审阅内容]\n  Review --> Publish[确认发布]',
    );
    await minimum.mermaid.locator('details').evaluate(details => {
      details.scrollTop = details.scrollHeight;
    });
    const sourceCopy = minimum.mermaid.getByRole('button', { name: '复制代码', exact: true });
    const sourceBounds = await sourceCopy.boundingBox();
    assert.ok(sourceBounds.width >= 44 && sourceBounds.height >= 44, 'Minimum Mermaid keeps a 44px source copy target');
    await sourceCopy.click();
    await expect.poll(() => page.evaluate(() => window.readerClipboard.text)).toContain('Capture[收集资料]');
    assert.ok(
      Math.abs((await minimum.mermaid.boundingBox()).height - 160) < 1,
      'Opening Mermaid source must retain the 160px outer frame',
    );
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  console.log(
    'Public block frames passed: image, Draw.io, code and Mermaid; exact 160px / 20% minimum and original heights, in-frame copy/source entrances and complete fitting images at 390/1440px.',
  );
}
