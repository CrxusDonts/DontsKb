import { ClockCounterClockwiseIcon, PlusIcon, XIcon } from '@phosphor-icons/react';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '../../ui/button';
import { DialogSurface } from '../../ui/dialog';
import { EmptyState } from '../../ui/empty-state';
import { LoadingPlaceholder } from '../../ui/loading-placeholder';
import { detachNotificationRetry, type NotificationInput, notify } from '../../ui/notifications';
import { Tabs } from '../../ui/tabs';
import { DocumentEditor } from '../editor/document-editor';
import { containModalFocus } from '../workspace/modal-focus';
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

const reasonLabels = {
  initial: '初始版本',
  interval: '自动检查点',
  checkpoint: '检查点',
  'before-restore': '恢复前',
  restore: '已恢复',
  'before-change': '外部修改前',
  change: '外部修改',
} as const;

const dateFormatter = new Intl.DateTimeFormat('zh-CN', {
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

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
  const reviewRef = useRef<HTMLElement>(null);
  const reviewTrigger = useRef<HTMLButtonElement>(null);
  const reviewTabsId = useId();
  useEffect(() => {
    if (!reviewOpen) return;
    reviewRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    return () => {
      queueMicrotask(() => reviewTrigger.current?.focus());
    };
  }, [reviewOpen]);
  const [action, setAction] = useState<'checkpoint' | 'restore' | null>(null);
  const [confirmRestore, setConfirmRestore] = useState<DocumentVersionSnapshot | null>(null);
  const dialogRef = useRef<HTMLElement>(null);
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
      disabled={history.selected.data === undefined || action !== null || restoreDisabledReason !== undefined}
      aria-describedby={restoreDisabledReason === undefined ? undefined : 'version-restore-disabled-reason'}
      onClick={() => setConfirmRestore(history.selected.data ?? null)}
    >
      {reviewOpen ? <ClockCounterClockwiseIcon size={16} aria-hidden="true" /> : null}
      恢复此版本
    </Button>
  );

  const historyContent = (
    <>
      <div className="history-list-column">
        <Button
          className="version-checkpoint-button mb-4 w-full border-subtle bg-panel text-muted"
          type="button"
          disabled={action !== null}
          onClick={() => void createCheckpoint()}
        >
          <PlusIcon aria-hidden="true" size={15} weight="bold" />
          {action === 'checkpoint' ? '正在创建…' : '创建检查点'}
        </Button>

        {history.list.isPending ? <LoadingPlaceholder compact label="正在加载版本…" /> : null}
        {history.list.isError ? (
          <div
            className="version-history-error my-3 rounded-lg border border-subtle bg-panel p-3 text-sm leading-6 text-danger [&>p]:mt-0 [&>p]:mb-2 [&>button]:text-xs"
            role="alert"
          >
            <p>无法加载版本历史。</p>
            <Button type="button" onClick={() => void history.list.refetch()}>
              重试
            </Button>
          </div>
        ) : null}

        {history.items.length === 0 && !history.list.isPending && !history.list.isError ? (
          <EmptyState icon={<ClockCounterClockwiseIcon size={24} />}>尚无版本记录。</EmptyState>
        ) : (
          <ol className="version-list m-0 grid list-none gap-1 p-0" aria-label="版本记录">
            {history.items.map(version => (
              <li key={documentVersionKey(version)}>
                <Button
                  type="button"
                  className="version-item w-full min-w-0 items-start justify-start gap-3 border-transparent bg-transparent px-3 py-3 text-left font-normal hover:bg-hover aria-pressed:bg-selected aria-pressed:text-accent [&>svg]:mt-1 [&>svg]:shrink-0"
                  aria-pressed={history.selectedId === documentVersionKey(version)}
                  disabled={confirmRestore !== null || action !== null}
                  onClick={() => history.select(documentVersionKey(version))}
                >
                  <ClockCounterClockwiseIcon aria-hidden="true" size={15} />
                  <span className="version-item-copy grid min-w-0 gap-1 [&>strong]:break-words [&>strong]:text-sm [&>strong]:font-medium [&>span]:text-xs [&>span]:leading-5 [&>span]:text-muted">
                    <span className="version-revision">修订 {version.revision}</span>
                    <strong>{version.summary || version.title || '无标题'}</strong>
                    <span>
                      {version.reason ? reasonLabels[version.reason] : version.checkpointedAt ? '检查点' : '保存版本'} ·{' '}
                      {dateFormatter.format(new Date(version.savedAt ?? version.createdAt!))}
                    </span>
                  </span>
                </Button>
              </li>
            ))}
          </ol>
        )}

        {history.list.hasNextPage ? (
          <Button
            className="version-load-more mt-3 w-full border-transparent bg-transparent text-xs text-muted"
            type="button"
            disabled={history.list.isFetchingNextPage}
            onClick={() => void history.list.fetchNextPage()}
          >
            {history.list.isFetchingNextPage ? '正在加载…' : '加载更早版本'}
          </Button>
        ) : null}
      </div>
      <div className="history-preview-column">
        {history.selectedId === undefined && reviewOpen ? (
          <EmptyState icon={<ClockCounterClockwiseIcon size={24} />}>选择一个版本，查看差异与历史正文。</EmptyState>
        ) : null}
        {history.selected.isPending && history.selectedId !== undefined ? (
          <LoadingPlaceholder compact label="正在载入预览…" />
        ) : null}
        {history.selected.isError && history.selectedId !== undefined ? (
          <div
            className="version-history-error my-3 rounded-lg border border-subtle bg-panel p-3 text-sm leading-6 text-danger [&>p]:mt-0 [&>p]:mb-2 [&>button]:text-xs"
            role="alert"
          >
            <p>无法加载此版本预览。</p>
            <Button type="button" onClick={() => void history.selected.refetch()}>
              重新载入预览
            </Button>
          </div>
        ) : null}
        {history.selected.data === undefined ? null : (
          <section className="version-preview mt-5 min-w-0 border-t border-subtle pt-4" aria-label="版本预览">
            <div className="version-preview-heading flex flex-wrap items-baseline justify-between gap-2 [&>strong]:break-words [&>strong]:text-sm [&>span]:text-xs [&>span]:text-subtle">
              <strong>{history.selected.data.title}</strong>
              <span>修订 {history.selected.data.revision}</span>
            </div>
            {reviewOpen ? (
              <Tabs
                id={reviewTabsId}
                label="版本查看方式"
                value={reviewView}
                onValueChange={setReviewView}
                items={[
                  { value: 'diff', label: '差异对比' },
                  { value: 'full', label: '历史全文预览' },
                ]}
                className="history-review-tabs"
              />
            ) : null}
            {!reviewOpen || reviewView === 'diff' ? (
              <VersionComparison current={currentSnapshot} target={history.selected.data} />
            ) : null}
            {!reviewOpen || reviewView === 'full' ? (
              <div className="version-preview-content my-4 max-h-80 overflow-auto rounded-xl border border-subtle bg-surface p-3">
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
                className="version-restore-note mt-3 text-xs leading-6 text-muted"
                id="version-restore-disabled-reason"
              >
                {restoreDisabledReason}
              </p>
            )}
          </section>
        )}

        {actionError === null ? null : (
          <p
            className="version-history-error my-3 rounded-lg border border-subtle bg-panel p-3 text-sm leading-6 text-danger [&>p]:mt-0 [&>p]:mb-2 [&>button]:text-xs"
            role="alert"
          >
            {actionError}
          </p>
        )}
      </div>
      {!confirmRestore ? null : (
        <div className="document-dialog-backdrop fixed inset-0 z-[80] grid place-items-center bg-[var(--overlay-scrim)] p-4 backdrop-blur-[3px] max-sm:p-2">
          <DialogSurface
            ref={dialogRef}
            className="document-dialog w-full max-w-md max-h-[88dvh] overflow-y-auto rounded-2xl border border-subtle bg-raised p-6 text-foreground shadow-[var(--shadow-overlay)] outline-none [&>h2]:mt-2 [&>h2]:mb-3 [&>h2]:text-xl [&>h2]:font-semibold [&>p]:my-3 [&>p]:text-sm [&>p]:leading-7 [&>p]:text-muted"
            role="dialog"
            aria-modal="true"
            aria-labelledby="version-restore-title"
            onKeyDown={event => {
              if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
                event.preventDefault();
                event.stopPropagation();
              }
              if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                if (action === null) setConfirmRestore(null);
              }
              if (event.key === 'Tab') {
                const buttons = Array.from(
                  dialogRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [],
                );
                const first = buttons[0];
                const last = buttons.at(-1);
                if (first === undefined) {
                  event.preventDefault();
                  return;
                }
                if (event.shiftKey && document.activeElement === first) {
                  event.preventDefault();
                  last?.focus();
                } else if (!event.shiftKey && document.activeElement === last) {
                  event.preventDefault();
                  first.focus();
                }
              }
            }}
          >
            <div className="document-dialog-kicker text-xs font-medium text-subtle">版本历史</div>
            <h2 id="version-restore-title">恢复历史版本？</h2>
            <p>当前内容会先保存为一个可恢复版本，然后替换为所选内容。页面位置和标签不会改变。</p>
            <p>
              将恢复「{confirmRestore.title || '无标题'}」· 修订 {confirmRestore.revision}。
            </p>
            <div className="document-dialog-actions mt-6 flex flex-wrap justify-end gap-2 border-t border-subtle pt-4">
              <Button variant="primary" type="button" disabled={action !== null} onClick={() => void restore()}>
                确认恢复
              </Button>
              <Button type="button" disabled={action !== null} onClick={() => setConfirmRestore(null)}>
                取消
              </Button>
            </div>
          </DialogSurface>
        </div>
      )}
    </>
  );
  return reviewOpen ? (
    <div className="document-dialog-backdrop fixed inset-0 z-[70] grid place-items-center bg-[var(--overlay-scrim)] p-4 backdrop-blur-[3px] max-sm:p-2">
      <DialogSurface
        ref={reviewRef}
        className="history-review-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="历史版本审阅"
        tabIndex={-1}
        onKeyDown={event => {
          if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
            event.preventDefault();
            event.stopPropagation();
          }
          containModalFocus(event);
          if (event.key === 'Escape' && confirmRestore === null && action === null) {
            event.preventDefault();
            event.stopPropagation();
            setReviewOpen(false);
          }
        }}
      >
        <header className="history-review-header">
          <div>
            <span>修订检查点</span>
            <h2>历史版本审阅</h2>
            <p>{currentSnapshot.title || '未命名文章'}</p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            type="button"
            aria-label="关闭版本审阅"
            disabled={action !== null || confirmRestore !== null}
            onClick={() => setReviewOpen(false)}
          >
            <XIcon size={20} />
          </Button>
        </header>
        <section className="version-history history-review-body" aria-label="版本历史">
          {historyContent}
        </section>
        <footer className="history-review-footer">
          <div>
            <strong>恢复前再次确认</strong>
            <p>确认后生成新的修订；先前版本仍保留在历史记录中。</p>
          </div>
          <div className="history-review-actions">
            <Button
              type="button"
              disabled={action !== null || confirmRestore !== null}
              onClick={() => setReviewOpen(false)}
            >
              返回当前正文
            </Button>
            {restoreControl}
          </div>
        </footer>
      </DialogSurface>
    </div>
  ) : (
    <section className="version-history min-w-0 py-1 text-sm" aria-label="版本历史">
      <Button ref={reviewTrigger} className="mb-3 w-full" type="button" onClick={() => setReviewOpen(true)}>
        打开版本审阅
      </Button>
      {historyContent}
    </section>
  );
}
