import { BackendApiError, type BackendComponents } from '@dontskb/api-client';
import type { QueryClient, UseQueryResult } from '@tanstack/react-query';
import { type Dispatch, type RefObject, type SetStateAction, useCallback } from 'react';
import { queryKeys } from '../../../app/query-keys';
import type { readAllModelCatalog } from '../../settings/model-catalog-snapshot';

type ModelCatalogSnapshot = Awaited<ReturnType<typeof readAllModelCatalog>>;

import type { ApprovalMode } from '../composer/agent-approval-control';
import type { SendOptions } from '../composer/agent-composer';
import { submissionReferences } from '../composer/submission-references';
import type { PersonalAgentApi } from '../personal-agent-api';
import {
  type AgentQueueAction,
  type PendingTaskActionRecord,
  queueActionStorageKey,
  readPendingEdit,
  readQueueAction,
  taskActionStorageKey,
} from './agent-storage';
import {
  type ActionOutcome,
  classifyMessageSendFailure,
  definitelyRejected,
  type SendMessageResult,
} from './operation-outcome';
import { clearFrozenRequest, readFrozenRequest, writeFrozenRequest } from './pending-messages';
import type { TaskSnapshot } from './task-stream';
import type { ModelFlightState, SelectionMutation } from './use-conversation-model';

type QueueTarget = { id: string; goalRevision: number };
type AgentConversation = BackendComponents['schemas']['AgentConversation'];

export interface AgentTaskActionsOptions {
  api: PersonalAgentApi;
  cache: QueryClient;
  origin: string;
  owner: string | undefined;
  selectionKey: string;
  conversationId: string | null;
  conversation: AgentConversation | undefined;
  conversations: AgentConversation[] | undefined;
  conversationsQueryKey: readonly unknown[];
  approvalMode: ApprovalMode;
  scopeGeneration: number;
  selection: RefObject<string | null>;
  currentScope: RefObject<{ key: string; generation: number; action: number }>;
  inFlightTarget: RefObject<string | null>;
  scopedErrorOwner: RefObject<string | null>;
  beginAction: () => () => boolean;
  inOrder: <T>(key: string, action: () => Promise<T>) => Promise<T>;
  setBusy: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string | null>>;
  setReconnect: Dispatch<SetStateAction<number>>;
  setSnapshot: Dispatch<SetStateAction<TaskSnapshot | null>>;
  recordMessageOverlay: (
    scope: string,
    operationId: string,
    receipt: BackendComponents['schemas']['AgentMessageAccepted'],
  ) => void;
  modelFlight: RefObject<ModelFlightState | null>;
  pendingModel: SelectionMutation | undefined;
  defaultBinding: RefObject<{ scope: string; generation: number } | null>;
  catalog: UseQueryResult<ModelCatalogSnapshot, Error>;
  conversationModel: UseQueryResult<BackendComponents['schemas']['AgentConversationModel'] | null, Error>;
}

export function useAgentTaskActions({
  api,
  cache,
  origin,
  owner,
  selectionKey,
  conversationId,
  conversation,
  conversations,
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
}: AgentTaskActionsOptions) {
  const send = useCallback(
    async (
      operationId: string,
      goal: string,
      options?: SendOptions,
      targetConversationId?: string,
    ): Promise<SendMessageResult> => {
      const id = targetConversationId ?? conversationId;
      if (!id) {
        return { ok: false, status: 'unconfirmed', reason: '会话尚未就绪，未能确认是否送达' };
      }
      const isCurrentAction = beginAction();
      const isOwned = () => (targetConversationId ? selection.current === id : isCurrentAction());
      if (targetConversationId) inFlightTarget.current = id;
      scopedErrorOwner.current = null;
      setBusy(true);
      const requestScope = JSON.stringify([origin, owner, id]);
      try {
        const targetRef = options?.targetRef;
        const documentDraft = options?.documentDraft?.request;
        const contextRefs = options?.workflow
          ? []
          : submissionReferences(options)
              .filter(item => item.purpose === 'context')
              .map(item => item.ref);
        const liveConversations = cache.getQueryData?.<AgentConversation[]>(conversationsQueryKey) ?? conversations;
        const matchedApprovalMode =
          id === conversationId
            ? (conversation?.approvalMode ?? liveConversations?.find(c => c.id === id)?.approvalMode)
            : liveConversations?.find(c => c.id === id)?.approvalMode;
        const expectedApprovalMode: ApprovalMode =
          matchedApprovalMode === 'bypass' || matchedApprovalMode === 'default'
            ? matchedApprovalMode
            : id === conversationId || conversationId === null
              ? approvalMode
              : 'default';
        const replaceTask = options?.replaceTask;
        const body: BackendComponents['schemas']['AgentPostMessageRequest'] = options?.steer
          ? {
              operationId,
              content: goal,
              action: 'steer',
              targetTaskId: options.steer.id,
              expectedGoalRevision: options.steer.goalRevision,
              ...(options.executionInputs?.readOnly ? { executionInputs: { readOnly: true } } : {}),
              expectedApprovalMode,
              rework: false,
            }
          : {
              operationId,
              content: goal,
              action: documentDraft || replaceTask ? 'new_task' : (options?.action ?? 'auto'),
              expectedApprovalMode,
              rework: Boolean(options?.rework),
              ...(replaceTask
                ? {
                    replaceTaskId: replaceTask.id,
                    replaceTaskRevision: replaceTask.goalRevision,
                  }
                : {}),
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
            (receipt?.resolution === 'task_created' || receipt?.resolution === 'task_replaced') &&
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
        return { ok: true };
      } catch (failure) {
        const classified = classifyMessageSendFailure(failure, {
          steer: Boolean(options?.steer),
          replaceTask: Boolean(options?.replaceTask),
          documentDraftKind: options?.documentDraft?.request.kind,
          hasWorkflow: Boolean(options?.workflow),
        });
        if (isOwned()) {
          if (classified.reloadModels) {
            void catalog.refetch();
            void conversationModel.refetch();
          }
          if (classified.invalidateConversations) {
            void cache.invalidateQueries({ queryKey: conversationsQueryKey });
          }
          if (options?.replaceTask && classified.code === 'operation_conflict') {
            setReconnect(value => value + 1);
          }
        }
        return {
          ok: false,
          status: classified.status,
          reason: classified.reason,
          ...(classified.code !== undefined ? { code: classified.code } : {}),
          ...(classified.actionHint !== undefined ? { actionHint: classified.actionHint } : {}),
        };
      } finally {
        if (targetConversationId && inFlightTarget.current === id) inFlightTarget.current = null;
        if (isOwned()) setBusy(false);
      }
    },
    [
      conversationId,
      beginAction,
      selection,
      inFlightTarget,
      scopedErrorOwner,
      setBusy,
      origin,
      owner,
      conversation?.approvalMode,
      conversations,
      approvalMode,
      modelFlight,
      scopeGeneration,
      selectionKey,
      currentScope,
      api,
      cache,
      inOrder,
      pendingModel,
      defaultBinding,
      recordMessageOverlay,
      conversationsQueryKey,
      catalog,
      conversationModel,
      setReconnect,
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
    [api, beginAction, setBusy, setError, setReconnect],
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
    [api, conversationId, currentScope, scopeGeneration, setSnapshot],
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
    [api, beginAction, origin, owner, selection, setBusy, setError, setReconnect],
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
    [api, origin, owner, currentScope, setReconnect, cache, conversationsQueryKey],
  );

  const pendingEdit = useCallback(
    (task: { id: string; goalRevision: number }): string | null => readPendingEdit(origin, owner, task),
    [origin, owner],
  );

  return {
    send,
    cancel,
    cancelDelegatedTask,
    taskAction,
    pendingEdit,
    taskQueueAction,
    pendingQueueAction,
  };
}
