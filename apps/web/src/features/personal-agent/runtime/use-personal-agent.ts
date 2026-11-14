import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../../app/providers';
import { workspaceContentQueryRoots } from '../../../app/query-keys';
import { getPlatform } from '../../../platform/runtime';
import { useAccountId } from '../../auth/account-scope';
import { authenticatedFetch } from '../../auth/auth-client';
import { createCodeArtifactApi } from '../code/code-artifact-api';
import type { SendOptions } from '../composer/agent-composer';
import { type ActionOutcome, definitelyRejected } from './operation-outcome';
import { createPersonalAgentApi } from '../personal-agent-api';
import { applyTaskEvent, retainActivity, type TaskSnapshot } from './task-stream';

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
export function usePersonalAgent(routeConversationId?: string, onSelect?: (id: string) => void) {
  const backend = useBackendClient();
  const owner = useAccountId();
  const origin = getPlatform().apiOrigin;
  const api = useMemo(() => createPersonalAgentApi(backend, authenticatedFetch, origin), [backend, origin]);
  const codeApi = useMemo(() => createCodeArtifactApi(backend), [backend]);
  const cache = useQueryClient();
  const scope = ['personal-agent', origin, owner] as const;
  const list = useQuery({
    queryKey: [...scope, 'conversations'],
    queryFn: ({ signal }) => api.list(signal),
    enabled: !!owner,
    refetchInterval: 15000,
    refetchIntervalInBackground: false,
  });
  const models = useQuery({
    queryKey: [...scope, 'models'],
    queryFn: ({ signal }) => api.models(signal),
    enabled: !!owner,
  });

  const [restoredSelectionKey, setRestoredSelectionKey] = useState<string | null>(null);
  const [savedConversationId, select] = useState<string | null>(null);
  const conversationId = routeConversationId ?? savedConversationId;
  const [snapshot, setSnapshot] = useState<TaskSnapshot | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reconnect, setReconnect] = useState(0);
  const selection = useRef(conversationId);
  selection.current = conversationId;
  const generation = useRef(0);
  const selectionKey = JSON.stringify(['dontskb:personal-agent-selected:v1', origin, owner]);
  function selectConversation(id: string | null) {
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
    setSnapshot(previous => (previous?.conversation.id === conversationId ? previous : null));
    setConnected(false);
    setError(null);
    if (!conversationId || !owner) return;
    const controller = new AbortController();
    const { signal } = controller;
    const current = ++generation.current;
    void (async () => {
      let failures = 0;
      while (!signal.aborted) {
        try {
          const fresh = await api.snapshot(conversationId, signal);
          if (signal.aborted || generation.current !== current) return;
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
          setError('观察连接已断开，正在重新同步。后台任务继续执行。');
        }
        if (!signal.aborted) await wait(Math.min(1000 * 2 ** failures, 15000), signal);
      }
    })();
    return () => {
      controller.abort();
      generation.current++;
    };
  }, [api, owner, conversationId, reconnect]);
  async function create() {
    setBusy(true);
    setError(null);
    try {
      const key = `${selectionKey}:create`;
      const operationId = localStorage.getItem(key) ?? crypto.randomUUID();
      localStorage.setItem(key, operationId);
      const conversation = await api.create(operationId);
      localStorage.removeItem(key);
      await cache.invalidateQueries({ queryKey: [...scope, 'conversations'] });
      selectConversation(conversation.id);
      return conversation.id;
    } catch {
      setError('未能新建会话，请重试。');
    } finally {
      setBusy(false);
    }
  }
  async function send(operationId: string, goal: string, options?: SendOptions): Promise<boolean | 'rejected'> {
    if (!conversationId) return false;
    const id = conversationId;
    setBusy(true);
    setError(null);
    try {
      if (options?.steer) await api.steer(options.steer.id, operationId, options.steer.goalRevision, goal);
      else
        await api.submit(
          id,
          operationId,
          goal,
          options?.contexts?.map(item => item.id),
          options?.captures?.map(item => item.id),
          options?.executionInputs,
        );
      if (selection.current === id) setReconnect(value => value + 1);
      void cache.invalidateQueries({ queryKey: [...scope, 'conversations'] });
      return true;
    } catch (error) {
      if (definitelyRejected(error)) {
        setError('服务器明确拒绝了本次输入，内容已保留，可修改后重新发送。');
        return 'rejected';
      }
      setError('任务尚未确认受理。输入已保留，重试沿用同一操作标识。');
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function cancel(id: string) {
    setBusy(true);
    try {
      await api.cancel(id);
      setReconnect(value => value + 1);
    } catch {
      setError('停止请求尚未确认，请重试。');
    } finally {
      setBusy(false);
    }
  }
  async function taskAction(
    task: { id: string; goalRevision: number },
    kind: 'resume' | 'edit',
    instruction?: string,
  ): Promise<ActionOutcome> {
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
      if (kind === 'resume') await api.resume(task.id, action.operationId, task.goalRevision);
      else await api.edit(task.id, action.operationId, task.goalRevision, action.instruction ?? '');
      localStorage.removeItem(key);
      setReconnect(value => value + 1);
      return 'acknowledged';
    } catch (error) {
      if (definitelyRejected(error)) {
        localStorage.removeItem(key);
        setError('服务器明确拒绝了操作，请重新同步后检查任务状态。');
        return 'rejected';
      } else setError('操作尚未确认，请重试核实。');
      return 'unknown';
    } finally {
      setBusy(false);
    }
  }
  function pendingEdit(task: { id: string; goalRevision: number }): string | null {
    try {
      const saved = localStorage.getItem(
        JSON.stringify(['dontskb:agent-action:v1', origin, owner, task.id, 'edit', task.goalRevision]),
      );
      const record = saved ? JSON.parse(saved) : null;
      return typeof record?.instruction === 'string' ? record.instruction : null;
    } catch {
      return null;
    }
  }
  return {
    owner,
    origin,
    list,
    models,
    codeApi,
    conversationId,
    selectionReady: restoredSelectionKey === selectionKey,
    select: selectConversation,
    snapshot: snapshot?.conversation.id === conversationId ? snapshot : null,
    connected,
    error,
    busy,
    create,
    send,
    cancel,
    taskAction,
    pendingEdit,
    material: api.material,
    proposalApi: api,
    approvalScope: JSON.stringify([origin, owner]),
    refreshAfterWrite: () => {
      setReconnect(value => value + 1);
      void cache.invalidateQueries({ predicate: query => workspaceContentQueryRoots.has(String(query.queryKey[0])) });
    },
    searchContext: api.searchContext,
    retry: () => setReconnect(value => value + 1),
  };
}
