import type { EditorDocument } from '@dontskb/editor';
import { Button } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { usePrefersReducedMotion } from '@dontskb/ui/kit/motion';
import { type RefObject, useEffect, useMemo, useRef, useState } from 'react';
import { deriveDocumentOutline } from '../../documents/document-outline';
import { useWorkspaceLiveContent } from '../workspace-live-content';
import { useActiveHeading } from './use-active-heading';

export interface FloatingEdgeTocProps {
  documentId?: string | undefined;
  content?: EditorDocument | undefined;
  editorRoot: RefObject<HTMLElement | null>;
  onOpen?: ((documentId: string, blockId?: string) => void | Promise<void>) | undefined;
}

const barWidthByDepth = ['w-4', 'w-3', 'w-2'] as const;

export function FloatingEdgeToc({ documentId, content, editorRoot, onOpen }: FloatingEdgeTocProps) {
  const live = useWorkspaceLiveContent(documentId);
  const snapshot = live ? live.documentContent : content;
  const entries = useMemo(() => (snapshot ? deriveDocumentOutline(snapshot) : []), [snapshot]);
  const active = useActiveHeading(editorRoot, documentId, entries.length > 0);
  const reducedMotion = usePrefersReducedMotion();
  const [expanded, setExpanded] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const suppressFocusReopen = useRef(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    return () => clearTimeout(closeTimer.current);
  }, []);

  if (entries.length === 0) return null;

  const firstLevel = Math.min(...entries.map(entry => entry.level));
  const cancelClose = () => {
    clearTimeout(closeTimer.current);
  };
  const scheduleClose = () => {
    clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => setExpanded(false), 140);
  };

  const jumpToHeading = (blockId: string) => {
    if (documentId && onOpen) {
      void onOpen(documentId, blockId);
      return;
    }
    const heading = editorRoot.current?.querySelector<HTMLElement>(
      `.document-editor-content [data-blockid="${CSS.escape(blockId)}"]`,
    );
    heading?.scrollIntoView?.({
      behavior: reducedMotion ? 'instant' : 'smooth',
      block: 'start',
    });
  };

  return (
    <aside
      data-floating-edge-toc
      aria-label="悬浮大纲"
      className="fixed top-1/2 right-5 z-20 hidden -translate-y-1/2 items-center xl:flex"
      onMouseEnter={() => {
        cancelClose();
        setExpanded(true);
      }}
      onMouseLeave={scheduleClose}
      onFocus={() => {
        if (suppressFocusReopen.current) {
          suppressFocusReopen.current = false;
          return;
        }
        cancelClose();
        setExpanded(true);
      }}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          cancelClose();
          setExpanded(false);
        }
      }}
      onKeyDown={event => {
        if (event.key === 'Escape' && expanded) {
          event.preventDefault();
          event.stopPropagation();
          suppressFocusReopen.current = true;
          setExpanded(false);
          triggerRef.current?.focus({ preventScroll: true });
        }
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-label="展开悬浮大纲"
        aria-expanded={expanded}
        onClick={() => setExpanded(current => !current)}
        className={cn(
          'flex max-h-[52vh] cursor-pointer flex-col items-end gap-2 overflow-hidden rounded-full border-0 bg-transparent px-2 py-3 transition-opacity duration-200 ease-(--kb-ease-out) focus-visible:outline-2 focus-visible:outline-kb-primary motion-reduce:transition-none',
          expanded ? 'opacity-30' : 'opacity-80 hover:opacity-100',
        )}
      >
        {entries.map(entry => {
          const depth = Math.min(2, Math.max(0, entry.level - firstLevel));
          const isCurrent = active === entry.blockId;
          return (
            <span
              key={entry.blockId}
              data-toc-bar
              data-depth={depth}
              data-active={isCurrent ? 'true' : 'false'}
              aria-hidden="true"
              className={cn(
                'block rounded-full transition-[width,background-color] duration-150 motion-reduce:transition-none',
                barWidthByDepth[depth],
                isCurrent ? 'h-[2.5px] bg-kb-primary' : 'h-[2px] bg-kb-fg/20',
              )}
            />
          );
        })}
      </button>

      {expanded && (
        <nav
          aria-label="悬浮大纲目录"
          className="absolute right-full mr-2 max-h-[60vh] w-60 overflow-y-auto overscroll-contain rounded-kb-card border border-kb-line bg-kb-surface p-2.5 text-[13px] text-kb-fg shadow-kb-overlay motion-safe:animate-[kb-overlay-in_var(--kb-dur-overlay)_var(--kb-ease-out)] dark:border-kb-line-strong [scrollbar-width:thin]"
        >
          <div className="mb-1.5 px-2 text-[11px] font-medium tracking-wide text-kb-fg-faint">目录</div>
          <ol className="m-0 grid list-none gap-0.5 p-0">
            {entries.map(entry => {
              const depth = Math.max(0, entry.level - firstLevel);
              const isCurrent = active === entry.blockId;
              return (
                <li key={entry.blockId} className="min-w-0">
                  <Button
                    variant="ghost"
                    size="sm"
                    type="button"
                    aria-current={isCurrent ? 'location' : undefined}
                    title={entry.title}
                    style={{ paddingLeft: `${8 + depth * 12}px` }}
                    className="relative h-auto min-h-7 w-full min-w-0 justify-start rounded-[8px] py-1 pr-2 text-left text-[12.5px] leading-5 font-normal text-kb-fg-muted hover:bg-kb-subtle hover:text-kb-fg aria-[current=location]:bg-kb-tint/65 aria-[current=location]:font-semibold aria-[current=location]:text-kb-primary before:pointer-events-none before:absolute before:top-1.5 before:bottom-1.5 before:left-1 before:w-0.5 before:rounded-full before:bg-kb-primary before:opacity-0 aria-[current=location]:before:opacity-100"
                    onClick={() => jumpToHeading(entry.blockId)}
                  >
                    <span className="min-w-0 flex-1 truncate">{entry.title}</span>
                  </Button>
                </li>
              );
            })}
          </ol>
        </nav>
      )}
    </aside>
  );
}
