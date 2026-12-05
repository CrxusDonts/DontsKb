import { BackendApiError, type BackendComponents } from '@dontskb/api-client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../../app/providers';
import { queryKeys, workspaceContentQueryRoots } from '../../../app/query-keys';
import { getPlatform } from '../../../platform/runtime';
import { useAccountId } from '../../auth/account-scope';
import { authenticatedFetch } from '../../auth/auth-client';
import { createModelProfilesApi } from '../../settings/model-profiles-api';
import type { ApprovalMode } from '../composer/agent-approval-control';
import type { SendOptions } from '../composer/agent-composer';
import type { ReasoningEffort } from '../composer/effort-options';
import { submissionReferences } from '../composer/submission-references';
import { useConversationList } from '../conversation/use-conversation-list';
import { createPersonalAgentApi } from '../personal-agent-api';
import { useConversationSchedules } from '../schedules/use-conversation-schedules';
import { createAgentSkillsApi } from '../skills/agent-skills-api';
import {
  type AgentQueueAction,
  forkStorageKey,
  type PendingCreateIntent,
  type PendingTaskActionRecord,
  pendingCreateStorageKey,
  queueActionStorageKey,
  readPendingCreate,
  readPendingEdit,
  readQueueAction,
  readStoredSelection,
  selectionStorageKey,
  taskActionStorageKey,
  writeStoredSelection,
} from './agent-storage';
import { type ActionOutcome, definitelyRejected } from './operation-outcome';
import { clearFrozenRequest, readFrozenRequest, writeFrozenRequest } from './pending-messages';
import { applyWorkspaceDetailOutputs, retainActivity } from './task-stream';
import { useConversationModel } from './use-conversation-model';
import { useConversationStream } from './use-conversation-stream';

type QueueTarget = { id: string; goalRevision: number };
type AgentConversation = BackendComponents['schemas']['AgentConversation'];

const activeTaskStatuses = new Set(['queued', 'running', 'stopping', 'waiting_confirmation']);

export function usePersonalAgent(
  routeConversationId?: string | null,
  onSelect?: (id: string) => void,
  selectionContext?: string,
) {
  const backend = useBackendClient();
  const owner = useAccountId();
  const origin = getPlatform().apiOrigin;
  const api = useMemo(() => createPersonalAgentApi(backend, authenticatedFetch, origin), [backend, origin]);
  const profileApi = useMemo(() => createModelProfilesApi(backend), [backend]);
  const skillsApi = useMemo(() => createAgentSkillsApi(backend, authenticatedFetch, origin), [backend, origin]);
  const cache = useQueryClient();
  const conversationsQueryKey = useMemo(() => queryKeys.personalAgent.conversations(origin, owner), [origin, owner]);

  const selectionKey = selectionStorageKey(origin, owner, selectionContext);
  const [restoredSelectionKey, setRestoredSelectionKey] = useState<string | null>(null);
  const [savedConversationId, select] = useState<string | null>(null);
  const conversationId =
    routeConversationId === undefined
      ? restoredSelectionKey === selectionKey
        ? savedConversationId
        : null
      : routeConversationId;

  const [busy, setBusy] = useState(false);
  const [reconnect, setReconnect] = useState(0);
  const selection = useRef(conversationId);
  useLayoutEffect(() => {
    selection.current = conversationId;
    return () => {
      selection.current = null;
    };
  }, [conversationId]);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const inFlightTarget = useRef<string | null>(null);
  const scopedErrorOwner = useRef<string | null>(null);
  const currentScope = useRef({ key: '', generation: 0, action: 0 });
  const scopeKey = JSON.stringify([selectionKey, conversationId]);
  if (currentScope.current.key !== scopeKey) {
    currentScope.current = { key: scopeKey, generation: currentScope.current.generation + 1, action: 0 };
  }
  const scopeGeneration = currentScope.current.generation;

  const writes = useRef(new Map<string, Promise<unknown>>());
  const inOrder = useCallback(<T>(key: string, action: () => Promise<T>): Promise<T> => {
    const previous = writes.current.get(key);
    const next = previous ? previous.then(action, action) : action();
    writes.current.set(key, next);
    const finish = () => {
      if (writes.current.get(key) === next) writes.current.delete(key);
    };
    void next.then(finish, finish);
    return next;
  }, []);

  const beginAction = useCallback(() => {
    const generation = currentScope.current.generation;
    const action = ++currentScope.current.action;
    return () => currentScope.current.generation === generation && currentScope.current.action === action;
  }, []);

  const {
    catalog,
    conversationModel,
    chooseModel: baseChooseModel,
    retryModel,
    modelBusy,
    modelError,
    pendingModel,
    modelFlight,
    defaultBinding,
    resetModelState,
  } = useConversationModel({
    api,
    profileApi,
    cache,
    origin,
    owner,
    conversationId,
    scopeKey,
    scopeGeneration,
    currentScope,
    inOrder,
  });

  const [draftEffortOverride, setDraftEffortOverride] = useState<{
    scope: string;
    value: ReasoningEffort | null;
  }>({ scope: selectionKey, value: null });
  const draftReasoningEffort = draftEffortOverride.scope === selectionKey ? draftEffortOverride.value : null;
  const [reasoningEffortBusy, setReasoningEffortBusy] = useState(false);
  const [reasoningEffortError, setReasoningEffortError] = useState<string | null>(null);

  const handleResetModelState = useCallback(() => {
    resetModelState();
    setReasoningEffortBusy(false);
    setReasoningEffortError(null);
  }, [resetModelState]);

  const refreshSchedulesRef = useRef<() => Promise<unknown> | void>(() => {});
  const stableRefreshSchedules = useCallback(() => refreshSchedulesRef.current(), []);

  const {
    snapshot,
    setSnapshot,
    snapshotScope,
    connected,
    error,
    setError,
    stateGeneration,
    applyReceiptOverlays,
    recordMessageOverlay,
    recordCompactionOverlay,
  } = useConversationStream({
    api,
    cache,
    origin,
    owner,
    selectionKey,
    conversationId,
    conversationsQueryKey,
    scopeGeneration,
    reconnect,
    refreshSchedules: stableRefreshSchedules,
    inFlightTarget,
    scopedErrorOwner,
    onResetModelState: handleResetModelState,
    setBusy,
  });

  const selectedSnapshot =
    snapshotScope === selectionKey && snapshot?.conversation.id === conversationId ? snapshot : null;
  const hasActiveSnapshotTask = Boolean(
    selectedSnapshot && selectedSnapshot.tasks.some(task => activeTaskStatuses.has(task.status)),
  );
  const list = useConversationList(api, origin, owner, hasActiveSnapshotTask);
  const { scheduleQuery, schedulesByTask, changeSchedule, refreshSchedules } = useConversationSchedules(
    api,
    origin,
    owner,
    conversationId,
    !!selectedSnapshot,
  );
  refreshSchedulesRef.current = refreshSchedules;

  const listedConversation = list.data?.find(item => item.id === conversationId);
  const snapshotConversation = selectedSnapshot?.conversation;
  // Live task events advance stream sequence, approvalMode, and reasoningEffort without refreshing conversation title.
  const conversation = useMemo(() => {
    if (!snapshotConversation) return listedConversation;
    if (!listedConversation) return snapshotConversation;
    const snapshotNewerByTime = Date.parse(snapshotConversation.updatedAt) > Date.parse(listedConversation.updatedAt);
    if (snapshotNewerByTime) return snapshotConversation;
    const snapshotNewerBySequence = snapshotConversation.sequence >= (listedConversation.sequence ?? -1);
    if (snapshotNewerBySequence) {
      return {
        ...listedConversation,
        ...(snapshotConversation.approvalMode ? { approvalMode: snapshotConversation.approvalMode } : {}),
        ...('reasoningEffort' in snapshotConversation
          ? { reasoningEffort: snapshotConversation.reasoningEffort ?? null }
          : {}),
        sequence: Math.max(listedConversation.sequence ?? 0, snapshotConversation.sequence),
      };
    }
    return listedConversation;
  }, [snapshotConversation, listedConversation]);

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

  const readWorkspace = useCallback(
    async (id: string, signal?: AbortSignal) => {
      const detail = await api.workspace(id, signal);
      if (detail.taskId === id && !signal?.aborted && currentScope.current.generation === scopeGeneration) {
        setSnapshot(previous =>
          previous && previous.conversation.id === conversationId
            ? applyWorkspaceDetailOutputs(previous, detail)
            : previous,
        );
      }
      return detail;
    },
    [api, conversationId, scopeGeneration, setSnapshot],
  );

  const forkFlight = useRef<{ generation: number } | null>(null);
  const [forkingGeneration, setForkingGeneration] = useState<number | null>(null);
  const compactionFlight = useRef<{ generation: number } | null>(null);
  const [compactingGeneration, setCompactingGeneration] = useState<number | null>(null);
  const pendingCompactionOp = useRef<{ scope: string; instruction: string | null; operationId: string } | null>(null);
  useLayoutEffect(
    () => () => {
      forkFlight.current = null;
      compactionFlight.current = null;
      currentScope.current.action++;
    },
    [],
  );

  const selectConversation = useCallback(
    (id: string | null) => {
      selection.current = id;
      if (owner) writeStoredSelection(selectionKey, id);
      if (id === null) {
        setDraftEffortOverride({ scope: selectionKey, value: null });
        setReasoningEffortError(null);
      }
      select(id);
      if (id) onSelectRef.current?.(id);
    },
    [owner, selectionKey],
  );

  const prevConversationIdRef = useRef<string | null>(conversationId);
  useEffect(() => {
    if (prevConversationIdRef.current !== null && conversationId === null) {
      setDraftEffortOverride({ scope: selectionKey, value: null });
      setReasoningEffortError(null);
    }
    prevConversationIdRef.current = conversationId;
  }, [conversationId, selectionKey]);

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
    [owner, conversationId, scopeGeneration, origin, api, cache, conversationsQueryKey, selectConversation],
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
      api,
      recordCompactionOverlay,
      setSnapshot,
      applyReceiptOverlays,
      cache,
      conversationsQueryKey,
    ],
  );

  useEffect(() => {
    if (routeConversationId && owner) {
      writeStoredSelection(selectionKey, routeConversationId);
    }
  }, [routeConversationId, owner, selectionKey]);

  useEffect(() => {
    const saved = owner ? readStoredSelection(selectionKey) : null;
    select(saved);
    setRestoredSelectionKey(selectionKey);
    setSnapshot(null);
  }, [owner, origin, selectionKey, setSnapshot]);

  // Cache pendingCreate in state and sync with storage events so render never reads localStorage directly.
  const [pendingCreateEntry, setPendingCreateEntry] = useState<{
    key: string;
    value: PendingCreateIntent | null;
  }>(() => ({ key: selectionKey, value: readPendingCreate(selectionKey) }));

  useEffect(() => {
    setPendingCreateEntry({ key: selectionKey, value: readPendingCreate(selectionKey) });
    const createKey = pendingCreateStorageKey(selectionKey);
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === createKey) {
        setPendingCreateEntry({ key: selectionKey, value: readPendingCreate(selectionKey) });
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [selectionKey]);

  const pendingCreate = pendingCreateEntry.key === selectionKey ? pendingCreateEntry.value : null;
  const hasPendingCreate = useCallback(() => readPendingCreate(selectionKey) !== null, [selectionKey]);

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
    [owner, conversationId, selectionKey, inOrder, api, setSnapshot, cache, conversationsQueryKey],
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
    [baseChooseModel, conversationId, catalog.data, setSnapshot, cache, conversationsQueryKey],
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
    [owner, conversationId, api, setSnapshot, cache, conversationsQueryKey],
  );

  const create = useCallback(
    async (
      initialModelSelection: BackendComponents['schemas']['AgentModelSelection'] | undefined,
      handoff: (id: string) => boolean,
      initialApprovalMode?: ApprovalMode,
      initialReasoningEffort?: ReasoningEffort | null,
    ) => {
      const isCurrentAction = beginAction();
      const sourceConversationId = selection.current;
      setBusy(true);
      setError(null);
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
          setError('未能保存新会话的消息，请重试。');
          return;
        }
        setDraftApprovalOverride(null);
        setDraftEffortOverride({ scope: selectionKey, value: null });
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
        if (
          definitelyRejected(failure) &&
          !(failure instanceof BackendApiError && failure.code === 'operation_conflict') &&
          encodedIntent &&
          localStorage.getItem(key) === encodedIntent
        ) {
          localStorage.removeItem(key);
          setPendingCreateEntry({ key: selectionKey, value: null });
          if (isCurrentAction()) {
            setError('模型配置已变化，请重新选择模型。');
            void catalog.refetch();
          }
        } else if (isCurrentAction()) setError('未能新建会话，请重试。');
      } finally {
        if (isCurrentAction()) setBusy(false);
      }
    },
    [
      beginAction,
      setError,
      selectionKey,
      draftApprovalOverride,
      draftReasoningEffort,
      api,
      cache,
      conversationsQueryKey,
      selectConversation,
      catalog,
    ],
  );

  const send = useCallback(
    async (
      operationId: string,
      goal: string,
      options?: SendOptions,
      targetConversationId?: string,
    ): Promise<boolean | 'rejected'> => {
      const id = targetConversationId ?? conversationId;
      if (!id) return false;
      const isCurrentAction = beginAction();
      const isOwned = () => (targetConversationId ? selection.current === id : isCurrentAction());
      if (targetConversationId) inFlightTarget.current = id;
      scopedErrorOwner.current = null;
      setBusy(true);
      setError(null);
      const requestScope = JSON.stringify([origin, owner, id]);
      try {
        const targetRef = options?.targetRef;
        const documentDraft = options?.documentDraft?.request;
        const contextRefs = options?.workflow
          ? []
          : submissionReferences(options)
              .filter(item => item.purpose === 'context')
              .map(item => item.ref);
        const expectedApprovalMode: ApprovalMode =
          (id === conversationId ? conversation?.approvalMode : list.data?.find(c => c.id === id)?.approvalMode) ===
          'bypass'
            ? 'bypass'
            : id === conversationId
              ? approvalMode
              : 'default';
        const body: BackendComponents['schemas']['AgentPostMessageRequest'] = options?.steer
          ? {
              operationId,
              content: goal,
              action: 'steer',
              targetTaskId: options.steer.id,
              expectedGoalRevision: options.steer.goalRevision,
              expectedApprovalMode,
              rework: false,
            }
          : {
              operationId,
              content: goal,
              action: documentDraft ? 'new_task' : (options?.action ?? 'auto'),
              expectedApprovalMode,
              rework: Boolean(options?.rework),
              ...(targetRef ? { targetRef } : {}),
              ...(contextRefs.length ? { contextRefs } : {}),
              ...(documentDraft ? { documentDraft } : {}),
              ...(options?.executionInputs ? { executionInputs: options.executionInputs } : {}),
              ...(options?.skillIds?.length ? { skillIds: options.skillIds } : {}),
              ...(options?.expectedSelectionRevision !== undefined
                ? { expectedSelectionRevision: options.expectedSelectionRevision }
                : {}),
              ...(options?.workflow ? { workflow: options.workflow } : {}),
            };
        const switching = modelFlight.current;
        const dependency = id === conversationId && switching?.generation === scopeGeneration ? switching : null;
        if (dependency && !options?.steer && body.expectedSelectionRevision === undefined) {
          body.expectedSelectionRevision = dependency.input.baseSelectionRevision + 1;
        }
        const writeScope = JSON.stringify([selectionKey, id]);
        const targetModelKey = queryKeys.personalAgent.conversationModel(origin, owner, id);
        const ownsModelScope = () =>
          selection.current === id &&
          (currentScope.current.generation === scopeGeneration ||
            (!!targetConversationId && currentScope.current.key === writeScope));
        const readAdmittedModel = async () => {
          const fresh = await api.conversationModel(id);
          if (!fresh || !ownsModelScope()) return null;
          return cache.setQueryData?.<typeof fresh | null>(targetModelKey, known =>
            !known || known.revision < fresh.revision ? fresh : known,
          );
        };
        const accepted = await inOrder(writeScope, async () => {
          if (dependency && !(await dependency.done)) {
            throw new BackendApiError(409, 'revision_conflict', '所选模型尚未确认。');
          }
          if (
            selection.current !== id ||
            (!targetConversationId && currentScope.current.generation !== scopeGeneration)
          ) {
            throw new BackendApiError(409, 'revision_conflict', '会话已切换。');
          }
          const saved = readFrozenRequest(requestScope, operationId) as typeof body | null;
          if (saved) {
            const { expectedSelectionRevision: _savedRevision, ...savedInput } = saved;
            const { expectedSelectionRevision: _currentRevision, ...currentInput } = body;
            if (JSON.stringify(savedInput) !== JSON.stringify(currentInput)) {
              throw new BackendApiError(409, 'operation_conflict', '该操作的输入已变化。');
            }
          }
          if (
            !saved &&
            !dependency &&
            !pendingModel &&
            body.expectedSelectionRevision === 0 &&
            defaultBinding.current?.scope === writeScope &&
            defaultBinding.current.generation === scopeGeneration
          ) {
            const known = cache.getQueryData?.<BackendComponents['schemas']['AgentConversationModel'] | null>(
              targetModelKey,
            );
            // Successful admission at revision 0 atomically binds revision 1.
            // If an explicit switch has since advanced it, the server CAS still rejects revision 1.
            if (!known || known.revision === 1) body.expectedSelectionRevision = 1;
          }
          const frozen = saved ?? body;
          if (!saved) writeFrozenRequest(requestScope, operationId, frozen);
          const receipt = await api.postMessage(id, frozen);
          if (
            receipt?.resolution === 'task_created' &&
            (frozen.expectedSelectionRevision === 0 ||
              (targetConversationId && frozen.expectedSelectionRevision === undefined)) &&
            ownsModelScope()
          ) {
            if (frozen.expectedSelectionRevision === 0) {
              defaultBinding.current = { scope: writeScope, generation: scopeGeneration };
            }
            try {
              await readAdmittedModel();
            } catch {
              // Admission already succeeded. A model read failure must not turn it into an uncertain write.
              if (ownsModelScope()) void cache.invalidateQueries({ queryKey: targetModelKey });
            }
          }
          return receipt;
        });
        try {
          clearFrozenRequest(requestScope, operationId);
        } catch {
          /* A later retry is still safe. */
        }
        if (
          accepted?.userMessage &&
          selection.current === id &&
          currentScope.current.key === JSON.stringify([selectionKey, id])
        ) {
          recordMessageOverlay(JSON.stringify([selectionKey, id]), operationId, accepted);
        }
        void cache.invalidateQueries({ queryKey: conversationsQueryKey });
        return true;
      } catch (failure) {
        if (!isOwned()) return definitelyRejected(failure) ? 'rejected' : false;
        if (targetConversationId) scopedErrorOwner.current = id;
        if (definitelyRejected(failure)) {
          if (options?.steer && failure instanceof BackendApiError && failure.code === 'operation_conflict') {
            setError('当前任务已变化。补充内容已保留，可核对后重新发送。');
          } else if (!options?.steer && failure instanceof BackendApiError && failure.code === 'operation_conflict') {
            setError('会话审批模式或状态已变化，请确认后重新发送。');
            void cache.invalidateQueries({ queryKey: conversationsQueryKey });
          } else if (
            options?.documentDraft?.request.kind === 'insert' &&
            failure instanceof BackendApiError &&
            failure.code === 'document_revision_conflict'
          ) {
            setError('目标文章已更新。请编辑消息并重新选择目标文章，输入已保留。');
          } else if (options?.workflow && failure instanceof BackendApiError && failure.code === 'revision_conflict') {
            setError('来源已更新，请重新选择材料。输入已保留。');
          } else if (
            failure instanceof BackendApiError &&
            ['agent_model_unavailable', 'revision_conflict'].includes(failure.code)
          ) {
            setError('模型或会话选择已变化，请重新确认模型；输入已保留。');
            void catalog.refetch();
            void conversationModel.refetch();
          } else setError('服务器明确拒绝了本次输入，内容已保留，可修改后重新发送。');
          return 'rejected';
        }
        setError('任务尚未确认受理。输入已保留，重试沿用同一操作标识。');
        return false;
      } finally {
        if (targetConversationId && inFlightTarget.current === id) inFlightTarget.current = null;
        if (isOwned()) setBusy(false);
      }
    },
    [
      conversationId,
      beginAction,
      setError,
      origin,
      owner,
      conversation?.approvalMode,
      list.data,
      approvalMode,
      modelFlight,
      scopeGeneration,
      selectionKey,
      api,
      cache,
      inOrder,
      pendingModel,
      defaultBinding,
      recordMessageOverlay,
      conversationsQueryKey,
      catalog,
      conversationModel,
    ],
  );

  const cancel = useCallback(
    async (id: string) => {
      const isCurrentAction = beginAction();
      setBusy(true);
      try {
        await api.cancel(id);
        if (isCurrentAction()) setReconnect(value => value + 1);
      } catch {
        if (isCurrentAction()) setError('停止请求尚未确认，请重试。');
      } finally {
        if (isCurrentAction()) setBusy(false);
      }
    },
    [api, beginAction, setError],
  );

  const cancelDelegatedTask = useCallback(
    async (taskId: string, childId: string) => {
      const updated = await api.cancelDelegatedTask(taskId, childId);
      if (currentScope.current.generation === scopeGeneration) {
        setSnapshot(previous => {
          if (!previous || previous.conversation.id !== conversationId) return previous;
          let changed = false;
          const tasks = previous.tasks.map(task => {
            if (task.id !== taskId || !task.delegatedTasks?.length) return task;
            const hasChild = task.delegatedTasks.some(item => item.id === childId);
            if (!hasChild) return task;
            changed = true;
            return {
              ...task,
              delegatedTasks: task.delegatedTasks.map(item => (item.id === childId ? updated : item)),
            };
          });
          return changed ? { ...previous, tasks } : previous;
        });
      }
      return updated;
    },
    [api, conversationId, scopeGeneration, setSnapshot],
  );

  const taskAction = useCallback(
    async (
      task: { id: string; goalRevision: number; conversationId?: string },
      kind: 'resume' | 'edit',
      instruction?: string,
    ): Promise<ActionOutcome> => {
      const isCurrentAction = beginAction();
      const key = taskActionStorageKey(origin, owner, task.id, kind, task.goalRevision);
      setBusy(true);
      setError(null);
      try {
        const previous = localStorage.getItem(key);
        const action: PendingTaskActionRecord = previous
          ? (JSON.parse(previous) as PendingTaskActionRecord)
          : { operationId: crypto.randomUUID(), ...(instruction !== undefined ? { instruction } : {}) };
        if (kind === 'edit' && previous && action.instruction !== instruction) {
          setError('上次编辑尚未确认，请先核实原输入。');
          return 'unknown';
        }
        localStorage.setItem(key, JSON.stringify(action));
        if (kind === 'resume') {
          const targetConversationId = task.conversationId ?? selection.current;
          if (!targetConversationId) throw new Error('Missing conversation for resume');
          await api.postMessage(targetConversationId, {
            operationId: action.operationId,
            action: 'resume',
            targetTaskId: task.id,
            expectedGoalRevision: task.goalRevision,
            rework: false,
          });
        } else {
          await api.edit(task.id, action.operationId, task.goalRevision, action.instruction ?? '');
        }
        localStorage.removeItem(key);
        if (isCurrentAction()) setReconnect(value => value + 1);
        return 'acknowledged';
      } catch (failure) {
        if (!isCurrentAction()) return definitelyRejected(failure) ? 'rejected' : 'unknown';
        if (definitelyRejected(failure)) {
          localStorage.removeItem(key);
          setError('服务器明确拒绝了操作，请重新同步后检查任务状态。');
          return 'rejected';
        }
        setError('操作尚未确认，请重试核实。');
        return 'unknown';
      } finally {
        if (isCurrentAction()) setBusy(false);
      }
    },
    [api, beginAction, origin, owner, setError],
  );

  const pendingQueueAction = useCallback(
    (taskId: string): AgentQueueAction | null => readQueueAction(queueActionStorageKey(origin, owner, taskId)),
    [origin, owner],
  );

  const taskQueueAction = useCallback(
    async (task: QueueTarget, kind: AgentQueueAction['action'], target?: QueueTarget): Promise<ActionOutcome> => {
      const key = queueActionStorageKey(origin, owner, task.id);
      const scope = currentScope.current.key;
      let body: AgentQueueAction;
      try {
        const pending = readQueueAction(key);
        if (pending && pending.action !== kind) return 'unknown';
        if (pending) {
          body = pending;
        } else {
          const operation = { operationId: crypto.randomUUID(), goalRevision: task.goalRevision };
          if (kind === 'apply') {
            if (!target) return 'rejected';
            body = {
              ...operation,
              action: 'apply',
              targetTaskId: target.id,
              targetGoalRevision: target.goalRevision,
            };
          } else body = { ...operation, action: 'withdraw' };
          localStorage.setItem(key, JSON.stringify(body));
        }
      } catch {
        return 'unknown';
      }

      let outcome: ActionOutcome;
      try {
        await api.queueAction(task.id, body);
        outcome = 'acknowledged';
      } catch (failure) {
        outcome = definitelyRejected(failure) ? 'rejected' : 'unknown';
      }
      if (outcome !== 'unknown') {
        try {
          if (readQueueAction(key)?.operationId === body.operationId) localStorage.removeItem(key);
        } catch {
          /* Replaying the original operation remains safe. */
        }
        if (currentScope.current.key === scope) setReconnect(value => value + 1);
        void cache.invalidateQueries({ queryKey: conversationsQueryKey });
      }
      return outcome;
    },
    [api, origin, owner, cache, conversationsQueryKey],
  );

  const pendingEdit = useCallback(
    (task: { id: string; goalRevision: number }): string | null => readPendingEdit(origin, owner, task),
    [origin, owner],
  );

  const refreshAfterWrite = useCallback(() => {
    setReconnect(value => value + 1);
    void cache.invalidateQueries({ predicate: query => workspaceContentQueryRoots.has(String(query.queryKey[0])) });
  }, [cache]);

  const retry = useCallback(() => setReconnect(value => value + 1), []);
  const approvalScope = useMemo(() => JSON.stringify([origin, owner]), [origin, owner]);

  const effectiveModelBusy = stateGeneration === scopeGeneration && modelBusy;
  const effectiveModelError = stateGeneration === scopeGeneration ? modelError : null;
  const effectiveReasoningEffortBusy = stateGeneration === scopeGeneration && reasoningEffortBusy;
  const effectiveReasoningEffortError = stateGeneration === scopeGeneration ? reasoningEffortError : null;
  const switchingModel = modelFlight.current?.generation === scopeGeneration ? modelFlight.current.input : undefined;
  const effectiveConnected = stateGeneration === scopeGeneration && connected;
  const effectiveError =
    stateGeneration === scopeGeneration || (!!conversationId && scopedErrorOwner.current === conversationId)
      ? error
      : null;
  const effectiveBusy =
    (stateGeneration === scopeGeneration || (!!conversationId && inFlightTarget.current === conversationId)) && busy;
  const forking = forkingGeneration === scopeGeneration;
  const compacting = compactingGeneration === scopeGeneration;
  const selectionReady = restoredSelectionKey === selectionKey;

  return useMemo(
    () => ({
      owner,
      origin,
      list,
      catalog,
      conversationModel,
      scheduleQuery,
      schedulesByTask,
      changeSchedule,
      chooseModel,
      modelBusy: effectiveModelBusy,
      modelError: effectiveModelError,
      pendingModel,
      switchingModel,
      retryModel,
      skillsApi,
      workspaceApi: readWorkspace,
      conversationId,
      conversation,
      renameConversation,
      fork,
      forking,
      compactConversation,
      compacting,
      selectionReady,
      select: selectConversation,
      snapshot: selectedSnapshot,
      connected: effectiveConnected,
      error: effectiveError,
      busy: effectiveBusy,
      create,
      pendingCreate,
      hasPendingCreate,
      send,
      cancel,
      delegatedTaskDetail: api.delegatedTaskDetail,
      cancelDelegatedTask,
      taskAction,
      pendingEdit,
      taskQueueAction,
      pendingQueueAction,
      material: api.material,
      listReferences: api.listReferences,
      proposalApi: api,
      approvalScope,
      refreshAfterWrite,
      approvalSettings,
      approvalMode,
      setApprovalMode,
      approvalModeBusy,
      approvalModeError,
      reasoningEffort,
      setReasoningEffort,
      reasoningEffortBusy: effectiveReasoningEffortBusy,
      reasoningEffortError: effectiveReasoningEffortError,
      searchContext: api.searchContext,
      retry,
    }),
    [
      owner,
      origin,
      list,
      catalog,
      conversationModel,
      scheduleQuery,
      schedulesByTask,
      changeSchedule,
      chooseModel,
      effectiveModelBusy,
      effectiveModelError,
      pendingModel,
      switchingModel,
      retryModel,
      skillsApi,
      readWorkspace,
      conversationId,
      conversation,
      renameConversation,
      fork,
      forking,
      compactConversation,
      compacting,
      selectionReady,
      selectConversation,
      selectedSnapshot,
      effectiveConnected,
      effectiveError,
      effectiveBusy,
      create,
      pendingCreate,
      hasPendingCreate,
      send,
      cancel,
      api,
      cancelDelegatedTask,
      taskAction,
      pendingEdit,
      taskQueueAction,
      pendingQueueAction,
      approvalScope,
      refreshAfterWrite,
      approvalSettings,
      approvalMode,
      setApprovalMode,
      approvalModeBusy,
      approvalModeError,
      reasoningEffort,
      setReasoningEffort,
      effectiveReasoningEffortBusy,
      effectiveReasoningEffortError,
      retry,
    ],
  );
}
