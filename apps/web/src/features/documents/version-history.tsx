import { LoadingPlaceholder } from '../../ui/loading-placeholder';
import { ClockCounterClockwiseIcon, PlusIcon } from '@phosphor-icons/react';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { VersionComparison } from './version-comparison';
import type { VersionComparisonSnapshot } from './version-diff';
import type { DocumentVersionSnapshot } from './use-document-versions';

import { documentVersionsQueryKey, type DocumentVersionApi, useDocumentVersions } from './use-document-versions';
import { DocumentEditor } from '../editor/document-editor';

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
  const history = useDocumentVersions(documentId, api);
  const [action, setAction] = useState<'checkpoint' | 'restore' | null>(null);
  const [confirmRestore, setConfirmRestore] = useState<DocumentVersionSnapshot | null>(null);
  const dialogRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (confirmRestore === null) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    return () => {
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [confirmRestore]);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    setConfirmRestore(null);
  }, [documentId]);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: documentVersionsQueryKey(documentId) });
  };

  const createCheckpoint = async () => {
    setAction('checkpoint');
    setActionError(null);
    try {
      await onCheckpoint();
      await refresh();
    } catch {
      setActionError('无法创建检查点。请确认文档已保存后重试。');
    } finally {
      setAction(null);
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
      await onRestore(confirmRestore.id);
      setConfirmRestore(null);
      await refresh();
    } catch {
      setActionError('恢复失败，当前内容未被替换。请重新载入历史后再试。');
      setConfirmRestore(null);
    } finally {
      setAction(null);
    }
  };

  return (
    <section className="version-history" aria-label="版本历史">
      <button
        className="version-checkpoint-button"
        type="button"
        disabled={action !== null}
        onClick={() => void createCheckpoint()}
      >
        <PlusIcon aria-hidden="true" size={15} weight="bold" />
        {action === 'checkpoint' ? '正在创建…' : '创建检查点'}
      </button>

      {history.list.isPending ? <LoadingPlaceholder compact label="正在加载版本…" /> : null}
      {history.list.isError ? (
        <div className="version-history-error" role="alert">
          <p>无法加载版本历史。</p>
          <button type="button" onClick={() => void history.list.refetch()}>
            重试
          </button>
        </div>
      ) : null}

      {history.items.length === 0 && !history.list.isPending && !history.list.isError ? (
        <p className="context-empty">尚无版本记录。</p>
      ) : (
        <ol className="version-list" aria-label="版本记录">
          {history.items.map(version => (
            <li key={version.id}>
              <button
                type="button"
                className="version-item"
                aria-pressed={history.selectedId === version.id}
                disabled={confirmRestore !== null || action !== null}
                onClick={() => history.select(version.id)}
              >
                <ClockCounterClockwiseIcon aria-hidden="true" size={15} />
                <span className="version-item-copy">
                  <strong>{version.summary}</strong>
                  <span>
                    {reasonLabels[version.reason]} · {dateFormatter.format(new Date(version.createdAt))}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ol>
      )}

      {history.list.hasNextPage ? (
        <button
          className="version-load-more"
          type="button"
          disabled={history.list.isFetchingNextPage}
          onClick={() => void history.list.fetchNextPage()}
        >
          {history.list.isFetchingNextPage ? '正在加载…' : '加载更早版本'}
        </button>
      ) : null}

      {history.selected.isPending && history.selectedId !== undefined ? (
        <LoadingPlaceholder compact label="正在载入预览…" />
      ) : null}
      {history.selected.isError && history.selectedId !== undefined ? (
        <div className="version-history-error" role="alert">
          <p>无法加载此版本预览。</p>
          <button type="button" onClick={() => void history.selected.refetch()}>
            重新载入预览
          </button>
        </div>
      ) : null}
      {history.selected.data === undefined ? null : (
        <section className="version-preview" aria-label="版本预览">
          <div className="version-preview-heading">
            <strong>{history.selected.data.title}</strong>
            <span>修订 {history.selected.data.revision}</span>
          </div>
          <VersionComparison current={currentSnapshot} target={history.selected.data} />
          <div className="version-preview-content">
            <DocumentEditor
              content={history.selected.data.content}
              onChange={ignorePreviewChanges}
              editable={false}
              ariaLabel="历史版本只读预览"
            />
          </div>
          <button
            className="version-restore-button"
            type="button"
            disabled={action !== null || restoreDisabledReason !== undefined}
            aria-describedby={restoreDisabledReason === undefined ? undefined : 'version-restore-disabled-reason'}
            onClick={() => setConfirmRestore(history.selected.data ?? null)}
          >
            恢复此版本
          </button>
          {restoreDisabledReason === undefined ? null : (
            <p className="version-restore-note" id="version-restore-disabled-reason">
              {restoreDisabledReason}
            </p>
          )}
        </section>
      )}

      {actionError === null ? null : (
        <p className="version-history-error" role="alert">
          {actionError}
        </p>
      )}

      {!confirmRestore ? null : (
        <div className="document-dialog-backdrop">
          <section
            ref={dialogRef}
            className="document-dialog"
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
            <div className="document-dialog-kicker">版本历史</div>
            <h2 id="version-restore-title">恢复历史版本？</h2>
            <p>当前内容会先保存为一个可恢复版本，然后替换为所选内容。页面位置和标签不会改变。</p>
            <p>
              将恢复「{confirmRestore.title || '无标题'}」· 修订 {confirmRestore.revision}。
            </p>
            <div className="document-dialog-actions">
              <button type="button" disabled={action !== null} onClick={() => void restore()}>
                确认恢复
              </button>
              <button type="button" disabled={action !== null} onClick={() => setConfirmRestore(null)}>
                取消
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
