import { BackendApiError, type BackendComponents } from '@dontskb/api-client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../../app/providers';
import { queryKeys, workspaceContentQueryRoots } from '../../../app/query-keys';
import { getPlatform } from '../../../platform/runtime';
import { useAccountId } from '../../auth/account-scope';
import { authenticatedFetch } from '../../auth/auth-client';
import { readAllModelCatalog } from '../../settings/model-catalog-snapshot';
import { clearModelIntent, listModelIntents, writeModelIntent } from '../../settings/model-intent-storage';
import { createModelProfilesApi } from '../../settings/model-profiles-api';
import { publishAgentWrite } from '../approval/write-recovery';
import type { ApprovalMode } from '../composer/agent-approval-control';
import type { SendOptions } from '../composer/agent-composer';
import { submissionReferences } from '../composer/submission-references';
import { useConversationList } from '../conversation/use-conversation-list';
import { createPersonalAgentApi } from '../personal-agent-api';
import { useConversationSchedules } from '../schedules/use-conversation-schedules';
import { createAgentSkillsApi } from '../skills/agent-skills-api';
import { type ActionOutcome, definitelyRejected } from './operation-outcome';
import { clearFrozenRequest, readFrozenRequest, writeFrozenRequest } from './pending-messages';
import {
  applyTaskEvent,
  applyWorkspaceDetailOutputs,
  mergeCompactionReceipt,
  mergeMessageReceipt,
  retainActivity,
  type TaskSnapshot,
} from './task-stream';

type QueueAction = BackendComponents['schemas']['AgentQueueAction'];
type QueueTarget = { id: string; goalRevision: number };
type AgentConversation = BackendComponents['schemas']['AgentConversation'];

function queueActionStorageKey(origin: string, owner: string | undefined, taskId: string): string {
  return JSON.stringify(['dontskb:agent-queue-action:v1', origin, owner, taskId]);
}

function readQueueAction(key: string): QueueAction | null {
  const raw = localStorage.getItem(key);
  return raw ? (JSON.parse(raw) as QueueAction) : null;
}

const activeTaskStatuses = new Set(['queued', 'running', 'stopping', 'waiting_confirmation']);

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>(resolve => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal.addEventListener('abort', finish, { once: true });
    if (signal.aborted) finish();
  });
}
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
  const conversationsQueryKey = queryKeys.personalAgent.conversations(origin, owner);

  const selectionKey = JSON.stringify([
    'dontskb:personal-agent-selected:v1',
    origin,
    owner,
    ...(selectionContext ? [selectionContext] : []),
  ]);
  const [restoredSelectionKey, setRestoredSelectionKey] = useState<string | null>(null);
  const [savedConversationId, select] = useState<string | null>(null);
  const conversationId =
    routeConversationId === undefined
      ? restoredSelectionKey === selectionKey
        ? savedConversationId
        : null
      : routeConversationId;
  const [snapshot, setSnapshot] = useState<TaskSnapshot | null>(null);
  const receiptOverlays = useRef(new Map<string, Map<string, BackendComponents['schemas']['AgentMessageAccepted']>>());
  const compactionOverlays = useRef(
    new Map<string, Map<string, BackendComponents['schemas']['AgentConversationCompaction']>>(),
  );
  function applyReceiptOverlays(scope: string, fresh: TaskSnapshot): TaskSnapshot {
    let merged = fresh;
    const receipts = receiptOverlays.current.get(scope);
    if (receipts) {
      for (const [operation, receipt] of receipts) {
        const userSeen = fresh.messages?.some(message => message.id === receipt.userMessage.id);
        const assistantSeen =
          !receipt.assistantMessage || fresh.messages?.some(message => message.id === receipt.assistantMessage?.id);
        const taskSeen = !receipt.task || fresh.tasks.some(task => task.id === receipt.task?.id);
        if (userSeen && assistantSeen && taskSeen) receipts.delete(operation);
        else merged = mergeMessageReceipt(merged, receipt);
      }
      if (receipts.size === 0) receiptOverlays.current.delete(scope);
    }
    const compactions = compactionOverlays.current.get(scope);
    if (compactions) {
      for (const [id, compaction] of compactions) {
        if (fresh.messages?.some(message => message.id === compaction.messageId)) compactions.delete(id);
        else merged = mergeCompactionReceipt(merged, compaction);
      }
      if (compactions.size === 0) compactionOverlays.current.delete(scope);
    }
    return merged;
  }
  const [snapshotScope, setSnapshotScope] = useState<string | null>(null);
  const hasActiveSnapshotTask = Boolean(
    snapshotScope === selectionKey &&
      snapshot?.conversation.id === conversationId &&
      snapshot.tasks.some(task => activeTaskStatuses.has(task.status)),
  );
  const list = useConversationList(api, origin, owner, hasActiveSnapshotTask);
  const selectedSnapshot =
    snapshotScope === selectionKey && snapshot?.conversation.id === conversationId ? snapshot : null;
  const { scheduleQuery, schedulesByTask, changeSchedule, refreshSchedules } = useConversationSchedules(
    api,
    origin,
    owner,
    conversationId,
    !!selectedSnapshot,
  );
  const listedConversation = list.data?.find(item => item.id === conversationId);
  const snapshotConversation = selectedSnapshot?.conversation;
  // Live task events advance the stream's sequence without refreshing its conversation title.
  const conversation =
    snapshotConversation &&
    (!listedConversation || Date.parse(snapshotConversation.updatedAt) > Date.parse(listedConversation.updatedAt))
      ? snapshotConversation
      : listedConversation;

  async function renameConversation(id: string, title: string) {
    const saved = await api.renameConversation(id, title);
    await cache.cancelQueries({ queryKey: conversationsQueryKey });
    cache.setQueryData<AgentConversation[]>(conversationsQueryKey, previous => {
      const current = previous?.find(item => item.id === id);
      if (current && Date.parse(current.updatedAt) > Date.parse(saved.updatedAt)) return previous;
      return current ? previous?.map(item => (item.id === id ? saved : item)) : [saved, ...(previous ?? [])];
    });
    void cache.invalidateQueries({ queryKey: conversationsQueryKey });
  }

  const catalog = useQuery({
    queryKey: queryKeys.personalAgent.modelCatalog(origin, owner),
    queryFn: ({ signal }) => readAllModelCatalog(profileApi, signal),
    staleTime: 30_000,
    enabled: !!owner,
  });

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
  const seenAutoApplied = useRef<{ conversationId: string | null; ids: Set<string> }>({
    conversationId: null,
    ids: new Set(),
  });

  const modelQueryKey = queryKeys.personalAgent.conversationModel(origin, owner, conversationId);
  const conversationModel = useQuery({
    queryKey: modelQueryKey,
    queryFn: async ({ signal }) => {
      const fresh = await api.conversationModel(conversationId!, signal);
      const known = cache.getQueryData<BackendComponents['schemas']['AgentConversationModel'] | null>(modelQueryKey);
      return known && (!fresh || known.revision > fresh.revision) ? known : fresh;
    },
    enabled: !!owner && !!conversationId,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
    refetchInterval: false,
    refetchIntervalInBackground: false,
  });
  const [modelBusy, setModelBusy] = useState(false);
  const [modelError, setModelError] = useState<string | null>(null);
  type SelectionMutation = BackendComponents['schemas']['AgentConversationModelMutation'];
  const modelFlight = useRef<{
    generation: number;
    input: SelectionMutation;
    done: Promise<boolean>;
  } | null>(null);
  // Only an accepted write pinned to an unbound conversation can authorize a queued 0 → 1 update.
  const defaultBinding = useRef<{ scope: string; generation: number } | null>(null);
  const writes = useRef(new Map<string, Promise<unknown>>());
  function inOrder<T>(key: string, action: () => Promise<T>): Promise<T> {
    const previous = writes.current.get(key);
    const next = previous ? previous.then(action, action) : action();
    writes.current.set(key, next);
    const finish = () => {
      if (writes.current.get(key) === next) writes.current.delete(key);
    };
    void next.then(finish, finish);
    return next;
  }
  const [intentRevision, updateIntents] = useState(0);
  const lastModelRecovery = useRef<string | null>(null);
  const modelIntentKey = JSON.stringify(['dontskb:conversation-model-intent:v1', origin, owner, conversationId]);
  const pendingModel = useMemo(
    () =>
      listModelIntents(modelIntentKey).find(
        (item): item is { body: SelectionMutation } =>
          !!item &&
          typeof item === 'object' &&
          'body' in item &&
          !!item.body &&
          typeof item.body === 'object' &&
          'operationId' in item.body &&
          'selection' in item.body,
      )?.body,
    [modelIntentKey, intentRevision],
  );
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reconnect, setReconnect] = useState(0);
  const selection = useRef(conversationId);
  useLayoutEffect(() => {
    selection.current = conversationId;
    return () => {
      selection.current = null;
    };
  }, [conversationId]);
  const inFlightTarget = useRef<string | null>(null);
  const scopedErrorOwner = useRef<string | null>(null);
  const generation = useRef(0);
  const currentScope = useRef({ key: '', generation: 0, action: 0 });
  const scopeKey = JSON.stringify([selectionKey, conversationId]);
  if (currentScope.current.key !== scopeKey) {
    currentScope.current = { key: scopeKey, generation: currentScope.current.generation + 1, action: 0 };
  }
  const scopeGeneration = currentScope.current.generation;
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
    [api, conversationId, scopeGeneration],
  );
  const [stateGeneration, setStateGeneration] = useState(scopeGeneration);
  const beginAction = useCallback(() => {
    const generation = currentScope.current.generation;
    const action = ++currentScope.current.action;
    return () => currentScope.current.generation === generation && currentScope.current.action === action;
  }, []);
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
  function selectConversation(id: string | null) {
    selection.current = id;
    if (owner) {
      try {
        if (id) localStorage.setItem(selectionKey, id);
        else localStorage.removeItem(selectionKey);
      } catch {
        /* Server task remains durable. */
      }
    }
    select(id);
    if (id) onSelect?.(id);
  }
  async function fork(anchor: BackendComponents['schemas']['AgentConversationForkAnchor']) {
    if (!owner || !conversationId || forkFlight.current?.generation === scopeGeneration) return;
    const flight = { generation: scopeGeneration };
    const key = JSON.stringify([
      'dontskb:agent-fork:v1',
      origin,
      owner,
      conversationId,
      anchor.kind,
      anchor.id,
      anchor.goalRevision,
    ]);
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
    } catch (error) {
      if (!isCurrent()) return;
      if (definitelyRejected(error)) {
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
  }
  async function compactConversation(instruction?: string | null) {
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
        const compactions = compactionOverlays.current.get(overlayScope) ?? new Map();
        compactions.set(result.id, result);
        compactionOverlays.current.set(overlayScope, compactions);
        setSnapshot(previous =>
          previous?.conversation.id === targetId ? mergeCompactionReceipt(previous, result) : previous,
        );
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
  }
  useEffect(() => {
    if (routeConversationId && owner) {
      try {
        localStorage.setItem(selectionKey, routeConversationId);
      } catch {
        /* Optional selection cache. */
      }
    }
  }, [routeConversationId, owner, selectionKey]);
  useEffect(() => {
    let saved: string | null = null;
    if (owner) {
      try {
        saved = localStorage.getItem(selectionKey);
      } catch {
        /* No startup cache. */
      }
    }
    select(saved);
    setRestoredSelectionKey(selectionKey);
    setSnapshot(null);
  }, [owner, origin, selectionKey]);
  useEffect(() => {
    setStateGeneration(scopeGeneration);
    setSnapshot(previous => (previous?.conversation.id === conversationId ? previous : null));
    setConnected(false);
    const preserveInFlight = !!conversationId && inFlightTarget.current === conversationId;
    const preserveError = !!conversationId && scopedErrorOwner.current === conversationId;
    if (stateGeneration !== scopeGeneration) {
      setModelBusy(false);
      setModelError(null);
      if (!preserveInFlight) setBusy(false);
    }
    if (!preserveError) {
      scopedErrorOwner.current = null;
      setError(null);
    }
    if (!conversationId || !owner) return;
    const controller = new AbortController();
    const { signal } = controller;
    const current = ++generation.current;
    void (async () => {
      let failures = 0;
      let receivedSnapshot = false;
      let observed: TaskSnapshot | null = null;
      while (!signal.aborted) {
        try {
          if (observed === null) {
            const fresh = await api.snapshot(conversationId, signal);
            if (signal.aborted || generation.current !== current) return;
            if (receivedSnapshot || reconnect > 0) void refreshSchedules();
            if (seenAutoApplied.current.conversationId !== conversationId) {
              const seeded = new Set<string>();
              for (const task of fresh.tasks) {
                for (const proposal of task.proposals ?? []) {
                  if (proposal.status === 'applied') seeded.add(proposal.id);
                }
              }
              seenAutoApplied.current = { conversationId, ids: seeded };
            }
            receivedSnapshot = true;
            observed = fresh;
            setSnapshotScope(selectionKey);
            setSnapshot(previous =>
              previous && previous.conversation.id === conversationId && previous.sequence > fresh.sequence
                ? previous
                : retainActivity(applyReceiptOverlays(JSON.stringify([selectionKey, conversationId]), fresh), previous),
            );
            setConnected(true);
            setError(null);
            failures = 0;
          }
          for await (const event of api.observe(conversationId, observed.sequence, signal)) {
            if (signal.aborted || generation.current !== current) return;
            observed = applyTaskEvent(observed, event);
            if (event.kind === 'schedule_changed') void refreshSchedules();
            for (const task of observed.tasks) {
              for (const proposal of task.proposals ?? []) {
                if (
                  proposal.status === 'applied' &&
                  proposal.autoApproved &&
                  proposal.receipt &&
                  !seenAutoApplied.current.ids.has(proposal.id)
                ) {
                  seenAutoApplied.current.ids.add(proposal.id);
                  if (owner && (proposal.kind === 'document_edit' || proposal.kind === 'document_create')) {
                    publishAgentWrite(origin, owner, proposal.receipt.targetId, {
                      operationId: proposal.id,
                      status: 'applied',
                    });
                    void cache.invalidateQueries({
                      predicate: query => workspaceContentQueryRoots.has(String(query.queryKey[0])),
                    });
                  } else if (proposal.kind === 'capture_note') {
                    void cache.invalidateQueries({ queryKey: queryKeys.captures.root });
                  }
                }
              }
            }
            const next = observed;
            setSnapshot(previous =>
              previous && previous.conversation.id === conversationId && previous.sequence > next.sequence
                ? previous
                : retainActivity(applyReceiptOverlays(JSON.stringify([selectionKey, conversationId]), next), previous),
            );
          }
          if (!signal.aborted) await wait(250, signal);
        } catch {
          if (signal.aborted) return;
          observed = null;
          failures++;
          setConnected(false);
          setError(receivedSnapshot ? '连接中断，正在重连。' : '暂时无法读取对话。');
          await wait(Math.min(1000 * 2 ** failures, 15000), signal);
        }
      }
    })();
    return () => {
      controller.abort();
      generation.current++;
    };
  }, [api, owner, conversationId, reconnect, scopeGeneration, refreshSchedules]);
  function readPendingCreate(): {
    operationId: string;
    initialModelSelection?: BackendComponents['schemas']['AgentModelSelection'];
    initialApprovalMode?: ApprovalMode;
  } | null {
    try {
      const raw = localStorage.getItem(`${selectionKey}:create`);
      if (!raw) return null;
      try {
        return JSON.parse(raw);
      } catch {
        return { operationId: raw };
      }
    } catch {
      return null;
    }
  }
  const pendingCreate = readPendingCreate();
  const accountDefaultMode: ApprovalMode = approvalSettings.data?.defaultMode === 'bypass' ? 'bypass' : 'default';
  const approvalMode: ApprovalMode = conversationId
    ? conversation?.approvalMode === 'bypass'
      ? 'bypass'
      : 'default'
    : (draftApprovalOverride ?? pendingCreate?.initialApprovalMode ?? accountDefaultMode);

  async function setApprovalMode(next: ApprovalMode) {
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
            ? { ...previous, conversation: { ...previous.conversation, approvalMode: resolvedMode } }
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
  }

  async function create(
    initialModelSelection: BackendComponents['schemas']['AgentModelSelection'] | undefined,
    handoff: (id: string) => boolean,
    initialApprovalMode?: ApprovalMode,
  ) {
    const isCurrentAction = beginAction();
    const sourceConversationId = selection.current;
    setBusy(true);
    setError(null);
    const key = `${selectionKey}:create`;
    let encodedIntent: string | null = null;
    try {
      const previous = localStorage.getItem(key);
      const effectiveMode = initialApprovalMode ?? draftApprovalOverride ?? undefined;
      let intent: {
        operationId: string;
        initialModelSelection?: BackendComponents['schemas']['AgentModelSelection'];
        initialApprovalMode?: ApprovalMode;
      };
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
      } else
        intent = {
          operationId: crypto.randomUUID(),
          ...(initialModelSelection ? { initialModelSelection } : {}),
          ...(effectiveMode ? { initialApprovalMode: effectiveMode } : {}),
        };
      const encoded = JSON.stringify(intent);
      encodedIntent = encoded;
      localStorage.setItem(key, encoded);
      const conversation = await api.create(
        intent.operationId,
        intent.initialModelSelection,
        intent.initialApprovalMode,
      );
      cache.setQueryData?.<AgentConversation[]>(conversationsQueryKey, previous =>
        previous ? [conversation, ...previous.filter(item => item.id !== conversation.id)] : [conversation],
      );
      void cache.invalidateQueries({ queryKey: conversationsQueryKey });
      if (!isCurrentAction() || selection.current !== sourceConversationId) return;
      if (localStorage.getItem(key) !== encoded || !handoff(conversation.id)) {
        setError('未能保存新会话的消息，请重试。');
        return;
      }
      setDraftApprovalOverride(null);
      try {
        if (localStorage.getItem(key) === encoded) localStorage.removeItem(key);
      } catch {
        /* The handoff is already saved and can now be sent. */
      }
      selectConversation(conversation.id);
      return conversation.id;
    } catch (failure) {
      if (
        definitelyRejected(failure) &&
        !(failure instanceof BackendApiError && failure.code === 'operation_conflict') &&
        encodedIntent &&
        localStorage.getItem(key) === encodedIntent
      ) {
        localStorage.removeItem(key);
        if (isCurrentAction()) {
          setError('模型配置已变化，请重新选择模型。');
          void catalog.refetch();
        }
      } else if (isCurrentAction()) setError('未能新建会话，请重试。');
    } finally {
      if (isCurrentAction()) setBusy(false);
    }
  }
  async function send(
    operationId: string,
    goal: string,
    options?: SendOptions,
    targetConversationId?: string,
  ): Promise<boolean | 'rejected'> {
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
        return cache.setQueryData<typeof fresh | null>(targetModelKey, known =>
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
          const known = cache.getQueryData<BackendComponents['schemas']['AgentConversationModel'] | null>(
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
        const overlayScope = JSON.stringify([selectionKey, id]);
        const receipts = receiptOverlays.current.get(overlayScope) ?? new Map();
        receipts.set(operationId, accepted);
        receiptOverlays.current.set(overlayScope, receipts);
        setSnapshot(previous =>
          previous?.conversation.id === id ? mergeMessageReceipt(previous, accepted) : previous,
        );
      }
      void cache.invalidateQueries({ queryKey: conversationsQueryKey });
      return true;
    } catch (error) {
      if (!isOwned()) return definitelyRejected(error) ? 'rejected' : false;
      if (targetConversationId) scopedErrorOwner.current = id;
      if (definitelyRejected(error)) {
        if (options?.steer && error instanceof BackendApiError && error.code === 'operation_conflict') {
          setError('当前任务已变化。补充内容已保留，可核对后重新发送。');
        } else if (!options?.steer && error instanceof BackendApiError && error.code === 'operation_conflict') {
          setError('会话审批模式或状态已变化，请确认后重新发送。');
          void cache.invalidateQueries({ queryKey: conversationsQueryKey });
        } else if (
          options?.documentDraft?.request.kind === 'insert' &&
          error instanceof BackendApiError &&
          error.code === 'document_revision_conflict'
        ) {
          setError('目标文章已更新。请编辑消息并重新选择目标文章，输入已保留。');
        } else if (options?.workflow && error instanceof BackendApiError && error.code === 'revision_conflict') {
          setError('来源已更新，请重新选择材料。输入已保留。');
        } else if (
          error instanceof BackendApiError &&
          ['agent_model_unavailable', 'revision_conflict'].includes(error.code)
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
  }
  async function chooseModel(id: string) {
    if (!owner || !conversationId || !catalog.data || conversationModel.data === undefined) return false;
    const previous = modelFlight.current?.generation === scopeGeneration ? modelFlight.current : null;
    if (previous && (id === '__retry' || id === previous.input.selection?.profileId)) return false;
    const retry = id === '__retry';
    if (retry && !pendingModel) return false;
    if (!retry && !previous && pendingModel) {
      setModelError('未能完成切换，请重试。');
      return false;
    }
    const profile = catalog.data.items.find(item => item.id === id && item.enabled && !item.archived);
    if (!retry && !profile) return false;
    const cached = cache.getQueryData<typeof conversationModel.data>(modelQueryKey);
    const current =
      cached && cached.revision > (conversationModel.data?.revision ?? 0) ? cached : conversationModel.data;
    if (
      !previous &&
      profile &&
      current?.selection?.profileId === id &&
      current.selection.expectedRevision === profile.revision &&
      current.selection.expectedModelVersion === profile.configurationVersionId
    )
      return true;
    const input: SelectionMutation = retry
      ? pendingModel!
      : {
          operationId: crypto.randomUUID(),
          baseSelectionRevision: previous ? previous.input.baseSelectionRevision + 1 : (current?.revision ?? 0),
          selection: {
            source: 'personal',
            profileId: profile!.id,
            expectedRevision: profile!.revision,
            expectedModelVersion: profile!.configurationVersionId,
            catalogRevision: catalog.data.revision,
          },
        };
    const currentGeneration = scopeGeneration;
    setModelBusy(true);
    setModelError(null);
    const currentView = () => currentScope.current.generation === currentGeneration;
    const persist = async () => {
      if (previous && !(await previous.done)) return false;
      if (!currentView()) return false;
      try {
        writeModelIntent(modelIntentKey, input.operationId, { body: input });
        updateIntents(n => n + 1);
        lastModelRecovery.current = `${currentGeneration}:${modelIntentKey}:${input.operationId}`;
        const request = async () => {
          const result = await api.selectConversationModel(conversationId, input);
          if (
            !result ||
            result.revision !== input.baseSelectionRevision + 1 ||
            result.selection?.profileId !== input.selection?.profileId
          )
            throw new Error('Missing selection receipt');
          return result;
        };
        let result;
        try {
          result = await request();
        } catch (failure) {
          if (
            !currentView() ||
            definitelyRejected(failure) ||
            (failure instanceof BackendApiError && failure.status < 500 && ![408, 429].includes(failure.status))
          )
            throw failure;
          result = await request();
        }
        clearModelIntent(modelIntentKey, input.operationId);
        updateIntents(n => n + 1);
        if (currentView())
          cache.setQueryData(modelQueryKey, (old: typeof result | null | undefined) =>
            !old || old.revision <= result.revision ? result : old,
          );
        return true;
      } catch (failure) {
        if (!currentView()) return false;
        if (
          definitelyRejected(failure) &&
          !(failure instanceof BackendApiError && failure.code === 'operation_conflict')
        ) {
          clearModelIntent(modelIntentKey, input.operationId);
          updateIntents(n => n + 1);
          setModelError('未能切换，请重新选择模型。');
          void catalog.refetch();
          void conversationModel.refetch();
        } else setModelError('未能完成切换，请重试。');
        return false;
      }
    };
    const flight = { generation: currentGeneration, input, done: inOrder(scopeKey, persist) };
    modelFlight.current = flight;
    updateIntents(n => n + 1);
    try {
      return await flight.done;
    } finally {
      if (modelFlight.current === flight) {
        modelFlight.current = null;
        if (currentView()) setModelBusy(false);
      }
    }
  }
  useEffect(() => {
    if (
      !pendingModel ||
      modelBusy ||
      !owner ||
      !conversationId ||
      !catalog.data ||
      conversationModel.data === undefined
    )
      return;
    if (lastModelRecovery.current === `${scopeGeneration}:${modelIntentKey}:${pendingModel.operationId}`) return;
    void chooseModel('__retry');
  }, [
    modelIntentKey,
    scopeGeneration,
    pendingModel?.operationId,
    modelBusy,
    owner,
    conversationId,
    !!catalog.data,
    conversationModel.data !== undefined,
  ]);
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
    [api, beginAction],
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
    [api, conversationId, scopeGeneration],
  );
  const taskAction = useCallback(
    async (
      task: { id: string; goalRevision: number; conversationId?: string },
      kind: 'resume' | 'edit',
      instruction?: string,
    ): Promise<ActionOutcome> => {
      const isCurrentAction = beginAction();
      const key = JSON.stringify(['dontskb:agent-action:v1', origin, owner, task.id, kind, task.goalRevision]);
      setBusy(true);
      setError(null);
      try {
        const previous = localStorage.getItem(key);
        const action = previous
          ? (JSON.parse(previous) as { operationId: string; instruction?: string })
          : { operationId: crypto.randomUUID(), instruction };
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
      } catch (error) {
        if (!isCurrentAction()) return definitelyRejected(error) ? 'rejected' : 'unknown';
        if (definitelyRejected(error)) {
          localStorage.removeItem(key);
          setError('服务器明确拒绝了操作，请重新同步后检查任务状态。');
          return 'rejected';
        } else setError('操作尚未确认，请重试核实。');
        return 'unknown';
      } finally {
        if (isCurrentAction()) setBusy(false);
      }
    },
    [api, beginAction, origin, owner],
  );
  const pendingQueueAction = useCallback(
    (taskId: string): QueueAction | null => {
      try {
        return readQueueAction(queueActionStorageKey(origin, owner, taskId));
      } catch {
        return null;
      }
    },
    [origin, owner],
  );
  const taskQueueAction = useCallback(
    async (task: QueueTarget, kind: QueueAction['action'], target?: QueueTarget): Promise<ActionOutcome> => {
      const key = queueActionStorageKey(origin, owner, task.id);
      const scope = currentScope.current.key;
      let body: QueueAction;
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
      } catch (error) {
        outcome = definitelyRejected(error) ? 'rejected' : 'unknown';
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
    (task: { id: string; goalRevision: number }): string | null => {
      try {
        const saved = localStorage.getItem(
          JSON.stringify(['dontskb:agent-action:v1', origin, owner, task.id, 'edit', task.goalRevision]),
        );
        const record = saved ? JSON.parse(saved) : null;
        return typeof record?.instruction === 'string' ? record.instruction : null;
      } catch {
        return null;
      }
    },
    [origin, owner],
  );
  const refreshAfterWrite = useCallback(() => {
    setReconnect(value => value + 1);
    void cache.invalidateQueries({ predicate: query => workspaceContentQueryRoots.has(String(query.queryKey[0])) });
  }, [cache]);
  const retry = useCallback(() => setReconnect(value => value + 1), []);
  return {
    owner,
    origin,
    list,
    catalog,
    conversationModel,
    scheduleQuery,
    schedulesByTask,
    changeSchedule,
    chooseModel,
    modelBusy: stateGeneration === scopeGeneration && modelBusy,
    modelError: stateGeneration === scopeGeneration ? modelError : null,
    pendingModel,
    switchingModel: modelFlight.current?.generation === scopeGeneration ? modelFlight.current.input : undefined,
    retryModel: () => chooseModel('__retry'),
    skillsApi,
    workspaceApi: readWorkspace,
    conversationId,
    conversation,
    renameConversation,
    fork,
    forking: forkingGeneration === scopeGeneration,
    compactConversation,
    compacting: compactingGeneration === scopeGeneration,
    selectionReady: restoredSelectionKey === selectionKey,
    select: selectConversation,
    snapshot: selectedSnapshot,
    connected: stateGeneration === scopeGeneration && connected,
    error:
      stateGeneration === scopeGeneration || (!!conversationId && scopedErrorOwner.current === conversationId)
        ? error
        : null,
    busy:
      (stateGeneration === scopeGeneration || (!!conversationId && inFlightTarget.current === conversationId)) && busy,
    create,
    pendingCreate,
    hasPendingCreate: () => readPendingCreate() !== null,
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
    approvalScope: JSON.stringify([origin, owner]),
    refreshAfterWrite,
    approvalSettings,
    approvalMode,
    setApprovalMode,
    approvalModeBusy,
    approvalModeError,
    searchContext: api.searchContext,
    retry,
  };
}
