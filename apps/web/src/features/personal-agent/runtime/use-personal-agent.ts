import { BackendApiError, type BackendComponents } from '@dontskb/api-client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../../app/providers';
import { queryKeys, workspaceContentQueryRoots } from '../../../app/query-keys';
import { getPlatform } from '../../../platform/runtime';
import { useAccountId } from '../../auth/account-scope';
import { authenticatedFetch } from '../../auth/auth-client';
import { clearModelIntent, listModelIntents, writeModelIntent } from '../../settings/model-intent-storage';
import { createModelProfilesApi } from '../../settings/model-profiles-api';
import type { SendOptions } from '../composer/agent-composer';
import { createPersonalAgentApi } from '../personal-agent-api';
import { createAgentSkillsApi } from '../skills/agent-skills-api';
import { type ActionOutcome, definitelyRejected } from './operation-outcome';
import { applyTaskEvent, retainActivity, type TaskSnapshot, type WorkRef } from './task-stream';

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
  routeConversationId?: string,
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
  const conversationId = routeConversationId ?? (restoredSelectionKey === selectionKey ? savedConversationId : null);
  const [snapshot, setSnapshot] = useState<TaskSnapshot | null>(null);
  const [snapshotScope, setSnapshotScope] = useState<string | null>(null);
  const hasActiveSnapshotTask = Boolean(
    snapshotScope === selectionKey &&
      snapshot?.conversation.id === conversationId &&
      snapshot.tasks.some(task => activeTaskStatuses.has(task.status)),
  );
  const list = useQuery({
    queryKey: conversationsQueryKey,
    queryFn: ({ signal }) => api.list(signal),
    enabled: !!owner,
    staleTime: 15_000,
    refetchOnWindowFocus: true,
    refetchInterval: query =>
      hasActiveSnapshotTask || query.state.data?.some(item => item.attention.length > 0) ? 15000 : false,
    refetchIntervalInBackground: false,
  });
  const catalog = useQuery({
    queryKey: queryKeys.personalAgent.modelCatalog(origin, owner),
    queryFn: async ({ signal }) => {
      let page = await profileApi.list(undefined, signal);
      const all = [...page.items];
      const revision = page.revision;
      while (page.nextCursor) {
        page = await profileApi.list(page.nextCursor, signal);
        if (page.revision !== revision) throw Error('Model catalog changed');
        all.push(...page.items);
      }
      return { ...page, items: all };
    },
    enabled: !!owner,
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
  const modelFlight = useRef<{ generation: number } | null>(null);
  const lastModelRecovery = useRef<string | null>(null);
  const modelIntentKey = JSON.stringify(['dontskb:conversation-model-intent:v1', origin, owner, conversationId]);
  type SelectionMutation = BackendComponents['schemas']['AgentConversationModelMutation'];
  const pendingModel = listModelIntents(modelIntentKey).find(
    (item): item is { body: SelectionMutation } =>
      !!item &&
      typeof item === 'object' &&
      'body' in item &&
      !!item.body &&
      typeof item.body === 'object' &&
      'operationId' in item.body &&
      'selection' in item.body,
  )?.body;
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reconnect, setReconnect] = useState(0);
  const selection = useRef(conversationId);
  selection.current = conversationId;
  const inFlightTarget = useRef<string | null>(null);
  const scopedErrorOwner = useRef<string | null>(null);
  const generation = useRef(0);
  const currentScope = useRef({ key: '', generation: 0, action: 0 });
  const scopeKey = JSON.stringify([selectionKey, conversationId]);
  if (currentScope.current.key !== scopeKey) {
    currentScope.current = { key: scopeKey, generation: currentScope.current.generation + 1, action: 0 };
  }
  const scopeGeneration = currentScope.current.generation;
  const [stateGeneration, setStateGeneration] = useState(scopeGeneration);
  const beginAction = useCallback(() => {
    const generation = currentScope.current.generation;
    const action = ++currentScope.current.action;
    return () => currentScope.current.generation === generation && currentScope.current.action === action;
  }, []);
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
      while (!signal.aborted) {
        try {
          const fresh = await api.snapshot(conversationId, signal);
          if (signal.aborted || generation.current !== current) return;
          receivedSnapshot = true;
          setSnapshotScope(selectionKey);
          setSnapshot(previous =>
            previous && previous.conversation.id === conversationId && previous.sequence > fresh.sequence
              ? previous
              : retainActivity(fresh, previous),
          );
          setConnected(true);
          setError(null);
          failures = 0;
          let observed = fresh;
          for await (const event of api.observe(conversationId, fresh.sequence, signal)) {
            if (signal.aborted || generation.current !== current) return;
            observed = applyTaskEvent(observed, event);
            const next = observed;
            setSnapshot(previous =>
              previous && previous.conversation.id === conversationId && previous.sequence > next.sequence
                ? previous
                : retainActivity(next, previous),
            );
          }
        } catch {
          if (signal.aborted) return;
          failures++;
          setConnected(false);
          setError(receivedSnapshot ? '连接中断，正在重连。' : '暂时无法读取对话。');
        }
        if (!signal.aborted) await wait(Math.min(1000 * 2 ** failures, 15000), signal);
      }
    })();
    return () => {
      controller.abort();
      generation.current++;
    };
  }, [api, owner, conversationId, reconnect, scopeGeneration]);
  function readPendingCreate(): {
    operationId: string;
    initialModelSelection?: BackendComponents['schemas']['AgentModelSelection'];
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
  async function create(initialModelSelection?: BackendComponents['schemas']['AgentModelSelection']) {
    const isCurrentAction = beginAction();
    setBusy(true);
    setError(null);
    const key = `${selectionKey}:create`;
    let encodedIntent: string | null = null;
    try {
      const previous = localStorage.getItem(key);
      let intent: { operationId: string; initialModelSelection?: BackendComponents['schemas']['AgentModelSelection'] };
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
      } else intent = { operationId: crypto.randomUUID(), ...(initialModelSelection ? { initialModelSelection } : {}) };
      const encoded = JSON.stringify(intent);
      encodedIntent = encoded;
      localStorage.setItem(key, encoded);
      const conversation = intent.initialModelSelection
        ? await api.create(intent.operationId, intent.initialModelSelection)
        : await api.create(intent.operationId);
      if (localStorage.getItem(key) === encoded) localStorage.removeItem(key);
      await cache.invalidateQueries({ queryKey: conversationsQueryKey });
      if (!isCurrentAction()) return;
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
    try {
      const targetRef = options?.targetRef;
      const contextRefs: WorkRef[] = [
        ...(options?.contexts ?? [])
          .filter(item => targetRef?.refType !== 'document' || item.id !== targetRef.documentId)
          .map(item => ({
            refType: 'document' as const,
            documentId: item.id,
            revision: item.revision ?? 0,
          })),
        ...(options?.captures ?? [])
          .filter(item => targetRef?.refType !== 'capture' || item.id !== targetRef.captureId)
          .map(item => ({
            refType: 'capture' as const,
            captureId: item.id,
            revision: item.revision ?? 0,
          })),
      ];
      const body: BackendComponents['schemas']['AgentPostMessageRequest'] = options?.steer
        ? {
            operationId,
            content: goal,
            action: 'steer',
            targetTaskId: options.steer.id,
            expectedGoalRevision: options.steer.goalRevision,
            rework: false,
          }
        : {
            operationId,
            content: goal,
            action: options?.action ?? 'auto',
            rework: Boolean(options?.rework),
            ...(targetRef ? { targetRef } : {}),
            ...(contextRefs.length ? { contextRefs } : {}),
            ...(options?.executionInputs ? { executionInputs: options.executionInputs } : {}),
            ...(options?.skillIds?.length ? { skillIds: options.skillIds } : {}),
            ...(options?.expectedSelectionRevision !== undefined
              ? { expectedSelectionRevision: options.expectedSelectionRevision }
              : {}),
            ...(options?.workflow ? { workflow: options.workflow } : {}),
          };
      await api.postMessage(id, body);
      if (isOwned() && selection.current === id) setReconnect(value => value + 1);
      void cache.invalidateQueries({ queryKey: conversationsQueryKey });
      return true;
    } catch (error) {
      if (!isOwned()) return definitelyRejected(error) ? 'rejected' : false;
      if (targetConversationId) scopedErrorOwner.current = id;
      if (definitelyRejected(error)) {
        if (options?.workflow && error instanceof BackendApiError && error.code === 'revision_conflict') {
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
    if (!owner || !conversationId || !catalog.data || conversationModel.data === undefined || modelBusy) return false;
    if (modelFlight.current?.generation === scopeGeneration) return false;
    const profile = catalog.data.items.find(item => item.id === id && item.enabled && !item.archived);
    if (id !== '__retry' && pendingModel) {
      setModelError('未能完成切换，请重试。');
      return false;
    }
    if (id === '__retry' && !pendingModel) return false;
    if (id !== '__retry' && !profile) return false;
    const choice: BackendComponents['schemas']['AgentModelSelection'] | undefined = profile
      ? {
          source: 'personal',
          profileId: profile.id,
          expectedRevision: profile.revision,
          expectedModelVersion: profile.configurationVersionId,
          catalogRevision: catalog.data.revision,
        }
      : undefined;
    const input = pendingModel ?? {
      operationId: crypto.randomUUID(),
      baseSelectionRevision: conversationModel.data?.revision ?? 0,
      selection: choice!,
    };
    const currentGeneration = scopeGeneration;
    const flight = { generation: currentGeneration };
    modelFlight.current = flight;
    try {
      writeModelIntent(modelIntentKey, input.operationId, { body: input });
      lastModelRecovery.current = `${scopeGeneration}:${modelIntentKey}:${input.operationId}`;
      setModelBusy(true);
      setModelError(null);
      const request = async () => {
        const result = await api.selectConversationModel(conversationId, input);
        if (!result) throw new Error('Missing selection receipt');
        return result;
      };
      let result;
      try {
        result = await request();
      } catch (failure) {
        if (
          currentScope.current.generation !== currentGeneration ||
          definitelyRejected(failure) ||
          (failure instanceof BackendApiError && failure.status < 500 && ![408, 429].includes(failure.status))
        )
          throw failure;
        result = await request();
      }
      clearModelIntent(modelIntentKey, input.operationId);
      if (currentScope.current.generation !== currentGeneration) return true;
      cache.setQueryData(modelQueryKey, (old: typeof result | null | undefined) =>
        !old || old.revision <= result.revision ? result : old,
      );
      void cache.invalidateQueries({ queryKey: modelQueryKey });
      return true;
    } catch (failure) {
      if (currentScope.current.generation !== currentGeneration) return false;
      if (
        definitelyRejected(failure) &&
        !(failure instanceof BackendApiError && failure.code === 'operation_conflict')
      ) {
        clearModelIntent(modelIntentKey, input.operationId);
        setModelError('未能切换，请重新选择模型。');
        void catalog.refetch();
        void conversationModel.refetch();
      } else setModelError('未能完成切换，请重试。');
      return false;
    } finally {
      if (modelFlight.current === flight) modelFlight.current = null;
      if (currentScope.current.generation === currentGeneration) setModelBusy(false);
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
    chooseModel,
    modelBusy: stateGeneration === scopeGeneration && modelBusy,
    modelError: stateGeneration === scopeGeneration ? modelError : null,
    pendingModel,
    retryModel: () => chooseModel('__retry'),
    skillsApi,
    workspaceApi: api.workspace,
    conversationId,
    selectionReady: restoredSelectionKey === selectionKey,
    select: selectConversation,
    snapshot: snapshotScope === selectionKey && snapshot?.conversation.id === conversationId ? snapshot : null,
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
    taskAction,
    pendingEdit,
    material: api.material,
    listReferences: api.listReferences,
    proposalApi: api,
    approvalScope: JSON.stringify([origin, owner]),
    refreshAfterWrite,
    searchContext: api.searchContext,
    retry,
  };
}
