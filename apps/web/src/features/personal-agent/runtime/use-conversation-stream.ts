import { BackendApiError, type BackendComponents } from '@dontskb/api-client';
import { type QueryClient, type QueryKey } from '@tanstack/react-query';
import {
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { queryKeys, workspaceContentQueryRoots } from '../../../app/query-keys';
import { publishAgentWrite } from '../approval/write-recovery';
import { isSupersededTask } from '../conversation/latest-task-edit';
import type { PersonalAgentApi } from '../personal-agent-api';
import { invalidateSystemActionCaches } from '../proposals/system-action-refresh';
import {
  applyTaskEvent,
  mergeCompactionReceipt,
  mergeMessageReceipt,
  retainActivity,
  type TaskSnapshot,
} from './task-stream';

type AgentConversation = BackendComponents['schemas']['AgentConversation'];
type MessageReceipt = BackendComponents['schemas']['AgentMessageAccepted'];
type CompactionReceipt = BackendComponents['schemas']['AgentConversationCompaction'];

const FATAL_STREAM_STATUSES = new Set([401, 403, 404]);

function fatalStreamErrorMessage(status: number): string {
  if (status === 404) return '该对话不存在或已删除。';
  return '登录已失效或无权访问此对话，请重新登录后重试。';
}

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

export interface ConversationStreamOptions {
  api: PersonalAgentApi;
  cache: QueryClient;
  origin: string;
  owner: string | undefined;
  selectionKey: string;
  conversationId: string | null;
  conversationsQueryKey: QueryKey;
  scopeGeneration: number;
  reconnect: number;
  refreshSchedules: () => Promise<unknown> | void;
  inFlightTarget: MutableRefObject<string | null>;
  scopedErrorOwner: MutableRefObject<string | null>;
  onResetModelState: () => void;
  setBusy: Dispatch<SetStateAction<boolean>>;
}

export function useConversationStream({
  api,
  cache,
  origin,
  owner,
  selectionKey,
  conversationId,
  conversationsQueryKey,
  scopeGeneration,
  reconnect,
  refreshSchedules,
  inFlightTarget,
  scopedErrorOwner,
  onResetModelState,
  setBusy,
}: ConversationStreamOptions) {
  const [snapshot, setSnapshot] = useState<TaskSnapshot | null>(null);
  const [snapshotScope, setSnapshotScope] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stateGeneration, setStateGeneration] = useState(scopeGeneration);
  const stateGenerationRef = useRef(scopeGeneration);

  const generation = useRef(0);
  const receiptOverlays = useRef(new Map<string, Map<string, MessageReceipt>>());
  const compactionOverlays = useRef(new Map<string, Map<string, CompactionReceipt>>());
  const seenAutoApplied = useRef<{ conversationId: string | null; ids: Set<string> }>({
    conversationId: null,
    ids: new Set(),
  });
  const onResetModelStateRef = useRef(onResetModelState);
  onResetModelStateRef.current = onResetModelState;
  const conversationsQueryKeyRef = useRef(conversationsQueryKey);
  conversationsQueryKeyRef.current = conversationsQueryKey;

  const reconcileAutoAppliedProposals = useCallback(
    (target: TaskSnapshot) => {
      for (const task of target.tasks) {
        if (isSupersededTask(task)) continue;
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
            } else if (proposal.kind === 'system_action') {
              invalidateSystemActionCaches(cache, {
                targetId: proposal.receipt.targetId || proposal.targetId,
                operationId: proposal.id,
                origin,
                owner,
              });
            }
          }
        }
      }
    },
    [cache, origin, owner],
  );

  const applyReceiptOverlays = useCallback((scope: string, fresh: TaskSnapshot): TaskSnapshot => {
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
  }, []);

  const recordMessageOverlay = useCallback((overlayScope: string, operationId: string, accepted: MessageReceipt) => {
    const receipts = receiptOverlays.current.get(overlayScope) ?? new Map();
    receipts.set(operationId, accepted);
    receiptOverlays.current.set(overlayScope, receipts);
    setSnapshot(previous =>
      previous?.conversation.id === accepted.userMessage.conversationId
        ? mergeMessageReceipt(previous, accepted)
        : previous,
    );
  }, []);

  const recordCompactionOverlay = useCallback((overlayScope: string, result: CompactionReceipt) => {
    const compactions = compactionOverlays.current.get(overlayScope) ?? new Map();
    compactions.set(result.id, result);
    compactionOverlays.current.set(overlayScope, compactions);
    setSnapshot(previous =>
      previous?.conversation.id === result.conversationId ? mergeCompactionReceipt(previous, result) : previous,
    );
  }, []);

  useEffect(() => {
    const generationChanged = stateGenerationRef.current !== scopeGeneration;
    stateGenerationRef.current = scopeGeneration;
    setStateGeneration(scopeGeneration);
    setSnapshot(previous => (previous?.conversation.id === conversationId ? previous : null));
    setConnected(false);
    const preserveInFlight = !!conversationId && inFlightTarget.current === conversationId;
    const preserveError = !!conversationId && scopedErrorOwner.current === conversationId;
    if (generationChanged) {
      onResetModelStateRef.current();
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
    const overlayScope = JSON.stringify([selectionKey, conversationId]);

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
            } else {
              reconcileAutoAppliedProposals(fresh);
            }
            receivedSnapshot = true;
            observed = fresh;
            setSnapshotScope(selectionKey);
            setSnapshot(previous =>
              previous && previous.conversation.id === conversationId && previous.sequence > fresh.sequence
                ? previous
                : retainActivity(applyReceiptOverlays(overlayScope, fresh), previous),
            );
            setConnected(true);
            setError(null);
            failures = 0;
          }
          for await (const event of api.observe(conversationId, observed.sequence, signal)) {
            if (signal.aborted || generation.current !== current) return;
            observed = applyTaskEvent(observed, event);
            if (event.kind === 'schedule_changed') void refreshSchedules();
            if (event.kind === 'approval_mode_changed') {
              const nextMode = event.payload.approvalMode;
              const queryKey = conversationsQueryKeyRef.current;
              cache.setQueryData?.<AgentConversation[]>(queryKey, previous =>
                previous?.map(item =>
                  item.id === conversationId
                    ? {
                        ...item,
                        ...(nextMode ? { approvalMode: nextMode } : {}),
                        sequence: Math.max(item.sequence ?? 0, event.sequence),
                      }
                    : item,
                ),
              );
              void cache.invalidateQueries({ queryKey });
            }
            if (event.kind === 'reasoning_effort_changed') {
              const nextEffort = event.payload.reasoningEffort ?? null;
              const queryKey = conversationsQueryKeyRef.current;
              cache.setQueryData?.<AgentConversation[]>(queryKey, previous =>
                previous?.map(item =>
                  item.id === conversationId
                    ? {
                        ...item,
                        reasoningEffort: nextEffort,
                        ...(event.occurredAt ? { updatedAt: event.occurredAt } : {}),
                        sequence: Math.max(item.sequence ?? 0, event.sequence),
                      }
                    : item,
                ),
              );
              void cache.invalidateQueries({ queryKey });
            }
            if (event.kind === 'title_changed') {
              const nextTitle = typeof event.payload.title === 'string' ? event.payload.title.trim() : '';
              if (nextTitle) {
                const queryKey = conversationsQueryKeyRef.current;
                cache.setQueryData?.<AgentConversation[]>(queryKey, previous =>
                  previous?.map(item =>
                    item.id === conversationId
                      ? {
                          ...item,
                          title: nextTitle,
                          ...(event.occurredAt ? { updatedAt: event.occurredAt } : {}),
                          sequence: Math.max(item.sequence ?? 0, event.sequence),
                        }
                      : item,
                  ),
                );
              }
            }
            reconcileAutoAppliedProposals(observed);
            const next = observed;
            setSnapshot(previous =>
              previous && previous.conversation.id === conversationId && previous.sequence > next.sequence
                ? previous
                : retainActivity(applyReceiptOverlays(overlayScope, next), previous),
            );
          }
          if (!signal.aborted) await wait(250, signal);
        } catch (caught) {
          if (signal.aborted) return;
          observed = null;
          setConnected(false);
          if (caught instanceof BackendApiError && FATAL_STREAM_STATUSES.has(caught.status)) {
            setError(fatalStreamErrorMessage(caught.status));
            break;
          }
          failures++;
          setError(receivedSnapshot ? '连接中断，正在重连。' : '暂时无法读取对话。');
          await wait(Math.min(1000 * 2 ** failures, 15000), signal);
        }
      }
    })();

    return () => {
      controller.abort();
      generation.current++;
    };
  }, [
    api,
    cache,
    origin,
    owner,
    selectionKey,
    conversationId,
    reconnect,
    scopeGeneration,
    refreshSchedules,
    applyReceiptOverlays,
    reconcileAutoAppliedProposals,
    inFlightTarget,
    scopedErrorOwner,
    setBusy,
  ]);

  return {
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
  };
}
