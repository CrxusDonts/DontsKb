'use client';

import { ArrowLeftIcon, DownloadIcon, Maximize2Icon, Minimize2Icon, XIcon } from 'lucide-react';
import * as React from 'react';

import { enterOnce } from './motion';
import { cn } from './utils';

type ArtifactProps = Omit<React.ComponentProps<'section'>, 'title'> & {
  title: React.ReactNode;
  /** Kind shown as a label, e.g. "Document", "React component", "Chart". */
  kind?: string;
  compact?: boolean;
  onClose?: () => void;
  onDownload?: () => void;
  /** Extra header actions. */
  actions?: React.ReactNode;
};

/**
 * Something an agent made (a document, a component, a chart) shown in its own panel beside the chat, with a header
 * of actions and a full-screen toggle.
 */
function Artifact({
  title,
  kind,
  compact = false,
  onClose,
  onDownload,
  actions,
  className,
  children,
  ...props
}: ArtifactProps) {
  const panelRef = React.useRef<HTMLElement | null>(null);
  const [full, setFull] = React.useState(false);
  const [error, setError] = React.useState(false);
  React.useEffect(() => {
    const changed = () => setFull(document.fullscreenElement === panelRef.current);
    document.addEventListener('fullscreenchange', changed);
    return () => document.removeEventListener('fullscreenchange', changed);
  }, []);
  const enter = React.useCallback((node: HTMLElement | null) => {
    panelRef.current = node;
    return enterOnce(node, s => ({ opacity: 0, x: 16 * s }), { duration: 0.35 });
  }, []);
  async function toggleFullscreen() {
    try {
      if (full) await document.exitFullscreen();
      else await panelRef.current?.requestFullscreen();
      setError(false);
    } catch {
      setError(true);
    }
  }
  const btn =
    'grid size-7 place-items-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 [&_svg]:size-3.5';
  return (
    <section
      ref={enter}
      data-slot="artifact"
      data-fullscreen={full || undefined}
      className={cn(
        'cuelark-agent flex min-h-0 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-raised',
        className,
        full && 'size-full rounded-none',
      )}
      {...props}
    >
      <header
        className={cn(
          'flex min-w-0 shrink-0 flex-wrap items-center gap-2 border-b border-border px-3 py-2',
          compact && 'flex-nowrap px-2 py-1',
        )}
      >
        {compact && onClose && (
          <button
            type="button"
            aria-label="返回对话"
            onClick={onClose}
            className={cn(btn, 'size-11 shrink-0 text-foreground')}
          >
            <ArrowLeftIcon aria-hidden />
          </button>
        )}
        <div className={cn('grid min-w-40 flex-1', compact && 'min-w-0')}>
          {kind && <span className="cue-label">{kind}</span>}
          <div className="min-w-0 text-sm font-medium">{title}</div>
        </div>
        {actions}
        {onDownload && (
          <button type="button" aria-label="下载" onClick={onDownload} className={btn}>
            <DownloadIcon />
          </button>
        )}
        {!compact && document.fullscreenEnabled && (
          <button
            type="button"
            aria-label={full ? '退出全屏' : '全屏预览'}
            onClick={() => void toggleFullscreen()}
            className={btn}
          >
            {full ? <Minimize2Icon /> : <Maximize2Icon />}
          </button>
        )}
        {!compact && onClose && (
          <button type="button" aria-label="关闭产物预览" onClick={onClose} className={btn}>
            <XIcon />
          </button>
        )}
      </header>
      {error && <p role="status">此窗口暂时无法切换全屏。</p>}
      <div className="flex min-h-0 flex-1 flex-col overflow-auto">{children}</div>
    </section>
  );
}

export type { ArtifactProps };
export { Artifact };
