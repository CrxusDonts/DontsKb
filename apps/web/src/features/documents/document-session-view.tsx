import { Button } from '@dontskb/ui/kit/button';
import { useMemo, useState } from 'react';
import { LoadingPlaceholder } from '../../ui/loading-placeholder';
import type { AssetApi } from '../assets/asset-api';
import { DocumentEditor } from '../editor/document-editor';
import { createInternalLinkItems } from '../editor/menus/internal-link-items';
import type { DocumentSnapshot, DocumentTreeItem } from './document-contract';
import {
  DocumentLocalDraftError,
  DocumentRecoverySessionSelect,
  RecoveryDialog,
  resolveDocumentSaveDescription,
} from './document-recovery-dialogs';
import { ConflictDialog } from './editing/conflict-dialog';
import { RecoveryComparison } from './editing/recovery-comparison';
import type { SaveStatus } from './editing/save-controller';
import type { useDocumentEditingSession } from './editing/use-document-editing-session';
import type { DocumentVersionApi } from './history/use-document-versions';
import { VersionHistory } from './history/version-history';

type EditingSession = ReturnType<typeof useDocumentEditingSession>;

export function documentSaveIndicator(session: EditingSession) {
  const { hasConflict, saveState, hasUnprotectedChanges, showConflict, retryDraftStorage, retrySave } = session;
  const saveStatus: SaveStatus = hasConflict ? 'conflict' : saveState.status;
  return {
    saveStatus,
    saveStatusDescription: resolveDocumentSaveDescription({
      hasConflict,
      status: saveState.status,
      hasUnprotectedChanges,
    }),
    onSaveStatusClick:
      saveStatus === 'conflict'
        ? showConflict
        : saveStatus === 'storage-error'
          ? () => void retryDraftStorage()
          : saveStatus === 'offline'
            ? () => void retrySave()
            : undefined,
  };
}

export function DocumentSessionHistory({
  session,
  documentId,
  api,
}: {
  session: EditingSession;
  documentId: string;
  api: DocumentVersionApi;
}) {
  return (
    <VersionHistory
      documentId={documentId}
      currentSnapshot={{ title: session.title, content: session.content }}
      api={api}
      onCheckpoint={async () => {
        await session.checkpointDocument();
      }}
      onRestore={session.restoreHistory}
      restoreDisabledReason={session.restoreDisabledReason}
    />
  );
}

export interface DocumentEditorOptions {
  targetBlockId?: string | undefined;
  blockNavigationToken?: string | undefined;
  assetApi?: AssetApi | undefined;
  onPendingUploadsChange?: ((pending: boolean) => void) | undefined;
}

interface SessionEditorProps extends DocumentEditorOptions {
  session: EditingSession;
  document: DocumentSnapshot;
  treeItems: readonly DocumentTreeItem[];
  disabled: boolean;
  onOpenDocument: (documentId: string, blockId?: string) => Promise<void>;
  onOpenCopy: (documentId: string) => Promise<void>;
}

export function DocumentSessionEditor({
  session,
  document,
  treeItems,
  disabled,
  onOpenDocument,
  onOpenCopy,
  targetBlockId,
  blockNavigationToken,
  assetApi,
  onPendingUploadsChange,
}: SessionEditorProps) {
  const {
    content,
    draftCheckState,
    regularRecoveryDraft,
    recoveryDraft,
    recoveryDrafts,
    unsupportedDraftError,
    saveState,
    edit,
    updateCompositionState,
    retryDraftRead,
    continueWithServer,
    setPendingUploads,
    retryDraftStorage,
    applicationReadError,
    retryExternalWrite,
  } = session;
  const [missingBlockTarget, setMissingBlockTarget] = useState(false);
  const internalLinkItems = useMemo(() => createInternalLinkItems(treeItems), [treeItems]);
  let editor;
  if (regularRecoveryDraft !== null) {
    editor = <LoadingPlaceholder article hideTitle label="正在检查本地草稿…" />;
  } else if (draftCheckState === 'error') {
    editor = (
      <DocumentLocalDraftError
        unsupportedDraftError={unsupportedDraftError}
        onRetryDraftRead={retryDraftRead}
        onContinueWithServer={continueWithServer}
      />
    );
  } else {
    editor = (
      <>
        {recoveryDraft === null && recoveryDrafts.length > 0 && saveState.status === 'saved' ? (
          <Button size="sm" variant="secondary" type="button" className="mb-3" onClick={retryDraftRead}>
            查看其他本机草稿（{recoveryDrafts.length}）
          </Button>
        ) : null}
        {applicationReadError ? (
          <p
            role="alert"
            className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-kb-tile border-[0.5px] border-kb-danger/25 bg-kb-danger-tint px-4 py-3 text-sm text-kb-danger"
          >
            <span>助手修改已应用，暂时无法读取最新文章。</span>
            <Button size="sm" variant="secondary" type="button" onClick={retryExternalWrite}>
              重试读取修改结果
            </Button>
          </p>
        ) : null}
        <DocumentEditor
          documentId={document.id}
          workspaceId={document.ownerId}
          content={content}
          onChange={edit}
          editable={!disabled}
          onCompositionChange={updateCompositionState}
          internalLinkItems={internalLinkItems}
          onOpenInternalLink={(documentId, blockId) => void onOpenDocument(documentId, blockId)}
          targetBlockId={targetBlockId}
          blockNavigationToken={blockNavigationToken}
          onBlockTargetMissing={setMissingBlockTarget}
          assetApi={assetApi}
          onPendingUploadsChange={pending => {
            setPendingUploads(pending);
            onPendingUploadsChange?.(pending);
          }}
        />
        {draftCheckState === 'checking' ? (
          <span className="sr-only" role="status">
            正在检查本地草稿…
          </span>
        ) : null}
        {!missingBlockTarget ? null : (
          <p className="block-target-notice mt-3 mb-0 text-[13px] text-kb-fg-muted" role="status">
            目标块已不存在
          </p>
        )}
        {saveState.status === 'storage-error' || saveState.cleanupDraftRevision ? (
          <div
            className="document-local-error mt-4 grid justify-items-start gap-3 rounded-kb-tile kb-glass-panel p-4 text-kb-ink-2 [&_p]:m-0"
            role="alert"
          >
            <p>
              {saveState.cleanupDraftRevision
                ? '修改已保存到服务器，本地草稿清理失败。'
                : '本地草稿保存失败。这次修改仍保留在当前页面中。'}
            </p>
            <Button type="button" onClick={() => void retryDraftStorage()}>
              {saveState.cleanupDraftRevision ? '重试清理草稿' : '重试保存草稿'}
            </Button>
          </div>
        ) : null}
      </>
    );
  }

  return (
    <>
      {editor}
      <SessionRecovery session={session} document={document} onOpenCopy={onOpenCopy} />
    </>
  );
}

function SessionRecovery({
  session,
  document,
  onOpenCopy,
}: Pick<SessionEditorProps, 'session' | 'document' | 'onOpenCopy'>) {
  const {
    title,
    regularRecoveryDraft,
    recoveryDraft,
    recoveryDrafts,
    selectRecoveryDraft,
    revisionConflictDraft,
    conflictBusy,
    conflictActionError,
    conflictOpen,
    restoreDraft,
    comparisonLocalDraft,
    comparisonServerSnapshot,
    comparisonLoading,
    comparisonError,
    acceptServer,
    keepConflictCopy,
    dismissConflict,
  } = session;
  if (!regularRecoveryDraft && !conflictOpen) return null;
  const recoverySelection = (
    <DocumentRecoverySessionSelect
      recoveryDrafts={recoveryDrafts}
      recoveryDraft={recoveryDraft}
      fallbackTitle={title}
      onSelect={selectRecoveryDraft}
    />
  );

  return (
    <>
      {regularRecoveryDraft === null ? null : (
        <RecoveryDialog
          busy={conflictBusy}
          error={conflictActionError}
          comparison={
            <>
              {recoverySelection}
              <RecoveryComparison
                local={{ ...regularRecoveryDraft, title: regularRecoveryDraft.title ?? title }}
                server={document}
              />
            </>
          }
          onRestore={restoreDraft}
          onUseServer={() => void acceptServer()}
        />
      )}
      {!conflictOpen ? null : (
        <ConflictDialog
          busy={conflictBusy}
          error={conflictActionError}
          title={revisionConflictDraft === null ? undefined : '草稿版本冲突'}
          message={
            revisionConflictDraft === null
              ? undefined
              : '这份草稿基于另一个服务器版本。另存会把本机修改保存为新页面，原页面保留服务器内容；使用服务器版本会放弃这份草稿。'
          }
          comparison={
            <>
              {recoverySelection}
              <RecoveryComparison
                local={
                  comparisonLocalDraft === null
                    ? null
                    : { ...comparisonLocalDraft, title: comparisonLocalDraft.title ?? title }
                }
                server={comparisonServerSnapshot}
                loading={comparisonLoading}
                error={comparisonError}
              />
            </>
          }
          onKeepCopy={() => void keepConflictCopy(onOpenCopy)}
          onUseServer={() => void acceptServer()}
          onLater={dismissConflict}
        />
      )}
    </>
  );
}
