import { useEffect, useMemo, useRef, useState } from 'react';
import { useApiClient } from '../../app/providers';
import { getPlatform } from '../../platform/runtime';
import { Button } from '../../ui/button';
import { useAssetContent } from '../assets/asset-content';
import { buildHtmlRuntime } from './html-runtime';

export interface HtmlPreviewProps {
  source: string;
  externalResources: boolean;
  title: string;
  active?: boolean;
  excludedOrigins?: readonly string[];
  height?: number | string;
}
const noOrigins: readonly string[] = [];
export function HtmlPreview({
  source,
  externalResources,
  title,
  active = true,
  excludedOrigins = noOrigins,
  height = 420,
}: HtmlPreviewProps) {
  const container = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const titleRef = useRef(title);
  titleRef.current = title;
  const [visible, setVisible] = useState(typeof IntersectionObserver === 'undefined');
  const [attempt, setAttempt] = useState(0);
  const [ended, setEnded] = useState(false);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error' | 'blocked' | 'timeout'>('loading');
  const client = useAssetContent();
  const api = useApiClient();
  const [storageOrigins, setStorageOrigins] = useState<readonly string[] | null>(null);
  const [configurationFailed, setConfigurationFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void api.GET('/api/v1/assets/config', { signal: controller.signal }).then(
      ({ data }) => {
        if (!controller.signal.aborted) {
          if (data && Array.isArray(data.htmlExcludedOrigins)) setStorageOrigins(data.htmlExcludedOrigins);
          else setConfigurationFailed(true);
        }
      },
      () => {
        if (!controller.signal.aborted) setConfigurationFailed(true);
      },
    );
    return () => controller.abort();
  }, [api]);
  const originsKey = JSON.stringify([
    ...excludedOrigins,
    ...(storageOrigins ?? []),
    location.origin,
    getPlatform().apiOrigin,
  ]);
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
  const running = active && visible && !ended && storageOrigins !== null;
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
    const observer = new IntersectionObserver(entries => setVisible(entries.some(entry => entry.isIntersecting)), {
      rootMargin: '100px',
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!running) return;
    setStatus('loading');
    const timeout = window.setTimeout(() => setStatus(current => (current === 'loading' ? 'timeout' : current)), 12000);
    const receive = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || event.data?.instanceId !== instanceId) return;
      if (event.data.type === 'dontskb-html-host-ready') {
        frame.current?.contentWindow?.postMessage(
          { type: 'dontskb-html-init', instanceId, srcdoc: runtime.srcdoc, title: titleRef.current },
          '*',
        );
      } else if (
        event.data.type === 'dontskb-html-status' &&
        ['ready', 'error', 'blocked'].includes(event.data.status)
      ) {
        setStatus(current => (current === 'blocked' || current === 'error' ? current : event.data.status));
      }
    };
    window.addEventListener('message', receive);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener('message', receive);
    };
  }, [running, instanceId, runtime]);
  return (
    <div
      ref={container}
      className="html-preview relative overflow-hidden rounded-lg border border-subtle bg-raised"
      style={{ height }}
    >
      {running ? (
        <iframe
          ref={frame}
          key={instanceId}
          title={title || 'HTML 预览'}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          src={`/html-runtime-host.html#${instanceId}`}
          className="block h-full w-full border-0"
        />
      ) : (
        <div className="flex h-full items-center justify-center text-sm text-muted">
          {ended
            ? '登录已结束'
            : configurationFailed
              ? '无法加载预览配置，请稍后重试'
              : active
                ? storageOrigins === null
                  ? '正在准备预览…'
                  : '滚动到此处加载预览'
                : '预览已暂停'}
        </div>
      )}
      {running && status !== 'ready' ? (
        <div
          role="status"
          className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-3 rounded-lg border border-subtle bg-panel p-3 text-sm text-muted"
        >
          <span>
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
