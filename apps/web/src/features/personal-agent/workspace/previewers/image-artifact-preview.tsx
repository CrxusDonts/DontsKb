import { Segmented } from '@dontskb/ui/kit/segmented';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { ZoomableImage } from '../../../media/image-viewer';
import { CodeTextPreview } from './code-text-preview';
import { decodeUtf8Text, detectImageMimeFromBytes } from './file-loader';

type Backdrop = 'surface' | 'light' | 'dark';

const backdropClass: Record<Backdrop, string> = {
  surface: 'bg-kb-surface',
  light: 'bg-[#f8faf8] text-[#1f2a24]',
  dark: 'bg-[#1c2221] text-[#e4ebe6]',
};

export function ImageArtifactPreview({
  bytes,
  fileName,
  isSvg,
  headerMeta,
}: {
  bytes: Uint8Array;
  fileName: string;
  isSvg: boolean;
  headerMeta?: ReactNode;
}) {
  const [backdrop, setBackdrop] = useState<Backdrop>('surface');
  const [svgMode, setSvgMode] = useState<'preview' | 'source'>('preview');
  const [broken, setBroken] = useState(false);

  const svgText = useMemo(() => (isSvg ? decodeUtf8Text(bytes) : null), [bytes, isSvg]);
  const validSvg = isSvg && svgText !== null && /<svg[\s>]/i.test(svgText);
  const rasterMime = useMemo(() => (isSvg ? null : detectImageMimeFromBytes(bytes)), [bytes, isSvg]);
  const mime = isSvg ? (validSvg ? 'image/svg+xml' : null) : rasterMime;

  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    setBroken(false);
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
          className="rounded-kb-control border border-kb-line bg-kb-surface p-4 text-xs text-kb-fg-muted"
        >
          图片格式无法安全预览，请点击「下载」查看原文件。
        </div>
      </div>
    );
  }

  const svgToggle = isSvg ? (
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

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2.5">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <div className="flex min-w-0 flex-1 items-center gap-2 text-xs text-kb-fg-muted">
          {headerMeta ? headerMeta : isSvg ? svgToggle : <span className="truncate">点击图片可放大缩放</span>}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {headerMeta && svgToggle}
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

      {isSvg && svgMode === 'source' && svgText !== null ? (
        <CodeTextPreview text={svgText} fileName={fileName} languageHint="xml" />
      ) : url ? (
        <div
          data-image-backdrop={backdrop}
          className={`flex min-h-[260px] min-w-0 flex-1 overflow-auto rounded-kb-control border border-kb-line p-4 transition-colors ${backdropClass[backdrop]}`}
        >
          <div className="m-auto flex min-w-0 max-w-full items-center justify-center">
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
  );
}
