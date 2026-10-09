// Adapted from BeUI MessageScroller MIT registry. Keep its live-edge/resize policy;
// omit demo PreviewRail and extend with stable row anchors, paging and conversation positions.
import { type ReactNode, useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '../../button';

export type MessagePosition = {
  top: number;
  follow: boolean;
  anchorKey: string;
  subAnchorKey?: string | undefined;
  offset: number;
};
export interface MessageScrollerProps {
  conversationId: string | null;
  rowsKey: readonly string[];
  children: ReactNode;
  hasEarlier: boolean;
  loadingEarlier: boolean;
  earlierError?: string | undefined;
  loadEarlier?: (() => Promise<unknown>) | undefined;
  positions?: Map<string, MessagePosition>;
}
export function MessageScroller({
  conversationId,
  rowsKey,
  children,
  hasEarlier,
  loadingEarlier,
  earlierError,
  loadEarlier,
  positions: savedPositions,
}: MessageScrollerProps) {
  const viewport = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const localPositions = useRef(new Map<string, MessagePosition>());
  const positions = savedPositions ?? localPositions.current;
  const currentId = useRef('');
  const position = useRef<MessagePosition>({ top: 0, follow: true, anchorKey: '', offset: 0 });
  const paging = useRef(false);
  const [following, setFollowing] = useState(true);
  const remember = useCallback(() => {
    const node = viewport.current;
    if (!node) return;
    const state = position.current;
    state.top = node.scrollTop;
    state.follow = node.scrollHeight - node.scrollTop - node.clientHeight < 48;
    setFollowing(state.follow);
    const top = node.getBoundingClientRect().top;
    const rows = [...node.querySelectorAll<HTMLElement>('[data-row-key]')];
    const previousRow = rows.find(row => row.dataset.rowKey === state.anchorKey);
    const previousPart = state.subAnchorKey
      ? [...(previousRow?.querySelectorAll<HTMLElement>('[data-scroll-anchor]') ?? [])].find(
          part => part.dataset.scrollAnchor === state.subAnchorKey,
        )
      : undefined;
    const partBox = previousPart?.getBoundingClientRect();
    const visiblePart =
      partBox && partBox.bottom > top && partBox.top < node.getBoundingClientRect().bottom ? previousPart : undefined;
    const row = visiblePart ? previousRow : rows.find(row => row.getBoundingClientRect().bottom > top);
    const anchor = visiblePart ?? row;
    if (anchor) {
      state.anchorKey = row?.dataset.rowKey ?? '';
      state.subAnchorKey = visiblePart?.dataset.scrollAnchor;
      state.offset = anchor.getBoundingClientRect().top - top;
    }
    positions.set(currentId.current, { ...state });
  }, [positions]);
  const restore = useCallback(
    (switching = false) => {
      const node = viewport.current;
      if (!node) return;
      const state = position.current;
      if (!switching && state.follow && node.scrollTop < state.top) remember();
      if (state.follow) node.scrollTop = node.scrollHeight;
      else {
        const row = [...node.querySelectorAll<HTMLElement>('[data-row-key]')].find(
          row => row.dataset.rowKey === state.anchorKey,
        );
        const part = state.subAnchorKey
          ? [...(row?.querySelectorAll<HTMLElement>('[data-scroll-anchor]') ?? [])].find(
              part => part.dataset.scrollAnchor === state.subAnchorKey,
            )
          : undefined;
        const anchor = part ?? row;
        node.scrollTop = anchor
          ? node.scrollTop + anchor.getBoundingClientRect().top - node.getBoundingClientRect().top - state.offset
          : state.top;
      }
      state.top = node.scrollTop;
    },
    [remember],
  );
  useLayoutEffect(() => {
    const id = conversationId ?? 'new';
    const switching = currentId.current !== id;
    if (switching) {
      if (currentId.current) positions.set(currentId.current, { ...position.current });
      currentId.current = id;
      position.current = positions.get(id) ?? { top: 0, follow: true, anchorKey: '', offset: 0 };
      setFollowing(position.current.follow);
    }
    restore(switching);
  }, [conversationId, rowsKey, restore, positions]);
  useLayoutEffect(() => {
    const node = content.current;
    const view = viewport.current;
    if (!node || !view || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => restore());
    observer.observe(node);
    observer.observe(view);
    return () => observer.disconnect();
  }, [restore]);
  const earlier = async () => {
    if (paging.current || loadingEarlier || !loadEarlier) return;
    paging.current = true;
    remember();
    position.current.follow = false;
    setFollowing(false);
    try {
      await loadEarlier();
    } finally {
      paging.current = false;
      restore();
    }
  };
  return (
    <div data-slot="message-scroller" className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      <div
        ref={viewport}
        className="agent-messages relative min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto px-5 pt-5 pb-3 max-md:px-4"
        aria-label="对话消息"
        tabIndex={0}
        onClickCapture={event => {
          if (!(event.target instanceof Element) || !event.target.closest('button[aria-expanded], summary')) return;
          remember();
          // An answer can keep streaming above a disclosure in the same message.
          // Retain the reader's section, rather than the unchanged outer row edge.
          const anchor = event.target.closest<HTMLElement>('[data-scroll-anchor]');
          const row = anchor?.closest<HTMLElement>('[data-row-key]');
          const node = viewport.current;
          if (anchor && row && node) {
            position.current.anchorKey = row.dataset.rowKey ?? '';
            position.current.subAnchorKey = anchor.dataset.scrollAnchor;
            position.current.offset = anchor.getBoundingClientRect().top - node.getBoundingClientRect().top;
          }
          position.current.follow = false;
          positions.set(currentId.current, { ...position.current });
          setFollowing(false);
        }}
        onWheel={event => {
          if (event.deltaY < 0) {
            position.current.follow = false;
            setFollowing(false);
          }
        }}
        onTouchStart={() => {
          position.current.follow = false;
          setFollowing(false);
        }}
        onScroll={() => {
          const node = viewport.current;
          const previous = position.current.top;
          if (paging.current) return;
          remember();
          if (node && node.scrollTop < previous && node.scrollTop < 80 && hasEarlier && !earlierError) void earlier();
        }}
      >
        <div ref={content} className="agent-message-content min-w-0">
          {hasEarlier ? (
            <div className="agent-earlier-messages grid justify-items-center pb-4 text-xs text-muted">
              <Button variant="ghost" disabled={loadingEarlier} onClick={() => void earlier()}>
                {loadingEarlier ? '正在加载更早消息…' : earlierError ? '重试加载更早消息' : '加载更早消息'}
              </Button>
              {earlierError ? <p role="alert">{earlierError}</p> : null}
            </div>
          ) : null}
          {children}
        </div>
      </div>
      {!following ? (
        <Button
          variant="secondary"
          className="agent-new-content absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full shadow-sm"
          onClick={() => {
            position.current.follow = true;
            setFollowing(true);
            restore();
            remember();
          }}
        >
          回到最新消息 ↓
        </Button>
      ) : null}
    </div>
  );
}
