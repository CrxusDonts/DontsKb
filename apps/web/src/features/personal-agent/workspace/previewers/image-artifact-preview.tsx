import { IconButton } from '@dontskb/ui/kit/button';
import { Segmented } from '@dontskb/ui/kit/segmented';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { Maximize2, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { ZoomableImage } from '../../../media/image-viewer';
import type { ArtifactViewMode } from '../workspace-types';
import { CodeTextPreview } from './code-text-preview';
import { decodeUtf8Text, detectImageMimeFromBytes } from './file-loader';

type Backdrop = 'surface' | 'light' | 'dark';

const backdropClass: Record<Backdrop, string> = {
  surface: 'bg-kb-surface text-kb-fg',
  light: 'bg-white text-neutral-900',
  dark: 'bg-kb-code-bg text-kb-code-fg',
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

  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    setBroken(false);
    setFitMode('fit');
    setZoom(1);
    if (!mime) {
      setUrl(null);
      return;
    }
    // Both raster and SVG are rendered strictly via <img src={blobUrl}> (never inline SVG DOM),
    // which keeps SVG script-inert and external-resource-inert in browsers.
    const next = URL.createObjectURL(new Blob([new Uint8Array(bytes).buffer], { type: mime }));
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [bytes, mime]);

  if (!mime || broken) {
    return (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
        {headerMeta && <div className="flex min-w-0 items-center gap-2 text-xs text-kb-fg-muted">{headerMeta}</div>}
        <div
          role="alert"
          className="rounded-kb-surface border border-kb-line bg-kb-surface p-4 text-xs text-kb-fg-muted shadow-kb-surface"
        >
          图片格式无法安全预览，请点击「下载」查看原文件。
        </div>
      </div>
    );
  }

  const svgToggle =
    isSvg && !isControlled ? (
      <Segmented
        aria-label="SVG 显示方式"
        size="sm"
        value={svgMode}
        onValueChange={setSvgMode}
        options={[
          { value: 'preview', label: '预览' },
          { value: 'source', label: '源码' },
        ]}
      />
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
    <TooltipProvider>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2.5">
        {(!isSvg || svgMode === 'preview' || !!headerMeta || !!svgToggle) && (
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 text-xs text-kb-fg-muted">
              {headerMeta}
              {(!isSvg || svgMode === 'preview') && (
                <div
                  role="group"
                  aria-label="画布缩放"
                  className="inline-flex h-7 items-center gap-0.5 rounded-kb-control border border-kb-line bg-kb-surface px-1 shadow-kb-card"
                >
                  <Tooltip content="缩小">
                    <IconButton
                      size="sm"
                      label="缩小"
                      icon={<ZoomOut aria-hidden />}
                      className="size-6 rounded-kb-menu-item [&_svg]:size-3.5"
                      disabled={fitMode === 'custom' && zoom <= MIN_INLINE_ZOOM}
                      onClick={() => stepZoom(-ZOOM_STEP)}
                    />
                  </Tooltip>
                  <span
                    data-image-zoom-label
                    className="min-w-10 px-1 text-center text-[11.5px] tabular-nums text-kb-fg-muted"
                  >
                    {fitMode === 'fit' ? '适应' : `${Math.round(zoom * 100)}%`}
                  </span>
                  <Tooltip content="放大">
                    <IconButton
                      size="sm"
                      label="放大"
                      icon={<ZoomIn aria-hidden />}
                      className="size-6 rounded-kb-menu-item [&_svg]:size-3.5"
                      disabled={fitMode === 'custom' && zoom >= MAX_INLINE_ZOOM}
                      onClick={() => stepZoom(ZOOM_STEP)}
                    />
                  </Tooltip>
                  <Tooltip content={fitMode === 'fit' ? '实际尺寸 (100%)' : '适应画布'}>
                    <IconButton
                      size="sm"
                      label={fitMode === 'fit' ? '实际尺寸' : '适应画布'}
                      icon={fitMode === 'fit' ? <Maximize2 aria-hidden /> : <RotateCcw aria-hidden />}
                      className="size-6 rounded-kb-menu-item [&_svg]:size-3.5"
                      onClick={() => {
                        if (fitMode === 'fit') {
                          setFitMode('custom');
                          setZoom(1);
                        } else {
                          resetFit();
                        }
                      }}
                    />
                  </Tooltip>
                </div>
              )}
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              {svgToggle}
              {(!isSvg || svgMode === 'preview') && (
                <Segmented
                  aria-label="图片背景切换"
                  size="sm"
                  value={backdrop}
                  onValueChange={setBackdrop}
                  options={[
                    { value: 'surface', label: '跟随主题' },
                    { value: 'light', label: '浅色底' },
                    { value: 'dark', label: '深色底' },
                  ]}
                />
              )}
            </div>
          </div>
        )}

        {isSvg && svgMode === 'source' && svgText !== null ? (
          <CodeTextPreview text={svgText} fileName={fileName} languageHint="xml" />
        ) : url ? (
          <div
            data-image-backdrop={backdrop}
            data-image-fit={fitMode}
            className={`flex min-h-[280px] min-w-0 flex-1 overflow-auto rounded-kb-surface border border-kb-line p-5 shadow-kb-surface transition-colors ${backdropClass[backdrop]}`}
          >
            <div
              className="m-auto flex min-w-0 max-w-full items-center justify-center transition-transform duration-(--kb-dur-fast) motion-reduce:transition-none"
              style={fitMode === 'custom' && zoom !== 1 ? { transform: `scale(${zoom})`, transformOrigin: 'center center' } : undefined}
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
        ) : null}
      </div>
    </TooltipProvider>
  );
}
