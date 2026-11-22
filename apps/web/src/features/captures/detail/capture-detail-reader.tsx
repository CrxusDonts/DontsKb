import { Button, IconButton } from '@dontskb/ui/kit/button';
import { Segmented } from '@dontskb/ui/kit/segmented';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { ExternalLink, LoaderCircle, RefreshCw } from 'lucide-react';
import { useProtectedImage } from '../../assets/asset-content';
import { ZoomableImage } from '../../media/image-viewer';
import type { CaptureDetail } from '../capture-api';
import { CaptureImage, clampedAspectRatio } from '../listing/capture-card';
import { formatCaptureShortTime } from '../listing/capture-copy';
import { CaptureMarkdownReader } from './capture-markdown-reader';

function ProtectedDetailImage({ assetId, alt }: { assetId: string; alt: string }) {
  const image = useProtectedImage(assetId);
  if (!image.url) {
    return (
      <div className="flex min-h-[220px] w-full items-center justify-center rounded-kb-card bg-kb-subtle text-sm text-kb-fg-faint">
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
  const hasReadable = Boolean(detail.snapshot?.hasReadableContent && detail.snapshot?.readableMarkdown);

  const wrapperClass = embedded
    ? `flex min-w-0 flex-col gap-3.5 ${className}`
    : `flex min-w-0 flex-col gap-4 border-b border-kb-line bg-kb-paper p-5 md:min-h-0 md:overflow-y-auto md:border-r md:border-b-0 md:p-6 ${className}`;

  const cardSurfaceClass = embedded ? 'min-w-0' : 'rounded-kb-card border border-kb-line bg-kb-surface p-5';

  return (
    <section aria-label="内容阅读区" className={wrapperClass}>
      {detail.kind === 'image' && (
        <div className="flex flex-col gap-4">
          {activeAsset && (
            <div className="relative overflow-hidden rounded-kb-card border border-kb-line bg-kb-surface p-2">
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
            <p className="m-0 whitespace-pre-wrap rounded-kb-card border border-kb-line bg-kb-surface p-4 text-[14px] leading-7 text-kb-fg">
              {detail.rawText.trim()}
            </p>
          )}
        </div>
      )}

      {detail.kind === 'link' && (
        <div className="flex min-w-0 flex-col gap-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Segmented
              aria-label="链接内容视图"
              size="sm"
              value={linkViewMode}
              onValueChange={value => onLinkViewModeChange(value as 'reader' | 'raw')}
              options={[
                { value: 'reader', label: '站内阅读' },
                { value: 'raw', label: '原始输入 / 快照' },
              ]}
            />
            {detail.snapshot?.status === 'pending' ? (
              <span className="inline-flex items-center gap-1.5 text-xs text-kb-primary">
                <LoaderCircle size={13} className="animate-spin motion-reduce:animate-none" aria-hidden />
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
            hasReadable && detail.snapshot?.readableMarkdown ? (
              <div className={cardSurfaceClass}>
                {(detail.snapshot.siteName || detail.snapshot.author || detail.snapshot.fetchedAt) && (
                  <div className="mb-3.5 flex flex-wrap items-center gap-2 border-b border-kb-line pb-2.5 text-xs text-kb-fg-faint">
                    {detail.snapshot.siteName && <span>{detail.snapshot.siteName}</span>}
                    {detail.snapshot.author && <span>· {detail.snapshot.author}</span>}
                    {detail.snapshot.fetchedAt && (
                      <span className="font-kb-mono">· 抓取于 {formatCaptureShortTime(detail.snapshot.fetchedAt)}</span>
                    )}
                  </div>
                )}
                <CaptureMarkdownReader markdown={detail.snapshot.readableMarkdown} />
              </div>
            ) : (
              <div className="flex flex-col gap-3 rounded-kb-card border border-dashed border-kb-line bg-kb-surface p-5 text-sm text-kb-fg-muted">
                <p className="m-0">
                  {detail.snapshot?.status === 'pending'
                    ? '正在提取网页正文，稍等片刻即可在站内纯净阅读。'
                    : detail.snapshot?.status === 'failed'
                      ? `网页快照抓取失败${detail.snapshot.errorCode ? `（${detail.snapshot.errorCode}）` : ''}，可点击“重新抓取”重试，或打开原始网页查看。`
                      : '该网页暂无站内提取正文，已保留原始链接与收集内容。'}
                </p>
                {detail.rawText.trim() && (
                  <p className="m-0 whitespace-pre-wrap rounded-kb-control bg-kb-sidebar p-3.5 text-[13.5px] leading-6 text-kb-fg">
                    {detail.rawText.trim()}
                  </p>
                )}
              </div>
            )
          ) : (
            <div className="flex flex-col gap-3 rounded-kb-card border border-kb-line bg-kb-surface p-4 text-sm">
              {detail.snapshot?.coverAssetId && (
                <div
                  className="overflow-hidden rounded-kb-control border border-kb-line bg-kb-subtle"
                  style={{
                    aspectRatio: String(
                      clampedAspectRatio(detail.snapshot.coverWidth, detail.snapshot.coverHeight, 16 / 9),
                    ),
                  }}
                >
                  <CaptureImage
                    assetId={detail.snapshot.coverAssetId}
                    width={detail.snapshot.coverWidth}
                    height={detail.snapshot.coverHeight}
                    alt={copyTitle || '网页封面'}
                  />
                </div>
              )}
              <div className="grid gap-1.5 text-xs text-kb-fg-muted">
                {detail.snapshot?.title && (
                  <div>
                    <span className="text-kb-fg-faint">网页标题：</span>
                    <span className="text-kb-fg">{detail.snapshot.title}</span>
                  </div>
                )}
                {detail.snapshot?.description && (
                  <div>
                    <span className="text-kb-fg-faint">网页描述：</span>
                    <span>{detail.snapshot.description}</span>
                  </div>
                )}
                {detail.sourceUrl && (
                  <div className="break-all">
                    <span className="text-kb-fg-faint">原始地址：</span>
                    <a
                      href={detail.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      referrerPolicy="no-referrer"
                      className="text-kb-primary underline underline-offset-2"
                    >
                      {detail.sourceUrl}
                    </a>
                  </div>
                )}
              </div>
              {detail.rawText.trim() && (
                <div className="border-t border-kb-line pt-3">
                  <div className="mb-1 text-xs text-kb-fg-faint">原始输入</div>
                  <p className="m-0 whitespace-pre-wrap text-[13.5px] leading-6 text-kb-fg">{detail.rawText.trim()}</p>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {detail.kind === 'quote' && (
        <div className={`flex flex-col gap-4 ${cardSurfaceClass}`}>
          <blockquote className="m-0 rounded-r-kb-menu-item border-l-[3px] border-kb-primary bg-kb-sidebar/75 py-2.5 pr-3 pl-4 font-kb-serif text-[15.5px] leading-[1.82] whitespace-pre-wrap text-kb-fg">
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
