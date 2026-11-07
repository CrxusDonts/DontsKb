import { useCallback, useEffect, useRef, useState } from 'react';
import { useApiClient, useBackendClient } from '../../app/providers';
import { authenticatedFetch } from '../auth/auth-client';
import { createDocumentApi } from '../documents/use-document';
import { useAgentSessionStore } from './agent-provider';
import { agentRequestError } from './agent-request-error';
import { readAgentStream } from './agent-stream';
import type { AgentConversation, AgentEvent, AgentProposal, AgentSettings, AgentSnapshot } from './agent-types';

function mergeById<T extends { id: string }>(
  older: readonly T[] | undefined,
  newer: readonly T[] | undefined,
  key: (row: T) => string = row => row.id,
): T[] {
  const rows = new Map((older ?? []).map(row => [key(row), row]));
  for (const row of newer ?? []) rows.set(key(row), row);
  return [...rows.values()];
}
function mergeHistory(older: Partial<AgentSnapshot>, newer: Partial<AgentSnapshot>) {
  return {
    runs: mergeById(older.runs, newer.runs),
    proposals: mergeById(older.proposals, newer.proposals),
    tasks: mergeById(older.tasks, newer.tasks),
    artifacts: mergeById(
      older.artifacts,
      newer.artifacts,
      artifact => `${artifact.taskId}:${artifact.id}:${artifact.revision}`,
    ),
  };
}

export function mergeAgentSnapshot(previous: AgentSnapshot | null, value: AgentSnapshot): AgentSnapshot {
  if (!previous || previous.conversation.id !== value.conversation.id) return value;
  if (previous.sequence > value.sequence) return previous;
  if (!previous.messages.length) return value;
  if (
    previous.messages.length &&
    value.messages.length &&
    !value.messages.some(message => previous.messages.some(old => old.id === message.id))
  )
    return value;
  const messages = new Map(previous.messages.map(message => [message.id, message]));
  for (const message of value.messages) messages.set(message.id, message);
  return {
    ...value,
    ...mergeHistory(previous, value),
    messages: [...messages.values()],
    nextMessageCursor: previous.nextMessageCursor,
  };
}

async function approvalOperationId(proposal: Pick<AgentProposal, 'id' | 'digest'>, accept: boolean) {
  // The immutable proposal and action define the intent across refresh, tabs and devices.
  const hash = new Uint8Array(
    await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(JSON.stringify(['dontskb:proposal-decision:v1', proposal.id, proposal.digest, accept])),
    ),
  );
  hash[6] = (hash[6]! & 15) | 80;
  hash[8] = (hash[8]! & 63) | 128;
  const hex = Array.from(hash.slice(0, 16), value => value.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function requireAgentData<T>(result: { data?: T; error?: unknown }): T {
  if (result.data === undefined) throw agentRequestError(result.error);
  return result.data;
}
export function useAgentConversation() {
  const api = useApiClient();
  const backend = useBackendClient();
  const session = useAgentSessionStore();
  const { conversationId } = session;
  const [snapshot, setSnapshot] = useState<AgentSnapshot | null>(null);
  const [settings, setSettings] = useState<AgentSettings | null>(null);
  const [events, setEvents] = useState<AgentEvent[]>([]);
  const [live, setLive] = useState<Record<string, string>>({});
  const [responsePhases, setResponsePhases] = useState<Record<string, 'generating' | 'checking' | 'repairing'>>({});
  const [error, setError] = useState('');
  const [connection, setConnection] = useState('');
  const [busy, setBusy] = useState(false);
  const [loadingConversation, setLoadingConversation] = useState(false);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [earlierError, setEarlierError] = useState('');
  const earlierRequest = useRef<AbortController | null>(null);
  const streamSequence = useRef(0);
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;
  const selected = useRef(conversationId);
  selected.current = conversationId;
  const refresh = useCallback(
    async (id = conversationId) => {
      if (!id) return null;
      const version = session.selectionVersion.current;
      const value = requireAgentData(await api.GET('/api/v1/agent/conversations/{id}', { params: { path: { id } } }));
      if (
        selected.current === id &&
        session.selectionVersion.current === version &&
        value.sequence >= (snapshotRef.current?.conversation.id === id ? snapshotRef.current.sequence : 0)
      ) {
        // HTTP structure may lag the current token stream while still introducing
        // a new run. Its own watermark guards metadata; live text and phases use
        // the SSE watermark so a slow response never erases newer chunks.
        const freshProjection = value.sequence >= streamSequence.current;
        streamSequence.current = Math.max(streamSequence.current, value.sequence);
        const next = mergeAgentSnapshot(snapshotRef.current, value);
        snapshotRef.current = next;
        setSnapshot(next);
        const scoped = new Set(value.runs.map(run => run.id));
        const final = new Set(
          next.messages.filter(message => message.role === 'assistant').map(message => message.runId),
        );
        const retained = new Set(next.runs.map(run => run.id));
        const preserve = <T>(previous: Record<string, T>, fresh: Record<string, T>) => ({
          ...Object.fromEntries(
            Object.entries(previous).filter(
              ([runId]) => (!freshProjection || (retained.has(runId) && !scoped.has(runId))) && !final.has(runId),
            ),
          ),
          ...Object.fromEntries(
            Object.entries(fresh).filter(([runId]) => !final.has(runId) && (freshProjection || !(runId in previous))),
          ),
        });
        setLive(previous => preserve(previous, value.live ?? {}));
        setResponsePhases(previous => preserve(previous, value.responsePhases ?? {}));
      }
      return value;
    },
    [api, conversationId, session.selectionVersion],
  );
  async function loadEarlier() {
    const current = snapshotRef.current;
    const id = conversationId;
    if (!id || current?.conversation.id !== id || !current.nextMessageCursor || earlierRequest.current) return;
    const controller = new AbortController();
    const version = session.selectionVersion.current;
    earlierRequest.current = controller;
    setLoadingEarlier(true);
    setEarlierError('');
    try {
      const page = requireAgentData(
        await api.GET('/api/v1/agent/conversations/{id}/messages', {
          signal: controller.signal,
          params: { path: { id }, query: { before: current.nextMessageCursor, limit: 30 } },
        }),
      );
      if (controller.signal.aborted || selected.current !== id || session.selectionVersion.current !== version) return;
      setSnapshot(previous => {
        if (!previous || previous.conversation.id !== id || previous.nextMessageCursor !== current.nextMessageCursor)
          return previous;
        const messages = new Map(page.items.map(message => [message.id, message]));
        for (const message of previous.messages) messages.set(message.id, message);
        return {
          ...previous,
          ...mergeHistory(page, previous),
          messages: [...messages.values()],
          nextMessageCursor: page.nextCursor,
        };
      });
      const historic = new Set(
        (page.runs ?? [])
          .filter(
            run =>
              !['running', 'queued', 'waiting_confirmation'].includes(run.status) &&
              !snapshotRef.current?.runs.some(
                current =>
                  current.id === run.id && ['running', 'queued', 'waiting_confirmation'].includes(current.status),
              ),
          )
          .map(run => run.id),
      );
      setLive(previous => ({
        ...Object.fromEntries(Object.entries(page.live ?? {}).filter(([runId]) => historic.has(runId))),
        ...previous,
      }));
      setResponsePhases(previous => ({
        ...Object.fromEntries(Object.entries(page.responsePhases ?? {}).filter(([runId]) => historic.has(runId))),
        ...previous,
      }));
      return page.items.some(message => !current.messages.some(existing => existing.id === message.id));
    } catch {
      if (!controller.signal.aborted && selected.current === id && session.selectionVersion.current === version)
        setEarlierError('更早消息加载失败，请重试');
    } finally {
      if (earlierRequest.current === controller) {
        earlierRequest.current = null;
        setLoadingEarlier(false);
      }
    }
  }
  useEffect(() => {
    let active = true;
    void api
      .GET('/api/v1/settings')
      .then(result => {
        if (active) setSettings(requireAgentData(result));
      })
      .catch(() => {
        if (active) setError('无法读取助手设置');
      });
    return () => {
      active = false;
    };
  }, [api]);
  useEffect(() => {
    earlierRequest.current?.abort();
    earlierRequest.current = null;
    setLoadingEarlier(false);
    setEarlierError('');
    setSnapshot(null);
    setEvents([]);
    setLive({});
    setResponsePhases({});
    setError('');
    setLoadingConversation(!!conversationId);
    if (!conversationId) return;
    const id = conversationId;
    const controller = new AbortController();
    streamSequence.current = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    const scheduleRefresh = () => {
      if (refreshTimer) return;
      refreshTimer = setTimeout(() => {
        refreshTimer = undefined;
        void refresh(id).catch(() => {});
      }, 150);
    };
    async function connect() {
      try {
        await refresh(id);
        if (controller.signal.aborted) return;
        setLoadingConversation(false);
        const response = await authenticatedFetch(
          `/api/v1/agent/conversations/${encodeURIComponent(id)}/events?after=${streamSequence.current}`,
          { signal: controller.signal, headers: { Accept: 'text/event-stream' } },
        );
        setConnection('');
        await readAgentStream(
          response,
          raw => {
            const event = raw as AgentEvent;
            if (
              controller.signal.aborted ||
              selected.current !== id ||
              event.conversationId !== id ||
              typeof event.sequence !== 'number' ||
              event.sequence <= streamSequence.current
            )
              return;
            streamSequence.current = event.sequence;
            setEvents(previous => [...previous, event].slice(-2000));
            if (
              (event.type === 'text_delta' || event.type === 'text_replace') &&
              event.runId &&
              typeof event.payload.text === 'string'
            ) {
              const runId = event.runId;
              const text = event.payload.text;
              setLive(previous => ({
                ...previous,
                [runId]: event.type === 'text_replace' ? text : (previous[runId] ?? '') + text,
              }));
            } else if (
              event.type === 'response_phase' &&
              event.runId &&
              ['generating', 'checking', 'repairing'].includes(String(event.payload.phase))
            ) {
              const runId = event.runId;
              const phase = event.payload.phase as 'generating' | 'checking' | 'repairing';
              setResponsePhases(previous => ({ ...previous, [runId]: phase }));
            } else scheduleRefresh();
          },
          controller.signal,
        );
        if (!controller.signal.aborted) throw new Error('disconnected');
      } catch {
        if (!controller.signal.aborted) {
          setLoadingConversation(false);
          setConnection('连接中断，正在恢复状态');
          timer = setTimeout(() => void connect(), 2000);
        }
      }
    }
    void connect();
    return () => {
      earlierRequest.current?.abort();
      controller.abort();
      clearTimeout(timer);
      clearTimeout(refreshTimer);
    };
  }, [conversationId, refresh]);
  async function act(work: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '操作失败');
    } finally {
      setBusy(false);
    }
  }
  const enabledModels =
    settings?.connections
      .filter(connection => connection.enabled)
      .flatMap(connection =>
        connection.models.filter(model => model.enabled).map(model => ({ ...model, connectionName: connection.name })),
      ) ?? [];
  // Empty means "let the workspace default apply"; the request must then omit modelId, because the
  // server resolves it with `??` and an empty string would suppress that default and fail validation.
  const selectedModelId = session.draft.modelId || settings?.defaultModelId || enabledModels[0]?.id || '';
  async function decide(proposal: AgentProposal, accept: boolean) {
    const endpoint = accept ? '/api/v1/agent/proposals/{id}/confirm' : '/api/v1/agent/proposals/{id}/reject';
    return requireAgentData(
      await api.POST(endpoint, {
        params: { path: { id: proposal.id } },
        body: {
          digest: proposal.digest,
          clientOperationId: proposal.decisionOperationId ?? (await approvalOperationId(proposal, accept)),
        },
      }),
    );
  }
  async function send(submitted?: typeof session.draft) {
    const originalDraft = session.draft;
    const draft = submitted ?? session.draft;
    if (!draft.text.trim()) return;
    if (session.uploads.length) {
      setError('请等待附件上传完成，或移除失败的附件后发送');
      return;
    }
    if (!session.beginSend(draft)) return;
    const selectionVersion = session.selectionVersion.current;
    try {
      // Paint the pending request before serializing a potentially large attached context
      // and entering the sequential create/send/refresh request chain.
      await new Promise<void>(resolve => {
        if (document.visibilityState === 'hidden') window.setTimeout(resolve, 0);
        else window.requestAnimationFrame(() => resolve());
      });
      await act(async () => {
        const fingerprint = JSON.stringify({ conversationId, draft });
        if (!session.pendingSends.current.has(fingerprint))
          session.pendingSends.current.set(fingerprint, {
            operationId: crypto.randomUUID(),
            conversationId: conversationId ?? crypto.randomUUID(),
          });
        const submission = session.pendingSends.current.get(fingerprint)!;
        const id = submission.conversationId;
        if (!conversationId)
          requireAgentData(await api.POST('/api/v1/agent/conversations', { body: { clientOperationId: id } }));
        session.updateSendFeedback({ phase: 'sending' });
        requireAgentData(
          await api.POST('/api/v1/agent/conversations/{id}/messages', {
            params: { path: { id } },
            body: {
              clientOperationId: submission.operationId,
              text: draft.text.trim(),
              mode: draft.mode ?? 'auto',
              ...(draft.editTargetDocumentId ? { editTargetDocumentId: draft.editTargetDocumentId } : {}),
              ...(draft.replyToTaskId ? { replyToTaskId: draft.replyToTaskId } : {}),
              ...(draft.refineProposalId ? { refineProposalId: draft.refineProposalId } : {}),
              contexts: draft.contexts,
              ...(selectedModelId ? { modelId: selectedModelId } : {}),
            },
          }),
        );
        session.updateSendFeedback({ phase: 'waiting', owner: id });
        session.pendingSends.current.delete(fingerprint);
        session.clearSubmitted(originalDraft);
        if (!conversationId && session.selectionVersion.current === selectionVersion) {
          session.promoteConversation(id, selectionVersion);
          selected.current = id;
        }
        await refresh(id);
      });
    } finally {
      session.endSend();
    }
  }
  async function cancel(id: string) {
    await act(async () => {
      requireAgentData(await api.POST('/api/v1/agent/runs/{id}/cancel', { params: { path: { id } } }));
      await refresh();
    });
  }
  async function resume(id: string) {
    await act(async () => {
      if (!session.pendingResumes.current.has(id)) session.pendingResumes.current.set(id, crypto.randomUUID());
      requireAgentData(
        await api.POST('/api/v1/agent/runs/{id}/resume', {
          params: { path: { id } },
          body: { clientOperationId: session.pendingResumes.current.get(id)! },
        }),
      );
      session.pendingResumes.current.delete(id);
      await refresh();
    });
  }
  async function list(query: string, archived: boolean, cursor?: string, group?: 'chat' | 'tasks') {
    return requireAgentData(
      await api.GET('/api/v1/agent/conversations', {
        params: { query: { query, archived, ...(cursor ? { cursor } : {}), ...(group ? { group } : {}) } },
      }),
    );
  }
  async function readArtifact(
    conversationId: string,
    artifact: AgentSnapshot['artifacts'][number],
    signal: AbortSignal,
  ) {
    return requireAgentData(
      await api.GET('/api/v1/agent/conversations/{id}/tasks/{taskId}/artifacts/{artifactId}', {
        signal,
        params: {
          path: { id: conversationId, taskId: artifact.taskId, artifactId: artifact.id },
          query: { revision: artifact.revision },
        },
      }),
    );
  }
  async function update(conversation: AgentConversation, input: { title?: string; archived?: boolean }) {
    requireAgentData(
      await api.PATCH('/api/v1/agent/conversations/{id}', { params: { path: { id: conversation.id } }, body: input }),
    );
    await refresh();
  }
  async function remove(id: string) {
    const result = await api.DELETE('/api/v1/agent/conversations/{id}', { params: { path: { id } } });
    if (result.error) throw new Error('请先停止活动运行并核实结果，再删除对话');
    if (conversationId === id) session.setConversationId(null);
  }
  return {
    ...session,
    documentApi: createDocumentApi(backend),
    loadingConversation,
    loadingEarlier,
    earlierError,
    loadEarlier,
    snapshot,
    enabledModels,
    selectedModelId,
    events,
    live,
    responsePhases,
    error,
    setError,
    connection,
    busy: busy || session.sending,
    act,
    refresh,
    send,
    cancel,
    resume,
    decide,
    list,
    readArtifact,
    update,
    remove,
  };
}
