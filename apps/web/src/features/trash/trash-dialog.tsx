import { ArrowClockwiseIcon, FileTextIcon, TrayIcon, XIcon } from '@phosphor-icons/react';
import { useQueryClient } from '@tanstack/react-query';
import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';

import { useApiClient } from '../../app/providers';
import { queryKeys } from '../../app/query-keys';
import { Button } from '../../ui/button';
import {
  type Capture,
  type CaptureApi,
  type CaptureDetailApi,
  captureKeys,
  createCaptureApi,
  createCaptureDetailApi,
} from '../captures/capture-api';
import { captureCardCopy } from '../captures/capture-card';
import { containModalFocus } from '../workspace/modal-focus';
import { documentTreeQueryKey } from '../workspace/use-document-tree';
import { createTrashApi, type TrashApi, type TrashedDocument } from './trash-api';

export type { TrashApi } from './trash-api';

export const trashQueryKey = queryKeys.documents.trash;
export type TrashDialogApi = Pick<TrashApi, 'list' | 'restore'>;
export type CaptureTrashDialogApi = Pick<CaptureApi, 'list'> & Pick<CaptureDetailApi, 'restore'>;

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

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.length > 0 ? error.message : fallback;
}

function depthOf(item: TrashedDocument, items: readonly TrashedDocument[]): number {
  const byId = new Map(items.map(entry => [entry.id, entry]));
  const visited = new Set([item.id]);
  let parentId = item.parentId;
  let depth = 0;
  while (parentId !== null && !visited.has(parentId)) {
    visited.add(parentId);
    const parent = byId.get(parentId);
    if (parent === undefined) break;
    depth += 1;
    parentId = parent.parentId;
  }
  return depth;
}

function mergeCaptures(current: readonly Capture[], next: readonly Capture[]): readonly Capture[] {
  const ids = new Set(current.map(item => item.id));
  return [...current, ...next.filter(item => !ids.has(item.id))];
}

export function TrashDialog({
  open,
  api,
  captureApi,
  onClose,
}: {
  open: boolean;
  api?: TrashDialogApi;
  captureApi?: CaptureTrashDialogApi;
  onClose: () => void;
}) {
  const apiClient = useApiClient();
  const trashApi = useMemo(() => api ?? createTrashApi(apiClient), [api, apiClient]);
  const captureTrashApi = useMemo(() => {
    if (captureApi) return captureApi;
    const listApi = createCaptureApi(apiClient);
    const detailApi = createCaptureDetailApi(apiClient);
    return { list: listApi.list, restore: detailApi.restore };
  }, [apiClient, captureApi]);
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<TrashKind>('pages');
  const [items, setItems] = useState<readonly TrashedDocument[]>([]);
  const [captures, setCaptures] = useState<readonly Capture[]>([]);
  const [captureCursor, setCaptureCursor] = useState<string | null>(null);
  const [loadStates, setLoadStates] = useState(initialLoadStates);
  const [loadingMore, setLoadingMore] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const restoringRef = useRef<string | null>(null);
  const requestController = useRef<AbortController | null>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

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
        const result = await trashApi.list(signal);
        if (!signal.aborted) {
          setItems(result);
          updateLoadState('pages', { loaded: true });
        }
      } else {
        const result = await captureTrashApi.list(
          { trashed: true, limit: capturePageSize, ...(cursor === undefined ? {} : { cursor }) },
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
          error: errorMessage(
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

  const loadMore = () => {
    if (kind !== 'captures' || captureCursor === null || loadStates.captures.loading || loadingMore)
      return Promise.resolve();
    const controller = startRequest();
    return load(controller.signal, 'captures', 'append', captureCursor);
  };

  useEffect(() => {
    if (!open) return;
    if (loadStates[kind].loaded || loadStates[kind].error !== null) return;
    const controller = startRequest();
    void load(controller.signal, kind);
    return () => {
      requestController.current?.abort();
      requestController.current = null;
    };
  }, [captureTrashApi, kind, open, trashApi]);

  useEffect(() => {
    if (open) return;
    requestController.current?.abort();
    requestController.current = null;
    setKind('pages');
    setItems([]);
    setCaptures([]);
    setCaptureCursor(null);
    setLoadStates(initialLoadStates());
    setLoadingMore(false);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    closeButton.current?.focus({ preventScroll: true });
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || restoringRef.current !== null) return;
      event.preventDefault();
      onCloseRef.current();
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [open]);

  if (!open) return null;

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
    dialog.current?.focus({ preventScroll: true });
    setRestoringId(item.id);
    updateLoadState('pages', { error: null });
    try {
      await trashApi.restore(item.id, item.revision);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: documentTreeQueryKey }),
        queryClient.invalidateQueries({ queryKey: trashQueryKey }),
        queryClient.invalidateQueries({ queryKey: queryKeys.documents.root }),
        queryClient.invalidateQueries({ queryKey: queryKeys.navigation.root }),
        queryClient.invalidateQueries({ queryKey: queryKeys.search.root }),
        queryClient.invalidateQueries({ queryKey: queryKeys.workspaceTags.root }),
        queryClient.invalidateQueries({ queryKey: queryKeys.documents.tagsRoot }),
        queryClient.invalidateQueries({ queryKey: queryKeys.documents.backlinksRoot }),
      ]);
      setItems(current => current.filter(entry => entry.id !== item.id));
      await reload('pages');
    } catch (caught) {
      updateLoadState('pages', { errorMode: 'replace', error: errorMessage(caught, '无法恢复页面，请重试。') });
    } finally {
      restoringRef.current = null;
      setRestoringId(null);
    }
  };

  const restoreCapture = async (capture: Capture) => {
    if (restoringRef.current !== null) return;
    restoringRef.current = capture.id;
    dialog.current?.focus({ preventScroll: true });
    setRestoringId(capture.id);
    updateLoadState('captures', { error: null });
    try {
      await captureTrashApi.restore(capture.id, capture.revision);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: captureKeys.root }),
        queryClient.invalidateQueries({ queryKey: captureKeys.detail(capture.id) }),
      ]);
      setCaptures(current => current.filter(entry => entry.id !== capture.id));
      await reload('captures');
    } catch (caught) {
      updateLoadState('captures', {
        errorMode: 'replace',
        error: errorMessage(caught, '无法恢复收集，请重试。'),
      });
    } finally {
      restoringRef.current = null;
      setRestoringId(null);
    }
  };

  const activeLoadState = loadStates[kind];
  const retry = () => (activeLoadState.errorMode === 'append' ? loadMore() : reload());
  const activeItems = kind === 'pages' ? items : captures;
  const showInitialLoading = !activeLoadState.loaded && activeLoadState.error === null;
  const isEmpty =
    activeLoadState.loaded && !activeLoadState.loading && activeLoadState.error === null && activeItems.length === 0;

  return (
    <div className="document-dialog-backdrop fixed inset-0 z-[80] grid place-items-center bg-[var(--overlay-scrim)] p-4 backdrop-blur-[3px] max-sm:p-2">
      <section
        ref={dialog}
        className="document-dialog trash-dialog flex h-[min(88dvh,46rem)] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-subtle bg-raised p-6 text-foreground shadow-[var(--shadow-overlay)] outline-none max-sm:h-[calc(100dvh-1rem)] max-sm:p-5"
        role="dialog"
        aria-modal="true"
        aria-labelledby="trash-dialog-title"
        tabIndex={-1}
        onKeyDown={containModalFocus}
      >
        <div className="dialog-heading flex shrink-0 items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="document-dialog-kicker text-xs font-medium text-subtle">可恢复内容</div>
            <h2 id="trash-dialog-title" className="m-0 mt-1 text-xl font-semibold tracking-tight">
              回收站
            </h2>
          </div>
          <Button
            ref={closeButton}
            variant="ghost"
            size="icon"
            className="-mt-1 rounded-full motion-reduce:transition-none"
            type="button"
            aria-label="关闭回收站"
            disabled={restoringId !== null}
            onClick={onClose}
          >
            <XIcon size={19} aria-hidden="true" />
          </Button>
        </div>
        <div
          className="mt-5 inline-flex max-w-full shrink-0 gap-1 rounded-xl border border-subtle bg-panel p-1"
          role="group"
          aria-label="回收站内容"
        >
          <Button
            variant="ghost"
            className="min-w-28 border-0 px-4 text-muted duration-200 aria-pressed:bg-raised aria-pressed:text-foreground aria-pressed:shadow-sm motion-reduce:transition-none"
            type="button"
            disabled={restoringId !== null}
            aria-pressed={kind === 'pages'}
            onClick={() => selectKind('pages')}
          >
            <FileTextIcon size={17} weight={kind === 'pages' ? 'fill' : 'regular'} aria-hidden="true" />
            页面
          </Button>
          <Button
            variant="ghost"
            className="min-w-28 border-0 px-4 text-muted duration-200 aria-pressed:bg-raised aria-pressed:text-foreground aria-pressed:shadow-sm motion-reduce:transition-none"
            type="button"
            disabled={restoringId !== null}
            aria-pressed={kind === 'captures'}
            onClick={() => selectKind('captures')}
          >
            <TrayIcon size={17} weight={kind === 'captures' ? 'fill' : 'regular'} aria-hidden="true" />
            收集
          </Button>
        </div>
        <p className="mt-3 mb-0 min-h-[3.25rem] shrink-0 text-sm leading-7 text-muted">
          {kind === 'pages'
            ? '恢复页面时会同时恢复同一批移入回收站的子页面；原父页面不可用时会恢复到工作区顶层。'
            : '恢复后的卡片会回到收集箱，并保留原有来源和关联页面。'}
        </p>
        <div className="mt-4 min-h-0 flex-1 overflow-y-auto pr-1">
          {showInitialLoading ? (
            <div
              className="grid min-h-36 place-items-center rounded-xl bg-panel px-4 py-6 text-sm text-muted"
              role="status"
            >
              <span className="inline-flex items-center gap-2">
                <ArrowClockwiseIcon className="animate-spin motion-reduce:animate-none" size={17} aria-hidden="true" />
                正在加载{kind === 'pages' ? '页面' : '收集'}回收站…
              </span>
            </div>
          ) : null}
          {activeLoadState.loaded && activeLoadState.loading ? (
            <div className="flex items-center gap-2 rounded-lg bg-panel px-4 py-2 text-xs text-muted" role="status">
              <ArrowClockwiseIcon className="animate-spin motion-reduce:animate-none" size={15} aria-hidden="true" />
              正在刷新…
            </div>
          ) : null}
          {activeLoadState.error === null ? null : (
            <div className="rounded-lg border border-subtle bg-panel px-4 py-3" role="alert">
              <p className="dialog-error m-0 text-sm leading-6 text-danger">{activeLoadState.error}</p>
              <Button
                className="mt-3"
                size="sm"
                type="button"
                disabled={activeLoadState.loading || loadingMore}
                onClick={() => void retry()}
              >
                <ArrowClockwiseIcon size={15} aria-hidden="true" />
                重试
              </Button>
            </div>
          )}
          {isEmpty ? (
            <div className="mt-5 grid justify-items-center gap-2 rounded-xl border border-dashed border-subtle bg-panel px-5 py-8 text-center text-muted">
              {kind === 'pages' ? (
                <FileTextIcon size={28} weight="light" aria-hidden="true" />
              ) : (
                <TrayIcon size={28} weight="light" aria-hidden="true" />
              )}
              <p className="!m-0 text-sm">回收站中没有{kind === 'pages' ? '页面' : '收集'}。</p>
            </div>
          ) : null}
          {kind !== 'pages' || items.length === 0 ? null : (
            <ul
              className="trash-list m-0 grid list-none gap-0 p-0 [&>li]:flex [&>li]:items-center [&>li]:justify-between [&>li]:gap-3 [&>li]:border-b [&>li]:border-subtle [&>li]:py-4 [&>li]:pr-1 [&>li]:pl-[calc(min(var(--trash-depth,0),5)*0.75rem)] [&>li:last-child]:border-b-0 [&_button]:shrink-0"
              aria-label="回收站页面"
            >
              {items.map(item => (
                <li
                  key={item.id}
                  data-depth={depthOf(item, items)}
                  style={{ '--trash-depth': depthOf(item, items) } as CSSProperties}
                >
                  <div className="trash-item-copy grid min-w-0 gap-1 [&>strong]:break-words [&>strong]:text-sm [&>strong]:font-medium [&>time]:text-xs [&>time]:leading-5 [&>time]:text-muted">
                    <strong>{item.title}</strong>
                    <time dateTime={item.trashedAt}>
                      {new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' }).format(
                        new Date(item.trashedAt),
                      )}
                    </time>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    disabled={restoringId !== null}
                    aria-label={`恢复${item.title}`}
                    onClick={() => void restore(item)}
                  >
                    {restoringId === item.id ? '正在恢复…' : '恢复'}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {kind !== 'captures' || captures.length === 0 ? null : (
            <>
              <ul
                className="trash-list m-0 grid list-none gap-0 p-0 [&>li]:flex [&>li]:items-center [&>li]:justify-between [&>li]:gap-3 [&>li]:border-b [&>li]:border-subtle [&>li]:py-4 [&>li]:pr-1 [&>li]:pl-[calc(min(var(--trash-depth,0),5)*0.75rem)] [&>li:last-child]:border-b-0 [&_button]:shrink-0"
                aria-label="回收站收集"
              >
                {captures.map(capture => {
                  const copy = captureCardCopy(capture);
                  return (
                    <li key={capture.id}>
                      <div className="trash-item-copy grid min-w-0 gap-1 [&>strong]:break-words [&>strong]:text-sm [&>strong]:font-medium [&>time]:text-xs [&>time]:leading-5 [&>time]:text-muted">
                        <strong>{copy.title}</strong>
                        <time dateTime={capture.trashedAt ?? capture.updatedAt}>
                          {new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' }).format(
                            new Date(capture.trashedAt ?? capture.updatedAt),
                          )}
                        </time>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        disabled={restoringId !== null}
                        aria-label={`恢复收集${copy.title}`}
                        onClick={() => void restoreCapture(capture)}
                      >
                        {restoringId === capture.id ? '正在恢复…' : '恢复'}
                      </Button>
                    </li>
                  );
                })}
              </ul>
              {captureCursor === null ? null : (
                <div className="mt-4 flex justify-center">
                  <Button type="button" disabled={loadingMore || restoringId !== null} onClick={() => void loadMore()}>
                    {loadingMore ? '正在加载…' : '加载更多收集'}
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </section>
    </div>
  );
}
