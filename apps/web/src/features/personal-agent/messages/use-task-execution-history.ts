import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { PersonalTask } from '../runtime/task-stream';
import { type ExecutionApi, type ExecutionItem, groupExecutionItems } from './execution-item';

function findScrollContainer(node: HTMLElement | null): HTMLElement | null {
  let parent = node?.parentElement ?? null;
  while (parent) {
    const overflowY = getComputedStyle(parent).overflowY;
    if ((overflowY === 'auto' || overflowY === 'scroll') && parent.scrollHeight > parent.clientHeight) {
      return parent;
    }
    parent = parent.parentElement;
  }
  return null;
}

export function useTaskExecutionHistory({
  task,
  hasText,
  api,
  scope,
}: {
  task: PersonalTask;
  hasText: boolean;
  api?: ExecutionApi | undefined;
  scope?: string | undefined;
}) {
  const active = task.status === 'running' || task.status === 'stopping';
  const live = useMemo(
    () =>
      (task.activityEvents ?? []).flatMap(event => (event.payload.executionItem ? [event.payload.executionItem] : [])),
    [task.activityEvents],
  );
  const taskKey = JSON.stringify([scope, task.id]);
  const historyKey = JSON.stringify([scope, task.id, task.goalRevision]);
  const [expansion, setExpansion] = useState<{ key: string; open: boolean }>();
  const [stepChoices, setStepChoices] = useState<{
    key: string;
    map: Record<string, { failureRevision: number; open: boolean }>;
  }>({ key: historyKey, map: {} });
  const activeStepMap = stepChoices.key === historyKey ? stepChoices.map : {};
  const setStepOpenState = (id: string, failureRevision: number, nextOpen: boolean) => {
    setStepChoices(previous => ({
      key: historyKey,
      map: {
        ...(previous.key === historyKey ? previous.map : {}),
        [id]: { failureRevision, open: nextOpen },
      },
    }));
  };
  const expanded =
    expansion?.key === taskKey
      ? expansion.open
      : active ||
        (task.status === 'blocked' &&
          ![
            'model_output_limit',
            'model_request_timeout',
            'answer_citations_unverified',
            'proposal_rejected',
            'revision_conflict',
          ].includes(task.blocker ?? ''));

  const inlineTrace = useRef<HTMLDivElement>(null);
  const paginationButton = useRef<HTMLButtonElement>(null);
  const historyAnchor = useRef<{
    container: HTMLElement | null;
    element: Element;
    top: number;
    restoreFocus: boolean;
  } | null>(null);
  const [history, setHistory] = useState<{
    key: string;
    items: ExecutionItem[];
    nextCursor?: string | undefined;
  }>({ key: historyKey, items: [] });
  const cursor = history.key === historyKey ? history.nextCursor : undefined;
  const [historyError, setHistoryError] = useState<'initial' | 'more' | null>(null);
  const historyRequest = useRef(0);
  const earlierAbort = useRef<AbortController | null>(null);
  const refreshAfterEarlier = useRef(false);
  const [resolvedHistory, setResolvedHistory] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [reload, setReload] = useState(0);
  const approvalRevision = (task.proposals ?? []).map(proposal => `${proposal.id}:${proposal.status}`).join('|');

  useEffect(() => {
    return () => {
      earlierAbort.current?.abort();
      earlierAbort.current = null;
      refreshAfterEarlier.current = false;
      historyAnchor.current = null;
    };
  }, [historyKey]);

  useEffect(() => {
    if ((!expanded && !active) || !api?.executionItems) return;
    if (earlierAbort.current) {
      refreshAfterEarlier.current = true;
      return;
    }
    const abort = new AbortController();
    const request = ++historyRequest.current;
    setLoading(true);
    setHistoryError(previous => (previous === 'more' ? previous : null));
    void api
      .executionItems(task.id, undefined, abort.signal)
      .then(page => {
        if (abort.signal.aborted || request !== historyRequest.current) return;
        setHistory(previous => {
          // A refresh may overlap pages the reader has already opened inline.
          const boundary = page.items.at(-1);
          const index =
            previous.key === historyKey && page.nextCursor && boundary
              ? previous.items.findIndex(item => item.id === boundary.id)
              : -1;
          if (index < 0) return { ...page, key: historyKey };
          return {
            ...previous,
            items: [...page.items, ...previous.items.slice(index + 1)],
          };
        });
      })
      .catch(() => {
        if (!abort.signal.aborted && request === historyRequest.current) {
          setHistoryError(previous => (previous === 'more' ? previous : 'initial'));
        }
      })
      .finally(() => {
        if (!abort.signal.aborted && request === historyRequest.current) {
          setResolvedHistory(historyKey);
          setLoading(false);
        }
      });
    return () => {
      abort.abort();
      historyRequest.current++;
    };
  }, [task.id, historyKey, expanded, active, api, reload, approvalRevision]);

  const visibleItems = useMemo(() => {
    const merged = new Map<string, ExecutionItem>();
    const historyItems = history.key === historyKey ? history.items : [];
    for (const item of [...[...historyItems].reverse(), ...live]) {
      const previous = merged.get(item.id);
      if (!previous || item.revision >= previous.revision) merged.set(item.id, item);
    }
    const items = [...merged.values()].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
    return items.filter(item => item.status !== 'final_candidate' || !hasText);
  }, [history, historyKey, live, hasText]);

  const timelineEntries = useMemo(() => groupExecutionItems(visibleItems), [visibleItems]);

  async function earlier() {
    if (!api || !cursor || loading || earlierAbort.current) return;
    setExpansion({ key: taskKey, open: true });
    const abort = new AbortController();
    earlierAbort.current = abort;
    setLoading(true);
    setHistoryError(null);
    try {
      const page = await api.executionItems(task.id, cursor, abort.signal);
      if (abort.signal.aborted) return;
      const traceNode = inlineTrace.current;
      const firstRecord = traceNode?.querySelector('[data-execution-record]') ?? null;
      if (firstRecord) {
        historyAnchor.current = {
          container: findScrollContainer(traceNode),
          element: firstRecord,
          top: firstRecord.getBoundingClientRect().top,
          restoreFocus: !page.nextCursor && document.activeElement === paginationButton.current,
        };
      }
      setHistory(previous => ({
        key: historyKey,
        items: [...previous.items, ...page.items],
        nextCursor: page.nextCursor,
      }));
    } catch {
      if (!abort.signal.aborted) setHistoryError('more');
    } finally {
      if (earlierAbort.current === abort) {
        earlierAbort.current = null;
        setLoading(false);
        if (refreshAfterEarlier.current) {
          refreshAfterEarlier.current = false;
          setReload(value => value + 1);
        }
      }
    }
  }

  useLayoutEffect(() => {
    const anchor = historyAnchor.current;
    historyAnchor.current = null;
    if (!anchor?.element.isConnected) return;
    const delta = anchor.element.getBoundingClientRect().top - anchor.top;
    if (anchor.container && delta !== 0) {
      anchor.container.scrollTop += delta;
    }
    if (anchor.restoreFocus) {
      const focusable = anchor.element.querySelector<HTMLElement>('button, [tabindex]');
      focusable?.focus({ preventScroll: true });
    }
  }, [history]);

  function handleOpenChange(next: boolean) {
    setExpansion({ key: taskKey, open: next });
    if (!next) {
      setStepChoices({ key: historyKey, map: {} });
      earlierAbort.current?.abort();
      earlierAbort.current = null;
      refreshAfterEarlier.current = false;
      historyRequest.current++;
      setLoading(false);
    } else if (api?.executionItems) {
      setLoading(true);
    }
  }

  function ensureExpandedOnFocus() {
    if (expansion?.key !== taskKey) setExpansion({ key: taskKey, open: true });
  }

  function retryInitialLoad() {
    setReload(value => value + 1);
  }

  return {
    historyKey,
    expanded,
    activeStepMap,
    setStepOpenState,
    inlineTrace,
    paginationButton,
    cursor,
    historyError,
    resolvedHistory,
    loading,
    visibleItems,
    timelineEntries,
    earlier,
    handleOpenChange,
    ensureExpandedOnFocus,
    retryInitialLoad,
  };
}
