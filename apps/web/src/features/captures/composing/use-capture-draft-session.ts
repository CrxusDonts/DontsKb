import { useEffect, useMemo, useRef, useState } from 'react';
import { getPlatform } from '../../../platform/runtime';
import type { AssetApi } from '../../assets/asset-api';
import type { AuthSession } from '../../auth/auth-session';
import { type CaptureDraft, type CaptureStore, newCaptureDraft } from './capture-store';
import { extractInlineTags, mergeCaptureTags, normalizeTagInput } from './capture-tags';
import { MAX_CAPTURE_ASSETS, MAX_CAPTURE_TAGS } from './use-capture-submission';

export function hasCaptureDraftContent(draft: CaptureDraft | null): boolean {
  return Boolean(
    draft &&
      (draft.rawText.trim() ||
        draft.entry.trim() ||
        draft.title.trim() ||
        draft.assetIds.length ||
        draft.uploads.length ||
        draft.submission),
  );
}

export interface CaptureDraftSessionOptions {
  store: CaptureStore;
  session: AuthSession;
  enabled: boolean;
  assetApi?: AssetApi | undefined;
  existingTags?: readonly string[] | undefined;
  resetOnDisable?: boolean;
  persistOnSignOut?: 'always' | 'hasContent';
  immediateSaveOnMobile?: boolean;
  disposeStoreOnUnmount?: boolean;
  uploadFailureMessage?: string;
  onCheckpoint?: ((pending: Promise<unknown>) => void) | undefined;
  onRestored?: ((draft: CaptureDraft) => void) | undefined;
  onRestoreError?: ((message: string) => void) | undefined;
  onSignedOut?: (() => void) | undefined;
  onDraftEdited?: (() => void) | undefined;
  onUploadStarted?: (() => void) | undefined;
  onUploadFailure?: ((message: string) => void) | undefined;
  onError: (message: string) => void;
}

/** 共享的收集草稿编辑、串行持久化、图片上传与双源标签会话逻辑。 */
export function useCaptureDraftSession(options: CaptureDraftSessionOptions) {
  const {
    store,
    session,
    enabled,
    assetApi,
    existingTags = [],
    resetOnDisable = false,
    persistOnSignOut = 'hasContent',
    immediateSaveOnMobile = false,
    disposeStoreOnUnmount = false,
    uploadFailureMessage = '图片上传失败，文字已保留。可点击重试或移除图片。',
  } = options;

  const callbacks = useRef(options);
  callbacks.current = options;

  const [draft, setDraft] = useState<CaptureDraft | null>(null);
  const active = useRef<CaptureDraft | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const saves = useRef<Promise<unknown>>(Promise.resolve());
  const uploads = useRef(new Map<string, AbortController>());
  const lineage = useRef(new Map<string, { fromOperationId: string; saved: CaptureDraft }>());
  const generation = useRef(0);
  const editSeq = useRef(0);
  const dirty = useRef(false);
  const sessionGuard = useRef(session.createSessionGuard());

  function display(next: CaptureDraft | null) {
    active.current = next;
    setDraft(next);
  }

  function clearSaveTimer() {
    clearTimeout(timer.current);
  }

  function abortAllUploads() {
    for (const controller of uploads.current.values()) controller.abort();
    uploads.current.clear();
  }

  function persist(snapshot: CaptureDraft, seqAtSnapshot = editSeq.current) {
    const currentGen = generation.current;
    const versions = lineage.current;
    const promise = saves.current
      .catch(() => undefined)
      .then(async () => {
        const prior = versions.get(snapshot.id);
        const ownPrior = prior?.fromOperationId === snapshot.clientOperationId ? prior.saved : undefined;
        const payload = ownPrior
          ? {
              ...snapshot,
              id: ownPrior.id,
              clientOperationId: ownPrior.clientOperationId,
              updatedAt: ownPrior.updatedAt,
              ...(ownPrior.savedFingerprint ? { savedFingerprint: ownPrior.savedFingerprint } : {}),
              ...(snapshot.submission
                ? { submission: { ...snapshot.submission, clientOperationId: ownPrior.clientOperationId } }
                : {}),
            }
          : snapshot;
        const saved = await store.save(payload);
        versions.set(snapshot.id, { fromOperationId: snapshot.clientOperationId, saved });
        versions.set(saved.id, { fromOperationId: saved.clientOperationId, saved });
        if (
          generation.current === currentGen &&
          active.current?.id === snapshot.id &&
          active.current.clientOperationId === snapshot.clientOperationId
        ) {
          display({
            ...active.current,
            id: saved.id,
            clientOperationId: saved.clientOperationId,
            updatedAt: saved.updatedAt,
            ...(saved.savedFingerprint ? { savedFingerprint: saved.savedFingerprint } : {}),
            ...(active.current.submission
              ? { submission: { ...active.current.submission, clientOperationId: saved.clientOperationId } }
              : {}),
          });
          if (saved.id !== payload.id) {
            callbacks.current.onError('另一标签页也修改了这份草稿。两份内容都已保留，当前内容已另存为新草稿。');
          }
        }
        if (editSeq.current === seqAtSnapshot) dirty.current = false;
        return saved;
      });
    saves.current = promise;
    callbacks.current.onCheckpoint?.(promise);
    return promise;
  }

  function edit(patch: Partial<CaptureDraft>, immediate = false) {
    if (!active.current || !sessionGuard.current()) return;
    const next = { ...active.current, ...patch };
    const seq = ++editSeq.current;
    dirty.current = true;
    display(next);
    callbacks.current.onDraftEdited?.();
    clearTimeout(timer.current);
    const save = () => {
      void persist(next, seq).catch(() => callbacks.current.onError('本机草稿保存失败，请保持窗口打开并重试。'));
    };
    if (immediate || (immediateSaveOnMobile && getPlatform().kind === 'mobile')) save();
    else timer.current = setTimeout(save, 300);
  }

  useEffect(() => {
    const current = ++generation.current;
    const currentSession = session.createSessionGuard();
    sessionGuard.current = currentSession;
    const unsubscribe = session.subscribe(event => {
      if (event !== 'signed-out') return;
      ++generation.current;
      clearTimeout(timer.current);
      abortAllUploads();
      const value = active.current;
      if (value && !value.submission && (persistOnSignOut === 'always' || hasCaptureDraftContent(value))) {
        void persist(value).catch(() => undefined);
      }
      display(null);
      callbacks.current.onSignedOut?.();
    });

    if (enabled) {
      if (resetOnDisable) {
        lineage.current = new Map();
        display(null);
      }
      void saves.current
        .catch(() => undefined)
        .then(() => store.latest())
        .then(value => {
          if (generation.current !== current || !currentSession()) return;
          lineage.current = new Map();
          dirty.current = false;
          const restored = value
            ? { ...value, uploads: value.uploads.map(upload => ({ ...upload, status: 'failed' as const })) }
            : newCaptureDraft(store.owner);
          display(restored);
          callbacks.current.onRestored?.(restored);
        })
        .catch(reason => {
          if (generation.current === current) {
            const msg = reason instanceof Error ? reason.message : '草稿读取失败，请重试打开。';
            callbacks.current.onRestoreError ? callbacks.current.onRestoreError(msg) : callbacks.current.onError(msg);
          }
        });
    }

    return () => {
      ++generation.current;
      unsubscribe();
      clearTimeout(timer.current);
      abortAllUploads();
      const value = active.current;
      if (enabled && value && !value.submission) {
        if (dirty.current && hasCaptureDraftContent(value)) {
          void persist(value).catch(() => undefined);
        } else if (dirty.current && !hasCaptureDraftContent(value) && value.savedFingerprint) {
          void store.clearIfUnchanged(value.id, value.updatedAt).catch(() => undefined);
        }
      }
      if (resetOnDisable) {
        active.current = null;
        setDraft(null);
      }
      if (disposeStoreOnUnmount) {
        const disposedGeneration = generation.current;
        void saves.current
          .catch(() => undefined)
          .then(() => {
            if (generation.current === disposedGeneration) store.close();
          });
      }
    };
  }, [store, session, enabled, resetOnDisable, persistOnSignOut, disposeStoreOnUnmount]);

  async function flushBeforeLeave(): Promise<void> {
    clearTimeout(timer.current);
    const value = active.current;
    if (!value || value.submission) return;
    if (hasCaptureDraftContent(value)) {
      await persist(value);
    } else if (value.savedFingerprint) {
      await store.clearIfUnchanged(value.id, value.updatedAt);
    }
  }

  function resetNewDraft() {
    dirty.current = false;
    lineage.current = new Map();
    display(newCaptureDraft(store.owner));
  }

  async function uploadItem(id: string, immediate = true) {
    const activeAssetApi = callbacks.current.assetApi ?? assetApi;
    if (!activeAssetApi) return;
    const item = active.current?.uploads.find(entry => entry.id === id);
    if (!item || uploads.current.has(id) || !sessionGuard.current()) return;
    const uploadGen = generation.current;
    const currentSession = sessionGuard.current;
    const isCurrentUpload = () => generation.current === uploadGen && currentSession();
    const controller = new AbortController();
    uploads.current.set(id, controller);
    callbacks.current.onUploadStarted?.();
    edit(
      { uploads: active.current!.uploads.map(entry => (entry.id === id ? { ...entry, status: 'uploading' } : entry)) },
      immediate,
    );
    try {
      const asset = await activeAssetApi.upload(item.file, controller.signal);
      if (!isCurrentUpload() || controller.signal.aborted || !active.current?.uploads.some(entry => entry.id === id)) {
        return;
      }
      edit(
        {
          uploads: active.current.uploads.filter(entry => entry.id !== id),
          assetIds: [...active.current.assetIds, asset.id],
          completedUploads: [
            ...(active.current.completedUploads ?? []),
            { id: item.id, file: item.file, assetId: asset.id },
          ],
          assetRecoveryRequired: active.current.uploads.some(entry => entry.id !== id),
        },
        immediate,
      );
    } catch {
      if (!isCurrentUpload() || controller.signal.aborted || !active.current) return;
      edit(
        { uploads: active.current.uploads.map(entry => (entry.id === id ? { ...entry, status: 'failed' } : entry)) },
        immediate,
      );
      callbacks.current.onError(uploadFailureMessage);
      callbacks.current.onUploadFailure?.('图片上传失败。');
    } finally {
      if (uploads.current.get(id) === controller) uploads.current.delete(id);
    }
  }

  function addImageFiles(files: File[], { filterImages = true, immediate = true } = {}) {
    const activeAssetApi = callbacks.current.assetApi ?? assetApi;
    if (!activeAssetApi || !active.current || !sessionGuard.current()) return;
    const images = filterImages ? files.filter(file => file.type.startsWith('image/')) : files;
    if (!images.length) {
      if (files.length) callbacks.current.onError('暂仅支持图片附件。');
      return;
    }
    const existingCount = active.current.uploads.length + active.current.assetIds.length;
    if (existingCount + images.length > MAX_CAPTURE_ASSETS) {
      callbacks.current.onError(`每张卡片最多添加 ${MAX_CAPTURE_ASSETS} 张图片。`);
      return;
    }
    callbacks.current.onError('');
    const added = images.map(file => ({
      id: crypto.randomUUID(),
      file,
      status: 'uploading' as const,
    }));
    edit({ uploads: [...active.current.uploads, ...added] }, immediate);
    for (const item of added) void uploadItem(item.id, immediate);
  }

  function removeUploadedAsset(assetId: string, immediate = true) {
    if (!active.current || !sessionGuard.current()) return;
    edit(
      {
        assetIds: active.current.assetIds.filter(id => id !== assetId),
        completedUploads: (active.current.completedUploads ?? []).filter(entry => entry.assetId !== assetId),
      },
      immediate,
    );
  }

  function removePendingUpload(id: string, immediate = true) {
    if (!active.current || !sessionGuard.current()) return;
    uploads.current.get(id)?.abort();
    uploads.current.delete(id);
    const remaining = active.current.uploads.filter(entry => entry.id !== id);
    edit(
      {
        uploads: remaining,
        assetRecoveryRequired: Boolean(remaining.length > 0 && active.current.assetRecoveryRequired),
      },
      immediate,
    );
  }

  const inlineTags = useMemo(() => extractInlineTags(draft?.rawText ?? ''), [draft?.rawText]);
  const effectiveTags = useMemo(
    () => mergeCaptureTags(inlineTags, draft?.dismissedTags ?? [], draft?.tags ?? []),
    [inlineTags, draft?.dismissedTags, draft?.tags],
  );
  const effectiveTagSet = useMemo(() => new Set(effectiveTags.map(tag => tag.toLocaleLowerCase())), [effectiveTags]);

  function getTagSuggestions(tagInput: string): string[] {
    const query = tagInput.trim().replace(/^#+/u, '').toLocaleLowerCase();
    return existingTags
      .filter(tag => !effectiveTagSet.has(tag.toLocaleLowerCase()))
      .filter(tag => !query || tag.toLocaleLowerCase().includes(query))
      .slice(0, 8);
  }

  function addManualTag(raw: string, immediate = true): boolean {
    if (!active.current || !sessionGuard.current()) return false;
    const normalized = normalizeTagInput(raw);
    if (!normalized) return false;
    const lower = normalized.toLocaleLowerCase();
    if (effectiveTags.length >= MAX_CAPTURE_TAGS && !effectiveTagSet.has(lower)) {
      callbacks.current.onError(`每张卡片最多添加 ${MAX_CAPTURE_TAGS} 个标签。`);
      return false;
    }
    const nextDismissed = (active.current.dismissedTags ?? []).filter(tag => tag.toLocaleLowerCase() !== lower);
    const manual = active.current.tags ?? [];
    const existsInManual = manual.some(tag => tag.toLocaleLowerCase() === lower);
    const existsInInline = inlineTags.some(tag => tag.toLocaleLowerCase() === lower);
    edit(
      {
        tags: existsInManual || existsInInline ? manual : [...manual, normalized],
        dismissedTags: nextDismissed,
      },
      immediate,
    );
    return true;
  }

  function removeTag(tag: string, immediate = true) {
    if (!active.current || !sessionGuard.current()) return;
    const lower = tag.toLocaleLowerCase();
    const isInline = inlineTags.some(entry => entry.toLocaleLowerCase() === lower);
    const nextManual = (active.current.tags ?? []).filter(entry => entry.toLocaleLowerCase() !== lower);
    const currentDismissed = active.current.dismissedTags ?? [];
    const nextDismissed =
      isInline && !currentDismissed.some(entry => entry.toLocaleLowerCase() === lower)
        ? [...currentDismissed, tag]
        : currentDismissed;
    edit({ tags: nextManual, dismissedTags: nextDismissed }, immediate);
  }

  const completedByAssetId = useMemo(
    () => new Map((draft?.completedUploads ?? []).map(item => [item.assetId, item.file])),
    [draft?.completedUploads],
  );

  return {
    draft,
    active,
    saves,
    generation,
    sessionGuard,
    display,
    persist,
    edit,
    clearSaveTimer,
    abortAllUploads,
    flushBeforeLeave,
    resetNewDraft,
    uploadItem,
    addImageFiles,
    removeUploadedAsset,
    removePendingUpload,
    inlineTags,
    effectiveTags,
    effectiveTagSet,
    getTagSuggestions,
    addManualTag,
    removeTag,
    completedByAssetId,
  };
}
