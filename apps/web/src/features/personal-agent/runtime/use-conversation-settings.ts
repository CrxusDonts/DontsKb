import { BackendApiError, type BackendComponents } from '@dontskb/api-client';
import { type QueryClient, type UseQueryResult, useQuery } from '@tanstack/react-query';
import {
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { queryKeys } from '../../../app/query-keys';
import type { readAllModelCatalog } from '../../settings/model-catalog-snapshot';

type ModelCatalogSnapshot = Awaited<ReturnType<typeof readAllModelCatalog>>;

import type { ApprovalMode } from '../composer/agent-approval-control';
import type { ReasoningEffort } from '../composer/effort-options';
import type { PersonalAgentApi } from '../personal-agent-api';
import type { PendingCreateIntent } from './agent-storage';
import type { TaskSnapshot } from './task-stream';

type AgentConversation = BackendComponents['schemas']['AgentConversation'];

export interface ConversationSettingsOptions {
  api: PersonalAgentApi;
  cache: QueryClient;
  origin: string;
  owner: string | undefined;
  selectionKey: string;
  conversationId: string | null;
  conversation: AgentConversation | undefined;
  conversationsQueryKey: readonly unknown[];
  pendingCreate: PendingCreateIntent | null;
  selection: MutableRefObject<string | null>;
  currentScope: MutableRefObject<{ key: string; generation: number; action: number }>;
  inOrder: <T>(key: string, action: () => Promise<T>) => Promise<T>;
  setSnapshot: Dispatch<SetStateAction<TaskSnapshot | null>>;
  catalog: UseQueryResult<ModelCatalogSnapshot, Error>;
  baseChooseModel: (id: string) => Promise<boolean>;
}

export function useConversationSettings({
  api,
  cache,
  origin,
  owner,
  selectionKey,
  conversationId,
  conversation,
  conversationsQueryKey,
  pendingCreate,
  selection,
  currentScope,
  inOrder,
  setSnapshot,
  catalog,
  baseChooseModel,
}: ConversationSettingsOptions) {
  const [draftEffortOverride, setDraftEffortOverride] = useState<{
    scope: string;
    value: ReasoningEffort | null;
  }>({ scope: selectionKey, value: null });
  const draftReasoningEffort = draftEffortOverride.scope === selectionKey ? draftEffortOverride.value : null;
  const [reasoningEffortBusy, setReasoningEffortBusy] = useState(false);
  const [reasoningEffortError, setReasoningEffortError] = useState<string | null>(null);

  const approvalSettingsQueryKey = queryKeys.personalAgent.approvalSettings(origin, owner);
  const approvalSettings = useQuery({
    queryKey: approvalSettingsQueryKey,
    queryFn: ({ signal }) => api.approvalSettings(signal),
    staleTime: 30_000,
    enabled: !!owner,
  });
  const [draftApprovalOverride, setDraftApprovalOverride] = useState<ApprovalMode | null>(null);
  const [approvalModeBusy, setApprovalModeBusy] = useState(false);
  const [approvalModeError, setApprovalModeError] = useState<string | null>(null);

  const resetDraftEffort = useCallback(() => {
    setDraftEffortOverride({ scope: selectionKey, value: null });
    setReasoningEffortError(null);
  }, [selectionKey]);

  const resetEffortBusyState = useCallback(() => {
    setReasoningEffortBusy(false);
    setReasoningEffortError(null);
  }, []);

  const clearDraftOverrides = useCallback(() => {
    setDraftApprovalOverride(null);
    setDraftEffortOverride({ scope: selectionKey, value: null });
  }, [selectionKey]);

  const prevConversationIdRef = useRef<string | null>(conversationId);
  useEffect(() => {
    if (prevConversationIdRef.current !== null && conversationId === null) {
      setDraftEffortOverride({ scope: selectionKey, value: null });
      setReasoningEffortError(null);
    }
    prevConversationIdRef.current = conversationId;
  }, [conversationId, selectionKey]);

  const accountDefaultMode: ApprovalMode = approvalSettings.data?.defaultMode === 'bypass' ? 'bypass' : 'default';
  const approvalMode: ApprovalMode = conversationId
    ? conversation?.approvalMode === 'bypass'
      ? 'bypass'
      : 'default'
    : (draftApprovalOverride ?? pendingCreate?.initialApprovalMode ?? accountDefaultMode);

  const reasoningEffort: ReasoningEffort | null = conversationId
    ? (conversation?.reasoningEffort ?? null)
    : (pendingCreate?.initialReasoningEffort ?? draftReasoningEffort ?? null);

  const setReasoningEffort = useCallback(
    async (next: ReasoningEffort | null) => {
      if (!owner) return false;
      setReasoningEffortError(null);
      if (!conversationId) {
        setDraftEffortOverride({ scope: selectionKey, value: next });
        return true;
      }
      const targetId = conversationId;
      const targetScope = currentScope.current.generation;
      const writeScope = JSON.stringify([selectionKey, targetId]);
      setReasoningEffortBusy(true);
      try {
        const saved = await inOrder(writeScope, async () => {
          if (currentScope.current.generation !== targetScope || selection.current !== targetId) {
            return null;
          }
          return api.updateReasoningEffort(targetId, next);
        });
        if (!saved) return false;
        const resolvedEffort: ReasoningEffort | null = saved.reasoningEffort ?? null;
        if (currentScope.current.generation === targetScope) {
          setSnapshot(previous =>
            previous && previous.conversation.id === targetId
              ? {
                  ...previous,
                  conversation: {
                    ...previous.conversation,
                    reasoningEffort: resolvedEffort,
                    ...(saved.updatedAt ? { updatedAt: saved.updatedAt } : {}),
                  },
                }
              : previous,
          );
        }
        cache.setQueryData?.<AgentConversation[]>(conversationsQueryKey, previous =>
          previous?.map(item =>
            item.id === targetId
              ? {
                  ...item,
                  reasoningEffort: resolvedEffort,
                  ...(saved.updatedAt ? { updatedAt: saved.updatedAt } : {}),
                }
              : item,
          ),
        );
        void cache.invalidateQueries({ queryKey: conversationsQueryKey });
        return true;
      } catch (failure) {
        if (currentScope.current.generation === targetScope) {
          setReasoningEffortError(
            failure instanceof BackendApiError && failure.message ? failure.message : '切换思考强度失败，请稍后重试。',
          );
        }
        return false;
      } finally {
        if (currentScope.current.generation === targetScope) {
          setReasoningEffortBusy(false);
        }
      }
    },
    [
      owner,
      conversationId,
      selectionKey,
      currentScope,
      selection,
      inOrder,
      api,
      setSnapshot,
      cache,
      conversationsQueryKey,
    ],
  );

  const chooseModel = useCallback(
    async (id: string) => {
      setReasoningEffortError(null);
      const targetId = conversationId;
      const targetScope = currentScope.current.generation;
      const switched = await baseChooseModel(id);
      if (switched && targetId && currentScope.current.generation === targetScope && id !== '__retry') {
        const nextProfile = catalog.data?.items.find(item => item.id === id);
        if (nextProfile && Array.isArray(nextProfile.effectiveSupportedEfforts)) {
          const supported = nextProfile.effectiveSupportedEfforts;
          setSnapshot(previous => {
            if (!previous || previous.conversation.id !== targetId) return previous;
            const currentEffort = previous.conversation.reasoningEffort;
            if (!currentEffort || supported.includes(currentEffort)) return previous;
            return {
              ...previous,
              conversation: {
                ...previous.conversation,
                reasoningEffort: null,
              },
            };
          });
          cache.setQueryData?.<AgentConversation[]>(conversationsQueryKey, previous =>
            previous?.map(item => {
              if (item.id !== targetId || !item.reasoningEffort || supported.includes(item.reasoningEffort)) {
                return item;
              }
              return { ...item, reasoningEffort: null };
            }),
          );
        }
      }
      return switched;
    },
    [baseChooseModel, conversationId, currentScope, catalog.data, setSnapshot, cache, conversationsQueryKey],
  );

  const setApprovalMode = useCallback(
    async (next: ApprovalMode) => {
      if (!owner) return false;
      setApprovalModeError(null);
      if (!conversationId) {
        setDraftApprovalOverride(next);
        return true;
      }
      const targetId = conversationId;
      const targetScope = currentScope.current.generation;
      setApprovalModeBusy(true);
      try {
        const saved = await api.updateApprovalMode(targetId, next);
        const resolvedMode: ApprovalMode = saved.approvalMode === 'bypass' ? 'bypass' : next;
        if (currentScope.current.generation === targetScope) {
          setSnapshot(previous =>
            previous && previous.conversation.id === targetId
              ? {
                  ...previous,
                  conversation: {
                    ...previous.conversation,
                    approvalMode: resolvedMode,
                    ...(saved.updatedAt ? { updatedAt: saved.updatedAt } : {}),
                  },
                }
              : previous,
          );
        }
        cache.setQueryData?.<AgentConversation[]>(conversationsQueryKey, previous =>
          previous?.map(item => (item.id === targetId ? { ...item, approvalMode: resolvedMode } : item)),
        );
        void cache.invalidateQueries({ queryKey: conversationsQueryKey });
        return true;
      } catch {
        if (currentScope.current.generation === targetScope) {
          setApprovalModeError('切换审批模式失败，请稍后重试。');
        }
        return false;
      } finally {
        if (currentScope.current.generation === targetScope) {
          setApprovalModeBusy(false);
        }
      }
    },
    [owner, conversationId, currentScope, api, setSnapshot, cache, conversationsQueryKey],
  );

  return {
    approvalSettings,
    approvalMode,
    setApprovalMode,
    approvalModeBusy,
    approvalModeError,
    draftApprovalOverride,
    reasoningEffort,
    setReasoningEffort,
    reasoningEffortBusy,
    reasoningEffortError,
    draftReasoningEffort,
    chooseModel,
    resetDraftEffort,
    resetEffortBusyState,
    clearDraftOverrides,
  };
}
