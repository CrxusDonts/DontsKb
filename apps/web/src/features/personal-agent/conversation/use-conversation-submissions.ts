import { useEffect, useMemo, useRef, useState } from 'react';
import { notify } from '../../../ui/notifications';
import type { SendOptions } from '../composer/agent-composer';
import { type AgentDraft, handoffAgentDraft, readAgentDraft, writeAgentDraft } from '../composer/agent-draft-storage';
import type { ReasoningEffort } from '../composer/effort-options';
import {
  clearFrozenRequest,
  movePendingMessage,
  type PendingMessage,
  pendingStorageScope,
  readPendingMessages,
  removePendingMessage,
  replacePendingMessage,
  writePendingMessage,
} from '../runtime/pending-messages';
import type { usePersonalAgent } from '../runtime/use-personal-agent';

type SubmissionAgent = Pick<
  ReturnType<typeof usePersonalAgent>,
  'origin' | 'owner' | 'snapshot' | 'conversationId' | 'create' | 'send' | 'pendingCreate' | 'hasPendingCreate'
>;

export function useConversationSubmissions(
  agent: SubmissionAgent,
  composerScope: string,
  initialSelection: Parameters<SubmissionAgent['create']>[0],
) {
  const messages = agent.snapshot?.messages;
  const creating = useRef(false);
  const [draftSyncSeq, setDraftSyncSeq] = useState(0);
  const baseComposerScope = JSON.stringify([agent.origin, agent.owner]);
  const composerSessionRef = useRef<{
    baseScope: string;
    conversationId: string | null;
    createdId: string | null;
    seq: number;
  }>({
    baseScope: baseComposerScope,
    conversationId: agent.conversationId ?? null,
    createdId: null,
    seq: 0,
  });
  const currentConversationId = agent.conversationId ?? null;
  const session = composerSessionRef.current;
  if (session.baseScope !== baseComposerScope || session.conversationId !== currentConversationId) {
    // The first successful send binds the existing composer to its new server conversation.
    if (
      session.baseScope === baseComposerScope &&
      session.conversationId === null &&
      currentConversationId !== null &&
      session.createdId === currentConversationId
    ) {
      session.conversationId = currentConversationId;
      session.createdId = null;
    } else {
      composerSessionRef.current = {
        baseScope: baseComposerScope,
        conversationId: currentConversationId,
        createdId: null,
        seq: session.seq + 1,
      };
    }
  }
  const composerSessionKey = `${baseComposerScope}:${composerSessionRef.current.seq}`;

  const [pendingByScope, setPendingByScope] = useState<Record<string, PendingMessage[]>>(() => ({
    [composerScope]: readPendingMessages(composerScope),
  }));
  const pendingRef = useRef(pendingByScope);
  pendingRef.current = pendingByScope;

  function pendingFor(scope: string): PendingMessage[] {
    return pendingRef.current[scope] ?? readPendingMessages(scope);
  }
  function changePending(scope: string, update: (entries: PendingMessage[]) => PendingMessage[]) {
    const before = pendingFor(scope);
    const next = update(before);
    for (const item of next) {
      const previous = before.find(value => value.operationId === item.operationId);
      if (!previous || JSON.stringify(previous) !== JSON.stringify(item)) writePendingMessage(scope, item);
    }
    for (const item of before) {
      if (!next.some(value => value.operationId === item.operationId)) removePendingMessage(scope, item.operationId);
    }
    const nextState = { ...pendingRef.current, [scope]: next };
    pendingRef.current = nextState;
    setPendingByScope(nextState);
  }
  useEffect(() => {
    setPendingByScope(current =>
      composerScope in current ? current : { ...current, [composerScope]: readPendingMessages(composerScope) },
    );
  }, [composerScope]);
  useEffect(() => {
    const refresh = (event: StorageEvent) => {
      if (event.key === null) {
        const fresh = { [composerScope]: readPendingMessages(composerScope) };
        pendingRef.current = fresh;
        setPendingByScope(fresh);
        return;
      }
      const changedScope = pendingStorageScope(event.key);
      if (changedScope === null) return;
      setPendingByScope(current => {
        const next = { ...current };
        if (changedScope === composerScope) {
          next[changedScope] = readPendingMessages(changedScope);
        } else {
          delete next[changedScope];
        }
        pendingRef.current = next;
        return next;
      });
    };
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, [composerScope]);
  const pendingMessages = pendingByScope[composerScope] ?? [];
  const observedOperations = useMemo(
    () =>
      new Set(
        (messages ?? []).flatMap(message => {
          const operation = 'operationId' in message ? message.operationId : undefined;
          return message.role === 'user' && typeof operation === 'string' ? [operation] : [];
        }),
      ),
    [messages],
  );
  const visiblePending = useMemo(
    () => pendingMessages.filter(item => !observedOperations.has(item.operationId)),
    [pendingMessages, observedOperations],
  );
  useEffect(() => {
    if (!pendingMessages.some(item => observedOperations.has(item.operationId))) return;
    try {
      for (const item of pendingMessages)
        if (observedOperations.has(item.operationId)) clearFrozenRequest(composerScope, item.operationId);
      changePending(composerScope, items => items.filter(item => !observedOperations.has(item.operationId)));
    } catch {
      /* An observed message remains hidden even if storage is unavailable. */
    }
  }, [composerScope, messages, pendingByScope]);
  function setPendingStatus(
    scope: string,
    operationId: string,
    status: PendingMessage['status'],
    expected?: PendingMessage,
  ): PendingMessage | null {
    const items = pendingFor(scope);
    const current = expected ?? items.find(item => item.operationId === operationId);
    if (!current) return null;
    const next = { ...current, status };
    let saved: boolean;
    try {
      saved = replacePendingMessage(scope, current, next);
    } catch {
      if (status !== 'sending') {
        // Stored "sending" records are also restored as unconfirmed after reopening.
        pendingRef.current = {
          ...pendingRef.current,
          [scope]: items.map(item =>
            JSON.stringify(item) === JSON.stringify(current) ? { ...item, status: 'unconfirmed' } : item,
          ),
        };
        setPendingByScope(pendingRef.current);
      }
      return null;
    }
    pendingRef.current = {
      ...pendingRef.current,
      [scope]: saved ? items.map(item => (item.operationId === operationId ? next : item)) : readPendingMessages(scope),
    };
    setPendingByScope(pendingRef.current);
    return saved ? next : null;
  }
  function movePending(from: string, to: string, entry: PendingMessage): boolean {
    if (!movePendingMessage(from, to, entry)) return false;
    pendingRef.current = {
      ...pendingRef.current,
      [from]: pendingFor(from).filter(item => item.operationId !== entry.operationId),
      [to]: [...pendingFor(to).filter(item => item.operationId !== entry.operationId), entry],
    };
    setPendingByScope(pendingRef.current);
    return true;
  }
  function stageMessage(operationId: string, content: string, options?: SendOptions, draft?: AgentDraft): boolean {
    if (!agent.owner) return false;
    try {
      const createsTask =
        !options?.steer && (!options?.action || options.action === 'auto' || options.action === 'new_task');
      const timeZone = createsTask ? Intl.DateTimeFormat().resolvedOptions().timeZone : undefined;
      const submitted = timeZone ? { ...options, executionInputs: { ...options?.executionInputs, timeZone } } : options;
      changePending(composerScope, entries =>
        entries.some(item => item.operationId === operationId)
          ? entries
          : [
              ...entries,
              {
                operationId,
                content,
                options: submitted,
                draft,
                status: 'sending',
                createdAt: new Date().toISOString(),
              },
            ],
      );
      return true;
    } catch {
      return false;
    }
  }
  async function sendStaged(operationId: string) {
    if (!agent.conversationId && creating.current) return false;
    let pendingScope = composerScope;
    const request = setPendingStatus(composerScope, operationId, 'sending');
    if (!request) return false;
    const { content, options } = request;

    let outcome: boolean | 'rejected' = false;
    if (!agent.conversationId) creating.current = true;
    try {
      if (agent.conversationId) {
        outcome = await agent.send(operationId, content, options);
      } else {
        const sourceSession = composerSessionRef.current;
        const effectiveSelection = agent.pendingCreate ? agent.pendingCreate.initialModelSelection : initialSelection;
        const draftApprovalMode =
          agent.pendingCreate?.initialApprovalMode ??
          ('approvalMode' in agent && (agent.approvalMode === 'bypass' || agent.approvalMode === 'default')
            ? agent.approvalMode
            : undefined);
        const draftReasoningEffort =
          agent.pendingCreate?.initialReasoningEffort ??
          ('reasoningEffort' in agent && typeof agent.reasoningEffort === 'string'
            ? (agent.reasoningEffort as ReasoningEffort)
            : undefined);
        const createdId = await agent.create(
          effectiveSelection,
          id => {
            if (composerSessionRef.current !== sourceSession) return false;
            const targetScope = JSON.stringify([agent.origin, agent.owner, id]);
            if (
              !handoffAgentDraft(composerScope, targetScope, () => movePending(composerScope, targetScope, request))
            ) {
              return false;
            }
            pendingScope = targetScope;
            sourceSession.createdId = id;
            return true;
          },
          draftApprovalMode,
          ...(draftReasoningEffort ? [draftReasoningEffort] : []),
        );
        if (createdId) {
          const nextOptions = options ? { ...options, expectedSelectionRevision: undefined } : undefined;
          outcome = await agent.send(operationId, content, nextOptions, createdId);
        } else if (!agent.hasPendingCreate()) {
          outcome = 'rejected';
        }
      }
    } catch {
      /* Keep the durable message available for retry. */
    } finally {
      if (!agent.conversationId) creating.current = false;
    }
    setPendingStatus(
      pendingScope,
      operationId,
      outcome === true ? 'accepted' : outcome === 'rejected' ? 'rejected' : 'unconfirmed',
      request,
    );
    return outcome;
  }
  function editRejected(pending: PendingMessage) {
    const current = readAgentDraft(composerScope);
    if (current.text.trim() || current.operationId || current.options?.outputContext) {
      notify({
        topic: 'agent-edit-rejected-blocked',
        message: '当前输入框已有草稿，请先清空或发送后再编辑重发',
        tone: 'error',
      });
      return;
    }
    const { operationId: _operationId, ...editable } = pending.draft ?? {
      text: pending.content,
      options: pending.options,
    };
    try {
      clearFrozenRequest(composerScope, pending.operationId);
      writeAgentDraft(composerScope, editable);
      changePending(composerScope, items => items.filter(item => item.operationId !== pending.operationId));
      setDraftSyncSeq(value => value + 1);
    } catch {
      /* Keep the rejected message for recovery. */
    }
  }
  return { visiblePending, composerSessionKey, draftSyncSeq, stageMessage, sendStaged, editRejected };
}
