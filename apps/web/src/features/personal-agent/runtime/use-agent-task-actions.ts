import { BackendApiError, type BackendComponents } from '@dontskb/api-client';
import type { QueryClient, UseQueryResult } from '@tanstack/react-query';
import { type Dispatch, type MutableRefObject, type SetStateAction, useCallback } from 'react';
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
import { type ActionOutcome, definitelyRejected } from './operation-outcome';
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
  selection: MutableRefObject<string | null>;
  currentScope: MutableRefObject<{ key: string; generation: number; action: number }>;
  inFlightTarget: MutableRefObject<string | null>;
  scopedErrorOwner: MutableRefObject<string | null>;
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
  modelFlight: MutableRefObject<ModelFlightState | null>;
  pendingModel: SelectionMutation | undefined;
  defaultBinding: MutableRefObject<{ scope: string; generation: number } | null>;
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
          (id === conversationId ? conversation?.approvalMode : conversations?.find(c => c.id === id)?.approvalMode) ===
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
      selection,
      inFlightTarget,
      scopedErrorOwner,
      setBusy,
      setError,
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
