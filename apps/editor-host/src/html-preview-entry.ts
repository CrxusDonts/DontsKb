import { buildHtmlRuntime } from '@dontskb/editor/browser/html-runtime';

type HtmlPreviewResult = {
  status: 'ready' | 'blocked' | 'error' | 'timeout';
  externalOriginCount: number;
};

let opened = false;
Object.assign(window, {
  dontskbHtmlPreviewOpen(
    source: string,
    externalResources: boolean,
    excludedOrigins: string[],
  ): Promise<HtmlPreviewResult> {
    const failure: HtmlPreviewResult = { status: 'error', externalOriginCount: 0 };
    if (
      opened ||
      typeof source !== 'string' ||
      typeof externalResources !== 'boolean' ||
      !Array.isArray(excludedOrigins)
    )
      return Promise.resolve(failure);
    opened = true;
    return new Promise(resolve => {
      try {
        const random = crypto.getRandomValues(new Uint8Array(16));
        const instanceId = Array.from(random, byte => byte.toString(16).padStart(2, '0')).join('');
        const runtime = buildHtmlRuntime(source, { externalResources, excludedOrigins, instanceId });
        const frame = document.createElement('iframe');
        frame.sandbox.add('allow-scripts');
        frame.referrerPolicy = 'no-referrer';
        frame.title = 'HTML 预览';
        const finish = (status: HtmlPreviewResult['status']) => {
          clearTimeout(timer);
          window.removeEventListener('message', receive);
          resolve({ status, externalOriginCount: runtime.externalOrigins.length });
        };
        const receive = (event: MessageEvent) => {
          if (
            event.source !== frame.contentWindow ||
            event.data?.type !== 'dontskb-html-status' ||
            event.data?.instanceId !== instanceId
          )
            return;
          if (event.data.status === 'ready' || event.data.status === 'blocked' || event.data.status === 'error')
            finish(event.data.status);
        };
        const timer = setTimeout(() => finish('timeout'), 12000);
        window.addEventListener('message', receive);
        frame.srcdoc = runtime.srcdoc;
        document.body.append(frame);
      } catch {
        resolve(failure);
      }
    });
  },
});
