import type { BackendComponents } from '@dontskb/api-client';
import { cn } from '@dontskb/ui/kit/cn';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { AlertCircle, Clock } from 'lucide-react';
import { useMemo } from 'react';
import type { AgentInsertMode } from '../../editor/selection/ask-agent-context';
import { resolveModelSettingsHref } from '../composer/agent-draft-storage';
import { submissionReferences } from '../composer/submission-references';
import { Button } from '../cuelark/button';
import { conversationArrival } from '../cuelark/conversation';
import { Message, MessageContent } from '../cuelark/message';
import { CompactionSummaryDivider } from '../messages/compaction-summary-divider';
import type { AgentDelegatedTask } from '../messages/delegated-task-meta';
import { MemoryUpdatePill } from '../messages/memory-update-pill';
import { SentReferences } from '../messages/sent-references';
import { StandaloneMessageRow } from '../messages/standalone-message';
import { TaskRow } from '../messages/task-row';
import { AgentInternalLink } from '../navigation';
import type { PendingMessage } from '../runtime/pending-messages';
import type {
  ConversationMessage,
  MemoryUpdateEvent,
  PersonalTask,
  WorkRef,
  WorkRefSummary,
} from '../runtime/task-stream';
import type { usePersonalAgent } from '../runtime/use-personal-agent';
import type { WorkspaceOutputSelection } from '../workspace/workspace-types';
import type { ConversationFocusTarget } from './conversation-location';
import { canEditLatestTask, collectSupersededTaskIds } from './latest-task-edit';
import type { useConversationTimeline } from './use-conversation-timeline';

type TimelineEntry = ReturnType<typeof useConversationTimeline>['timelineEntries'][number];

export interface ConversationTimelineListProps {
  agent: ReturnType<typeof usePersonalAgent>;
  composerScope: string;
  timelineEntries: TimelineEntry[];
  tasks: PersonalTask[];
  referencesByKey: Map<string, WorkRefSummary>;
  triggerMessages: Map<string, ConversationMessage>;
  hasActiveRunningTask: boolean;
  withdrawingTaskId?: string | undefined;
  focusTarget?: ConversationFocusTarget | undefined;
  activeDelegatedTask?: { taskId: string; childId: string } | null | undefined;
  activeWorkspaceOutput?: WorkspaceOutputSelection | null | undefined;
  hasActiveSelection?: boolean | undefined;
  currentDocument?: { id: string; title: string; revision: number } | undefined;
  selectionTriggerDocId?: string | undefined;
  selectionOrigin: { documentId: string; countAtSubmit: number; taskId?: string } | null;
  hasOpenWorkspaceOutput: boolean;
  hasOpenWorkspaceFiles: boolean;
  hasOpenWorkspaceFile: boolean;
  hasOpenWorkspaceTrace: boolean;
  hasOpenDelegatedTask: boolean;
  hasInsertToDocument: boolean;
  hasCreatePageFromAnswer: boolean;
  hasQuickVisualFollowUp?: boolean | undefined;
  quickVisualBusy?: boolean | undefined;
  hasBeforeConfirm: boolean;
  onOpenWorkspaceOutput: (selection: WorkspaceOutputSelection) => void;
  onOpenWorkspaceFiles: (taskId: string) => void;
  onOpenWorkspaceFile: (taskId: string, filePath: string) => void;
  onOpenWorkspaceTrace: (taskId: string) => void;
  onOpenDelegatedTask: (taskId: string, childId: string) => void;
  onOpenWorkRef: (ref: WorkRef) => void;
  onSendStaged: (operationId: string) => Promise<unknown>;
  onEditPending: (pending: PendingMessage) => void | Promise<void>;
  onDiscardPending: (operationId: string) => void;
  onCancelTask: (task: PersonalTask) => Promise<void>;
  onRetryDelegatedTask: (task: PersonalTask, child: AgentDelegatedTask) => void;
  onModifyOutput: (
    taskId: string,
    output: BackendComponents['schemas']['AgentWorkspaceOutput'],
    rework?: boolean,
  ) => void;
  onInsertToDocument: (markdown: string, mode: AgentInsertMode) => void | Promise<void>;
  onCreatePageFromAnswer: (markdown: string) => void | Promise<void>;
  onQuickVisualFollowUp?: ((prompt: string) => void | Promise<unknown>) | undefined;
  onBeforeConfirm: (id: string) => Promise<boolean>;
  onRestartCapture: (task: PersonalTask, providedText?: string) => Promise<void>;
  onReadCaptureText: (captureId: string) => Promise<string>;
  onAdjust: (task: PersonalTask, text: string) => void;
  hasPendingLocal?: boolean | undefined;
  onEditLatestTask?: ((task: PersonalTask) => void) | undefined;
}

export function ConversationTimelineList({
  agent,
  composerScope,
  timelineEntries,
  tasks,
  referencesByKey,
  triggerMessages,
  hasActiveRunningTask,
  withdrawingTaskId,
  focusTarget,
  activeDelegatedTask,
  activeWorkspaceOutput,
  hasActiveSelection,
  currentDocument,
  selectionTriggerDocId,
  selectionOrigin,
  hasOpenWorkspaceOutput,
  hasOpenWorkspaceFiles,
  hasOpenWorkspaceFile,
  hasOpenWorkspaceTrace,
  hasOpenDelegatedTask,
  hasInsertToDocument,
  hasCreatePageFromAnswer,
  hasQuickVisualFollowUp = false,
  quickVisualBusy = false,
  hasBeforeConfirm,
  onOpenWorkspaceOutput,
  onOpenWorkspaceFiles,
  onOpenWorkspaceFile,
  onOpenWorkspaceTrace,
  onOpenDelegatedTask,
  onOpenWorkRef,
  onSendStaged,
  onEditPending,
  onDiscardPending,
  onCancelTask,
  onRetryDelegatedTask,
  onModifyOutput,
  onInsertToDocument,
  onCreatePageFromAnswer,
  onQuickVisualFollowUp,
  onBeforeConfirm,
  onRestartCapture,
  onReadCaptureText,
  onAdjust,
  hasPendingLocal = false,
  onEditLatestTask,
}: ConversationTimelineListProps) {
  const renderedTaskIdsKey = timelineEntries
    .filter((entry): entry is Extract<TimelineEntry, { kind: 'task' }> => entry.kind === 'task')
    .map(entry => entry.task.id)
    .join('\0');

  const supersededTaskIds = useMemo(() => collectSupersededTaskIds(tasks), [tasks]);

  const { memoryUpdatesByTaskId, unattachedMemoryUpdates } = useMemo(() => {
    const byTask = new Map<string, MemoryUpdateEvent[]>();
    const unattached: MemoryUpdateEvent[] = [];
    const events = agent.snapshot?.memoryUpdates;
    if (!events?.length) return { memoryUpdatesByTaskId: byTask, unattachedMemoryUpdates: unattached };
    const renderedTaskIds = renderedTaskIdsKey ? renderedTaskIdsKey.split('\0') : [];
    const renderedTaskIdSet = new Set(renderedTaskIds);
    const lastRenderedTaskId = renderedTaskIds.length > 0 ? renderedTaskIds[renderedTaskIds.length - 1]! : null;
    for (const event of events) {
      if (!event.items?.length) continue;
      if (event.taskId && supersededTaskIds.has(event.taskId)) continue;
      const targetTaskId = event.taskId && renderedTaskIdSet.has(event.taskId) ? event.taskId : lastRenderedTaskId;
      if (targetTaskId) {
        const list = byTask.get(targetTaskId);
        if (list) list.push(event);
        else byTask.set(targetTaskId, [event]);
      } else {
        unattached.push(event);
      }
    }
    return { memoryUpdatesByTaskId: byTask, unattachedMemoryUpdates: unattached };
  }, [agent.snapshot?.memoryUpdates, renderedTaskIdsKey, supersededTaskIds]);

  return (
    <>
      {timelineEntries.map((entry, entryIndex) =>
        entry.kind === 'pending' ? (
          <div
            key={`pending:${entry.id}`}
            data-row-key={entry.id}
            className="mb-4 flex min-w-0 flex-col items-end gap-1"
          >
            <Message from="user" className={cn('w-full', entry.pending.status === 'sending' && conversationArrival)}>
              <MessageContent
                className={cn(
                  'whitespace-pre-wrap break-words [overflow-wrap:anywhere]',
                  entry.pending.status === 'sending' && 'opacity-80',
                )}
              >
                {entry.pending.content}
              </MessageContent>
            </Message>
            <SentReferences references={submissionReferences(entry.pending.options)} open={onOpenWorkRef} />
            {entry.pending.status === 'sending' || entry.pending.status === 'accepted' ? (
              <>
                <span role="status" className="sr-only">
                  {entry.pending.status === 'sending' ? '发送中…' : '已发送'}
                </span>
                {hasActiveRunningTask && !entry.pending.options?.steer ? (
                  <span title="等待当前任务完成后继续" className="inline-flex items-center text-kb-fg-faint">
                    <Clock aria-hidden className="size-3.5" />
                    <span className="sr-only">排队等待发送</span>
                  </span>
                ) : entryIndex === timelineEntries.length - 1 ? (
                  <Spinner label="Agent 正在响应" className="mt-1 self-start text-kb-amber" />
                ) : null}
              </>
            ) : (
              <div className="mt-0.5 flex max-w-[85%] flex-col items-end gap-1.5 text-xs" role="status">
                <div className="inline-flex items-start gap-1.5 rounded-kb-tile bg-kb-danger-tint/85 px-3 py-1.5 text-kb-danger">
                  <AlertCircle aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                  <span className="min-w-0 break-words leading-relaxed [overflow-wrap:anywhere]">
                    {entry.pending.status === 'unconfirmed'
                      ? `发送未确认 · ${entry.pending.errorReason ?? '未能确认是否送达'}`
                      : `发送失败 · ${entry.pending.errorReason ?? '服务器未受理此次发送'}`}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-1">
                  {entry.pending.status === 'unconfirmed' ? (
                    <>
                      <Button
                        type="button"
                        size="xs"
                        variant="secondary"
                        onClick={() => void onSendStaged(entry.pending.operationId)}
                      >
                        重试
                      </Button>
                      <Button type="button" size="xs" variant="ghost" onClick={() => void onEditPending(entry.pending)}>
                        编辑
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        className="text-kb-fg-muted hover:text-kb-danger"
                        onClick={() => onDiscardPending(entry.pending.operationId)}
                      >
                        删除
                      </Button>
                    </>
                  ) : (
                    <>
                      {entry.pending.actionHint === 'model_settings' && (
                        <Button size="xs" variant="secondary" asChild>
                          <AgentInternalLink href={resolveModelSettingsHref()}>配置模型</AgentInternalLink>
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="xs"
                        variant={entry.pending.actionHint === 'model_settings' ? 'ghost' : 'secondary'}
                        onClick={() => void onEditPending(entry.pending)}
                      >
                        编辑重发
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        className="text-kb-fg-muted hover:text-kb-danger"
                        onClick={() => onDiscardPending(entry.pending.operationId)}
                      >
                        删除
                      </Button>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : entry.kind === 'message' && entry.message.kind === 'compaction_summary' ? (
          <CompactionSummaryDivider key={`msg:${entry.id}`} message={entry.message} />
        ) : entry.kind === 'message' ? (
          <StandaloneMessageRow
            key={`msg:${entry.id}`}
            message={entry.message}
            referencesByKey={referencesByKey}
            isLatest={entryIndex === timelineEntries.length - 1}
            onOpenWorkRef={onOpenWorkRef}
          />
        ) : (
          <TaskRow
            key={JSON.stringify([composerScope, entry.task.id])}
            schedules={agent.schedulesByTask?.get(entry.task.id)}
            changeSchedule={agent.changeSchedule}
            task={entry.task}
            triggerMessage={triggerMessages.get(entry.task.id)}
            onOpenWorkspaceOutput={hasOpenWorkspaceOutput ? onOpenWorkspaceOutput : undefined}
            onOpenWorkspaceFiles={hasOpenWorkspaceFiles ? onOpenWorkspaceFiles : undefined}
            onOpenWorkspaceFile={hasOpenWorkspaceFile ? onOpenWorkspaceFile : undefined}
            onOpenWorkspaceTrace={hasOpenWorkspaceTrace ? onOpenWorkspaceTrace : undefined}
            onOpenWorkRef={onOpenWorkRef}
            references={agent.snapshot?.references}
            focusedProposalId={focusTarget && focusTarget.taskId === entry.task.id ? focusTarget.proposalId : undefined}
            onOpenDelegatedTask={hasOpenDelegatedTask ? onOpenDelegatedTask : undefined}
            activeDelegatedTask={activeDelegatedTask?.taskId === entry.task.id ? activeDelegatedTask : undefined}
            onCancelDelegatedTask={agent.cancelDelegatedTask}
            onRetryDelegatedTask={onRetryDelegatedTask}
            onModifyOutput={onModifyOutput}
            onInsertToDocument={hasInsertToDocument ? onInsertToDocument : undefined}
            onCreatePageFromAnswer={hasCreatePageFromAnswer ? onCreatePageFromAnswer : undefined}
            onQuickVisualFollowUp={hasQuickVisualFollowUp ? onQuickVisualFollowUp : undefined}
            canReplaceSelection={Boolean(
              hasActiveSelection ||
                (entry.taskIndex === tasks.length - 1 &&
                  currentDocument?.id &&
                  selectionTriggerDocId === currentDocument.id &&
                  selectionOrigin &&
                  selectionOrigin.documentId === currentDocument.id &&
                  (!selectionOrigin.taskId || selectionOrigin.taskId === entry.task.id)),
            )}
            activeWorkspaceOutput={activeWorkspaceOutput?.taskId === entry.task.id ? activeWorkspaceOutput : undefined}
            isLatest={entryIndex === timelineEntries.length - 1}
            busy={agent.busy || quickVisualBusy || entry.task.id === withdrawingTaskId}
            cancel={onCancelTask}
            action={agent.taskAction}
            material={agent.material}
            pendingEdit={agent.pendingEdit}
            proposalApi={agent.proposalApi}
            approvalScope={agent.approvalScope}
            refreshAfterWrite={agent.refreshAfterWrite}
            beforeConfirm={hasBeforeConfirm ? onBeforeConfirm : undefined}
            onRestartCapture={entry.task.workflow?.captureId ? onRestartCapture : undefined}
            onReadCaptureText={entry.task.workflow?.captureId ? onReadCaptureText : undefined}
            onAdjust={onAdjust}
            memoryUpdates={memoryUpdatesByTaskId.get(entry.task.id)}
            onMemoryRevoked={agent.markMemoryRevoked}
            canEditLatest={Boolean(onEditLatestTask) && canEditLatestTask(agent.snapshot, entry.task, hasPendingLocal)}
            onEditLatestTask={onEditLatestTask}
          />
        ),
      )}
      {unattachedMemoryUpdates.length > 0 && (
        <div className="mb-4 flex min-w-0 items-center">
          <MemoryUpdatePill
            events={unattachedMemoryUpdates}
            revokeMemory={agent.proposalApi?.revokeMemory}
            onRevoked={agent.markMemoryRevoked}
          />
        </div>
      )}
    </>
  );
}
