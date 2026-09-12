import { useQueryClient } from '@tanstack/react-query';
import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';

import { useApiClient } from '../../app/providers';
import { documentTreeQueryKey } from '../workspace/use-document-tree';
import { queryKeys } from '../../app/query-keys';
import { containModalFocus } from '../workspace/modal-focus';
import { createTrashApi, type TrashApi, type TrashedDocument } from './trash-api';

export type { TrashApi } from './trash-api';

export const trashQueryKey = queryKeys.documents.trash;
export type TrashDialogApi = Pick<TrashApi, 'list' | 'restore'>;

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

export function TrashDialog({ open, api, onClose }: { open: boolean; api?: TrashDialogApi; onClose: () => void }) {
  const apiClient = useApiClient();
  const trashApi = useMemo(() => api ?? createTrashApi(apiClient), [api, apiClient]);
  const queryClient = useQueryClient();
  const [items, setItems] = useState<readonly TrashedDocument[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const restoringRef = useRef<string | null>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const load = async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const result = await trashApi.list(signal);
      if (!signal?.aborted) setItems(result);
    } catch (caught) {
      if (!signal?.aborted) setError(errorMessage(caught, '无法加载回收站，请重试。'));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void load(controller.signal);
    closeButton.current?.focus({ preventScroll: true });
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || restoringRef.current !== null) return;
      event.preventDefault();
      onCloseRef.current();
    };
    window.addEventListener('keydown', escape);
    return () => {
      controller.abort();
      window.removeEventListener('keydown', escape);
    };
  }, [open, trashApi]);

  if (!open) return null;

  const restore = async (item: TrashedDocument) => {
    if (restoringRef.current !== null) return;
    restoringRef.current = item.id;
    dialog.current?.focus({ preventScroll: true });
    setRestoringId(item.id);
    setError(null);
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
      await load();
    } catch (caught) {
      setError(errorMessage(caught, '无法恢复页面，请重试。'));
    } finally {
      restoringRef.current = null;
      setRestoringId(null);
    }
  };

  return (
    <div className="document-dialog-backdrop">
      <section
        ref={dialog}
        className="document-dialog trash-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="trash-dialog-title"
        tabIndex={-1}
        onKeyDown={containModalFocus}
      >
        <div className="dialog-heading">
          <div>
            <div className="document-dialog-kicker">可恢复页面</div>
            <h2 id="trash-dialog-title">回收站</h2>
          </div>
          <button
            ref={closeButton}
            className="dialog-close"
            type="button"
            disabled={restoringId !== null}
            onClick={onClose}
          >
            关闭
          </button>
        </div>
        <p>恢复页面时会同时恢复同一批移入回收站的子页面；原父页面不可用时会恢复到工作区顶层。</p>
        {loading ? <p role="status">正在加载回收站…</p> : null}
        {error === null ? null : (
          <p className="dialog-error" role="alert">
            {error}
          </p>
        )}
        {!loading && items.length === 0 && error === null ? <p>回收站中没有页面。</p> : null}
        {items.length === 0 ? null : (
          <ul className="trash-list" aria-label="回收站页面">
            {items.map(item => (
              <li
                key={item.id}
                data-depth={depthOf(item, items)}
                style={{ '--trash-depth': depthOf(item, items) } as CSSProperties}
              >
                <div className="trash-item-copy">
                  <strong>{item.title}</strong>
                  <time dateTime={item.trashedAt}>
                    {new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' }).format(
                      new Date(item.trashedAt),
                    )}
                  </time>
                </div>
                <button
                  type="button"
                  disabled={restoringId !== null}
                  aria-label={`恢复${item.title}`}
                  onClick={() => void restore(item)}
                >
                  {restoringId === item.id ? '正在恢复…' : '恢复'}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
