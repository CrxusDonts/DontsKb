import { Button } from '@dontskb/ui/kit/button';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Globe2, LoaderCircle, RotateCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Capture, CaptureDetailApi } from '../capture-api';
import { captureKeys } from '../capture-api';

/** Metadata is independent of raw material and its revision. Never loads a remote preview image. */
export function CaptureUrlPreviewPanel({ capture, api }: { capture: Capture; api: CaptureDetailApi }) {
  const cache = useQueryClient();
  const key = ['captures', 'url-preview', capture.id] as const;
  const enabled = Boolean(capture.sourceUrl && !capture.trashedAt && api.urlPreview);
  const preview = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => api.urlPreview!(capture.id, signal),
    enabled,
    refetchOnWindowFocus: false,
    retry: false,
    refetchInterval: query => (enabled && query.state.data?.status === 'pending' ? 1500 : false),
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const status = preview.data?.status ?? capture.previewStatus;
  useEffect(() => {
    if (preview.data?.status !== 'ready' && preview.data?.status !== 'unavailable') return;
    void cache.invalidateQueries({ queryKey: captureKeys.detail(capture.id) });
    void cache.invalidateQueries({ queryKey: ['captures', 'list'] });
  }, [cache, capture.id, preview.data?.status, preview.dataUpdatedAt]);
  if (!capture.sourceUrl || capture.trashedAt || (status == null && !preview.error)) return null;
  const metadata = preview.data?.metadata;
  const title = preview.data ? metadata?.title : capture.previewTitle;
  const description = preview.data ? metadata?.description : capture.previewDescription;
  const siteName = preview.data ? metadata?.siteName : capture.previewSiteName;
  const reading =
    busy ||
    ((status === 'pending' || (enabled && preview.isPending && status !== 'ready')) && !preview.error && !error);
  const unavailable = status === 'unavailable' || !!preview.error || !!error;
  const retry = async () => {
    if (busy || !api.retryUrlPreview) return;
    setBusy(true);
    setError('');
    try {
      cache.setQueryData(key, await api.retryUrlPreview(capture.id));
    } catch (error) {
      setError(error instanceof Error ? error.message : '无法重新读取网页信息，请重试。');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section
      aria-label="链接预览"
      className="space-y-1 text-xs leading-6 text-kb-fg-muted [&>h3]:m-0 [&>h3]:text-sm [&>h3]:font-medium [&>h3]:text-kb-fg [&>p]:m-0"
    >
      {reading || unavailable ? (
        <div className="flex min-h-10 items-center gap-2 rounded-kb-control bg-kb-subtle px-3 py-2">
          {reading ? (
            <LoaderCircle aria-hidden className="size-4 shrink-0 animate-spin motion-reduce:animate-none" />
          ) : (
            <Globe2 aria-hidden className="size-4 shrink-0" />
          )}
          <p role={reading ? 'status' : undefined} className="m-0 min-w-0 flex-1 text-xs leading-5">
            {reading ? '正在读取网页信息…' : '暂未读取到网页信息'}
          </p>
          {api.retryUrlPreview && !reading && (
            <Button size="sm" variant="ghost" className="shrink-0 px-2" onClick={() => void retry()}>
              <RotateCw aria-hidden />
              重新读取
            </Button>
          )}
        </div>
      ) : (
        <>
          {title && title !== capture.displayTitle && <h3>{title}</h3>}
          {description && <p>{description}</p>}
          {siteName && <small>{siteName}</small>}
        </>
      )}

      {api.retryUrlPreview && !reading && !unavailable && (
        <Button size="sm" variant="ghost" className="px-2" onClick={() => void retry()}>
          <RotateCw aria-hidden />
          重新读取网页信息
        </Button>
      )}
    </section>
  );
}
