import { buildHtmlRuntime } from '@dontskb/editor/browser/html-runtime';
import { computeHtmlFit, createHtmlHeightGuard, parseHtmlMetrics } from '@dontskb/editor/browser/html-embed-fit';

type HtmlPreviewResult = {
  status: 'ready' | 'blocked' | 'error' | 'timeout';
  externalOriginCount: number;
};

type HtmlPreviewOptions = {
  autoHeight?: boolean;
  onHeight?: (height: number) => void;
};

const AUTO_HEIGHT_MIN = 80;
const AUTO_HEIGHT_MAX = 2400;

let opened = false;
Object.assign(window, {
  dontskbHtmlPreviewOpen(
    source: string,
    externalResources: boolean,
    excludedOrigins: string[],
    options?: HtmlPreviewOptions,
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
    const autoHeight = options?.autoHeight === true;
    const onHeight = typeof options?.onHeight === 'function' ? options.onHeight : null;
    return new Promise(resolve => {
      try {
        const random = crypto.getRandomValues(new Uint8Array(16));
        const instanceId = Array.from(random, byte => byte.toString(16).padStart(2, '0')).join('');
        const runtime = buildHtmlRuntime(source, { externalResources, excludedOrigins, instanceId });
        const stage = document.getElementById('stage') ?? document.body;
        const frame = document.createElement('iframe');
        frame.sandbox.add('allow-scripts');
        frame.referrerPolicy = 'no-referrer';
        frame.title = 'HTML 预览';

        const heightGuard = createHtmlHeightGuard();
        let lastMetrics: { width: number; height: number } | null = null;
        let lastReportedHeight: number | null = null;
        const applyFit = () => {
          if (!lastMetrics) return;
          const hostW = Math.max(
            1,
            document.documentElement.clientWidth || stage.clientWidth || window.innerWidth || 1,
          );
          const fit = computeHtmlFit({
            containerWidth: hostW,
            naturalWidth: lastMetrics.width,
            naturalHeight: lastMetrics.height,
          });
          const viewH = window.innerHeight || document.documentElement.clientHeight || 0;
          frame.style.width = `${fit.frameWidth}px`;
          frame.style.height = `${autoHeight || fit.needsScale ? fit.frameHeight : Math.max(fit.frameHeight, viewH)}px`;
          frame.style.transform = fit.needsScale ? `scale(${fit.scale})` : '';
          const targetStageHeight = autoHeight ? fit.stageHeight : Math.max(fit.stageHeight, viewH);
          const acceptedStageHeight = heightGuard.accept(targetStageHeight, hostW);
          if (acceptedStageHeight !== null) {
            stage.style.height = `${acceptedStageHeight}px`;
            if (autoHeight && onHeight) {
              const reported = Math.max(AUTO_HEIGHT_MIN, Math.min(AUTO_HEIGHT_MAX, Math.ceil(acceptedStageHeight)));
              if (lastReportedHeight === null || Math.abs(reported - lastReportedHeight) > 2) {
                lastReportedHeight = reported;
                onHeight(reported);
              }
            }
          }
        };

        const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(applyFit) : null;
        ro?.observe(stage);
        addEventListener('resize', applyFit);
        addEventListener('message', event => {
          if (event.source !== frame.contentWindow) return;
          const metrics = parseHtmlMetrics(event.data, instanceId);
          if (!metrics) return;
          lastMetrics = { width: metrics.width, height: metrics.height };
          applyFit();
        });

        let settled = false;
        const finish = (status: HtmlPreviewResult['status']) => {
          if (settled) return;
          settled = true;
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
        stage.append(frame);
      } catch {
        resolve(failure);
      }
    });
  },
});
