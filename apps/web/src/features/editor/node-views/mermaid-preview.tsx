import type { MermaidTheme, MermaidThemeVariables } from '@dontskb/editor/browser/mermaid-renderer';
import * as mermaidRenderer from '@dontskb/editor/browser/mermaid-renderer';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ZoomableImage } from '../../media/image-viewer';

const NATIVE_MERMAID_THEME_VARIABLES: Readonly<Record<MermaidTheme, MermaidThemeVariables>> = {
  light: {
    primaryColor: '#ecece9',
    primaryTextColor: '#111113',
    primaryBorderColor: '#b4791f',
    lineColor: '#6e6e73',
    secondaryColor: '#f7ead7',
    tertiaryColor: '#fbfbfa',
  },
  dark: {
    primaryColor: '#394453',
    primaryTextColor: '#eef1f4',
    primaryBorderColor: '#e9b45c',
    lineColor: '#bdc6d1',
    secondaryColor: '#493c39',
    tertiaryColor: '#20252d',
  },
};

function resolveNativeMermaidRenderer(): typeof mermaidRenderer.renderMermaid {
  try {
    if (typeof mermaidRenderer.createMermaidRenderer === 'function') {
      return mermaidRenderer.createMermaidRenderer({ themeVariables: NATIVE_MERMAID_THEME_VARIABLES });
    }
  } catch {
    // Partial Vitest mocks may expose only renderMermaid on the module namespace.
  }
  return mermaidRenderer.renderMermaid;
}

const renderNativeMermaid = resolveNativeMermaidRenderer();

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
  const renderedRef = useRef<{ source: string; url: string } | null>(null);

  const revokeRendered = useCallback(() => {
    const existing = renderedRef.current;
    if (!existing) return;
    renderedRef.current = null;
    URL.revokeObjectURL(existing.url);
  }, []);

  useEffect(() => () => revokeRendered(), [revokeRendered]);

  useEffect(() => {
    let effectActive = true;
    if (!source.trim()) {
      revokeRendered();
      setPreview(null);
      onRendered?.(null);
      return;
    }
    if (!active) {
      if (renderedRef.current && renderedRef.current.source !== source) {
        revokeRendered();
        setPreview(null);
        onRendered?.(null);
      }
      return;
    }
    if (renderedRef.current?.source === source) {
      onRendered?.(renderedRef.current.url);
      return;
    }
    onRendered?.(null);
    void renderNativeMermaid(source)
      .then(svg => {
        if (!effectActive) return;
        revokeRendered();
        const objectUrl = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
        renderedRef.current = { source, url: objectUrl };
        setPreview({ source, url: objectUrl });
        onRendered?.(objectUrl);
      })
      .catch(() => {
        if (!effectActive) return;
        revokeRendered();
        setPreview({ source, error: true });
      });
    return () => {
      effectActive = false;
    };
  }, [active, source, onRendered, revokeRendered]);

  if (preview && !('error' in preview) && preview.source === source) {
    // An SVG image cannot execute diagram scripts or affect the surrounding page.
    return (
      <div
        hidden={!active}
        aria-hidden={!active || undefined}
        className="mermaid-preview rounded-kb-tile border-0 bg-kb-reading-surface-solid"
      >
        <ZoomableImage
          key={preview.url}
          previewSizing="intrinsic"
          lightboxFrame="paper"
          src={preview.url}
          alt="Mermaid 图表"
          onError={() => {
            revokeRendered();
            setPreview({ source, error: true });
          }}
        />
      </div>
    );
  }

  if (!active) return null;

  if (!source.trim())
    return (
      <p className="mermaid-message block-feedback flex min-h-32 flex-wrap items-center justify-center gap-3 m-0 border border-dashed border-kb-hairline bg-kb-well/50 p-4 text-kb-ink-2 wrap-anywhere rounded-kb-tile text-[13px]">
        在源码中输入 Mermaid 语法，再切换到图表。
      </p>
    );
  if (!preview || preview.source !== source)
    return (
      <div
        className="mermaid-message block-feedback flex min-h-36 flex-col items-center justify-center gap-3 m-0 rounded-kb-tile border-0 bg-kb-reading-surface-solid p-5 text-[13px] text-kb-ink-2"
        role="status"
        aria-busy="true"
      >
        <div className="flex items-center gap-3" aria-hidden="true">
          <Skeleton className="h-9 w-24 rounded-kb-ribbon" />
          <Skeleton className="h-0.5 w-6 rounded-full bg-kb-control" />
          <Skeleton className="h-9 w-28 rounded-kb-ribbon bg-kb-well" />
        </div>
        <span className="text-xs text-kb-ink-3">正在绘制图表…</span>
      </div>
    );
  return (
    <p
      className="mermaid-message block-feedback flex min-h-32 flex-wrap items-center justify-center gap-3 m-0 border border-dashed p-4 wrap-anywhere border-kb-danger bg-kb-danger-tint text-kb-danger rounded-kb-tile text-[13px]"
      role="alert"
    >
      无法渲染 Mermaid 图表，请切换到源码检查语法；修改后可重新预览。
    </p>
  );
}
