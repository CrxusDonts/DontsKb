import { buildHtmlRuntime } from '@dontskb/editor/browser/html-runtime';
import { type HtmlMetrics, parseHtmlMetrics } from '@dontskb/editor/browser/html-embed-fit';

type Reply = { source?: string; origin?: string };
type Attributes = {
  assetId: string;
  externalResources: boolean;
  title: string;
  autoHeight?: boolean;
  onMetrics?: (metrics: HtmlMetrics) => void;
};

export class InlineHtmlPreviews {
  private nextRequest = 0;
  private pending = new Map<number, (reply: Reply) => void>();
  private views = new Set<() => void>();
  private enabled = true;

  constructor(private emit: (type: string, fields: Record<string, unknown>) => void) {}

  receive(requestId: number, reply: Reply) {
    const complete = this.pending.get(requestId);
    this.pending.delete(requestId);
    complete?.(reply);
  }

  setEnabled(enabled: boolean) {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    for (const refresh of this.views) refresh();
  }

  attach(container: HTMLElement, attributes: () => Attributes) {
    let activated = false;
    let destroyed = false;
    let requestId: number | undefined;
    let frame: HTMLIFrameElement | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let detach: (() => void) | undefined;
    let assetId: string;
    let external: boolean;

    function clear() {
      clearTimeout(timer);
      detach?.();
      detach = undefined;
      frame?.remove();
      frame = undefined;
      container.replaceChildren();
    }

    const cancel = () => {
      if (requestId !== undefined && this.pending.delete(requestId)) this.emit('cancelInlineHtmlRead', { requestId });
      requestId = undefined;
      clear();
    };

    const feedback = (message: string, retry = false) => {
      const status = document.createElement('div');
      status.className = 'html-card-status';
      status.setAttribute('role', 'status');
      status.textContent = message;
      if (retry) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = '重试';
        button.addEventListener('click', load);
        status.append(button);
      }
      container.append(status);
      return status;
    };

    const load = () => {
      cancel();
      if (!activated || destroyed) return;
      if (!this.enabled) {
        feedback('登录原账号后可查看此 HTML。');
        return;
      }
      const attrs = attributes();
      assetId = attrs.assetId;
      external = attrs.externalResources;
      const status = feedback('正在加载 HTML…');
      requestId = ++this.nextRequest;
      const fail = () => {
        cancel();
        feedback('HTML 预览暂时无法加载。', true);
      };
      this.pending.set(requestId, ({ source, origin }) => {
        if (!source || !container.isConnected) return fail();
        frame = document.createElement('iframe');
        frame.sandbox.add('allow-scripts');
        frame.referrerPolicy = 'no-referrer';
        frame.title = attributes().title;
        const host = frame;
        const instanceId = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte =>
          byte.toString(16).padStart(2, '0'),
        ).join('');
        const runtime = buildHtmlRuntime(source, {
          instanceId,
          externalResources: external && !!origin,
          excludedOrigins: origin ? [origin, location.origin] : [],
        });
        const allowExternal = external && !!origin && runtime.externalOrigins.length > 0;
        const receive = (event: MessageEvent) => {
          if (event.source !== host.contentWindow || event.data?.instanceId !== instanceId) return;
          if (event.data.type === 'dontskb-html-host-ready') {
            if (allowExternal) this.emit('inlineHtmlOrigins', { instanceId, origins: runtime.externalOrigins });
            host.contentWindow?.postMessage(
              {
                type: 'dontskb-html-init',
                instanceId,
                srcdoc: runtime.srcdoc,
                title: attributes().title,
                autoHeight: Boolean(attributes().autoHeight),
              },
              '*',
            );
          }
          if (event.data.type === 'dontskb-html-status') {
            clearTimeout(timer);
            status.remove();
            if (event.data.status === 'blocked' && !container.querySelector('.html-card-status'))
              feedback('部分资源受到限制。');
            else if (event.data.status === 'error') fail();
          }
          const metrics = parseHtmlMetrics(event.data, instanceId);
          if (metrics) attributes().onMetrics?.(metrics);
        };
        window.addEventListener('message', receive);
        detach = () => {
          window.removeEventListener('message', receive);
          if (allowExternal) this.emit('inlineHtmlOrigins', { instanceId, origins: [] });
        };
        host.src = `html-runtime-host.html#${instanceId}`;
        container.prepend(host);
        timer = setTimeout(fail, 15000);
      });
      this.emit('readInlineHtml', { assetId, requestId });
    };

    this.views.add(load);
    const observer = new IntersectionObserver(
      entries => {
        if (destroyed || activated || !entries[entries.length - 1].isIntersecting) return;
        // 视口只决定何时首次加载。已经挂载的作品跟随正文会话，保留图内状态。
        activated = true;
        observer.disconnect();
        load();
      },
      { rootMargin: '200px' },
    );
    observer.observe(container);
    return {
      refresh() {
        const attrs = attributes();
        if (activated && (attrs.assetId !== assetId || attrs.externalResources !== external)) load();
        else if (frame) frame.title = attrs.title;
      },
      destroy: () => {
        observer.disconnect();
        destroyed = true;
        this.views.delete(load);
        cancel();
      },
    };
  }
}
