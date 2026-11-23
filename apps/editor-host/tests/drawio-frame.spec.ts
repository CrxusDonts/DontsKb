import { expect, test } from '@playwright/test';

const entry = new URL('../../flutter_client/assets/editor/drawio.html', import.meta.url).href;
const site = 'https://embed.diagrams.net';
const xml = '<mxGraphModel><root><mxCell id="0"/></root></mxGraphModel>';
const png =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';

test('the isolated canvas accepts only its frame and exports validated XML and PNG together', async ({ page }) => {
  const messages: Record<string, unknown>[] = [];
  await page.exposeFunction('recordDrawio', (message: string) => messages.push(JSON.parse(message)));
  await page.addInitScript(() => {
    Object.defineProperty(window, 'webkit', {
      configurable: true,
      value: {
        messageHandlers: {
          drawio: {
            postMessage: (message: string) =>
              (window as unknown as { recordDrawio: (message: string) => void }).recordDrawio(message),
          },
        },
      },
    });
  });
  await page.route(`${site}/**`, route =>
    route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: `<button id="save">保存并退出</button><button id="invalid">无效保存</button>
      <p id="loaded"></p><script>
        const emit = message => parent.postMessage(JSON.stringify(message), '*');
        addEventListener('message', e => {
          const message = JSON.parse(e.data);
          if (message.action === 'load') document.querySelector('#loaded').textContent = message.xml;
          if (message.action === 'export') emit({event:'export',data:${JSON.stringify(png)}});
        });
        document.querySelector('#save').onclick = () => emit({event:'save',xml:${JSON.stringify(xml)}});
        document.querySelector('#invalid').onclick = () => emit({event:'save',xml:'<!DOCTYPE mxfile><mxfile/>'});
        emit({event:'init'});
      </script>`,
    }),
  );
  await page.goto(entry);
  await expect.poll(() => messages).toContainEqual({ type: 'ready' });
  await page.evaluate(() => (window as unknown as { dontskbDrawioOpen: (xml: null) => void }).dontskbDrawioOpen(null));
  const child = page.frameLocator('#canvas');
  await expect(child.locator('#loaded')).toContainText('<mxGraphModel>');
  await page.evaluate(
    host =>
      window.dispatchEvent(
        new MessageEvent('message', {
          source: window,
          origin: host,
          data: JSON.stringify({ event: 'save', xml: '<mxfile/>' }),
        }),
      ),
    site,
  );
  await child.locator('#invalid').click();
  await expect.poll(() => messages.filter(message => message.type === 'error')).toHaveLength(1);
  expect(messages.filter(message => message.type === 'exporting')).toHaveLength(0);
  await child.locator('#save').click();
  await expect
    .poll(() => messages.filter(message => message.type === 'exported'))
    .toEqual([{ type: 'exported', xml, png }]);
});
