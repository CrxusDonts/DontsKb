import { useEffect, useState } from 'react';
import { ZoomableImage } from '../../media/image-viewer';
import { renderMermaid } from './mermaid-renderer';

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
      <p className="mermaid-message block-feedback flex min-h-32 flex-wrap items-center justify-center gap-3 m-0 border border-dashed border-kb-control bg-kb-subtle p-4 text-kb-fg-muted wrap-anywhere rounded-[10px] text-[13px]">
        在源码中输入 Mermaid 语法，再切换到图表。
      </p>
    );
  if (!preview || preview.source !== source)
    return (
      <p
        className="mermaid-message block-feedback flex min-h-32 flex-wrap items-center justify-center gap-3 m-0 border border-dashed border-kb-control bg-kb-subtle p-4 text-kb-fg-muted wrap-anywhere rounded-[10px] text-[13px]"
        role="status"
      >
        正在绘制图表…
      </p>
    );
  if ('error' in preview)
    return (
      <p
        className="mermaid-message block-feedback flex min-h-32 flex-wrap items-center justify-center gap-3 m-0 border border-dashed p-4 wrap-anywhere border-kb-danger bg-kb-danger-tint text-kb-danger rounded-[10px] text-[13px]"
        role="alert"
      >
        无法渲染 Mermaid 图表，请切换到源码检查语法；修改后可重新预览。
      </p>
    );

  // An SVG image cannot execute diagram scripts or affect the surrounding page.
  return (
    <div className="mermaid-preview rounded-[10px] border border-kb-line bg-kb-surface">
      <ZoomableImage
        key={preview.url}
        previewSizing="intrinsic"
        src={preview.url}
        alt="Mermaid 图表"
        onError={() => setPreview({ source, error: true })}
      />
    </div>
  );
}
