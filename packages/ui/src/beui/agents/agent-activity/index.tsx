// Adapted from BeUI MIT registry; see ../../provenance.json.
'use client';
// beui.dev/components/agents/agent-activity

import { CaretDownIcon as ChevronDown } from '@phosphor-icons/react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { type ReactNode, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { EASE_OUT, SPRING_LAYOUT } from '../../ease';
import { cn } from '../../utils';
import { AgentDisclosure } from '../agent-disclosure';
import { ActivityRow } from './activity-row';
import type { AgentActivityContentType, AgentActivityItem, AgentActivityProps } from './types';

export type {
  AgentActivityContentType,
  AgentActivityItem,
  AgentActivityProps,
  AgentActivitySearch,
  AgentActivityStatus,
  AgentActivityStep,
  AgentActivityText,
  AgentActivityTool,
  AgentActivityTrace,
  AgentSearchResult,
  AgentStepStatus,
  AgentTraceKind,
} from './types';

function formatDuration(duration: number) {
  const seconds = Math.max(0, Math.round(duration));
  if (seconds < 60) return `${seconds}s`;

  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return remainder === 0 ? `${minutes}m` : `${minutes}m ${remainder}s`;
}

function useControllableOpen({
  open,
  defaultOpen,
  onOpenChange,
}: {
  open?: boolean | undefined;
  defaultOpen: boolean;
  onOpenChange?: ((open: boolean) => void) | undefined;
}) {
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const controlled = open !== undefined;
  const currentOpen = open ?? internalOpen;

  const setOpen = useCallback(
    (next: boolean) => {
      if (!controlled) setInternalOpen(next);
      onOpenChange?.(next);
    },
    [controlled, onOpenChange],
  );

  return [currentOpen, setOpen] as const;
}

function getContentType(items: AgentActivityItem[]): AgentActivityContentType {
  const first = items[0]?.type;
  return first && items.every(item => item.type === first) ? first : 'mixed';
}

function getActiveLabel(type: AgentActivityContentType) {
  if (type === 'search') return 'Searching the web…';
  if (type === 'tool') return 'Running tools…';
  if (type === 'trace') return 'Working through the run…';
  if (type === 'mixed') return 'Working through it…';
  return 'Thinking…';
}

function getSummary(type: AgentActivityContentType, items: AgentActivityItem[], duration: number): ReactNode {
  if (type === 'step' || type === 'text') {
    return (
      <>
        Thought for <span className="tabular-nums">{formatDuration(duration)}</span>
      </>
    );
  }
  if (type === 'search') return 'Searched the web';
  if (type === 'tool') {
    return `Ran ${items.length} ${items.length === 1 ? 'tool' : 'tools'}`;
  }
  if (type === 'trace') {
    const messages = items.filter(
      item => item.type === 'trace' && (item.kind === 'thinking' || item.kind === 'message'),
    ).length;
    const tools = items.length - messages;
    return `${tools} ${tools === 1 ? 'tool call' : 'tool calls'}, ${messages} ${messages === 1 ? 'message' : 'messages'}`;
  }
  return `Completed ${items.length} ${items.length === 1 ? 'step' : 'steps'}`;
}

export function AgentActivity({
  items,
  contentType: initialContentType,
  status = 'working',
  duration = 0,
  open,
  defaultOpen = false,
  onOpenChange,
  collapseOnComplete = true,
  activeLabel,
  summary,
  renderWorkingStatus,
  renderCompletedStatus,
  maxHeight = 208,
  className,
  contentClassName,
}: AgentActivityProps) {
  const reduce = useReducedMotion() ?? false;
  const baseId = useId();
  const triggerId = `${baseId}-trigger`;
  const contentId = `${baseId}-content`;
  const contentRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const previousStatus = useRef(status);
  const [contentHeight, setContentHeight] = useState(0);
  const [currentOpen, setOpen] = useControllableOpen({
    open,
    defaultOpen,
    onOpenChange,
  });
  const working = status === 'working';
  const expanded = currentOpen;
  const contentType = items.length ? getContentType(items) : (initialContentType ?? 'mixed');
  const naturalHeight = maxHeight === null;
  const cappedHeight = naturalHeight ? contentHeight : Math.min(contentHeight, Math.max(0, maxHeight));
  const viewportHeight = naturalHeight ? 'auto' : working ? Math.max(0, maxHeight) : cappedHeight;
  const capped = !naturalHeight && contentHeight > maxHeight;
  const streamOffset = working && typeof viewportHeight === 'number' ? Math.min(0, viewportHeight - contentHeight) : 0;

  useLayoutEffect(() => {
    const node = contentRef.current;
    if (!node) return;

    const measure = () => setContentHeight(node.offsetHeight);
    measure();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (previousStatus.current === 'working' && status === 'complete' && collapseOnComplete && open === undefined) {
      setOpen(false);
    }
    previousStatus.current = status;
  }, [collapseOnComplete, open, setOpen, status]);

  const toggle = () => {
    const next = !currentOpen;
    setOpen(next);
    if (next && !naturalHeight) requestAnimationFrame(() => viewportRef.current?.scrollTo?.({ top: 0 }));
  };

  const liveLabel = activeLabel ?? getActiveLabel(contentType);
  const completedSummary = summary ?? getSummary(contentType, items, duration);
  const maskImage = capped
    ? working
      ? 'linear-gradient(to bottom, transparent, black 12px)'
      : 'linear-gradient(to bottom, transparent, black 12px, black calc(100% - 12px), transparent)'
    : undefined;

  return (
    <div
      data-state={working ? 'working' : expanded ? 'open' : 'closed'}
      data-content={contentType}
      aria-busy={working}
      className={cn('w-full text-sm', className)}
    >
      <button
        id={triggerId}
        type="button"
        aria-expanded={expanded}
        aria-controls={contentId}
        aria-labelledby={`${baseId}-label`}
        onClick={toggle}
        className="group flex min-h-10 min-w-0 items-center gap-1.5 rounded-md text-left text-xs font-medium text-muted outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-focus pointer-coarse:min-h-11"
      >
        <span id={`${baseId}-label`} role={working ? 'status' : undefined}>
          {working ? liveLabel : completedSummary}
        </span>
        <ChevronDown aria-hidden className="size-3.5" />
      </button>

      <AgentDisclosure
        id={contentId}
        role="region"
        aria-labelledby={triggerId}
        open={expanded}
        openHeight={viewportHeight}
      >
        <div
          ref={viewportRef}
          className={cn('pr-1', naturalHeight ? 'overflow-visible' : 'scrollbar-hide overflow-y-auto')}
          style={{ height: viewportHeight, maskImage, WebkitMaskImage: maskImage }}
        >
          <motion.div
            ref={contentRef}
            role="list"
            aria-label="本轮执行阶段"
            initial={false}
            animate={{ y: streamOffset }}
            transition={reduce ? { duration: 0 } : SPRING_LAYOUT}
            className={cn('space-y-0.5 py-2', contentClassName)}
          >
            <AnimatePresence mode="popLayout">
              {items.map(item => (
                <motion.li
                  className="list-none"
                  layout="position"
                  key={item.id}
                  role="listitem"
                  initial={reduce ? { opacity: 1 } : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduce ? { opacity: 0 } : { opacity: 0, y: -3 }}
                  transition={
                    reduce
                      ? { duration: 0 }
                      : {
                          opacity: { duration: 0.18, ease: EASE_OUT },
                          y: SPRING_LAYOUT,
                          layout: SPRING_LAYOUT,
                        }
                  }
                >
                  <ActivityRow item={item} />
                </motion.li>
              ))}
            </AnimatePresence>
          </motion.div>
        </div>
      </AgentDisclosure>
    </div>
  );
}
