import type { EditorDocument } from '@dontskb/editor';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { queryKeys } from '../../app/query-keys';
import { updateNavigationTitle } from '../navigation/use-document-navigation';
import { publishDocumentUndo } from '../trash/document-undo';
import type { TrashApi } from '../trash/trash-api';
import type { DocumentTreeItem } from '../workspace/document-tree';
import { documentTreeQueryKey } from '../workspace/use-document-tree';
import {
  confirmDocumentDeparture,
  type DocumentDepartureOptions,
  prepareDocumentDeparture,
} from './document-departure';
import {
  type DocumentOperation,
  type DocumentOperationBlock,
  operationBlockedMessage,
  requireServerSaved,
} from './document-operation-policy';
import { type DocumentDraft, type DraftRepository, UnsupportedDraftContentVersionError } from './draft-store';
import { PageCreation } from './page-creation';
import { SaveController } from './save-controller';
import type { DocumentApi, DocumentSnapshot, MoveDocumentInput } from './use-document';
import type { DocumentVersionApi } from './use-document-versions';

type DraftRecoveryState =
  | { kind: 'checking' }
  | { kind: 'error'; error: Error }
  | { kind: 'ready' }
  | { kind: 'pending'; draft: DocumentDraft };

function documentSubtreeIds(rootId: string, items: readonly DocumentTreeItem[]): readonly string[] {
  const children = new Map<string, string[]>();
  for (const item of items) {
    if (item.parentId === null) continue;
    const siblings = children.get(item.parentId) ?? [];
    siblings.push(item.id);
    children.set(item.parentId, siblings);
  }
  const result: string[] = [];
  const visited = new Set<string>();
  const pending = [rootId];
  while (pending.length > 0) {
    const id = pending.pop()!;
    if (visited.has(id)) continue;
    visited.add(id);
    result.push(id);
    pending.push(...(children.get(id) ?? []));
  }
  return result;
}

export interface ConfirmedExternalWrite {
  operationId: string;
  status: 'pending' | 'applied' | 'finished';
}

interface EditingSessionOptions {
  document: DocumentSnapshot;
  api: DocumentApi;
  drafts: DraftRepository;
  saveDelayMs: number;
  reload: () => Promise<DocumentSnapshot>;
  versionApi: DocumentVersionApi;
  trashApi: TrashApi;
  externalWrite?: ConfirmedExternalWrite | null | undefined;
}

export function useDocumentEditingSession({
  document,
  api,
  drafts,
  saveDelayMs,
  reload,
  versionApi,
  trashApi,
  externalWrite,
}: EditingSessionOptions) {
  const queryClient = useQueryClient();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [editorSnapshot, setEditorSnapshot] = useState(() => ({ content: document.content, title: document.title }));
  const editorSnapshotRef = useRef(editorSnapshot);
  const hasLocalHistory = useRef(false);
  const approvedEditorSnapshot = useRef<typeof editorSnapshot | null>(null);
  const handledApplication = useRef<string | null>(null);
  const [applicationReadAttempt, setApplicationReadAttempt] = useState(0);
  const [applicationReadError, setApplicationReadError] = useState(false);
  const [, renderApplicationResult] = useState(0);
  const reloadRef = useRef(reload);
  reloadRef.current = reload;
  const externalWritePending =
    externalWrite?.status === 'pending' ||
    (externalWrite?.status === 'applied' && handledApplication.current !== externalWrite.operationId);
  const externalWritePendingRef = useRef(externalWritePending);
  externalWritePendingRef.current = externalWritePending;
  const requireSettledExternalWrite = () => {
    if (externalWritePendingRef.current) throw new Error('文章修改结果尚待核实，请完成后再操作。');
  };
  const newestServerSnapshot = useRef(document);
  if (document.revision > newestServerSnapshot.current.revision) newestServerSnapshot.current = document;
  const { content, title } = editorSnapshot;
  const [recoveryDrafts, setRecoveryDrafts] = useState<DocumentDraft[]>([]);
  const [recovery, setRecovery] = useState<DraftRecoveryState>({ kind: 'checking' });
  const recoveryDraft = recovery.kind === 'pending' ? recovery.draft : null;
  const draftCheckState = recovery.kind === 'pending' ? 'ready' : recovery.kind;
  const draftCheckError = recovery.kind === 'error' ? recovery.error : undefined;
  const [draftCheckAttempt, setDraftCheckAttempt] = useState(0);
  const [conflictDismissed, setConflictDismissed] = useState(false);
  const [conflictActionError, setConflictActionError] = useState<string | undefined>();
  const [hasPendingUploads, setHasPendingUploads] = useState(false);
  const pendingUploadsRef = useRef(false);
  const [replacement, setReplacement] = useState<'idle' | 'history' | 'server' | 'copy'>('idle');
  const replacementRef = useRef(replacement);
  const beginReplacement = (kind: Exclude<typeof replacement, 'idle'>) => {
    if (replacementRef.current !== 'idle') return false;
    replacementRef.current = kind;
    setReplacement(kind);
    return true;
  };
  const finishReplacement = () => {
    replacementRef.current = 'idle';
    setReplacement('idle');
  };
  const conflictBusy = replacement === 'server' || replacement === 'copy';
  const cacheSnapshot = (
    snapshot: Pick<DocumentSnapshot, 'content' | 'revision'> & { title?: string },
    fallback?: DocumentSnapshot,
  ) => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.documents.backlinksRoot });
    updateNavigationTitle(queryClient, document.id, snapshot.title);
    queryClient.setQueryData<DocumentSnapshot>(['document', document.id], cached => {
      // A late autosave must not recreate a cache removed after this page left.
      // Only an explicit snapshot replacement may initialize a missing entry.
      const current = cached ?? fallback;
      return current === undefined
        ? undefined
        : current.revision > snapshot.revision
          ? current
          : { ...current, ...snapshot };
    });
    queryClient.setQueryData<readonly DocumentTreeItem[]>(documentTreeQueryKey, items =>
      items?.map(item =>
        item.id !== document.id || item.revision > snapshot.revision
          ? item
          : {
              ...item,
              revision: snapshot.revision,
              ...(snapshot.title === undefined ? {} : { title: snapshot.title }),
            },
      ),
    );
  };
  const replaceEditorSnapshot = (snapshot: Pick<DocumentSnapshot, 'content' | 'title'>) => {
    editorSnapshotRef.current = snapshot;
    setEditorSnapshot(snapshot);
  };
  const publishServerSnapshot = (snapshot: Pick<DocumentSnapshot, 'content' | 'title' | 'revision'>) => {
    replaceEditorSnapshot(snapshot);
    cacheSnapshot(snapshot, document);
  };
  const [controller] = useState(
    () =>
      new SaveController({
        documentId: document.id,
        revision: document.revision,
        api,
        drafts,
        delayMs: saveDelayMs,
        onSaved: cacheSnapshot,
      }),
  );
  const subscribe = useCallback((listener: () => void) => controller.subscribe(listener), [controller]);
  const getSnapshot = useCallback(() => controller.state(), [controller]);
  const saveState = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  useEffect(() => {
    if (
      externalWrite?.status !== 'applied' ||
      handledApplication.current === externalWrite.operationId ||
      recovery.kind !== 'ready'
    )
      return;
    let active = true;
    setApplicationReadError(false);
    void reloadRef
      .current()
      .then(remote => {
        if (!active) return;
        const protect =
          pendingUploadsRef.current ||
          (hasLocalHistory.current && approvedEditorSnapshot.current !== editorSnapshotRef.current);
        const result = controller.receiveExternalRevision(remote.revision, protect);
        if (result === 'deferred') return;
        handledApplication.current = externalWrite.operationId;
        renderApplicationResult(value => value + 1);
        if (result === 'accepted') publishServerSnapshot(remote);
        else if (result === 'conflict' && controller.state().status === 'conflict') {
          // A later edit (including composition input) remains authoritative locally.
          const local = editorSnapshotRef.current;
          void controller.edit(local.content, local.title);
        }
      })
      .catch(() => {
        if (active) setApplicationReadError(true);
      });
    return () => {
      active = false;
    };
  }, [externalWrite, controller, recovery.kind, applicationReadAttempt, saveState]);

  useEffect(() => {
    if (recovery.kind !== 'ready' || replacement !== 'idle') return;
    if (
      externalWrite?.status === 'pending' ||
      (externalWrite?.status === 'applied' && handledApplication.current !== externalWrite.operationId)
    )
      return;
    const remote = newestServerSnapshot.current;
    const result = controller.receiveExternalRevision(
      remote.revision,
      hasLocalHistory.current || pendingUploadsRef.current,
    );
    if (result === 'accepted') {
      replaceEditorSnapshot(remote);
    } else if (result === 'conflict' && hasLocalHistory.current && saveState.status === 'saved') {
      // A saved editor can still own undo history. Preserve a copy before the
      // conflict UI offers replacement, just as for an unsaved edit.
      const local = editorSnapshotRef.current;
      void controller.edit(local.content, local.title);
    }
  }, [externalWrite, controller, document, recovery.kind, replacement, saveState, hasPendingUploads]);

  const moveDocument = async (input: MoveDocumentInput) => {
    if (input.documentId === document.id) {
      requireSettledExternalWrite();
      return controller.mutateRevision(baseRevision => api.moveDocument({ ...input, baseRevision }));
    }
    await controller.flush();
    return api.moveDocument(input);
  };

  const checkpointDocument = useCallback(
    () => controller.coordinateRevision(baseRevision => versionApi.checkpoint(document.id, baseRevision)),
    [controller, document.id, versionApi],
  );

  const guardDeparture = useCallback(
    (options?: DocumentDepartureOptions) =>
      prepareDocumentDeparture({
        controller,
        checkpoint: checkpointDocument,
        hasPendingUploads: () => pendingUploadsRef.current,
        confirmDiscard: confirmDocumentDeparture,
        ...options,
      }),
    [checkpointDocument, controller],
  );

  useEffect(() => {
    let active = true;
    setRecovery({ kind: 'checking' });
    void (
      drafts.list?.(document.id) ?? drafts.get(document.id).then(draft => (draft === undefined ? [] : [draft]))
    ).then(
      candidates => {
        const draft = candidates[0];
        setRecoveryDrafts(candidates);
        if (active) {
          setRecovery(draft === undefined ? { kind: 'ready' } : { kind: 'pending', draft });
        }
      },
      error => {
        if (active) {
          setRecovery({
            kind: 'error',
            error: error instanceof Error ? error : new Error('Unknown local draft error.'),
          });
        }
      },
    );
    return () => {
      active = false;
    };
  }, [document.id, draftCheckAttempt, drafts]);

  useEffect(
    () => () => {
      void controller.dispose({ flush: true });
    },
    [controller],
  );

  useEffect(() => {
    if (saveState.status === 'conflict') {
      setConflictDismissed(false);
    }
  }, [saveState.status]);

  useEffect(() => {
    if (!controller.hasUnprotectedChanges()) {
      return undefined;
    }
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warnBeforeUnload);
    return () => window.removeEventListener('beforeunload', warnBeforeUnload);
  }, [controller, saveState]);

  const revisionConflictDraft =
    recoveryDraft !== null && recoveryDraft.baseRevision !== document.revision ? recoveryDraft : null;
  const regularRecoveryDraft =
    recoveryDraft !== null && recoveryDraft.baseRevision === document.revision ? recoveryDraft : null;
  const unsupportedDraftError =
    draftCheckError instanceof UnsupportedDraftContentVersionError ? draftCheckError : undefined;

  const edit = (nextContent: EditorDocument) => {
    if (draftCheckState !== 'ready' || recoveryDraft !== null || replacementRef.current !== 'idle') return;
    hasLocalHistory.current = true;
    const snapshot = { ...editorSnapshotRef.current, content: nextContent };
    replaceEditorSnapshot(snapshot);
    void controller.edit(snapshot.content, snapshot.title);
  };

  const updateCompositionState = (isComposing: boolean) => {
    if (isComposing) {
      controller.pause();
    } else {
      controller.resume();
    }
  };

  const rename = (nextTitle: string) => {
    if (draftCheckState !== 'ready' || recoveryDraft !== null || replacementRef.current !== 'idle') return;
    hasLocalHistory.current = true;
    const snapshot = { ...editorSnapshotRef.current, title: nextTitle };
    replaceEditorSnapshot(snapshot);
    void controller.edit(snapshot.content, snapshot.title);
  };

  const restoreVersion = async (versionId: string) => {
    requireSettledExternalWrite();
    if (unsupportedDraftError !== undefined) {
      throw new Error('Upgrade DontsKb before restoring history while a newer local draft is retained.');
    }
    if (pendingUploadsRef.current) throw new Error('Finish uploads before restoring a version.');
    if (!beginReplacement('history')) throw new Error('Another document replacement is pending.');
    try {
      const restored = await controller.mutateRevision(baseRevision =>
        versionApi.restore(document.id, versionId, baseRevision),
      );
      // The controller has consumed the server receipt and rebased its durable draft.
      // A departed UI must not recreate caches cleared by the session boundary.
      if (!mounted.current) return;
      publishServerSnapshot(restored);
      window.requestAnimationFrame(() => {
        if (!mounted.current) return;
        window.dispatchEvent(new CustomEvent('dontskb:document-restored', { detail: { documentId: document.id } }));
      });
      // Confirmed content is already durable. Cache refresh failures must not
      // turn that receipt into another restore attempt.
      await Promise.allSettled([
        queryClient.invalidateQueries({ queryKey: queryKeys.documents.backlinks(document.id) }),
        queryClient.invalidateQueries({ queryKey: documentTreeQueryKey }),
      ]);
    } finally {
      finishReplacement();
    }
  };

  const restoreDraft = () => {
    if (regularRecoveryDraft === null) {
      return;
    }
    hasLocalHistory.current = true;
    replaceEditorSnapshot({ content: regularRecoveryDraft.content, title: regularRecoveryDraft.title ?? title });
    setRecovery({ kind: 'ready' });
    void controller
      .edit(regularRecoveryDraft.content, regularRecoveryDraft.title ?? title)
      .then(async () => {
        if (!controller.hasUnprotectedChanges()) {
          await drafts.delete(document.id, regularRecoveryDraft.draftRevision);
          setRecoveryDrafts(candidates =>
            candidates.filter(draft => draft.draftRevision !== regularRecoveryDraft.draftRevision),
          );
        }
      })
      .catch(() => setConflictActionError('恢复已保留，但旧草稿清理失败；重新打开时可再次处理。'));
  };

  const useServerRecovery = async () => {
    if (!beginReplacement('server')) return;
    setConflictActionError(undefined);
    try {
      if (recoveryDraft !== null) await drafts.delete(document.id, recoveryDraft.draftRevision);
      await controller.resolveConflict(document.revision);
      publishServerSnapshot(document);
      setDraftCheckAttempt(attempt => attempt + 1);
    } catch {
      setConflictActionError('无法清除本地草稿，请重试。');
    } finally {
      finishReplacement();
    }
  };

  const copyIntentsRef = useRef(new Map<string, PageCreation>());
  const keepConflictCopy = async (openCopy?: (id: string) => Promise<void>) => {
    if (!beginReplacement('copy')) return;
    setConflictActionError(undefined);
    let intent: PageCreation | undefined;
    try {
      const draft = revisionConflictDraft;
      const local = draft ?? editorSnapshotRef.current;
      const sourceRevision = draft?.draftRevision ?? controller.pendingDraftRevision();
      if (sourceRevision === undefined) throw new Error('当前副本来源尚未确定，请重试。');
      intent = copyIntentsRef.current.get(sourceRevision) ?? new PageCreation(`copy:${document.id}:${sourceRevision}`);
      copyIntentsRef.current.set(sourceRevision, intent);
      const copy = await intent.create(api, {
        title: `${local.title ?? title} 副本`,
        content: local.content,
      });
      if (openCopy !== undefined) await openCopy(copy.id);
      if (draft === null) await controller.resolveConflict(document.revision, sourceRevision);
      else {
        await drafts.delete(document.id, sourceRevision);
        setRecoveryDrafts(candidates => candidates.filter(candidate => candidate.draftRevision !== sourceRevision));
      }
      intent.finish();
      copyIntentsRef.current.delete(sourceRevision);
      setRecovery(current =>
        current.kind === 'pending' && current.draft.draftRevision === sourceRevision ? { kind: 'ready' } : current,
      );
      return copy.id;
    } catch {
      setConflictActionError(
        intent?.confirmed ? '副本已创建，但打开或草稿清理未完成，请重试。' : '副本创建结果尚未确认，请重试。',
      );
    } finally {
      finishReplacement();
    }
  };

  const useServerConflict = async () => {
    if (!beginReplacement('server')) return;
    setConflictActionError(undefined);
    try {
      const remote = await reload();
      if (revisionConflictDraft !== null) {
        await drafts.delete(document.id, revisionConflictDraft.draftRevision);
        setRecoveryDrafts(candidates =>
          candidates.filter(candidate => candidate.draftRevision !== revisionConflictDraft.draftRevision),
        );
        setRecovery(current =>
          current.kind === 'pending' && current.draft.draftRevision === revisionConflictDraft.draftRevision
            ? { kind: 'ready' }
            : current,
        );
      }
      await controller.resolveConflict(remote.revision);
      publishServerSnapshot(remote);
      setConflictDismissed(false);
    } catch {
      setConflictActionError('无法加载服务器版本，请重试。');
    } finally {
      finishReplacement();
    }
  };

  const hasConflict = saveState.status === 'conflict' || revisionConflictDraft !== null;
  const conflictOpen = hasConflict && !conflictDismissed;
  const [comparisonLocalDraft, setComparisonLocalDraft] = useState<DocumentDraft | null>(null);
  const [comparisonServerSnapshot, setComparisonServerSnapshot] = useState<DocumentSnapshot | null>(null);
  const [comparisonLoading, setComparisonLoading] = useState(false);
  const [comparisonError, setComparisonError] = useState<string | undefined>();
  const conflictDraftUnprotected = controller.hasUnprotectedChanges();
  useEffect(() => {
    if (!conflictOpen) return;
    let active = true;
    const abort = new AbortController();
    setComparisonLoading(true);
    setComparisonServerSnapshot(null);
    setComparisonLocalDraft(revisionConflictDraft);
    setComparisonError(undefined);
    // Read for comparison only; never replace editor state, acknowledge a draft,
    // or publish this read into the document cache before a user chooses.
    void Promise.allSettled([
      Promise.resolve(
        revisionConflictDraft ?? {
          documentId: document.id,
          baseRevision: controller.state().revision,
          draftRevision: 'current',
          updatedAt: Date.now(),
          ...editorSnapshotRef.current,
        },
      ),
      api.getDocument(document.id, abort.signal),
    ]).then(([local, remote]) => {
      if (!active) return;
      if (local.status === 'fulfilled') setComparisonLocalDraft(local.value ?? revisionConflictDraft);
      if (remote.status === 'fulfilled') setComparisonServerSnapshot(remote.value);
      else setComparisonError('无法读取服务器版本；本机草稿仍会保留。可稍后重新打开对比。');
      setComparisonLoading(false);
    });
    return () => {
      active = false;
      abort.abort();
    };
  }, [conflictOpen, document.id, drafts, api, revisionConflictDraft, conflictDraftUnprotected]);
  const operationBlock = (): DocumentOperationBlock | undefined => {
    if (draftCheckState === 'checking') return 'checking-draft';
    if (draftCheckState === 'error') return 'draft-error';
    if (recoveryDraft !== null || replacementRef.current === 'server' || replacementRef.current === 'copy')
      return 'recovery';
    if (pendingUploadsRef.current) return 'uploading';
    if (hasConflict) return 'conflict';
    if (replacementRef.current === 'history') return 'restoring';
    const status = controller.state().status;
    if (status === 'storage-error') return 'storage-error';
    if (status === 'offline') return 'not-server-saved';
    return undefined;
  };
  const beforeOperation = async (operation: DocumentOperation) => {
    if (operation !== 'agent') requireSettledExternalWrite();
    const block = operationBlock();
    if (block !== undefined) throw new Error(operationBlockedMessage(block, operation));
    await requireServerSaved(controller, operation);
    const afterFlush = operationBlock();
    if (afterFlush !== undefined) throw new Error(operationBlockedMessage(afterFlush, operation));
  };
  const exportBlock = operationBlock();
  const exportDisabledReason = exportBlock === undefined ? undefined : operationBlockedMessage(exportBlock, 'export');
  const beforePublish = async () => {
    await beforeOperation('publish');
    return controller.state().revision;
  };
  const beforeExport = () => beforeOperation('export');
  const beforeTrash = () => beforeOperation('trash');
  const beforeExternalWrite = async (targetId: string) => {
    if (targetId === document.id) await beforeOperation('agent');
    if ((await drafts.get(targetId)) !== undefined)
      throw new Error('目标文章有本地草稿，请先打开文章并保存或处理冲突。');
    if (targetId === document.id) approvedEditorSnapshot.current = editorSnapshotRef.current;
    return true;
  };
  const prepareAgentEdit = async (snapshot: { content: EditorDocument; title: string }) => {
    const unchanged = () =>
      snapshot.title === editorSnapshotRef.current.title &&
      JSON.stringify(snapshot.content) === JSON.stringify(editorSnapshotRef.current.content);
    if (!unchanged()) throw new Error('文章已变化，请重新选择文字或重新发起修改，已输入要求会保留。');
    await beforeOperation('agent');
    if (!unchanged()) throw new Error('同步期间文章已变化，请重新选择文字或重新发起修改，已输入要求会保留。');
    return controller.state().revision;
  };
  const trashDocument = async (items: readonly DocumentTreeItem[]) => {
    requireSettledExternalWrite();
    const trashedDocumentIds = documentSubtreeIds(document.id, items);
    const receipt = await controller.mutateRevision(baseRevision => trashApi.trash(document.id, baseRevision));
    publishDocumentUndo(queryClient, {
      documentId: document.id,
      workspaceId: document.workspaceId,
      title,
      revision: receipt.revision,
    });
    await Promise.all(
      trashedDocumentIds.map(documentId =>
        queryClient.cancelQueries({ queryKey: queryKeys.documents.detail(documentId), exact: true }),
      ),
    );
    trashedDocumentIds.forEach(documentId => {
      queryClient.removeQueries({ queryKey: queryKeys.documents.detail(documentId), exact: true });
    });
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: documentTreeQueryKey }),
      queryClient.invalidateQueries({ queryKey: queryKeys.navigation.root }),
      queryClient.invalidateQueries({ queryKey: queryKeys.search.root }),
      queryClient.invalidateQueries({ queryKey: queryKeys.workspaceTags.root }),
      queryClient.invalidateQueries({ queryKey: queryKeys.documents.tagsRoot }),
      queryClient.invalidateQueries({ queryKey: queryKeys.documents.backlinksRoot }),
      queryClient.invalidateQueries({ queryKey: queryKeys.documents.trash }),
    ]);
  };
  return {
    content,
    title,
    draftCheckState,
    recoveryDraft,
    recoveryDrafts,
    selectRecoveryDraft: (draftRevision: string) => {
      const draft = recoveryDrafts.find(candidate => candidate.draftRevision === draftRevision);
      if (draft !== undefined) setRecovery({ kind: 'pending', draft });
    },
    regularRecoveryDraft,
    revisionConflictDraft,
    unsupportedDraftError,
    hasPendingUploads,
    editingDisabled:
      draftCheckState !== 'ready' ||
      recoveryDraft !== null ||
      replacement !== 'idle' ||
      (externalWrite?.status === 'applied' && handledApplication.current !== externalWrite.operationId),
    conflictBusy,
    conflictActionError,
    applicationReadError,
    retryExternalWrite: () => setApplicationReadAttempt(value => value + 1),
    hasConflict,
    conflictOpen,
    saveState,
    edit,
    rename,
    updateCompositionState,
    restoreHistory: restoreVersion,
    restoreDraft,
    keepConflictCopy,
    comparisonLocalDraft,
    comparisonServerSnapshot,
    comparisonLoading,
    comparisonError,
    acceptServer: regularRecoveryDraft === null ? useServerConflict : useServerRecovery,
    moveDocument,
    checkpointDocument,
    guardDeparture,
    beforeExport,
    beforePublish,
    beforeTrash,
    beforeExternalWrite,
    prepareAgentEdit,
    exportDisabledReason,
    trashDocument,
    retryDraftStorage: () => controller.retryDraftStorage(),
    retrySave: () => controller.flush(),
    hasUnprotectedChanges: controller.hasUnprotectedChanges(),
    retryDraftRead: () => setDraftCheckAttempt(attempt => attempt + 1),
    continueWithServer: () => {
      if (unsupportedDraftError === undefined) setRecovery({ kind: 'ready' });
    },
    showConflict: () => setConflictDismissed(false),
    dismissConflict: () => setConflictDismissed(true),
    setPendingUploads: (pending: boolean) => {
      pendingUploadsRef.current = pending;
      setHasPendingUploads(pending);
    },
  };
}
