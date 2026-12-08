import { useEffect, useMemo, useRef, useState } from 'react';
import { confirmAction } from '../../../ui/confirm-action';
import { notify } from '../../../ui/notifications';
import type { SendOptions } from '../composer/agent-composer';
import { type AgentDraft, handoffAgentDraft, readAgentDraft, writeAgentDraft } from '../composer/agent-draft-storage';
import type { ReasoningEffort } from '../composer/effort-options';
import {
  classifyMessageSendFailure,
  type MessageSendFailure,
  type SendFailureActionHint,
  type SendMessageResult,
} from '../runtime/operation-outcome';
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

interface PendingFailureMeta {
  errorReason?: string | undefined;
  errorCode?: string | undefined;
  actionHint?: SendFailureActionHint | undefined;
}

function buildUpdatedPending(
  current: PendingMessage,
  status: PendingMessage['status'],
  failure?: PendingFailureMeta,
): PendingMessage {
  const { errorReason: _r, errorCode: _c, actionHint: _h, ...base } = current;
  if (status === 'sending' || status === 'accepted') {
    return { ...base, status };
  }
  return {
    ...base,
    status,
    ...(failure?.errorReason ? { errorReason: failure.errorReason } : {}),
    ...(failure?.errorCode ? { errorCode: failure.errorCode } : {}),
    ...(failure?.actionHint ? { actionHint: failure.actionHint } : {}),
  };
}

function normalizeSendResult(raw: SendMessageResult | boolean | 'rejected'): SendMessageResult {
  if (typeof raw === 'object' && raw !== null && 'ok' in raw) return raw;
  if (raw === true) return { ok: true };
  if (raw === 'rejected') return { ok: false, status: 'rejected', reason: '服务器未受理此次发送' };
  return { ok: false, status: 'unconfirmed', reason: '未能确认是否送达，可重试核实' };
}

type SubmissionAgent = Pick<
  ReturnType<typeof usePersonalAgent>,
  'origin' | 'owner' | 'snapshot' | 'conversationId' | 'create' | 'send' | 'pendingCreate' | 'hasPendingCreate'
>;

function stripReplaceTask(draft: AgentDraft): AgentDraft {
  if (!draft.options?.replaceTask) return draft;
  const { replaceTask: _cleared, ...restOptions } = draft.options;
  return {
    ...draft,
    options: Object.values(restOptions).some(value => value !== undefined) ? restOptions : undefined,
  };
}

function isComposerDraftEmpty(draft: AgentDraft): boolean {
  return !(
    draft.text.trim() ||
    draft.operationId ||
    draft.options?.outputContext ||
    draft.options?.documentDraft ||
    draft.options?.workflow ||
    draft.options?.targetRef ||
    draft.options?.contexts?.length ||
    draft.options?.captures?.length ||
    draft.selection ||
    draft.inputAssets?.length ||
    draft.selectedSkills?.length
  );
}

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
    failure?: PendingFailureMeta,
  ): PendingMessage | null {
    const items = pendingFor(scope);
    const current = expected ?? items.find(item => item.operationId === operationId);
    if (!current) return null;
    const next = buildUpdatedPending(current, status, failure);
    let saved: boolean;
    try {
      saved = replacePendingMessage(scope, current, next);
    } catch {
      if (status !== 'sending') {
        // Stored "sending" records are also restored as unconfirmed after reopening.
        pendingRef.current = {
          ...pendingRef.current,
          [scope]: items.map(item =>
            JSON.stringify(item) === JSON.stringify(current) ? buildUpdatedPending(item, 'unconfirmed', failure) : item,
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
  async function sendStaged(operationId: string): Promise<SendMessageResult> {
    if (!agent.conversationId && creating.current) {
      return { ok: false, status: 'unconfirmed', reason: '正在创建会话，请稍候重试' };
    }
    let pendingScope = composerScope;
    const request = setPendingStatus(composerScope, operationId, 'sending');
    if (!request) {
      return { ok: false, status: 'unconfirmed', reason: '未能确认是否送达，可重试核实' };
    }
    const { content, options } = request;

    let outcome: SendMessageResult = { ok: false, status: 'unconfirmed', reason: '未能确认是否送达，可重试核实' };
    if (!agent.conversationId) creating.current = true;
    try {
      if (agent.conversationId) {
        outcome = normalizeSendResult(await agent.send(operationId, content, options));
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
        let createFailure: MessageSendFailure | null = null;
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
          draftReasoningEffort,
          failure => {
            createFailure = failure;
          },
        );
        if (createdId) {
          const nextOptions = options ? { ...options, expectedSelectionRevision: undefined } : undefined;
          outcome = normalizeSendResult(await agent.send(operationId, content, nextOptions, createdId));
        } else if (createFailure) {
          const failure: MessageSendFailure = createFailure;
          outcome = {
            ok: false,
            status: failure.status,
            reason: failure.reason,
            ...(failure.code !== undefined ? { code: failure.code } : {}),
            ...(failure.actionHint !== undefined ? { actionHint: failure.actionHint } : {}),
          };
        } else if (!agent.hasPendingCreate()) {
          outcome = { ok: false, status: 'rejected', reason: '未能新建会话，请编辑后重发' };
        } else {
          outcome = { ok: false, status: 'unconfirmed', reason: '未能确认会话是否已创建，可重试核实' };
        }
      }
    } catch (caught) {
      const classified = classifyMessageSendFailure(caught, {
        steer: Boolean(options?.steer),
        replaceTask: Boolean(options?.replaceTask),
        documentDraftKind: options?.documentDraft?.request.kind,
        hasWorkflow: Boolean(options?.workflow),
      });
      outcome = {
        ok: false,
        status: classified.status,
        reason: classified.reason,
        ...(classified.code !== undefined ? { code: classified.code } : {}),
        ...(classified.actionHint !== undefined ? { actionHint: classified.actionHint } : {}),
      };
    } finally {
      if (!agent.conversationId) creating.current = false;
    }
    if (options?.replaceTask && !outcome.ok && outcome.status === 'rejected' && outcome.code === 'operation_conflict') {
      const currentDraft = readAgentDraft(pendingScope);
      if (isComposerDraftEmpty(currentDraft)) {
        const { operationId: _op, ...baseDraft } = request.draft ?? {
          text: request.content,
          options: request.options,
        };
        try {
          clearFrozenRequest(pendingScope, operationId);
          writeAgentDraft(pendingScope, stripReplaceTask(baseDraft));
          changePending(pendingScope, items => items.filter(item => item.operationId !== operationId));
          setDraftSyncSeq(value => value + 1);
          notify({
            topic: 'agent-replace-task-conflict',
            tone: 'error',
            message: outcome.reason,
          });
          return outcome;
        } catch {
          /* Fall through to keep the failed pending entry visible for recovery. */
        }
      }
    }
    setPendingStatus(
      pendingScope,
      operationId,
      outcome.ok ? 'accepted' : outcome.status,
      request,
      outcome.ok
        ? undefined
        : {
            errorReason: outcome.reason,
            errorCode: outcome.code,
            actionHint: outcome.actionHint,
          },
    );
    return outcome;
  }
  async function editPending(pending: PendingMessage) {
    const targetScope = composerScope;
    const current = readAgentDraft(targetScope);
    const hasDraft = Boolean(
      current.text.trim() ||
        current.operationId ||
        current.options?.outputContext ||
        current.options?.documentDraft ||
        current.options?.workflow ||
        current.selection ||
        current.inputAssets?.length ||
        current.selectedSkills?.length,
    );
    if (hasDraft) {
      const confirmed = await confirmAction('当前输入框已有未发送草稿，是否用这条消息覆盖？', {
        title: '恢复到输入框',
        confirmLabel: '覆盖草稿',
        cancelLabel: '保留当前草稿',
      });
      if (!confirmed) return;
      if (!pendingFor(targetScope).some(item => item.operationId === pending.operationId)) return;
    }
    const { operationId: _operationId, ...rawEditable } = pending.draft ?? {
      text: pending.content,
      options: pending.options,
    };
    const editable = pending.errorCode === 'operation_conflict' ? stripReplaceTask(rawEditable) : rawEditable;
    try {
      clearFrozenRequest(targetScope, pending.operationId);
      writeAgentDraft(targetScope, editable);
      changePending(targetScope, items => items.filter(item => item.operationId !== pending.operationId));
      setDraftSyncSeq(value => value + 1);
    } catch {
      /* Keep the pending message for recovery. */
    }
  }
  function discardPending(operationId: string) {
    const current = pendingFor(composerScope).find(item => item.operationId === operationId);
    if (!current) return;
    try {
      clearFrozenRequest(composerScope, operationId);
      changePending(composerScope, items => items.filter(item => item.operationId !== operationId));
    } catch {
      /* Keep the pending message intact if storage fails. */
      return;
    }
    if (current.status === 'unconfirmed') {
      notify({
        topic: 'agent-pending-discarded',
        tone: 'info',
        message: '已移除本地未确认消息；若服务端已受理，刷新后会同步显示',
      });
    }
  }
  return {
    visiblePending,
    composerSessionKey,
    draftSyncSeq,
    stageMessage,
    sendStaged,
    editPending,
    discardPending,
  };
}
