import { Spinner } from '@dontskb/ui/kit/spinner';
import { Button, IconButton } from '@dontskb/ui/kit/button';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { Segmented } from '@dontskb/ui/kit/segmented';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { ExternalLink, RefreshCw } from 'lucide-react';
import type { ReactNode } from 'react';
import { useProtectedImage } from '../../assets/asset-content';
import { ZoomableImage } from '../../media/image-viewer';
import type { CaptureCard, CaptureDetail } from '../capture-api';
import { CaptureImage, clampedAspectRatio } from '../listing/capture-card';
import {
  captureCardCopy,
  captureHostname,
  captureLinkInput,
  captureSnapshotDescription,
  formatCaptureShortTime,
  readableCaptureMarkdown,
} from '../listing/capture-copy';
import { CaptureMarkdownReader } from './capture-markdown-reader';

export function CaptureDetailPending({ card }: { card: CaptureCard | undefined }) {
  return (
    <div role="status" className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-5">
      {card && <h2 className="m-0 font-kb-serif text-lg font-semibold">{captureCardCopy(card).title}</h2>}
      <span className="text-xs text-kb-fg-muted">正在读取卡片…</span>
      <Skeleton className="h-4 w-4/5" />
      <Skeleton className="h-4 w-3/5" />
      <Skeleton className="h-28 w-full rounded-kb-card" />
    </div>
  );
}

function ProtectedDetailImage({ assetId, alt }: { assetId: string; alt: string }) {
  const image = useProtectedImage(assetId);
  if (image.error) {
    return (
      <div
        role="alert"
        className="flex min-h-[220px] items-center justify-center gap-3 rounded-kb-card bg-kb-subtle text-sm text-kb-fg-muted"
      >
        {image.error}
        <Button size="sm" variant="secondary" onClick={image.retry}>
          重试
        </Button>
      </div>
    );
  }
  if (!image.url) {
    return (
      <div
        role="status"
        className="flex min-h-[220px] w-full items-center justify-center rounded-kb-card bg-kb-subtle text-sm text-kb-fg-faint"
      >
        <Spinner className="me-1.5 align-middle" />
        正在加载图片…
      </div>
    );
  }
  return (
    <ZoomableImage
      src={image.url}
      alt={alt}
      crossOrigin="anonymous"
      referrerPolicy="no-referrer"
      onError={() => image.onError(image.version)}
    />
  );
}

export function CaptureDetailReader({
  detail,
  copyTitle,
  linkTitle,
  linkViewMode,
  onLinkViewModeChange,
  activeAssetIndex,
  onActiveAssetIndexChange,
  actionBusy,
  onRefreshSnapshot,
  embedded = false,
  className = '',
}: {
  detail: CaptureDetail;
  copyTitle: string;
  linkTitle?: ReactNode;
  linkViewMode: 'reader' | 'raw';
  onLinkViewModeChange: (mode: 'reader' | 'raw') => void;
  activeAssetIndex: number;
  onActiveAssetIndexChange: (index: number) => void;
  actionBusy: boolean;
  onRefreshSnapshot: () => void;
  embedded?: boolean;
  className?: string | undefined;
}) {
  const assets = detail.assets ?? [];
  const activeAsset = assets[activeAssetIndex] ?? assets[0];
  const snapshot = detail.snapshot;
  const readableMarkdown = readableCaptureMarkdown(detail);
  const description = captureSnapshotDescription(detail);
  const linkInput = captureLinkInput(detail);
  const extractedMarkdown = snapshot?.readableMarkdown;
  const rawInput = detail.rawText.trim();

  const cover = snapshot?.coverAssetId && (
    <div
      className="max-h-56 overflow-hidden rounded-kb-control bg-kb-subtle"
      style={{ aspectRatio: clampedAspectRatio(snapshot.coverWidth, snapshot.coverHeight, 16 / 9) }}
    >
      <CaptureImage
        assetId={snapshot.coverAssetId}
        width={snapshot.coverWidth}
        height={snapshot.coverHeight}
        alt=""
        className="size-full object-cover"
      />
    </div>
  );

  const wrapperClass = embedded
    ? `flex min-w-0 flex-col gap-3.5 ${className}`
    : `flex min-w-0 flex-col gap-5 border-b border-kb-line/70 bg-kb-paper p-5 md:min-h-0 md:overflow-y-auto md:border-r md:border-b-0 md:p-7 ${className}`;

  const cardSurfaceClass = embedded ? 'min-w-0' : 'rounded-[16px] border-0 bg-kb-surface p-6 shadow-kb-card';

  return (
    <section aria-label="内容阅读区" className={wrapperClass}>
      {detail.kind === 'image' && (
        <div className="flex flex-col gap-4">
          {activeAsset && (
            <div className="relative overflow-hidden rounded-[14px] border-0 bg-kb-surface p-2 shadow-kb-card">
              <ProtectedDetailImage assetId={activeAsset.assetId} alt={copyTitle || '收集图片'} />
              {assets.length > 1 && (
                <div className="mt-2 flex items-center justify-between text-xs text-kb-fg-faint">
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={activeAssetIndex <= 0}
                    onClick={() => onActiveAssetIndexChange(Math.max(0, activeAssetIndex - 1))}
                  >
                    上一张
                  </Button>
                  <span className="font-kb-mono">
                    {activeAssetIndex + 1} / {assets.length}
                    {activeAsset.width && activeAsset.height ? ` · ${activeAsset.width}×${activeAsset.height}` : ''}
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={activeAssetIndex >= assets.length - 1}
                    onClick={() => onActiveAssetIndexChange(Math.min(assets.length - 1, activeAssetIndex + 1))}
                  >
                    下一张
                  </Button>
                </div>
              )}
            </div>
          )}
          {assets.length > 1 && (
            <div className="flex flex-wrap gap-2">
              {assets.map((asset, index) => (
                <button
                  key={asset.assetId}
                  type="button"
                  onClick={() => onActiveAssetIndexChange(index)}
                  aria-label={`查看第 ${index + 1} 张图片`}
                  aria-pressed={index === activeAssetIndex}
                  className={`size-14 cursor-pointer appearance-none overflow-hidden rounded-kb-control border-2 border-solid bg-transparent p-0 transition ${
                    index === activeAssetIndex ? 'border-kb-primary' : 'border-kb-line opacity-75 hover:opacity-100'
                  }`}
                >
                  <CaptureImage assetId={asset.assetId} alt={`缩略图 ${index + 1}`} />
                </button>
              ))}
            </div>
          )}
          {detail.rawText.trim() && (
            <p className="m-0 whitespace-pre-wrap rounded-[14px] border-0 bg-kb-surface p-4 text-[14px] leading-7 text-kb-fg shadow-kb-card">
              {detail.rawText.trim()}
            </p>
          )}
        </div>
      )}

      {detail.kind === 'link' && (
        <div className="flex min-w-0 flex-col gap-3.5">
          {linkTitle}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Segmented
              aria-label="链接内容视图"
              size="sm"
              value={linkViewMode}
              onValueChange={value => onLinkViewModeChange(value as 'reader' | 'raw')}
              options={[
                { value: 'reader', label: readableMarkdown ? '站内阅读' : '书签' },
                { value: 'raw', label: '原始输入 / 快照' },
              ]}
            />
            {detail.snapshot?.status === 'pending' ? (
              <span className="inline-flex items-center gap-1.5 text-xs text-kb-primary">
                <Spinner />
                正在抓取快照…
              </span>
            ) : embedded ? (
              <TooltipProvider delayDuration={300}>
                <Tooltip content="重新抓取快照">
                  <IconButton
                    size="sm"
                    label="重新抓取"
                    disabled={actionBusy}
                    onClick={onRefreshSnapshot}
                    icon={<RefreshCw size={13} aria-hidden />}
                  />
                </Tooltip>
              </TooltipProvider>
            ) : (
              <Button size="sm" variant="ghost" disabled={actionBusy} onClick={onRefreshSnapshot}>
                <RefreshCw size={13} aria-hidden />
                重新抓取
              </Button>
            )}
          </div>

          {linkViewMode === 'reader' ? (
            <>
              {readableMarkdown ? (
                <div className={cardSurfaceClass}>
                  {(detail.sourceUrl || snapshot?.siteName || snapshot?.author || snapshot?.fetchedAt) && (
                    <div className="mb-3.5 flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-kb-line pb-2.5 text-xs text-kb-fg-faint">
                      {detail.sourceUrl && (
                        <a
                          href={detail.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          referrerPolicy="no-referrer"
                          aria-label="打开原网页"
                          className="inline-flex items-center gap-1 text-kb-primary hover:underline"
                        >
                          {snapshot?.siteName || captureHostname(detail) || '打开原网页'}
                          <ExternalLink size={12} aria-hidden />
                        </a>
                      )}
                      {!detail.sourceUrl && snapshot?.siteName && <span>{snapshot.siteName}</span>}
                      {snapshot?.author && <span>{snapshot.author}</span>}
                      {snapshot?.fetchedAt && <span>抓取于 {formatCaptureShortTime(snapshot.fetchedAt)}</span>}
                    </div>
                  )}
                  <CaptureMarkdownReader markdown={readableMarkdown} title={copyTitle} />
                </div>
              ) : (
                <div className="flex flex-col gap-3 overflow-hidden rounded-kb-card bg-kb-surface p-4 text-sm shadow-kb-card">
                  {cover}
                  {description && <p className="m-0 break-words leading-6 text-kb-fg">{description}</p>}
                  {detail.sourceUrl && (
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                      <span className="break-all text-xs text-kb-fg-muted">{captureHostname(detail)}</span>
                      <a
                        href={detail.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        referrerPolicy="no-referrer"
                        className="inline-flex items-center gap-1.5 text-kb-primary underline-offset-2 hover:underline"
                      >
                        打开原网页
                        <ExternalLink size={13} aria-hidden />
                      </a>
                    </div>
                  )}
                  {snapshot?.status === 'failed' && <p className="m-0 text-xs text-kb-fg-muted">抓取快照失败</p>}
                </div>
              )}
              {linkInput && (
                <p className="m-0 whitespace-pre-wrap break-words text-sm leading-6 text-kb-fg">{linkInput}</p>
              )}
              {assets.map((asset, index) => (
                <ProtectedDetailImage key={asset.assetId} assetId={asset.assetId} alt={`附图 ${index + 1}`} />
              ))}
            </>
          ) : (
            <div className="flex flex-col gap-4 rounded-kb-card bg-kb-surface p-4 text-sm shadow-kb-card">
              {cover}
              {snapshot?.title && snapshot.title !== copyTitle && (
                <p className="m-0 text-kb-fg">网页标题：{snapshot.title}</p>
              )}
              {description && <p className="m-0 break-words text-kb-fg-muted">{description}</p>}
              {snapshot?.status === 'failed' && (
                <p className="m-0 text-kb-fg-muted">
                  抓取快照失败{snapshot.errorCode ? `（${snapshot.errorCode}）` : ''}
                </p>
              )}
              {detail.sourceUrl && (
                <a
                  href={detail.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  referrerPolicy="no-referrer"
                  className="break-all text-kb-primary underline underline-offset-2"
                >
                  {detail.sourceUrl}
                </a>
              )}
              {rawInput && rawInput !== detail.sourceUrl?.trim() && (
                <div>
                  <div className="mb-1 text-xs text-kb-fg-faint">原始输入</div>
                  <p className="m-0 whitespace-pre-wrap break-words text-kb-fg">{detail.rawText}</p>
                </div>
              )}
              {extractedMarkdown?.trim() && (
                <div className="border-t border-kb-line pt-3">
                  <div className="mb-1 text-xs text-kb-fg-faint">快照提取文本</div>
                  <p className="m-0 whitespace-pre-wrap break-words text-kb-fg">{extractedMarkdown}</p>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {detail.kind === 'quote' && (
        <div className={`flex flex-col gap-4 ${cardSurfaceClass}`}>
          <blockquote className="m-0 border-l-[2.5px] border-kb-accent/70 py-1 pr-3 pl-4 font-kb-serif text-[16px] leading-[1.85] italic whitespace-pre-wrap text-kb-fg">
            {detail.rawText.trim()}
          </blockquote>
          {detail.sourceUrl && (
            <div className="flex items-center gap-2 border-t border-kb-line pt-3 text-xs text-kb-fg-muted">
              <span>摘自：</span>
              <a
                href={detail.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                referrerPolicy="no-referrer"
                className="inline-flex items-center gap-1 text-kb-primary underline underline-offset-2"
              >
                <span className="break-all">{detail.sourceUrl}</span>
                <ExternalLink size={12} aria-hidden />
              </a>
            </div>
          )}
          {assets.map((asset, index) => (
            <ProtectedDetailImage key={asset.assetId} assetId={asset.assetId} alt={`配图 ${index + 1}`} />
          ))}
        </div>
      )}

      {detail.kind === 'note' && (
        <div className={`flex flex-col gap-4 ${cardSurfaceClass}`}>
          {detail.rawText.trim() ? (
            <p className="m-0 whitespace-pre-wrap font-kb-serif text-[15px] leading-[1.82] text-kb-fg">
              {detail.rawText.trim()}
            </p>
          ) : (
            <p className="m-0 text-sm text-kb-fg-faint">暂无正文文本</p>
          )}
          {assets.length > 0 && (
            <div className="grid gap-3 pt-2">
              {assets.map((asset, index) => (
                <ProtectedDetailImage key={asset.assetId} assetId={asset.assetId} alt={`附图 ${index + 1}`} />
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
