import type { BackendComponents } from '@dontskb/api-client';
import { type MutableRefObject, type RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { notify } from '../../../ui/notifications';
import type { AgentDocumentWorkflow } from '../conversation/agent-selection';
import type { ApprovalMode } from './agent-approval-control';
import type {
  AgentDraft,
  ArticleAction,
  DocumentDraftRequest,
  DocumentDraftSelection,
  OutputContext,
  TargetRefMeta,
} from './agent-draft-storage';
import type { Attachment, SearchAttachments } from './attachment-picker';

export interface ComposerStarter {
  id: string;
  text: string;
  prompt?: string | undefined;
  append?: boolean;
  selection?: boolean;
  document?: Attachment | undefined;
  captures?: Attachment[] | undefined;
  workflow?: AgentDocumentWorkflow | undefined;
  workflowTitle?: string | undefined;
  articleAction?: ArticleAction | undefined;
  targetRef?: BackendComponents['schemas']['AgentWorkRef'] | undefined;
  targetRefMeta?: TargetRefMeta | undefined;
  rework?: boolean | undefined;
  autoSend?: boolean | undefined;
}

export function articleDraftPrompt(kind: DocumentDraftRequest['kind'] | undefined, mode?: ApprovalMode): string {
  const bypass = mode === 'bypass';
  if (kind === 'create') {
    return bypass ? '请根据所附产物直接撰写并写入一篇新文章。' : '请根据所附产物撰写一篇新文章草稿，供我确认。';
  }
  if (kind === 'insert') {
    return bypass ? '请将所附产物整理后直接插入选定文章。' : '请将所附产物插入选定文章，并生成修改提案供我确认。';
  }
  return '';
}

export function useComposerStarter({
  scope,
  draft,
  draftRef,
  persist,
  frozenInput,
  full,
  storageError,
  available,
  busy,
  sending,
  hasPendingUploads,
  approvalMode,
  selectionRevision,
  currentDocument,
  currentCapture,
  initialCaptures,
  starter,
  onStarterConsumed,
  onSearch,
  onLoadTargetDocument,
  inputRef,
}: {
  scope: string;
  draft: AgentDraft;
  draftRef: MutableRefObject<AgentDraft>;
  persist: (nextOrUpdater: AgentDraft | ((prev: AgentDraft) => AgentDraft)) => boolean;
  frozenInput: boolean;
  full: boolean;
  storageError: boolean;
  available: boolean;
  busy: boolean;
  sending: boolean;
  hasPendingUploads: boolean;
  approvalMode?: ApprovalMode | undefined;
  selectionRevision?: number | undefined;
  currentDocument?: (Attachment & { revision: number }) | undefined;
  currentCapture?: (Attachment & { revision: number }) | undefined;
  initialCaptures?: Attachment[] | undefined;
  starter?: ComposerStarter | undefined;
  onStarterConsumed?: (() => void) | undefined;
  onSearch?: SearchAttachments | undefined;
  onLoadTargetDocument?: ((id: string, signal: AbortSignal) => Promise<Attachment & { revision: number }>) | undefined;
  inputRef: RefObject<HTMLTextAreaElement | null>;
}) {
  const [adjustmentTooLong, setAdjustmentTooLong] = useState(false);
  const [selectionError, setSelectionError] = useState(false);
  const [articleTargetSource, setArticleTargetSource] = useState<
    { source: OutputContext; autoSend?: boolean | undefined } | undefined
  >();
  const consumedStarter = useRef<string | undefined>(undefined);
  const autoSendStarter = useRef<{
    text: string;
    workflow?: AgentDocumentWorkflow | undefined;
    selectionId?: string | undefined;
    articleDraft?: boolean | undefined;
  } | null>(null);
  const appliedInitialCaptures = useRef<string | null>(null);

  const bypassApproval = approvalMode === 'bypass';
  const workflow = draft.options?.workflow;
  const documentDraft = draft.options?.documentDraft;
  const articlePrompt = articleDraftPrompt(documentDraft?.request.kind, approvalMode);

  const clearAutoSendStarter = useCallback(() => {
    autoSendStarter.current = null;
  }, []);

  const resetStarterState = useCallback(() => {
    setAdjustmentTooLong(false);
    setSelectionError(false);
    setArticleTargetSource(undefined);
    consumedStarter.current = undefined;
    autoSendStarter.current = null;
    appliedInitialCaptures.current = null;
  }, []);

  const migrateInitialCapturesScope = useCallback((previousScope: string, nextScope: string) => {
    if (appliedInitialCaptures.current?.startsWith(`${previousScope}:`)) {
      appliedInitialCaptures.current = `${nextScope}${appliedInitialCaptures.current.slice(previousScope.length)}`;
    }
  }, []);

  const selectArticleDraft = useCallback(
    (source: OutputContext, target: DocumentDraftSelection) => {
      if (frozenInput) return false;
      return persist(prev => {
        const {
          targetRef: _target,
          targetRefMeta: _meta,
          rework: _rework,
          workflow: _workflow,
          ...options
        } = prev.options ?? {};
        return {
          ...prev,
          options: { ...options, steer: undefined, outputContext: source, documentDraft: target },
        };
      });
    },
    [frozenInput, persist],
  );

  const initialCapturesKey = initialCaptures?.length ? initialCaptures.map(item => item.id).join(',') : '';
  useEffect(() => {
    if (!initialCaptures?.length || !initialCapturesKey) return;
    if (appliedInitialCaptures.current === `${scope}:${initialCapturesKey}`) return;
    const latest = draftRef.current;
    if (
      latest.operationId ||
      latest.text ||
      (latest.options?.captures?.length ?? 0) > 0 ||
      (latest.options?.contexts?.length ?? 0) > 0 ||
      latest.options?.workflow
    )
      return;
    appliedInitialCaptures.current = `${scope}:${initialCapturesKey}`;
    persist(prev => {
      if (
        prev.operationId ||
        prev.text ||
        (prev.options?.captures?.length ?? 0) > 0 ||
        (prev.options?.contexts?.length ?? 0) > 0 ||
        prev.options?.workflow
      ) {
        return prev;
      }
      return {
        ...prev,
        options: {
          ...prev.options,
          captures: initialCaptures.slice(0, 5),
        },
      };
    });
  }, [scope, initialCapturesKey]);

  useEffect(() => {
    if (!starter || consumedStarter.current === starter.id || frozenInput || storageError) return;
    const latest = draftRef.current;
    if (starter.workflow) {
      const latestContexts = latest.options?.contexts ?? [];
      const latestCaptures = latest.options?.captures ?? [];
      const latestInputAssets = latest.inputAssets ?? [];
      const latestSkills = latest.selectedSkills ?? [];
      if (
        latestContexts.length ||
        latestCaptures.length ||
        latestInputAssets.length ||
        latestSkills.length ||
        hasPendingUploads ||
        latest.options?.executionInputs ||
        latest.options?.outputContext ||
        latest.selection
      ) {
        setSelectionError(true);
        return;
      }
      if (
        !persist(prev => ({
          ...prev,
          text: prev.text || starter.text,
          options: {
            workflow: starter.workflow,
            workflowTitle:
              starter.workflowTitle ??
              (starter.workflow?.type === 'organize_capture'
                ? currentCapture?.id === starter.workflow.captureId
                  ? currentCapture.title
                  : undefined
                : currentDocument?.id === starter.workflow?.documentId
                  ? currentDocument?.title
                  : undefined),
          },
        }))
      )
        return;
      if ((!latest.text || latest.text === starter.text) && starter.autoSend) {
        autoSendStarter.current = { text: starter.text, workflow: starter.workflow };
      }
      setSelectionError(false);
      inputRef.current?.focus({ preventScroll: true });
    } else if (starter.articleAction) {
      const { kind, source, autoSend } = starter.articleAction;
      const hadText = Boolean(latest.text.trim());
      const canAutoSubmitNow = available && !busy && !sending && !hasPendingUploads;
      if (kind === 'create') {
        if (!selectArticleDraft(source, { request: { kind: 'create' } })) return;
        if (autoSend && !hadText && canAutoSubmitNow) {
          autoSendStarter.current = { text: '', articleDraft: true };
          notify({
            topic: 'agent-article-write',
            message: bypassApproval ? '已开始自动生成新文章…' : '已开始生成新文章…',
            tone: 'success',
          });
        } else {
          inputRef.current?.focus({ preventScroll: true });
          if (autoSend) {
            notify({
              topic: 'agent-article-write',
              message: hadText
                ? `已附带《${source.title}》，确认补充要求后即可发送`
                : `已附带《${source.title}》，当前任务结束后可点击发送`,
              tone: 'success',
            });
          }
        }
      } else if (onSearch && onLoadTargetDocument) {
        autoSendStarter.current = null;
        setArticleTargetSource({ source, autoSend });
      }
      setSelectionError(false);
    } else if (starter.targetRef) {
      if (
        !persist(prev => ({
          ...prev,
          text: starter.text
            ? starter.append && prev.text
              ? `${prev.text}\n\n${starter.text}`
              : prev.text || starter.text
            : prev.text,
          options: {
            ...prev.options,
            steer: undefined,
            targetRef: starter.targetRef,
            targetRefMeta: starter.targetRefMeta,
            rework: starter.rework ?? false,
            outputContext: undefined,
            documentDraft: undefined,
          },
        }))
      )
        return;
      setSelectionError(false);
      inputRef.current?.focus({ preventScroll: true });
    } else if (starter.selection) {
      const source = starter.document ?? currentDocument;
      if (!source) return;
      const latestContexts = latest.options?.contexts ?? [];
      const latestCaptures = latest.options?.captures ?? [];
      const attached = latestContexts.some(item => item.id === source.id);
      if (!attached && latestContexts.length + latestCaptures.length >= 5) {
        setSelectionError(true);
        return;
      }
      const presetPrompt = starter.prompt?.trim();
      const hasSelectionText = starter.text.trim().length > 0;
      const canFillPrompt = Boolean(presetPrompt) && (!latest.text.trim() || latest.text === presetPrompt);
      const nextText = canFillPrompt && presetPrompt ? presetPrompt : latest.text;
      const shouldAutoSend = Boolean(starter.autoSend && canFillPrompt && presetPrompt);
      if (
        !persist(prev => {
          const prevContexts = prev.options?.contexts ?? [];
          const prevAttached = prevContexts.some(item => item.id === source.id);
          const prevCanFillPrompt = Boolean(presetPrompt) && (!prev.text.trim() || prev.text === presetPrompt);
          return {
            ...prev,
            text: prevCanFillPrompt && presetPrompt ? presetPrompt : prev.text,
            selection: hasSelectionText ? { id: starter.id, text: starter.text, documentId: source.id } : undefined,
            options: {
              ...prev.options,
              contexts: prevAttached
                ? prevContexts
                : [
                    ...prevContexts,
                    {
                      id: source.id,
                      title: source.title,
                      ...(source.revision !== undefined ? { revision: source.revision } : {}),
                    },
                  ],
            },
          };
        })
      )
        return;
      if (shouldAutoSend && presetPrompt && nextText === presetPrompt) {
        autoSendStarter.current = {
          text: presetPrompt,
          ...(hasSelectionText ? { selectionId: starter.id } : {}),
        };
      }
      setSelectionError(false);
      inputRef.current?.focus({ preventScroll: true });
    } else if (!latest.text || starter.append) {
      const text = starter.append && latest.text ? `${latest.text}\n\n${starter.text}` : starter.text;
      if (text.length > 18000) {
        consumedStarter.current = starter.id;
        onStarterConsumed?.();
        setAdjustmentTooLong(true);
        return;
      }
      setAdjustmentTooLong(false);
      const hadText = Boolean(latest.text);
      if (
        !persist(prev => {
          const prevCaptures = prev.options?.captures ?? [];
          const mergedCaptures = starter.captures?.length
            ? [
                ...prevCaptures,
                ...starter.captures.filter(item => !prevCaptures.some(existing => existing.id === item.id)),
              ].slice(0, 5)
            : undefined;
          return {
            ...prev,
            text: starter.append && prev.text ? `${prev.text}\n\n${starter.text}` : starter.text,
            ...(mergedCaptures
              ? {
                  options: {
                    ...prev.options,
                    captures: mergedCaptures,
                  },
                }
              : {}),
          };
        })
      )
        return;
      if (!hadText && starter.autoSend && text.trim()) {
        autoSendStarter.current = { text };
      }
      inputRef.current?.focus({ preventScroll: true });
    }
    consumedStarter.current = starter.id;
    onStarterConsumed?.();
  }, [starter?.id, frozenInput, full, currentDocument?.id, draft.options, draft.text, storageError]);

  useEffect(() => {
    if (
      !autoSendStarter.current ||
      !available ||
      busy ||
      sending ||
      storageError ||
      !(draft.text.trim() || (autoSendStarter.current.articleDraft && articlePrompt)) ||
      draft.operationId ||
      hasPendingUploads
    )
      return;
    const initial = autoSendStarter.current;
    autoSendStarter.current = null;
    if (initial.articleDraft) {
      if (!documentDraft || !articlePrompt) return;
      inputRef.current?.form?.requestSubmit();
      return;
    }
    if (
      draft.text !== initial.text ||
      (initial.workflow !== undefined && workflow !== initial.workflow) ||
      (initial.selectionId !== undefined && draft.selection?.id !== initial.selectionId)
    )
      return;
    inputRef.current?.form?.requestSubmit();
  }, [
    available,
    busy,
    sending,
    storageError,
    draft.text,
    draft.operationId,
    draft.options,
    draft.selection?.id,
    documentDraft,
    articlePrompt,
    selectionRevision,
    hasPendingUploads,
  ]);

  const queueArticleDraftAutoSend = useCallback(() => {
    autoSendStarter.current = { text: '', articleDraft: true };
  }, []);

  return {
    adjustmentTooLong,
    setAdjustmentTooLong,
    selectionError,
    articleTargetSource,
    setArticleTargetSource,
    articlePrompt,
    bypassApproval,
    selectArticleDraft,
    clearAutoSendStarter,
    resetStarterState,
    migrateInitialCapturesScope,
    queueArticleDraftAutoSend,
  };
}
