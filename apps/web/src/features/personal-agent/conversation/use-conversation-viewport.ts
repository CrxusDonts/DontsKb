import { type ComponentPropsWithRef, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useContentArrival } from '../../../ui/use-content-arrival';
import type { TaskSnapshot } from '../runtime/task-stream';
import type { ConversationFocusTarget } from './conversation-location';

const BOTTOM_FOLLOW_TOLERANCE_PX = 2;

interface ViewportOptions {
  contentIdentity: string | null;
  conversationId: string | null | undefined;
  snapshot: TaskSnapshot | null | undefined;
  loadingFailed: boolean;
  focusTarget: ConversationFocusTarget | undefined;
  scrollToTaskRequest: { taskId: string; seq: number } | null | undefined;
  timelineSize: number;
}

export function useConversationViewport({
  contentIdentity,
  conversationId,
  snapshot,
  loadingFailed,
  focusTarget,
  scrollToTaskRequest,
  timelineSize,
}: ViewportOptions) {
  const hasTimelineContent = timelineSize > 0;
  const scroll = useContentArrival(contentIdentity);
  const follow = useRef(true);
  const returning = useRef(false);
  const content = useRef<HTMLDivElement>(null);
  const queue = useRef<HTMLDivElement>(null);
  const findTaskRow = useCallback(
    (id: string) =>
      [
        ...(content.current?.querySelectorAll<HTMLElement>('[data-row-key]') ?? []),
        ...(queue.current?.querySelectorAll<HTMLElement>('[data-row-key]') ?? []),
      ].find(node => node.dataset.rowKey === id),
    [],
  );
  const [away, setAway] = useState(false);
  const located = useRef<string | undefined>(undefined);
  const alignedTarget = useRef<HTMLElement | null>(null);
  const readingAnchor = useRef<{ el: Element; top: number } | null>(null);
  const wantsLocation = !!focusTarget && focusTarget.conversationId === conversationId;
  const snapshotReady = wantsLocation && snapshot?.conversation.id === focusTarget.conversationId;
  const targetTask = snapshotReady
    ? snapshot?.tasks.find(task => task.id === focusTarget.taskId && !task.queueDisposition)
    : undefined;
  const targetProposal = targetTask?.proposals.find(item => item.id === focusTarget?.proposalId);
  const locationNotice =
    !wantsLocation || (!snapshotReady && loadingFailed)
      ? null
      : !snapshotReady
        ? '正在定位…'
        : !targetTask
          ? '这个任务已不可用，请查看会话中的最新记录。'
          : focusTarget.proposalId && !targetProposal
            ? '这项审批已不可用，请查看任务中的最新记录。'
            : focusTarget.proposalId && (targetProposal?.status === 'executing' || targetProposal?.status === 'unknown')
              ? '这项操作正在执行或核实，请查看原记录。'
              : focusTarget.proposalId && targetProposal?.status !== 'pending'
                ? '这项审批已处理，已定位到原记录。'
                : null;
  useEffect(() => {
    readingAnchor.current = null;
    follow.current = !wantsLocation;
    setAway(wantsLocation);
    returning.current = false;
    if (!wantsLocation && scroll.current) {
      scroll.current.scrollTo?.({ top: hasTimelineContent ? scroll.current.scrollHeight : 0 });
    }
  }, [conversationId, wantsLocation]);
  useEffect(() => {
    located.current = undefined;
    alignedTarget.current = null;
  }, [conversationId, focusTarget?.requestKey]);
  useEffect(() => {
    if (
      !focusTarget ||
      !snapshotReady ||
      !targetTask ||
      (focusTarget.proposalId && !targetProposal) ||
      located.current === focusTarget.requestKey
    )
      return;
    let frame = 0;
    const tryFocus = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (
          document.querySelector(
            '[data-slot="sheet-content"][data-state="open"], [data-slot="dialog-content"][data-state="open"], [data-slot="dropdown-menu-content"][data-state="open"]',
          )
        )
          return;
        // Select only within this conversation and task; never activate a write action.
        const row = findTaskRow(focusTarget.taskId);
        const element = focusTarget.proposalId
          ? Array.from(row?.querySelectorAll<HTMLElement>('[data-proposal-id]') ?? []).find(
              node => node.dataset.proposalId === focusTarget.proposalId,
            )
          : row;
        if (!element || element.closest('[inert]') || element.dataset.locationReady === 'false') return;
        readingAnchor.current = null;
        follow.current = false;
        returning.current = false;
        setAway(true);
        element.dataset.locationFocus = 'true';
        element.focus({ preventScroll: true });
        element.scrollIntoView({ block: 'start', behavior: 'instant' });
        if (document.activeElement === element) {
          alignedTarget.current = element;
          located.current = focusTarget.requestKey;
          observer.disconnect();
        }
      });
    };
    const observer = new MutationObserver(tryFocus);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['inert', 'data-state', 'data-location-ready'],
    });
    tryFocus();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [focusTarget, snapshotReady, snapshot, findTaskRow]);
  const timelineCountRef = useRef(timelineSize);
  timelineCountRef.current = timelineSize;
  // Align the committed stream content before the browser paints the new geometry.
  useLayoutEffect(() => {
    if (follow.current && !wantsLocation && scroll.current) {
      scroll.current.scrollTop = hasTimelineContent ? scroll.current.scrollHeight : 0;
    }
  }, [snapshot, wantsLocation, hasTimelineContent]);
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined' || !content.current) return;
    const observer = new ResizeObserver(() => {
      if (follow.current && timelineCountRef.current > 0 && scroll.current) {
        scroll.current.scrollTop = scroll.current.scrollHeight;
      } else if (readingAnchor.current && scroll.current) {
        const anchor = readingAnchor.current;
        const viewport = scroll.current;
        if (viewport.contains(anchor.el)) {
          const top = anchor.el.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
          if (Math.abs(top - anchor.top) > 1) viewport.scrollTop += top - anchor.top;
        } else {
          readingAnchor.current = null;
        }
        setAway(viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight > BOTTOM_FOLLOW_TOLERANCE_PX);
      }
      const target = alignedTarget.current;
      const viewport = scroll.current;
      if (!target || !viewport || !target.isConnected || document.activeElement !== target) return;
      const bounds = target.getBoundingClientRect();
      const view = viewport.getBoundingClientRect();
      if (!view.height || bounds.height > view.height) return;
      if (bounds.bottom > view.bottom) viewport.scrollTop += Math.ceil(bounds.bottom - view.bottom);
      else if (bounds.top < view.top) viewport.scrollTop += Math.floor(bounds.top - view.top);
    });
    observer.observe(content.current);
    if (scroll.current) observer.observe(scroll.current);
    return () => observer.disconnect();
  }, []);
  const handledScrollSeq = useRef<number>(0);
  useEffect(() => {
    if (!scrollToTaskRequest || handledScrollSeq.current === scrollToTaskRequest.seq) return;
    const row = findTaskRow(scrollToTaskRequest.taskId);
    if (!row) return;
    handledScrollSeq.current = scrollToTaskRequest.seq;
    alignedTarget.current = null;
    readingAnchor.current = null;
    follow.current = false;
    returning.current = false;
    setAway(true);
    row.scrollIntoView?.({
      block: 'start',
      behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  }, [scrollToTaskRequest, snapshot?.tasks, findTaskRow]);

  function interruptScrolling() {
    alignedTarget.current = null;
    readingAnchor.current = null;
    returning.current = false;
  }
  function returnToLatest() {
    readingAnchor.current = null;
    follow.current = true;
    returning.current = true;
    setAway(false);
    scroll.current?.scrollTo({
      top: scroll.current.scrollHeight,
      behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  }
  const viewportProps = {
    ref: scroll,
    onClickCapture: event => {
      const viewport = event.currentTarget;
      const control =
        event.target instanceof Element
          ? event.target.closest('summary, button[aria-expanded]:not([aria-haspopup]), [data-timeline-read]')
          : null;
      if (!control || !viewport.contains(control)) return;
      const opening =
        control.tagName === 'SUMMARY'
          ? !control.parentElement?.hasAttribute('open')
          : control.getAttribute('aria-expanded') === 'false' || control.hasAttribute('data-timeline-read');
      if (!opening && follow.current) return;
      alignedTarget.current = null;
      returning.current = false;
      follow.current = false;
      readingAnchor.current = {
        el: control,
        top: control.getBoundingClientRect().top - viewport.getBoundingClientRect().top,
      };
    },
    onWheel: interruptScrolling,
    onPointerDown: () => {
      alignedTarget.current = null;
      readingAnchor.current = null;
    },
    onTouchStart: interruptScrolling,
    onKeyDown: e => {
      if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ', 'Tab'].includes(e.key)) {
        alignedTarget.current = null;
        readingAnchor.current = null;
      }
      if (['ArrowUp', 'PageUp', 'Home'].includes(e.key)) returning.current = false;
    },
    onScroll: e => {
      const el = e.currentTarget;
      const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
      if (returning.current && distanceFromBottom > BOTTOM_FOLLOW_TOLERANCE_PX) return;
      returning.current = false;
      const atBottom = distanceFromBottom <= BOTTOM_FOLLOW_TOLERANCE_PX;
      follow.current = !wantsLocation && !readingAnchor.current && atBottom;
      setAway(wantsLocation || !atBottom);
    },
  } satisfies ComponentPropsWithRef<'div'>;
  return { viewportProps, contentRef: content, queueRef: queue, findTaskRow, locationNotice, away, returnToLatest };
}
