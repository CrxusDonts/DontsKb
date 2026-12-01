import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { useEffect, useState } from 'react';
import { ZoomableImage } from '../../media/image-viewer';
import { renderMermaid } from '@dontskb/editor/browser/mermaid-renderer';

type Preview = { source: string; url: string } | { source: string; error: true };

export function MermaidPreview({
  source,
  active = true,
  onRendered,
}: {
  source: string;
  active?: boolean;
  onRendered?: (url: string | null) => void;
}) {
  const [preview, setPreview] = useState<Preview | null>(null);

  useEffect(() => {
    let effectActive = true;
    let objectUrl: string | undefined;
    onRendered?.(null);
    if (active && source.trim()) {
      void renderMermaid(source)
        .then(svg => {
          if (!effectActive) return;
          objectUrl = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
          setPreview({ source, url: objectUrl });
          onRendered?.(objectUrl);
        })
        .catch(() => {
          if (effectActive) setPreview({ source, error: true });
        });
    }
    return () => {
      effectActive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [active, source, onRendered]);

  if (!active) return null;

  if (!source.trim())
    return (
      <p className="mermaid-message block-feedback flex min-h-32 flex-wrap items-center justify-center gap-3 m-0 border border-dashed border-kb-control bg-kb-sidebar p-4 text-kb-fg-muted wrap-anywhere rounded-kb-card text-[13px]">
        在源码中输入 Mermaid 语法，再切换到图表。
      </p>
    );
  if (!preview || preview.source !== source)
    return (
      <div
        className="mermaid-message block-feedback flex min-h-36 flex-col items-center justify-center gap-3 m-0 rounded-kb-card border-0 bg-kb-surface p-5 text-[13px] text-kb-fg-muted shadow-kb-card"
        role="status"
        aria-busy="true"
      >
        <div className="flex items-center gap-3" aria-hidden="true">
          <Skeleton className="h-9 w-24 rounded-lg" />
          <Skeleton className="h-0.5 w-6 rounded-full bg-kb-control" />
          <Skeleton className="h-9 w-28 rounded-lg bg-kb-subtle" />
        </div>
        <span className="text-xs text-kb-fg-faint">正在绘制图表…</span>
      </div>
    );
  if ('error' in preview)
    return (
      <p
        className="mermaid-message block-feedback flex min-h-32 flex-wrap items-center justify-center gap-3 m-0 border border-dashed p-4 wrap-anywhere border-kb-danger bg-kb-danger-tint text-kb-danger rounded-kb-card text-[13px]"
        role="alert"
      >
        无法渲染 Mermaid 图表，请切换到源码检查语法；修改后可重新预览。
      </p>
    );

  // An SVG image cannot execute diagram scripts or affect the surrounding page.
  return (
    <div className="mermaid-preview rounded-kb-card border-0 bg-kb-surface shadow-kb-card">
      <ZoomableImage
        key={preview.url}
        previewSizing="intrinsic"
        lightboxFrame="paper"
        src={preview.url}
        alt="Mermaid 图表"
        onError={() => setPreview({ source, error: true })}
      />
    </div>
  );
}
