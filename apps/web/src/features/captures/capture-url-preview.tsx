import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Button } from '../../ui/button';
import type { Capture, CaptureDetailApi } from './capture-api';
import { captureKeys } from './capture-api';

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
  if (!capture.sourceUrl || capture.trashedAt || status == null) return null;
  const metadata = preview.data?.metadata;
  const title = preview.data ? metadata?.title : capture.previewTitle;
  const description = preview.data ? metadata?.description : capture.previewDescription;
  const siteName = preview.data ? metadata?.siteName : capture.previewSiteName;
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
      className="capture-detail-preview rounded-xl border border-solid border-subtle bg-panel p-5 [&>h2]:mt-0 [&>h2]:text-sm [&>h2]:font-medium [&>h2]:text-muted [&>h3]:mb-2 [&>h3]:text-lg [&>p]:text-sm [&>p]:leading-7 [&>p]:text-muted [&>small]:text-xs [&>small]:text-muted"
    >
      <h2>链接预览</h2>
      {status === 'pending' ? (
        <p role="status">正在读取网页信息…</p>
      ) : status === 'unavailable' ? (
        <p>暂时没有网页预览，原始内容已保留。</p>
      ) : (
        <>
          <h3>{title || '网页未声明标题'}</h3>
          {description && <p>{description}</p>}
          {siteName && <small>{siteName}</small>}
        </>
      )}
      {(error || preview.error) && <p role="alert">{error || preview.error?.message}</p>}
      {api.retryUrlPreview && (
        <Button disabled={busy || status === 'pending'} onClick={() => void retry()}>
          重新读取网页信息
        </Button>
      )}
    </section>
  );
}
