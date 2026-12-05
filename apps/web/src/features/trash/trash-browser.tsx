import { Button } from '@dontskb/ui/kit/button';
import { Segmented } from '@dontskb/ui/kit/segmented';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { useQueryClient } from '@tanstack/react-query';
import { FileText, Image, Inbox, Lightbulb, Link, Quote, RotateCw } from 'lucide-react';
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { invalidateDocumentMutationQueries, queryKeys } from '../../app/query-keys';
import { EmptyState } from '../../ui/empty-state';
import { getErrorMessage } from '../../ui/error-message';
import { LoadingPlaceholder } from '../../ui/loading-placeholder';
import { type CaptureApi, type CaptureCard, createCaptureApi } from '../captures/capture-api';
import { captureCardCopy } from '../captures/listing/capture-copy';
import { createTrashApi, type TrashApi, type TrashedDocument } from './trash-api';

export const trashQueryKey = queryKeys.documents.trash;
export type TrashDialogApi = Pick<TrashApi, 'list' | 'restore'>;
export type CaptureTrashApi = Pick<CaptureApi, 'list' | 'restore'>;

function CaptureIcon({ kind }: { kind: CaptureCard['kind'] }) {
  const Icon = { link: Link, quote: Quote, note: Lightbulb, image: Image }[kind] ?? Inbox;
  return <Icon size={18} aria-hidden="true" className="shrink-0 text-kb-ink-2" />;
}
function trashTime(value: string) {
  return new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}
type TrashKind = 'pages' | 'captures';
type LoadMode = 'replace' | 'append';
interface KindLoadState {
  loaded: boolean;
  loading: boolean;
  error: string | null;
  errorMode: LoadMode;
}
const capturePageSize = 50;

function initialLoadStates(): Record<TrashKind, KindLoadState> {
  const empty = (): KindLoadState => ({ loaded: false, loading: false, error: null, errorMode: 'replace' });
  return { pages: empty(), captures: empty() };
}

function mergeCaptures(current: readonly CaptureCard[], next: readonly CaptureCard[]): readonly CaptureCard[] {
  const ids = new Set(current.map(item => item.id));
  return [...current, ...next.filter(item => !ids.has(item.id))];
}

export interface TrashBrowserProps {
  api?: TrashDialogApi;
  captureApi?: CaptureTrashApi;
  onRestored?: (item: TrashedDocument | CaptureCard) => void;
}

export const TrashDialogBusyContext = createContext<((busy: boolean) => void) | null>(null);

export function TrashBrowser({ api, captureApi, onRestored }: TrashBrowserProps) {
  const backend = useBackendClient();
  const trashApi = useMemo(() => api ?? createTrashApi(backend), [api, backend]);
  const captureTrashApi = useMemo(() => {
    if (captureApi) return captureApi;
    const apiInstance = createCaptureApi(backend);
    return { list: apiInstance.list, restore: apiInstance.restore };
  }, [backend, captureApi]);
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<TrashKind>('pages');
  const [items, setItems] = useState<readonly TrashedDocument[]>([]);
  const [captures, setCaptures] = useState<readonly CaptureCard[]>([]);
  const [captureCursor, setCaptureCursor] = useState<string | null>(null);
  const [pageState, setPageState] = useState({ page: 0, pageSize: 50, total: 0 });
  const [loadStates, setLoadStates] = useState(initialLoadStates);
  const [loadingMore, setLoadingMore] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const restoringRef = useRef<string | null>(null);
  const requestController = useRef<AbortController | null>(null);
  const dialog = useRef<HTMLElement>(null);
  const dialogBusy = useContext(TrashDialogBusyContext);
  useEffect(
    () => () => {
      requestController.current?.abort();
      requestController.current = null;
    },
    [],
  );

  const updateLoadState = (selectedKind: TrashKind, patch: Partial<KindLoadState>) => {
    setLoadStates(current => ({
      ...current,
      [selectedKind]: { ...current[selectedKind], ...patch },
    }));
  };

  const startRequest = () => {
    requestController.current?.abort();
    const controller = new AbortController();
    requestController.current = controller;
    return controller;
  };

  const load = async (signal: AbortSignal, selectedKind: TrashKind, mode: LoadMode = 'replace', cursor?: string) => {
    if (mode === 'append') setLoadingMore(true);
    updateLoadState(selectedKind, { loading: true, error: null, errorMode: mode });
    try {
      if (selectedKind === 'pages') {
        const result = await trashApi.list(signal, { page: mode === 'append' ? pageState.page + 1 : 1, pageSize: 50 });
        if (!signal.aborted) {
          setItems(current =>
            mode === 'append'
              ? [...current, ...result.items.filter(item => !current.some(existing => existing.id === item.id))]
              : result.items,
          );
          setPageState({ page: result.page, pageSize: result.pageSize, total: result.total });
          updateLoadState('pages', { loaded: true });
        }
      } else {
        const result = await captureTrashApi.list(
          { view: 'trashed', limit: capturePageSize, ...(cursor === undefined ? {} : { cursor }) },
          signal,
        );
        if (!signal.aborted) {
          setCaptures(current => (mode === 'append' ? mergeCaptures(current, result.items) : result.items));
          setCaptureCursor(result.nextCursor ?? null);
          updateLoadState('captures', { loaded: true });
        }
      }
    } catch (caught) {
      if (!signal.aborted) {
        updateLoadState(selectedKind, {
          errorMode: mode,
          error: getErrorMessage(
            caught,
            selectedKind === 'pages' ? '无法加载页面回收站，请重试。' : '无法加载收集回收站，请重试。',
          ),
        });
      }
    } finally {
      if (!signal.aborted) {
        updateLoadState(selectedKind, { loading: false });
        setLoadingMore(false);
      }
    }
  };

  const reload = (selectedKind = kind) => {
    const controller = startRequest();
    return load(controller.signal, selectedKind);
  };

  const hasMorePages = pageState.page * pageState.pageSize < pageState.total;
  const loadMore = () => {
    if (loadingMore || loadStates[kind].loading) return Promise.resolve();
    if ((kind === 'pages' && !hasMorePages) || (kind === 'captures' && captureCursor === null))
      return Promise.resolve();
    const controller = startRequest();
    return load(controller.signal, kind, 'append', kind === 'captures' ? (captureCursor ?? undefined) : undefined);
  };

  useEffect(() => {
    if (loadStates[kind].loaded || loadStates[kind].error !== null) return;
    const controller = startRequest();
    void load(controller.signal, kind);
    return () => {
      requestController.current?.abort();
      requestController.current = null;
    };
  }, [captureTrashApi, kind, trashApi]);

  const selectKind = (nextKind: TrashKind) => {
    if (nextKind === kind) return;
    requestController.current?.abort();
    updateLoadState(kind, { loading: false });
    setLoadingMore(false);
    setKind(nextKind);
  };

  const restore = async (item: TrashedDocument) => {
    if (restoringRef.current !== null) return;
    restoringRef.current = item.id;
    (dialog.current?.closest<HTMLElement>('[role="dialog"]') ?? dialog.current)?.focus({ preventScroll: true });
    dialogBusy?.(true);
    setRestoringId(item.id);
    updateLoadState('pages', { error: null });
    try {
      await trashApi.restore(item.id, item.revision);
      await invalidateDocumentMutationQueries(queryClient, 'restore');
      setItems(current => current.filter(entry => entry.id !== item.id));
      onRestored?.(item);
      await reload('pages');
    } catch (caught) {
      updateLoadState('pages', { errorMode: 'replace', error: getErrorMessage(caught, '无法恢复页面，请重试。') });
    } finally {
      restoringRef.current = null;
      setRestoringId(null);
      dialogBusy?.(false);
    }
  };

  const restoreCapture = async (capture: CaptureCard) => {
    if (restoringRef.current !== null) return;
    restoringRef.current = capture.id;
    (dialog.current?.closest<HTMLElement>('[role="dialog"]') ?? dialog.current)?.focus({ preventScroll: true });
    dialogBusy?.(true);
    setRestoringId(capture.id);
    updateLoadState('captures', { error: null });
    try {
      await captureTrashApi.restore(capture.id);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.captures.root }),
        queryClient.invalidateQueries({ queryKey: queryKeys.captures.detail(capture.id) }),
      ]);
      setCaptures(current => current.filter(entry => entry.id !== capture.id));
      onRestored?.(capture);
      await reload('captures');
    } catch (caught) {
      updateLoadState('captures', {
        errorMode: 'replace',
        error: getErrorMessage(caught, '无法恢复收集，请重试。'),
      });
    } finally {
      restoringRef.current = null;
      setRestoringId(null);
      dialogBusy?.(false);
    }
  };

  const activeLoadState = loadStates[kind];
  const retry = () => (activeLoadState.errorMode === 'append' ? loadMore() : reload());
  const activeItems = kind === 'pages' ? items : captures;
  const showInitialLoading = !activeLoadState.loaded && activeLoadState.error === null;
  const isEmpty =
    activeLoadState.loaded && !activeLoadState.loading && activeLoadState.error === null && activeItems.length === 0;

  return (
    <section ref={dialog} tabIndex={-1} aria-label="回收站内容" className="flex min-h-0 flex-1 flex-col outline-none">
      <fieldset disabled={restoringId !== null} className="m-0 shrink-0 border-0 p-0">
        <Segmented
          aria-label="回收站内容类型"
          value={kind}
          onValueChange={selectKind}
          options={[
            { value: 'pages', label: '页面' },
            { value: 'captures', label: '收集' },
          ]}
        />
      </fieldset>
      <p className="my-3 shrink-0 text-[12px] leading-relaxed text-kb-fg-muted">
        {kind === 'pages'
          ? '恢复后的页面位于工作区顶层。移入回收站时，直接子页面仍作为顶层页面保留，其后代结构保留。已发布的博客版本需要在博客发布页中单独撤回。'
          : '恢复后的卡片会回到收集箱，并保留原有来源、标签与追记。'}
      </p>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {showInitialLoading && (
          <LoadingPlaceholder compact list label={`正在加载${kind === 'pages' ? '页面' : '收集'}回收站…`} />
        )}
        {activeLoadState.loaded && activeLoadState.loading && (
          <p role="status" className="flex items-center gap-2 text-[12px] text-kb-fg-muted">
            <Spinner />
            正在刷新…
          </p>
        )}
        {activeLoadState.error !== null && (
          <div role="alert" className="mb-3 rounded-kb-tile bg-kb-danger-tint p-4 text-[13px]">
            <p className="m-0 mb-2.5 text-kb-danger">{activeLoadState.error}</p>
            <Button
              size="sm"
              variant="secondary"
              disabled={activeLoadState.loading || loadingMore || restoringId !== null}
              onClick={() => void retry()}
            >
              <RotateCw size={15} aria-hidden="true" />
              重试
            </Button>
          </div>
        )}
        {isEmpty && (
          <EmptyState icon={kind === 'pages' ? <FileText size={28} /> : <Inbox size={28} />}>
            回收站中没有{kind === 'pages' ? '页面' : '收集'}。
          </EmptyState>
        )}
        {activeItems.length > 0 && (
          <ul
            aria-label={kind === 'pages' ? '回收站页面' : '回收站收集'}
            className="kb-glass-panel m-0 list-none overflow-hidden rounded-kb-panel py-1 pl-0"
          >
            {kind === 'pages'
              ? items.map(item => (
                  <li
                    key={item.id}
                    className="relative flex min-h-[60px] items-center gap-3 px-[18px] py-2.5 transition-colors hover:bg-kb-hover after:pointer-events-none after:absolute after:right-0 after:bottom-0 after:left-[60px] after:h-[0.5px] after:bg-kb-hairline after:content-[''] last:after:hidden"
                  >
                    <span
                      aria-hidden="true"
                      className="flex w-[30px] shrink-0 items-center justify-center text-kb-ink-2"
                    >
                      <FileText size={18} aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="break-words text-[14px] font-medium text-kb-ink">{item.title}</div>
                      <time dateTime={item.trashedAt} className="kb-tabular text-[12px] text-kb-ink-2">
                        {trashTime(item.trashedAt)}
                      </time>
                    </div>
                    <Button
                      busy={restoringId === item.id}
                      size="sm"
                      variant="secondary"
                      disabled={restoringId !== null}
                      aria-label={`恢复${item.title}`}
                      onClick={() => void restore(item)}
                    >
                      恢复
                    </Button>
                  </li>
                ))
              : captures.map(capture => {
                  const copy = captureCardCopy(capture);
                  return (
                    <li
                      key={capture.id}
                      className="relative flex min-h-[60px] items-center gap-3 px-[18px] py-2.5 transition-colors hover:bg-kb-hover after:pointer-events-none after:absolute after:right-0 after:bottom-0 after:left-[60px] after:h-[0.5px] after:bg-kb-hairline after:content-[''] last:after:hidden"
                    >
                      <span aria-hidden="true" className="flex w-[30px] shrink-0 items-center justify-center">
                        <CaptureIcon kind={capture.kind} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="break-words text-[14px] font-medium text-kb-ink">{copy.title}</div>
                        <time
                          dateTime={capture.trashedAt ?? capture.updatedAt}
                          className="kb-tabular text-[12px] text-kb-ink-2"
                        >
                          {trashTime(capture.trashedAt ?? capture.updatedAt)}
                        </time>
                      </div>
                      <Button
                        busy={restoringId === capture.id}
                        size="sm"
                        variant="secondary"
                        disabled={restoringId !== null}
                        aria-label={`恢复收集${copy.title}`}
                        onClick={() => void restoreCapture(capture)}
                      >
                        恢复
                      </Button>
                    </li>
                  );
                })}
          </ul>
        )}
        {(kind === 'pages' ? hasMorePages : captureCursor !== null) && (
          <div className="mt-3 flex justify-center">
            <Button
              busy={loadingMore}
              aria-label={loadingMore ? '正在加载…' : undefined}
              disabled={loadingMore || restoringId !== null}
              onClick={() => void loadMore()}
            >
              {kind === 'pages' ? '加载更多页面' : '加载更多收集'}
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}
