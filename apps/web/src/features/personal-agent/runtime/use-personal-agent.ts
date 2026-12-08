import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../../app/providers';
import { queryKeys, workspaceContentQueryRoots } from '../../../app/query-keys';
import { getPlatform } from '../../../platform/runtime';
import { useAccountId } from '../../auth/account-scope';
import { authenticatedFetch } from '../../auth/auth-client';
import { createModelProfilesApi } from '../../settings/model-profiles-api';
import { isSupersededTask } from '../conversation/latest-task-edit';
import { useConversationList } from '../conversation/use-conversation-list';
import { createPersonalAgentApi } from '../personal-agent-api';
import { useConversationSchedules } from '../schedules/use-conversation-schedules';
import { createAgentSkillsApi } from '../skills/agent-skills-api';
import {
  type PendingCreateIntent,
  pendingCreateStorageKey,
  readPendingCreate,
  readStoredSelection,
  selectionStorageKey,
  writeStoredSelection,
} from './agent-storage';
import { applyWorkspaceDetailOutputs, markMemoryItemRevoked } from './task-stream';
import { useAgentTaskActions } from './use-agent-task-actions';
import { useConversationLifecycle } from './use-conversation-lifecycle';
import { useConversationModel } from './use-conversation-model';
import { useConversationSettings } from './use-conversation-settings';
import { useConversationStream } from './use-conversation-stream';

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

  useLayoutEffect(
    () => () => {
      currentScope.current.action++;
    },
    [],
  );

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

  const resetEffortBusyRef = useRef<() => void>(() => {});
  const handleResetModelState = useCallback(() => {
    resetModelState();
    resetEffortBusyRef.current();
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
    selectedSnapshot &&
      selectedSnapshot.tasks.some(
        task => !task.queueDisposition && !isSupersededTask(task) && activeTaskStatuses.has(task.status),
      ),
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

  const {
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
  } = useConversationSettings({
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
  });
  resetEffortBusyRef.current = resetEffortBusyState;

  const selectConversation = useCallback(
    (id: string | null) => {
      selection.current = id;
      if (owner) writeStoredSelection(selectionKey, id);
      if (id === null) {
        resetDraftEffort();
      }
      select(id);
      if (id) onSelectRef.current?.(id);
    },
    [owner, selectionKey, resetDraftEffort],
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

  const { renameConversation, fork, forkingGeneration, compactConversation, compactingGeneration, create } =
    useConversationLifecycle({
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
    });

  const { send, cancel, cancelDelegatedTask, taskAction, pendingEdit, taskQueueAction, pendingQueueAction } =
    useAgentTaskActions({
      api,
      cache,
      origin,
      owner,
      selectionKey,
      conversationId,
      conversation,
      conversations: list.data,
      conversationsQueryKey,
      approvalMode,
      scopeGeneration,
      selection,
      currentScope,
      inFlightTarget,
      scopedErrorOwner,
      beginAction,
      inOrder,
      setBusy,
      setError,
      setReconnect,
      setSnapshot,
      recordMessageOverlay,
      modelFlight,
      pendingModel,
      defaultBinding,
      catalog,
      conversationModel,
    });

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

  const refreshAfterWrite = useCallback(() => {
    setReconnect(value => value + 1);
    void cache.invalidateQueries({ predicate: query => workspaceContentQueryRoots.has(String(query.queryKey[0])) });
  }, [cache]);

  const markMemoryRevoked = useCallback(
    (memoryId: string, revision?: number) => {
      setSnapshot(previous =>
        previous && previous.conversation.id === conversationId
          ? markMemoryItemRevoked(previous, memoryId, revision)
          : previous,
      );
    },
    [conversationId, setSnapshot],
  );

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
      markMemoryRevoked,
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
      markMemoryRevoked,
      retry,
    ],
  );
}
