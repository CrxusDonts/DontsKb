import { BackendApiError, type BackendComponents } from '@dontskb/api-client';
import type { QueryClient, UseQueryResult } from '@tanstack/react-query';
import {
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { readAllModelCatalog } from '../../settings/model-catalog-snapshot';

type ModelCatalogSnapshot = Awaited<ReturnType<typeof readAllModelCatalog>>;

import type { ApprovalMode } from '../composer/agent-approval-control';
import type { ReasoningEffort } from '../composer/effort-options';
import type { PersonalAgentApi } from '../personal-agent-api';
import { forkStorageKey, type PendingCreateIntent, pendingCreateStorageKey } from './agent-storage';
import { classifyMessageSendFailure, definitelyRejected, type MessageSendFailure } from './operation-outcome';
import { retainActivity, type TaskSnapshot } from './task-stream';

type AgentConversation = BackendComponents['schemas']['AgentConversation'];

export interface ConversationLifecycleOptions {
  api: PersonalAgentApi;
  cache: QueryClient;
  origin: string;
  owner: string | undefined;
  selectionKey: string;
  conversationId: string | null;
  conversationsQueryKey: readonly unknown[];
  scopeGeneration: number;
  selection: MutableRefObject<string | null>;
  currentScope: MutableRefObject<{ key: string; generation: number; action: number }>;
  beginAction: () => () => boolean;
  setBusy: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string | null>>;
  setSnapshot: Dispatch<SetStateAction<TaskSnapshot | null>>;
  applyReceiptOverlays: (scope: string, snapshot: TaskSnapshot) => TaskSnapshot;
  recordCompactionOverlay: (
    scope: string,
    compaction: BackendComponents['schemas']['AgentConversationCompaction'],
  ) => void;
  selectConversation: (id: string | null) => void;
  draftApprovalOverride: ApprovalMode | null;
  draftReasoningEffort: ReasoningEffort | null;
  clearDraftOverrides: () => void;
  setPendingCreateEntry: Dispatch<SetStateAction<{ key: string; value: PendingCreateIntent | null }>>;
  catalog: UseQueryResult<ModelCatalogSnapshot, Error>;
}

export function useConversationLifecycle({
  api,
  cache,
  origin,
  owner,
  selectionKey,
  conversationId,
  conversationsQueryKey,
  scopeGeneration,
  selection,
  currentScope,
  beginAction,
  setBusy,
  setError,
  setSnapshot,
  applyReceiptOverlays,
  recordCompactionOverlay,
  selectConversation,
  draftApprovalOverride,
  draftReasoningEffort,
  clearDraftOverrides,
  setPendingCreateEntry,
  catalog,
}: ConversationLifecycleOptions) {
  const forkFlight = useRef<{ generation: number } | null>(null);
  const [forkingGeneration, setForkingGeneration] = useState<number | null>(null);
  const compactionFlight = useRef<{ generation: number } | null>(null);
  const [compactingGeneration, setCompactingGeneration] = useState<number | null>(null);
  const pendingCompactionOp = useRef<{ scope: string; instruction: string | null; operationId: string } | null>(null);

  useLayoutEffect(
    () => () => {
      forkFlight.current = null;
      compactionFlight.current = null;
    },
    [],
  );

  const renameConversation = useCallback(
    async (id: string, title: string) => {
      const saved = await api.renameConversation(id, title);
      await cache.cancelQueries({ queryKey: conversationsQueryKey });
      cache.setQueryData?.<AgentConversation[]>(conversationsQueryKey, previous => {
        const normalized = { ...saved, attention: saved.attention ?? [] };
        const current = previous?.find(item => item.id === id);
        if (current && Date.parse(current.updatedAt) > Date.parse(normalized.updatedAt)) return previous;
        return current
          ? previous?.map(item => (item.id === id ? normalized : item))
          : [normalized, ...(previous ?? [])];
      });
      void cache.invalidateQueries({ queryKey: conversationsQueryKey });
    },
    [api, cache, conversationsQueryKey],
  );

  const fork = useCallback(
    async (anchor: BackendComponents['schemas']['AgentConversationForkAnchor']) => {
      if (!owner || !conversationId || forkFlight.current?.generation === scopeGeneration) return;
      const flight = { generation: scopeGeneration };
      const key = forkStorageKey(origin, owner, conversationId, anchor);
      const isCurrent = () =>
        forkFlight.current === flight &&
        currentScope.current.generation === scopeGeneration &&
        selection.current === conversationId;
      forkFlight.current = flight;
      setForkingGeneration(scopeGeneration);
      let operationId: string | null = null;
      let navigating = false;
      try {
        operationId = localStorage.getItem(key) ?? crypto.randomUUID();
        localStorage.setItem(key, operationId);
        const result = await api.fork(conversationId, { operationId, anchor });
        void cache.invalidateQueries({ queryKey: conversationsQueryKey });
        if (!isCurrent()) return;
        selectConversation(result.id);
        navigating = true;
        if (localStorage.getItem(key) === operationId) localStorage.removeItem(key);
      } catch (failure) {
        if (!isCurrent()) return;
        if (definitelyRejected(failure)) {
          if (localStorage.getItem(key) === operationId) localStorage.removeItem(key);
          throw new Error('未能另开对话，请刷新后重新选择消息。');
        }
        throw new Error('未能另开对话，请重试。');
      } finally {
        // A controlled route can still show the source until navigation commits.
        if (!navigating && forkFlight.current === flight) {
          forkFlight.current = null;
          setForkingGeneration(null);
        }
      }
    },
    [
      owner,
      conversationId,
      scopeGeneration,
      origin,
      currentScope,
      selection,
      api,
      cache,
      conversationsQueryKey,
      selectConversation,
    ],
  );

  const compactConversation = useCallback(
    async (instruction?: string | null) => {
      if (!owner || !conversationId || compactionFlight.current?.generation === scopeGeneration) {
        throw new Error('当前无法压缩上下文。');
      }
      const targetId = conversationId;
      const targetGeneration = scopeGeneration;
      const overlayScope = JSON.stringify([selectionKey, targetId]);
      const trimmed = instruction?.trim() || null;
      const flight = { generation: targetGeneration };
      const isCurrent = () =>
        compactionFlight.current === flight &&
        currentScope.current.generation === targetGeneration &&
        selection.current === targetId;
      compactionFlight.current = flight;
      setCompactingGeneration(targetGeneration);
      const savedOp = pendingCompactionOp.current;
      const operationId =
        savedOp && savedOp.scope === overlayScope && savedOp.instruction === trimmed
          ? savedOp.operationId
          : crypto.randomUUID();
      pendingCompactionOp.current = { scope: overlayScope, instruction: trimmed, operationId };
      try {
        const result = await api.compactConversation(targetId, {
          operationId,
          instruction: trimmed,
        });
        if (pendingCompactionOp.current?.operationId === operationId) {
          pendingCompactionOp.current = null;
        }
        if (isCurrent()) {
          recordCompactionOverlay(overlayScope, result);
          void api
            .snapshot(targetId)
            .then(fresh => {
              if (currentScope.current.generation !== targetGeneration || selection.current !== targetId) return;
              setSnapshot(previous => {
                if (!previous || previous.conversation.id !== targetId) return previous;
                if (previous.sequence > fresh.sequence) {
                  return fresh.contextUsage !== undefined
                    ? { ...previous, contextUsage: fresh.contextUsage }
                    : previous;
                }
                return retainActivity(applyReceiptOverlays(overlayScope, fresh), previous);
              });
            })
            .catch(() => {
              /* Best-effort contextUsage refresh after manual compaction. */
            });
        }
        void cache.invalidateQueries({ queryKey: conversationsQueryKey });
        return result;
      } catch (failure) {
        if (definitelyRejected(failure) && pendingCompactionOp.current?.operationId === operationId) {
          pendingCompactionOp.current = null;
        }
        if (failure instanceof BackendApiError) {
          if (failure.status === 409) {
            throw new Error('当前有任务正在执行，请等待任务结束后再压缩。');
          }
          if (failure.status === 400) {
            throw new Error(failure.message || '当前暂无新的可压缩历史。');
          }
          if (failure.message) {
            throw new Error(failure.message);
          }
        }
        throw new Error('压缩上下文失败，请稍后重试。');
      } finally {
        if (compactionFlight.current === flight) {
          compactionFlight.current = null;
          setCompactingGeneration(null);
        }
      }
    },
    [
      owner,
      conversationId,
      scopeGeneration,
      selectionKey,
      currentScope,
      selection,
      api,
      recordCompactionOverlay,
      setSnapshot,
      applyReceiptOverlays,
      cache,
      conversationsQueryKey,
    ],
  );

  const create = useCallback(
    async (
      initialModelSelection: BackendComponents['schemas']['AgentModelSelection'] | undefined,
      handoff: (id: string) => boolean,
      initialApprovalMode?: ApprovalMode,
      initialReasoningEffort?: ReasoningEffort | null,
      onFailure?: (failure: MessageSendFailure) => void,
    ) => {
      const isCurrentAction = beginAction();
      const sourceConversationId = selection.current;
      setBusy(true);
      const key = pendingCreateStorageKey(selectionKey);
      let encodedIntent: string | null = null;
      try {
        const previous = localStorage.getItem(key);
        const effectiveMode = initialApprovalMode ?? draftApprovalOverride ?? undefined;
        const effectiveEffort =
          initialReasoningEffort !== undefined ? initialReasoningEffort : (draftReasoningEffort ?? undefined);
        let intent: PendingCreateIntent;
        if (previous) {
          try {
            intent = JSON.parse(previous);
          } catch {
            intent = { operationId: previous };
          }
          if (
            initialModelSelection &&
            JSON.stringify(intent.initialModelSelection ?? null) !== JSON.stringify(initialModelSelection)
          )
            throw Error('Pending create must be retried with its original selection');
        } else {
          intent = {
            operationId: crypto.randomUUID(),
            ...(initialModelSelection ? { initialModelSelection } : {}),
            ...(effectiveMode ? { initialApprovalMode: effectiveMode } : {}),
            ...(effectiveEffort ? { initialReasoningEffort: effectiveEffort } : {}),
          };
        }
        const encoded = JSON.stringify(intent);
        encodedIntent = encoded;
        localStorage.setItem(key, encoded);
        setPendingCreateEntry({ key: selectionKey, value: intent });
        const createdConversation =
          intent.initialReasoningEffort !== undefined
            ? await api.create(
                intent.operationId,
                intent.initialModelSelection,
                intent.initialApprovalMode,
                intent.initialReasoningEffort,
              )
            : await api.create(intent.operationId, intent.initialModelSelection, intent.initialApprovalMode);
        const normalizedConversation = { ...createdConversation, attention: createdConversation.attention ?? [] };
        cache.setQueryData?.<AgentConversation[]>(conversationsQueryKey, previousList =>
          previousList
            ? [normalizedConversation, ...previousList.filter(item => item.id !== normalizedConversation.id)]
            : [normalizedConversation],
        );
        void cache.invalidateQueries({ queryKey: conversationsQueryKey });
        if (!isCurrentAction() || selection.current !== sourceConversationId) return;
        if (localStorage.getItem(key) !== encoded || !handoff(createdConversation.id)) {
          onFailure?.({ status: 'unconfirmed', reason: '未能保存新会话的消息，请重试核实' });
          return;
        }
        clearDraftOverrides();
        try {
          if (localStorage.getItem(key) === encoded) {
            localStorage.removeItem(key);
            setPendingCreateEntry({ key: selectionKey, value: null });
          }
        } catch {
          /* The handoff is already saved and can now be sent. */
        }
        selectConversation(createdConversation.id);
        return createdConversation.id;
      } catch (failure) {
        const classified = classifyMessageSendFailure(failure);
        if (
          classified.status === 'rejected' &&
          !(failure instanceof BackendApiError && failure.code === 'operation_conflict') &&
          encodedIntent &&
          localStorage.getItem(key) === encodedIntent
        ) {
          localStorage.removeItem(key);
          setPendingCreateEntry({ key: selectionKey, value: null });
        }
        if (isCurrentAction() && classified.reloadModels) {
          void catalog.refetch();
        }
        onFailure?.(classified);
      } finally {
        if (isCurrentAction()) setBusy(false);
      }
    },
    [
      beginAction,
      selection,
      setBusy,
      selectionKey,
      draftApprovalOverride,
      draftReasoningEffort,
      setPendingCreateEntry,
      api,
      cache,
      conversationsQueryKey,
      clearDraftOverrides,
      selectConversation,
      catalog,
    ],
  );

  return {
    renameConversation,
    fork,
    forkingGeneration,
    compactConversation,
    compactingGeneration,
    create,
  };
}
