import { createHtmlHeightGuard, parseHtmlMetrics } from '@dontskb/editor/browser/html-embed-fit';
import { buildHtmlRuntime } from '@dontskb/editor/browser/html-runtime';
import { Button } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { useEffect, useMemo, useRef, useState } from 'react';
import { getPlatform } from '../../platform/runtime';
import { useAssetContent } from '../assets/asset-content';

export interface HtmlPreviewProps {
  source: string;
  externalResources: boolean;
  title: string;
  active?: boolean;
  excludedOrigins?: readonly string[];
  height?: number | string;
  maxHeight?: number | undefined;
  autoHeight?: boolean | undefined;
  frameless?: boolean | undefined;
}
const noOrigins: readonly string[] = [];
export function HtmlPreview({
  source,
  externalResources,
  title,
  active = true,
  excludedOrigins = noOrigins,
  height = 420,
  maxHeight,
  autoHeight = false,
  frameless = false,
}: HtmlPreviewProps) {
  const container = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const titleRef = useRef(title);
  titleRef.current = title;
  const [activated, setActivated] = useState(typeof IntersectionObserver === 'undefined');
  const [attempt, setAttempt] = useState(0);
  const [ended, setEnded] = useState(false);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error' | 'blocked' | 'timeout'>('loading');
  const [measuredHeight, setMeasuredHeight] = useState<number | null>(null);
  const client = useAssetContent();
  const originsKey = JSON.stringify([...excludedOrigins, location.origin, getPlatform().apiOrigin]);
  const instanceId = useMemo(() => crypto.randomUUID(), [source, externalResources, attempt, originsKey]);
  const runtime = useMemo(
    () =>
      buildHtmlRuntime(source, {
        externalResources,
        instanceId,
        excludedOrigins: JSON.parse(originsKey) as string[],
      }),
    [source, externalResources, instanceId, originsKey],
  );
  const running = active && activated && !ended;
  useEffect(
    () =>
      client.subscribe(event => {
        if (event === 'signed-out') setEnded(true);
      }),
    [client],
  );
  useEffect(() => {
    const element = container.current;
    if (!element || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      entries => {
        if (!entries.some(entry => entry.isIntersecting)) return;
        observer.disconnect();
        setActivated(true);
      },
      { rootMargin: '100px' },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    setMeasuredHeight(null);
    if (!running) return;
    setStatus('loading');
    const heightGuard = createHtmlHeightGuard();
    const timeout = window.setTimeout(() => setStatus(current => (current === 'loading' ? 'timeout' : current)), 12000);
    const receive = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || event.data?.instanceId !== instanceId) return;
      if (event.data.type === 'dontskb-html-host-ready') {
        frame.current?.contentWindow?.postMessage(
          { type: 'dontskb-html-init', instanceId, srcdoc: runtime.srcdoc, title: titleRef.current, autoHeight },
          '*',
        );
      } else if (
        event.data.type === 'dontskb-html-status' &&
        ['ready', 'error', 'blocked'].includes(event.data.status)
      ) {
        setStatus(current => (current === 'blocked' || current === 'error' ? current : event.data.status));
      } else if (autoHeight) {
        const metrics = parseHtmlMetrics(event.data, instanceId);
        if (metrics) {
          const accepted = heightGuard.accept(
            metrics.scaledHeight ?? metrics.height,
            container.current?.clientWidth || undefined,
            metrics.interactive ? { interactive: true } : undefined,
          );
          if (accepted !== null) setMeasuredHeight(accepted);
        }
      }
    };
    window.addEventListener('message', receive);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener('message', receive);
    };
  }, [running, instanceId, runtime, autoHeight]);
  const resolvedHeight =
    autoHeight && measuredHeight !== null
      ? maxHeight !== undefined
        ? Math.min(measuredHeight, maxHeight)
        : measuredHeight
      : height;
  return (
    <div
      ref={container}
      className={cn(
        'html-preview relative overflow-hidden bg-kb-reading-surface-solid',
        frameless ? 'rounded-none border-0' : 'rounded-kb-tile border-[0.5px] border-kb-hairline',
      )}
      style={{ height: resolvedHeight }}
    >
      {running ? (
        <iframe
          ref={frame}
          key={instanceId}
          title={title || 'HTML 预览'}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          src={`/html-runtime-host.html#${instanceId}`}
          className="block h-full w-full border-0 scheme-light dark:scheme-dark"
        />
      ) : (
        <div className="flex h-full items-center justify-center text-sm text-kb-fg-muted">
          {ended ? '登录已结束' : active ? '滚动到此处加载预览' : '预览已暂停'}
        </div>
      )}
      {running && status !== 'ready' ? (
        <div
          role="status"
          className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-3 rounded-kb-tile kb-glass-chrome p-3 text-sm text-kb-ink-2"
        >
          <span>
            {status === 'loading' && <Spinner className="me-1.5 align-middle" />}
            {status === 'loading'
              ? '正在加载预览…'
              : status === 'blocked'
                ? '部分资源受到限制，预览可能不完整'
                : status === 'timeout'
                  ? '预览未响应，可以重新运行'
                  : 'HTML 运行出错，可查看源码或重试'}
          </span>
          {status !== 'loading' ? (
            <Button size="sm" onClick={() => setAttempt(value => value + 1)}>
              重新运行
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
