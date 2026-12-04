import { Button } from '../../cuelark/button';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { Download, File } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { formatAssetSize } from '../../../../ui/format-bytes';
import type { ArtifactViewMode, LoadedWorkspaceAsset } from '../workspace-types';
import { CodeTextPreview } from './code-text-preview';
import { CsvTablePreview } from './csv-table-preview';
import {
  decodeUtf8Text,
  detectImageMimeFromBytes,
  detectPreviewKind,
  downloadAssetById,
  getCachedVerifiedAssetBytes,
  loadVerifiedAssetBytes,
  triggerBytesDownload,
} from './file-loader';
import { HtmlArtifactPreview } from './html-artifact-preview';
import { ImageArtifactPreview } from './image-artifact-preview';
import { MarkdownArtifactPreview } from './markdown-artifact-preview';

export interface PreviewLoadedPayload {
  bytes: Uint8Array;
  text: string | null;
}

export function PreviewRouter({
  asset,
  title,
  headerMeta,
  viewMode,
  onViewModeChange,
  onLoaded,
}: {
  asset: LoadedWorkspaceAsset;
  title?: string | undefined;
  headerMeta?: ReactNode;
  viewMode?: ArtifactViewMode | undefined;
  onViewModeChange?: ((mode: ArtifactViewMode) => void) | undefined;
  onLoaded?: ((payload: PreviewLoadedPayload | null) => void) | undefined;
}) {
  const [bytes, setBytes] = useState<Uint8Array | null>(() => getCachedVerifiedAssetBytes?.(asset) ?? null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(() => !(getCachedVerifiedAssetBytes?.(asset) ?? null));
  const [retry, setRetry] = useState(0);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    const cached = retry === 0 ? (getCachedVerifiedAssetBytes?.(asset) ?? null) : null;
    if (cached) {
      setBytes(cached);
      setError(null);
      setLoading(false);
      onLoaded?.({ bytes: cached, text: decodeUtf8Text(cached) });
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setBytes(null);
    onLoaded?.(null);

    void loadVerifiedAssetBytes(asset, controller.signal)
      .then(loaded => {
        if (controller.signal.aborted) return;
        setBytes(loaded);
        setLoading(false);
        onLoaded?.({ bytes: loaded, text: decodeUtf8Text(loaded) });
      })
      .catch((failure: unknown) => {
        if (controller.signal.aborted) return;
        setLoading(false);
        setError(failure instanceof Error ? failure.message : '预览加载失败，请重试。');
        onLoaded?.(null);
      });

    return () => controller.abort();
  }, [asset.assetId, asset.size, asset.sha256, retry]);

  async function handleDownload() {
    if (downloading) return;
    setDownloading(true);
    try {
      if (bytes) triggerBytesDownload(bytes, asset.fileName);
      else await downloadAssetById(asset);
    } catch {
      setError('文件下载失败，请重试。');
    } finally {
      setDownloading(false);
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
        {headerMeta && <div className="flex min-w-0 items-center gap-2 text-xs text-kb-fg-muted">{headerMeta}</div>}
        <div
          role="status"
          aria-label="正在加载预览"
          className="flex min-h-48 flex-1 flex-col gap-3 rounded-kb-surface border border-kb-line bg-kb-surface p-5 shadow-kb-surface"
        >
          <Skeleton className="h-4 w-1/3" />
          <Skeleton className="h-3.5 w-full" />
          <Skeleton className="h-3.5 w-4/5" />
          <Skeleton className="mt-1 min-h-24 w-full flex-1 rounded-[12px]" />
          <span className="sr-only">正在加载预览…</span>
        </div>
      </div>
    );
  }

  if (error || !bytes) {
    return (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
        {headerMeta && <div className="flex min-w-0 items-center gap-2 text-xs text-kb-fg-muted">{headerMeta}</div>}
        <div
          role="alert"
          className="flex min-h-48 flex-1 flex-col items-center justify-center gap-3 rounded-kb-surface border border-kb-line bg-kb-surface p-5 text-center shadow-kb-surface"
        >
          <p className="m-0 text-xs text-kb-danger">{error ?? '预览加载失败，请重试。'}</p>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="secondary" onClick={() => setRetry(value => value + 1)}>
              重试
            </Button>
            <Button size="sm" variant="ghost" disabled={downloading} onClick={() => void handleDownload()}>
              <Download aria-hidden />
              下载原文件
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const kind = detectPreviewKind(asset.fileName, asset.contentType);
  const text = decodeUtf8Text(bytes);

  if (kind === 'html' && text !== null) {
    return (
      <HtmlArtifactPreview
        key={asset.assetId}
        source={text}
        title={title || asset.fileName}
        fileName={asset.fileName}
        headerMeta={headerMeta}
        viewMode={viewMode}
        onViewModeChange={onViewModeChange}
      />
    );
  }
  if (kind === 'svg') {
    return (
      <ImageArtifactPreview
        bytes={bytes}
        fileName={asset.fileName}
        isSvg
        headerMeta={headerMeta}
        viewMode={viewMode}
        onViewModeChange={onViewModeChange}
      />
    );
  }
  if (kind === 'image' || detectImageMimeFromBytes(bytes)) {
    return <ImageArtifactPreview bytes={bytes} fileName={asset.fileName} isSvg={false} headerMeta={headerMeta} />;
  }
  if (kind === 'markdown' && text !== null) {
    return (
      <MarkdownArtifactPreview
        text={text}
        fileName={asset.fileName}
        headerMeta={headerMeta}
        viewMode={viewMode}
        onViewModeChange={onViewModeChange}
      />
    );
  }
  if (kind === 'csv' && text !== null) {
    return (
      <CsvTablePreview
        text={text}
        fileName={asset.fileName}
        headerMeta={headerMeta}
        viewMode={viewMode}
        onViewModeChange={onViewModeChange}
      />
    );
  }
  if (text !== null) {
    return <CodeTextPreview text={text} fileName={asset.fileName} headerMeta={headerMeta} />;
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
      {headerMeta && <div className="flex min-w-0 items-center gap-2 text-xs text-kb-fg-muted">{headerMeta}</div>}
      <div className="flex min-h-48 flex-1 flex-col items-center justify-center gap-3 rounded-kb-surface border border-kb-line bg-kb-surface p-6 text-center shadow-kb-surface">
        <File aria-hidden className="size-8 text-kb-fg-faint" />
        <div className="space-y-1">
          <p className="m-0 break-all text-sm font-medium text-kb-fg">{asset.fileName}</p>
          <p className="m-0 text-xs text-kb-fg-muted">
            {asset.contentType || '二进制文件'} · {formatAssetSize(asset.size || bytes.byteLength)}
          </p>
          <p className="m-0 text-xs text-kb-fg-faint">此文件类型不支持在线预览，可下载原文件查看。</p>
        </div>
        <Button size="sm" variant="secondary" disabled={downloading} onClick={() => void handleDownload()}>
          <Download aria-hidden />
          下载原文件
        </Button>
      </div>
    </div>
  );
}
