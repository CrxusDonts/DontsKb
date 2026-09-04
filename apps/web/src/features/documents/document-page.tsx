import type { EditorDocument } from '@dontskb/editor';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';

import { DocumentEditor } from '../editor/document-editor';
import { WorkspaceShell } from '../workspace/workspace-shell';
import { ConflictDialog } from './conflict-dialog';
import { DraftStore, type DocumentDraft } from './draft-store';
import { SaveController } from './save-controller';
import {
  type DocumentApi,
  type DocumentSnapshot,
  useDocument,
  useDocumentApi,
} from './use-document';

const defaultDraftStore = new DraftStore();

interface DocumentPageProps {
  documentId: string;
  api?: DocumentApi | undefined;
  drafts?: DraftStore | undefined;
  saveDelayMs?: number | undefined;
  onOpenDocument?: ((documentId: string) => void) | undefined;
}

interface LoadedDocumentPageProps {
  document: DocumentSnapshot;
  api: DocumentApi;
  drafts: DraftStore;
  saveDelayMs: number;
  reload: () => Promise<DocumentSnapshot>;
  onOpenDocument?: ((documentId: string) => void) | undefined;
}

function RecoveryDialog({
  onRestore,
  onUseServer,
}: {
  onRestore: () => void;
  onUseServer: () => void;
}) {
  return (
    <div className="document-dialog-backdrop">
      <section className="document-dialog" role="dialog" aria-modal="true" aria-labelledby="recovery-dialog-title">
        <div className="document-dialog-kicker">未确认的本地修改</div>
        <h2 id="recovery-dialog-title">发现本地草稿</h2>
        <p>上次编辑留下了一份尚未由服务器确认的草稿。请选择要继续使用的版本。</p>
        <div className="document-dialog-actions">
          <button type="button" onClick={onRestore} autoFocus>恢复草稿</button>
          <button type="button" onClick={onUseServer}>使用服务器版本</button>
        </div>
      </section>
    </div>
  );
}

function LoadedDocumentPage({
  document,
  api,
  drafts,
  saveDelayMs,
  reload,
  onOpenDocument,
}: LoadedDocumentPageProps) {
  const queryClient = useQueryClient();
  const [content, setContent] = useState<EditorDocument>(() => document.content);
  const [draftChecked, setDraftChecked] = useState(false);
  const [recoveryDraft, setRecoveryDraft] = useState<DocumentDraft | null>(null);
  const [conflictDismissed, setConflictDismissed] = useState(false);
  const [conflictBusy, setConflictBusy] = useState(false);
  const [controller] = useState(() => new SaveController({
    documentId: document.id,
    revision: document.revision,
    api,
    drafts,
    delayMs: saveDelayMs,
    onSaved: ({ content: savedContent, revision }) => {
      queryClient.setQueryData<DocumentSnapshot>(['document', document.id], (cachedDocument) => (
        cachedDocument === undefined
          ? cachedDocument
          : { ...cachedDocument, content: savedContent, revision }
      ));
    },
  }));
  const subscribe = useCallback((listener: () => void) => controller.subscribe(listener), [controller]);
  const getSnapshot = useCallback(() => controller.state(), [controller]);
  const saveState = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  useEffect(() => {
    let active = true;
    void drafts.get(document.id).then((draft) => {
      if (active) {
        setRecoveryDraft(draft ?? null);
        setDraftChecked(true);
      }
    });
    return () => {
      active = false;
    };
  }, [document.id, drafts]);

  useEffect(() => () => {
    void controller.dispose({ flush: true });
  }, [controller]);

  useEffect(() => {
    if (saveState.status === 'conflict') {
      setConflictDismissed(false);
    }
  }, [saveState.status]);

  const edit = (nextContent: EditorDocument) => {
    setContent(nextContent);
    void controller.edit(nextContent);
  };

  const restoreDraft = () => {
    if (recoveryDraft === null) {
      return;
    }
    setContent(recoveryDraft.content);
    setRecoveryDraft(null);
    void controller.edit(recoveryDraft.content);
  };

  const useServerRecovery = async () => {
    if (recoveryDraft !== null) {
      await drafts.delete(document.id, recoveryDraft.draftRevision);
    }
    setRecoveryDraft(null);
  };

  const keepConflictCopy = async () => {
    setConflictBusy(true);
    try {
      const draft = await drafts.get(document.id);
      if (draft === undefined) {
        return;
      }
      const copy = await api.createDocument({
        title: `${document.title} 副本`,
        content: draft.content,
      });
      await controller.resolveConflict(document.revision);
      onOpenDocument?.(copy.id);
    } finally {
      setConflictBusy(false);
    }
  };

  const useServerConflict = async () => {
    setConflictBusy(true);
    try {
      const remote = await reload();
      setContent(remote.content);
      await controller.resolveConflict(remote.revision);
      setConflictDismissed(false);
    } finally {
      setConflictBusy(false);
    }
  };

  const conflictOpen = saveState.status === 'conflict' && !conflictDismissed;
  const editor = !draftChecked || recoveryDraft !== null
    ? <p className="document-loading" role="status">正在检查本地草稿…</p>
    : <DocumentEditor content={content} onChange={edit} />;

  return (
    <>
      <WorkspaceShell
        editor={editor}
        documentTitle={document.title}
        saveStatus={saveState.status}
        onSaveStatusClick={saveState.status === 'conflict' ? () => setConflictDismissed(false) : undefined}
      />
      {recoveryDraft === null ? null : (
        <RecoveryDialog
          onRestore={restoreDraft}
          onUseServer={() => void useServerRecovery()}
        />
      )}
      {!conflictOpen ? null : (
        <ConflictDialog
          busy={conflictBusy}
          onKeepCopy={() => void keepConflictCopy()}
          onUseServer={() => void useServerConflict()}
          onLater={() => setConflictDismissed(true)}
        />
      )}
    </>
  );
}

export function DocumentPage({
  documentId,
  api: providedApi,
  drafts = defaultDraftStore,
  saveDelayMs = 800,
  onOpenDocument,
}: DocumentPageProps) {
  const api = useDocumentApi(providedApi);
  const documentQuery = useDocument(documentId, api);
  const reload = useCallback(async () => {
    const result = await documentQuery.refetch();
    if (result.data === undefined) {
      throw result.error ?? new Error('The document could not be reloaded.');
    }
    return result.data;
  }, [documentQuery]);

  if (documentQuery.isPending) {
    return <WorkspaceShell editor={<p role="status">正在加载文档…</p>} saveStatus="saved" />;
  }
  if (documentQuery.isError || documentQuery.data === undefined) {
    return <WorkspaceShell editor={<p role="alert">无法加载此文档。</p>} saveStatus="offline" />;
  }

  return (
    <LoadedDocumentPage
      key={documentId}
      document={documentQuery.data}
      api={api}
      drafts={drafts}
      saveDelayMs={saveDelayMs}
      reload={reload}
      onOpenDocument={onOpenDocument}
    />
  );
}
