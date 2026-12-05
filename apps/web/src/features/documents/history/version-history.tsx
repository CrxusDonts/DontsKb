import { isImeComposing } from '@dontskb/editor/browser/ime';
import { Badge } from '@dontskb/ui/kit/badge';
import { Button } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@dontskb/ui/kit/dialog';
import { Segmented } from '@dontskb/ui/kit/segmented';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dontskb/ui/kit/select';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { useQueryClient } from '@tanstack/react-query';
import { History, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { EmptyState } from '../../../ui/empty-state';
import { LoadingPlaceholder } from '../../../ui/loading-placeholder';
import { detachNotificationRetry, type NotificationInput, notify } from '../../../ui/notifications';
import { DocumentEditor } from '../../editor/document-editor';
import { formatShortDateTime } from '../document-contract';
import type { DocumentVersionSnapshot } from './use-document-versions';
import {
  type DocumentVersionApi,
  documentVersionKey,
  documentVersionsQueryKey,
  useDocumentVersions,
} from './use-document-versions';
import { VersionComparison } from './version-comparison';
import type { VersionComparisonSnapshot } from './version-diff';

interface VersionHistoryProps {
  documentId: string;
  currentSnapshot: VersionComparisonSnapshot;
  api: DocumentVersionApi;
  onCheckpoint: () => Promise<void>;
  onRestore: (versionId: string) => Promise<void>;
  restoreDisabledReason?: string | undefined;
}

const ignorePreviewChanges = () => undefined;

export function VersionHistory({
  documentId,
  currentSnapshot,
  api,
  onCheckpoint,
  onRestore,
  restoreDisabledReason,
}: VersionHistoryProps) {
  const queryClient = useQueryClient();
  const mounted = useRef(true);
  const currentDocumentId = useRef(documentId);
  currentDocumentId.current = documentId;
  const errorNotification = useRef<{ topic: string; id: string } | null>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (errorNotification.current)
        detachNotificationRetry(errorNotification.current.topic, errorNotification.current.id);
    };
  }, [documentId]);
  const feedbackActive = () => mounted.current && currentDocumentId.current === documentId;
  const publishFeedback = (input: NotificationInput) => {
    if (!feedbackActive()) return;
    const id = notify(input);
    errorNotification.current = input.tone === 'error' ? { topic: input.topic, id } : null;
  };
  const history = useDocumentVersions(documentId, api);
  const [reviewView, setReviewView] = useState<'diff' | 'full'>('diff');
  const [reviewOpen, setReviewOpen] = useState(false);
  const reviewRef = useRef<HTMLDivElement>(null);
  const reviewTrigger = useRef<HTMLButtonElement>(null);
  const [action, setAction] = useState<'checkpoint' | 'restore' | null>(null);
  const [confirmRestore, setConfirmRestore] = useState<DocumentVersionSnapshot | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const restoreTrigger = useRef<HTMLButtonElement>(null);
  const restoreFocusPending = useRef(false);

  useEffect(() => {
    if (confirmRestore === null) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    return () => {
      restoreFocusPending.current = true;
      queueMicrotask(() => {
        if (restoreTrigger.current?.isConnected && !restoreTrigger.current.disabled) {
          restoreTrigger.current.focus();
          restoreFocusPending.current = false;
        } else if (reviewRef.current?.isConnected) reviewRef.current.focus();
        else if (previousFocus?.isConnected) previousFocus.focus();
      });
    };
  }, [confirmRestore]);
  useEffect(() => {
    if (confirmRestore !== null || action !== null || !restoreFocusPending.current) return;
    if (restoreTrigger.current?.isConnected && !restoreTrigger.current.disabled) {
      restoreTrigger.current.focus();
      restoreFocusPending.current = false;
    }
  }, [confirmRestore, action]);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    setConfirmRestore(null);
  }, [documentId]);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: documentVersionsQueryKey(documentId) }, { throwOnError: true });
  };

  const refreshFeedback = async () => {
    if (!feedbackActive()) return;
    await refresh();
    publishFeedback({ topic: `document-history:${documentId}`, tone: 'success', message: '历史列表已刷新。' });
  };

  const createCheckpoint = async () => {
    setAction('checkpoint');
    setActionError(null);
    try {
      await onCheckpoint();
      if (!feedbackActive()) return;
      publishFeedback({
        topic: `document-history:${documentId}`,
        tone: 'success',
        message: '已创建当前页面的检查点。',
      });
      // List metadata can be refreshed independently of the confirmed write.
      await refresh().catch(() => {
        publishFeedback({
          topic: `document-history:${documentId}`,
          tone: 'error',
          message: '检查点已创建，历史列表刷新失败。',
          onRetry: refreshFeedback,
          retryLabel: '刷新历史',
        });
      });
    } catch {
      if (!feedbackActive()) return;
      const message = '无法创建检查点。请确认文档已保存后重试。';
      setActionError(message);
      publishFeedback({
        topic: `document-history:${documentId}`,
        tone: 'error',
        message,
        onRetry: refreshFeedback,
        retryLabel: '刷新历史',
      });
    } finally {
      if (feedbackActive()) setAction(null);
    }
  };

  const restore = async () => {
    if (
      confirmRestore === null ||
      confirmRestore.documentId !== documentId ||
      restoreDisabledReason !== undefined ||
      action !== null
    )
      return;
    setAction('restore');
    setActionError(null);
    try {
      await onRestore(documentVersionKey(confirmRestore));
      if (!feedbackActive()) return;
      setConfirmRestore(null);
      publishFeedback({
        topic: `document-history:${documentId}`,
        tone: 'success',
        message: '已恢复所选历史版本，恢复前的内容仍保留在历史中。',
      });
      await refresh().catch(() => {
        publishFeedback({
          topic: `document-history:${documentId}`,
          tone: 'error',
          message: '历史版本已恢复，历史列表刷新失败。',
          onRetry: refreshFeedback,
          retryLabel: '刷新历史',
        });
      });
    } catch {
      if (!feedbackActive()) return;
      const message = '未能确认历史恢复结果，请先查看当前内容和历史记录。';
      setActionError(message);
      publishFeedback({
        topic: `document-history:${documentId}`,
        tone: 'error',
        message,
        onRetry: refreshFeedback,
        retryLabel: '刷新历史',
      });
      setConfirmRestore(null);
    } finally {
      if (feedbackActive()) setAction(null);
    }
  };

  const restoreControl = (
    <Button
      variant="primary"
      ref={restoreTrigger}
      className={reviewOpen ? 'history-review-restore' : 'version-restore-button w-full'}
      type="button"
      disabled={
        history.selected.data === undefined ||
        history.selected.isPlaceholderData ||
        action !== null ||
        restoreDisabledReason !== undefined
      }
      aria-describedby={restoreDisabledReason === undefined ? undefined : 'version-restore-disabled-reason'}
      onClick={() => setConfirmRestore(history.selected.data ?? null)}
    >
      {reviewOpen ? <History size={16} aria-hidden="true" /> : null}
      恢复此版本
    </Button>
  );

  const historyContent = (
    <>
      <div className="history-list-column min-w-0 overflow-auto p-4 md:border-r-[0.5px] md:border-kb-hairline">
        <Button
          busy={action === 'checkpoint'}
          aria-label={action === 'checkpoint' ? '正在创建…' : undefined}
          className="version-checkpoint-button mb-4 w-full"
          type="button"
          disabled={action !== null}
          onClick={() => void createCheckpoint()}
        >
          <Plus aria-hidden="true" size={15} />
          保存当前版本
        </Button>

        {history.list.isPending ? <LoadingPlaceholder compact label="正在加载版本…" /> : null}
        {history.list.isError ? (
          <div
            className="version-history-error my-3 rounded-kb-tile border-[0.5px] border-kb-danger/25 bg-kb-danger-tint p-3 text-sm leading-6 text-kb-danger [&>p]:mt-0 [&>p]:mb-2 [&>button]:text-xs"
            role="alert"
          >
            <p>无法加载版本历史。</p>
            <Button type="button" onClick={() => void history.list.refetch()}>
              重试
            </Button>
          </div>
        ) : null}

        {history.items.length === 0 && !history.list.isPending && !history.list.isError ? (
          <EmptyState icon={<History size={24} />}>尚无版本记录。</EmptyState>
        ) : (
          <>
            {reviewOpen ? (
              <div className="md:hidden">
                <Select
                  value={history.selectedId ?? ''}
                  onValueChange={history.select}
                  disabled={action !== null || confirmRestore !== null}
                >
                  <SelectTrigger aria-label="选择历史版本" className="w-full">
                    <SelectValue placeholder="选择版本" />
                  </SelectTrigger>
                  <SelectContent className="w-[var(--radix-select-trigger-width)] max-w-[calc(100vw-2rem)]">
                    {history.items.map(version => (
                      <SelectItem
                        className="whitespace-normal break-words [&>span:last-child]:min-w-0"
                        key={documentVersionKey(version)}
                        value={documentVersionKey(version)}
                      >
                        {formatShortDateTime(version.savedAt) ?? ''} · 修订 {version.revision} ·{' '}
                        {version.summary || version.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
            <ol
              className={`version-list m-0 grid list-none gap-1 p-0 ${reviewOpen ? 'max-md:hidden' : ''}`}
              aria-label="版本记录"
            >
              {history.items.map(version => {
                const selected = history.selectedId === documentVersionKey(version);
                return (
                  <li key={documentVersionKey(version)}>
                    <Button
                      variant="ghost"
                      type="button"
                      className="version-item h-auto w-full min-w-0 justify-start rounded-kb-tile px-3.5 py-2.5 text-left font-normal aria-pressed:bg-kb-well aria-pressed:font-semibold aria-pressed:text-kb-ink"
                      aria-label={`${version.summary || version.title || '无标题'} · 修订 ${version.revision}`}
                      aria-pressed={selected}
                      disabled={confirmRestore !== null || action !== null}
                      onClick={() => history.select(documentVersionKey(version))}
                    >
                      <span className="grid min-w-0 flex-1 gap-1.5">
                        <span className="flex items-center gap-2">
                          <span
                            aria-hidden="true"
                            className={`size-1.5 shrink-0 rounded-full ${selected ? 'bg-kb-amber' : 'bg-kb-ink-3'}`}
                          />
                          <time className="text-[13px] tabular-nums" dateTime={version.savedAt}>
                            {formatShortDateTime(version.savedAt) ?? ''}
                          </time>
                        </span>
                        <span className="flex flex-wrap items-center gap-2 pl-3.5 text-xs font-normal text-kb-ink-2">
                          <Badge tone={version.checkpointedAt ? 'accent' : 'neutral'}>
                            {version.checkpointedAt ? '手动版本' : '自动保存'}
                          </Badge>
                          <span className="tabular-nums">修订 {version.revision}</span>
                        </span>
                      </span>
                    </Button>
                  </li>
                );
              })}
            </ol>
          </>
        )}

        {history.list.hasNextPage ? (
          <Button
            className="version-load-more mt-3 w-full border-transparent bg-transparent text-xs text-kb-fg-muted"
            type="button"
            busy={history.list.isFetchingNextPage}
            aria-label={history.list.isFetchingNextPage ? '正在加载…' : undefined}
            onClick={() => void history.list.fetchNextPage()}
          >
            加载更早版本
          </Button>
        ) : null}
      </div>
      <div className="history-preview-column min-h-0 min-w-0 overflow-auto p-4">
        {history.list.isSuccess && history.items.length === 0 && reviewOpen ? (
          <EmptyState icon={<History size={24} />}>暂无可预览的版本。</EmptyState>
        ) : null}
        {history.list.isPending ||
        (history.items.length > 0 && history.selected.isPending && history.selected.data === undefined) ? (
          <LoadingPlaceholder compact label="正在载入预览…" />
        ) : null}
        {history.selected.isError && history.selectedId !== undefined ? (
          <div
            className="version-history-error my-3 rounded-kb-tile border-[0.5px] border-kb-danger/25 bg-kb-danger-tint p-3 text-sm leading-6 text-kb-danger [&>p]:mt-0 [&>p]:mb-2 [&>button]:text-xs"
            role="alert"
          >
            <p>无法加载此版本预览。</p>
            <Button type="button" onClick={() => void history.selected.refetch()}>
              重新载入预览
            </Button>
          </div>
        ) : null}
        {history.selected.data === undefined ? null : (
          <section
            className={`version-preview mt-5 min-w-0 border-t-[0.5px] border-kb-hairline pt-4 transition-opacity ${history.selected.isPlaceholderData ? 'opacity-65' : ''}`}
            aria-label="版本预览"
          >
            <div className="version-preview-heading mb-3 flex flex-wrap items-baseline justify-between gap-2 [&>strong]:break-words [&>strong]:text-sm [&>span]:text-xs [&>span]:tabular-nums [&>span]:text-kb-ink-2">
              <strong>{history.selected.data.title}</strong>
              <span className="inline-flex items-center gap-1.5">
                {history.selected.isFetching && <Spinner label="正在切换版本预览" />}
                修订 {history.selected.data.revision}
              </span>
            </div>
            {reviewOpen ? (
              <Segmented
                aria-label="版本查看方式"
                value={reviewView}
                onValueChange={setReviewView}
                options={[
                  { value: 'diff', label: '差异' },
                  { value: 'full', label: '全文' },
                ]}
              />
            ) : null}
            {!reviewOpen || reviewView === 'diff' ? (
              <VersionComparison current={currentSnapshot} target={history.selected.data} />
            ) : null}
            {!reviewOpen || reviewView === 'full' ? (
              <div
                className={`version-preview-content my-4 rounded-kb-tile border-[0.5px] border-kb-hairline bg-kb-reading-surface-solid p-4 ${reviewOpen ? '' : 'max-h-80 overflow-auto'}`}
              >
                <DocumentEditor
                  content={history.selected.data.content}
                  onChange={ignorePreviewChanges}
                  editable={false}
                  ariaLabel="历史版本只读预览"
                />
              </div>
            ) : null}
            {reviewOpen ? null : restoreControl}
            {restoreDisabledReason === undefined ? null : (
              <p
                className="version-restore-note mt-3 text-xs leading-6 text-kb-fg-muted"
                id="version-restore-disabled-reason"
              >
                {restoreDisabledReason}
              </p>
            )}
          </section>
        )}

        {actionError === null ? null : (
          <p
            className="version-history-error my-3 rounded-kb-tile border-[0.5px] border-kb-danger/25 bg-kb-danger-tint p-3 text-sm leading-6 text-kb-danger [&>p]:mt-0 [&>p]:mb-2 [&>button]:text-xs"
            role="alert"
          >
            {actionError}
          </p>
        )}
      </div>
      <Dialog
        open={confirmRestore !== null}
        onOpenChange={open => {
          if (!open && action === null) setConfirmRestore(null);
        }}
      >
        <DialogContent
          ref={dialogRef}
          size="sm"
          className="[&>[data-slot=dialog-close]]:hidden"
          onOpenAutoFocus={event => {
            event.preventDefault();
            dialogRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
          }}
          onCloseAutoFocus={event => event.preventDefault()}
          onEscapeKeyDown={event => {
            if (isImeComposing(event) || action !== null) event.preventDefault();
          }}
          onPointerDownOutside={event => event.preventDefault()}
          onKeyDown={event => {
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
              event.preventDefault();
              event.stopPropagation();
            }
            if (event.key === 'Tab') {
              const buttons = [
                ...(dialogRef.current?.querySelectorAll<HTMLButtonElement>(
                  'button:not(:disabled):not([data-slot=dialog-close])',
                ) ?? []),
              ];
              const first = buttons[0];
              const last = buttons.at(-1);
              if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last?.focus();
              } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first?.focus();
              }
            }
          }}
        >
          <DialogTitle>恢复历史版本？</DialogTitle>
          <DialogDescription>
            当前内容会先保存为一个可恢复版本，然后替换为所选内容。页面位置和标签不会改变。
          </DialogDescription>
          <p>
            将恢复「{confirmRestore?.title || '无标题'}」· 修订 {confirmRestore?.revision}。
          </p>
          <div className="mt-2 flex flex-wrap justify-end gap-2 border-t-[0.5px] border-kb-hairline pt-4">
            <Button variant="primary" disabled={action !== null} onClick={() => void restore()}>
              确认恢复
            </Button>
            <Button disabled={action !== null} onClick={() => setConfirmRestore(null)}>
              取消
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
  return (
    <section className="version-history min-w-0 py-1 text-[13px] text-kb-fg" aria-label="版本历史">
      {!reviewOpen ? historyContent : null}
      <Button ref={reviewTrigger} className="mt-3 w-full" onClick={() => setReviewOpen(true)}>
        打开对比审阅
      </Button>
      <Dialog
        open={reviewOpen}
        onOpenChange={open => {
          if (!open && action === null && confirmRestore === null) setReviewOpen(false);
        }}
      >
        <DialogContent
          ref={reviewRef}
          size="xl"
          aria-describedby={undefined}
          className="history-review-dialog flex h-[min(86dvh,820px)] flex-col gap-0 overflow-hidden p-0 max-md:h-dvh max-md:max-h-dvh max-md:w-screen max-md:rounded-none [&>[data-slot=dialog-close]]:hidden"
          onCloseAutoFocus={event => {
            event.preventDefault();
            reviewTrigger.current?.focus();
          }}
          onEscapeKeyDown={event => {
            if (isImeComposing(event) || action !== null || confirmRestore !== null) event.preventDefault();
          }}
          onPointerDownOutside={event => event.preventDefault()}
          onKeyDown={event => {
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
              event.preventDefault();
              event.stopPropagation();
            }
          }}
        >
          <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b-[0.5px] border-kb-hairline px-5 py-4">
            <div className="min-w-0">
              <DialogTitle className="text-lg font-semibold text-kb-ink">历史版本审阅</DialogTitle>
              <p className="my-1 break-words text-xs text-kb-ink-2">{currentSnapshot.title || '未命名文章'}</p>
            </div>
            {restoreControl}
          </header>
          <section
            className="history-review-body grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)] overflow-hidden md:grid-cols-[260px_minmax(0,1fr)] md:grid-rows-1"
            aria-label="版本历史"
          >
            {historyContent}
          </section>
          <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t-[0.5px] border-kb-hairline px-5 py-3">
            <p className="m-0 text-xs text-kb-fg-muted">确认后生成新的修订；先前版本仍保留在历史记录中。</p>
            <Button disabled={action !== null || confirmRestore !== null} onClick={() => setReviewOpen(false)}>
              返回当前正文
            </Button>
          </footer>
        </DialogContent>
      </Dialog>
    </section>
  );
}
