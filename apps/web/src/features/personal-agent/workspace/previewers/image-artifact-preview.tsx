import { Maximize2, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { authSession } from '../../../auth/auth-client';
import { ZoomableImage } from '../../../media/image-viewer';
import { Button } from '../../cuelark/button';
import { ToggleGroup, ToggleGroupItem } from '../../cuelark/toggle-group';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../cuelark/tooltip';
import type { ArtifactViewMode } from '../workspace-types';
import { CodeTextPreview } from './code-text-preview';
import {
  decodeUtf8Text,
  detectImageMimeFromBytes,
  getCachedPreviewObjectUrl,
  getOrCreatePreviewObjectUrl,
} from './file-loader';

type Backdrop = 'surface' | 'light' | 'dark';

const backdropClass: Record<Backdrop, string> = {
  surface: 'kb-reading-sheet text-kb-ink',
  light: 'bg-white text-neutral-900',
  dark: 'bg-kb-float-bg text-kb-float-fg',
};

const MIN_INLINE_ZOOM = 0.5;
const MAX_INLINE_ZOOM = 2.5;
const ZOOM_STEP = 0.25;

export function ImageArtifactPreview({
  bytes,
  fileName,
  isSvg,
  headerMeta,
  viewMode,
  onViewModeChange,
}: {
  bytes: Uint8Array;
  fileName: string;
  isSvg: boolean;
  headerMeta?: ReactNode;
  viewMode?: ArtifactViewMode | undefined;
  onViewModeChange?: ((mode: ArtifactViewMode) => void) | undefined;
}) {
  const [backdrop, setBackdrop] = useState<Backdrop>('surface');
  const [internalMode, setInternalMode] = useState<ArtifactViewMode>('preview');
  const [fitMode, setFitMode] = useState<'fit' | 'custom'>('fit');
  const [zoom, setZoom] = useState(1);
  const [broken, setBroken] = useState(false);

  const isControlled = isSvg && viewMode !== undefined;
  const svgMode = isControlled ? viewMode : internalMode;
  const setSvgMode = (next: ArtifactViewMode) => {
    if (!isControlled) setInternalMode(next);
    onViewModeChange?.(next);
  };

  const svgText = useMemo(() => (isSvg ? decodeUtf8Text(bytes) : null), [bytes, isSvg]);
  const validSvg = isSvg && svgText !== null && /<svg[\s>]/i.test(svgText);
  const rasterMime = useMemo(() => (isSvg ? null : detectImageMimeFromBytes(bytes)), [bytes, isSvg]);
  const mime = isSvg ? (validSvg ? 'image/svg+xml' : null) : rasterMime;

  const cachedUrl = mime ? getCachedPreviewObjectUrl(bytes, mime) : null;
  const [resolvedUrl, setResolvedUrl] = useState<{ bytes: Uint8Array; mime: string; url: string } | null>(() =>
    cachedUrl && mime ? { bytes, mime, url: cachedUrl } : null,
  );
  const url =
    cachedUrl ?? (resolvedUrl && resolvedUrl.bytes === bytes && resolvedUrl.mime === mime ? resolvedUrl.url : null);

  useEffect(() => {
    try {
      return authSession.subscribe?.(event => {
        if (event === 'signed-out') setResolvedUrl(null);
      });
    } catch {
      return undefined;
    }
  }, []);

  useLayoutEffect(() => {
    setBroken(false);
    setFitMode('fit');
    setZoom(1);
    if (!mime) {
      setResolvedUrl(null);
      return;
    }
    // Both raster and SVG are rendered strictly via <img src={blobUrl}> (never inline SVG DOM),
    // which keeps SVG script-inert and external-resource-inert in browsers.
    const sessionUrl = getOrCreatePreviewObjectUrl(bytes, mime);
    if (sessionUrl) {
      setResolvedUrl(prev =>
        prev && prev.bytes === bytes && prev.mime === mime && prev.url === sessionUrl
          ? prev
          : { bytes, mime, url: sessionUrl },
      );
      return;
    }
    const next = URL.createObjectURL(new Blob([new Uint8Array(bytes).buffer], { type: mime }));
    setResolvedUrl({ bytes, mime, url: next });
    return () => URL.revokeObjectURL(next);
  }, [bytes, mime]);

  if (!mime || broken) {
    return (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
        {headerMeta && <div className="flex min-w-0 items-center gap-2 text-xs text-kb-fg-muted">{headerMeta}</div>}
        <div role="alert" className="kb-reading-sheet rounded-kb-hero-panel p-5 text-xs text-kb-ink-2">
          图片格式无法安全预览，请点击「下载」查看原文件。
        </div>
      </div>
    );
  }

  const svgToggle =
    isSvg && !isControlled ? (
      <ToggleGroup
        type="single"
        aria-label="SVG 显示方式"
        size="sm"
        value={svgMode}
        onValueChange={value => {
          if (value === 'preview' || value === 'source') setSvgMode(value);
        }}
      >
        <ToggleGroupItem value="preview">预览</ToggleGroupItem>
        <ToggleGroupItem value="source">源码</ToggleGroupItem>
      </ToggleGroup>
    ) : null;

  const stepZoom = (delta: number) => {
    setFitMode('custom');
    setZoom(current => Math.max(MIN_INLINE_ZOOM, Math.min(MAX_INLINE_ZOOM, Math.round((current + delta) * 100) / 100)));
  };

  const resetFit = () => {
    setFitMode('fit');
    setZoom(1);
  };

  return (
    <>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2.5">
        {(!isSvg || svgMode === 'preview' || !!headerMeta || !!svgToggle) && (
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 text-xs text-kb-fg-muted">
              {headerMeta}
              {(!isSvg || svgMode === 'preview') && (
                <div
                  role="group"
                  aria-label="画布缩放"
                  className="kb-glass-chrome inline-flex h-7 items-center gap-0.5 rounded-full px-1.5"
                >
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label="缩小"
                        className="size-6 rounded-full [&_svg]:size-3.5"
                        disabled={fitMode === 'custom' && zoom <= MIN_INLINE_ZOOM}
                        onClick={() => stepZoom(-ZOOM_STEP)}
                      >
                        <ZoomOut aria-hidden />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>缩小</TooltipContent>
                  </Tooltip>
                  <span
                    data-image-zoom-label
                    className="kb-tabular min-w-10 px-1 text-center text-[11.5px] text-kb-ink-2"
                  >
                    {fitMode === 'fit' ? '适应' : `${Math.round(zoom * 100)}%`}
                  </span>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label="放大"
                        className="size-6 rounded-full [&_svg]:size-3.5"
                        disabled={fitMode === 'custom' && zoom >= MAX_INLINE_ZOOM}
                        onClick={() => stepZoom(ZOOM_STEP)}
                      >
                        <ZoomIn aria-hidden />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>放大</TooltipContent>
                  </Tooltip>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={fitMode === 'fit' ? '实际尺寸' : '适应画布'}
                        className="size-6 rounded-full [&_svg]:size-3.5"
                        onClick={() => {
                          if (fitMode === 'fit') {
                            setFitMode('custom');
                            setZoom(1);
                          } else {
                            resetFit();
                          }
                        }}
                      >
                        fitMode === 'fit' ? <Maximize2 aria-hidden /> : <RotateCcw aria-hidden />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>{fitMode === 'fit' ? '实际尺寸 (100%)' : '适应画布'}</TooltipContent>
                  </Tooltip>
                </div>
              )}
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              {svgToggle}
              {(!isSvg || svgMode === 'preview') && (
                <ToggleGroup
                  type="single"
                  aria-label="图片背景切换"
                  size="sm"
                  value={backdrop}
                  onValueChange={value => {
                    if (value === 'surface' || value === 'light' || value === 'dark') setBackdrop(value);
                  }}
                >
                  <ToggleGroupItem value="surface">跟随主题</ToggleGroupItem>
                  <ToggleGroupItem value="light">浅色底</ToggleGroupItem>
                  <ToggleGroupItem value="dark">深色底</ToggleGroupItem>
                </ToggleGroup>
              )}
            </div>
          </div>
        )}

        {isSvg && svgMode === 'source' && svgText !== null && (
          <CodeTextPreview text={svgText} fileName={fileName} languageHint="xml" />
        )}
        {url && (
          <div
            data-image-backdrop={backdrop}
            data-image-fit={fitMode}
            hidden={isSvg && svgMode === 'source' && svgText !== null}
            aria-hidden={(isSvg && svgMode === 'source' && svgText !== null) || undefined}
            className={`min-h-[280px] min-w-0 flex-1 overflow-auto rounded-kb-hero-panel p-5 transition-colors ${isSvg && svgMode === 'source' && svgText !== null ? 'hidden' : 'flex'} ${backdropClass[backdrop]}`}
          >
            <div
              className="m-auto flex min-w-0 max-w-full items-center justify-center transition-transform duration-(--kb-dur-fast) motion-reduce:transition-none"
              style={
                fitMode === 'custom' && zoom !== 1
                  ? { transform: `scale(${zoom})`, transformOrigin: 'center center' }
                  : undefined
              }
            >
              <ZoomableImage
                src={url}
                alt={fileName}
                previewSizing="intrinsic"
                referrerPolicy="no-referrer"
                onError={() => setBroken(true)}
              />
            </div>
          </div>
        )}
      </div>
    </>
  );
}
