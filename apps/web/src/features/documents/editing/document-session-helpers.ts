import type { EditorDocument } from '@dontskb/editor';
import type { QueryClient } from '@tanstack/react-query';
import { type RefObject, useEffect, useState } from 'react';
import { queryKeys } from '../../../app/query-keys';
import { updateNavigationTitle } from '../../navigation/use-document-navigation';
import type { DocumentTreeItem } from '../../workspace/tree/document-tree';
import { documentTreeQueryKey } from '../../workspace/tree/use-document-tree';
import type { DocumentApi, DocumentSnapshot } from '../use-document';
import type { DocumentDraft, DraftRepository } from './draft-store';
import type { SaveController } from './save-controller';

export function cacheDocumentSnapshot(
  queryClient: QueryClient,
  documentId: string,
  snapshot: Pick<DocumentSnapshot, 'content' | 'revision'> & { title?: string },
  fallback?: DocumentSnapshot,
) {
  void queryClient.invalidateQueries({ queryKey: queryKeys.documents.backlinksRoot });
  void queryClient.invalidateQueries({ queryKey: queryKeys.documents.allDocsRoot });
  updateNavigationTitle(queryClient, documentId, snapshot.title);
  queryClient.setQueryData<DocumentSnapshot>(queryKeys.documents.detail(documentId), cached => {
    // 页面离开后完成的自动保存不能重建已清除的缓存；只有明确替换快照时才初始化缺失项。
    const current = cached ?? fallback;
    return current === undefined
      ? undefined
      : current.revision > snapshot.revision
        ? current
        : { ...current, ...snapshot };
  });
  queryClient.setQueryData<readonly DocumentTreeItem[]>(documentTreeQueryKey, items =>
    items?.map(item =>
      item.id !== documentId || (item.revision !== undefined && item.revision > snapshot.revision)
        ? item
        : {
            ...item,
            revision: snapshot.revision,
            ...(snapshot.title === undefined ? {} : { title: snapshot.title }),
          },
    ),
  );
}

export function useConflictComparison({
  conflictOpen,
  documentId,
  drafts,
  api,
  controller,
  editorSnapshotRef,
  revisionConflictDraft,
}: {
  conflictOpen: boolean;
  documentId: string;
  drafts: DraftRepository;
  api: DocumentApi;
  controller: SaveController;
  editorSnapshotRef: RefObject<{ content: EditorDocument; title: string }>;
  revisionConflictDraft: DocumentDraft | null;
}) {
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
    // 这里只读取内容供比较；用户确认前不替换编辑器、不确认草稿，也不更新文档缓存。
    void Promise.allSettled([
      Promise.resolve(
        revisionConflictDraft ?? {
          documentId,
          baseRevision: controller.state().revision,
          draftRevision: 'current',
          updatedAt: Date.now(),
          ...editorSnapshotRef.current,
        },
      ),
      api.getDocument(documentId, abort.signal),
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
  }, [
    conflictOpen,
    documentId,
    drafts,
    api,
    controller,
    editorSnapshotRef,
    revisionConflictDraft,
    conflictDraftUnprotected,
  ]);

  return { comparisonLocalDraft, comparisonServerSnapshot, comparisonLoading, comparisonError };
}
