import type { BackendComponents } from '@dontskb/api-client';
import { cn } from '@dontskb/ui/kit/cn';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { Clock } from 'lucide-react';
import type { AgentInsertMode } from '../../editor/selection/ask-agent-context';
import { submissionReferences } from '../composer/submission-references';
import { Message, MessageContent } from '../cuelark/message';
import { CompactionSummaryDivider } from '../messages/compaction-summary-divider';
import type { AgentDelegatedTask } from '../messages/delegated-task-meta';
import { SentReferences } from '../messages/sent-references';
import { StandaloneMessageRow } from '../messages/standalone-message';
import { TaskRow } from '../messages/task-row';
import type { PendingMessage } from '../runtime/pending-messages';
import type { ConversationMessage, PersonalTask, WorkRef, WorkRefSummary } from '../runtime/task-stream';
import type { usePersonalAgent } from '../runtime/use-personal-agent';
import type { WorkspaceOutputSelection } from '../workspace/workspace-types';
import type { ConversationFocusTarget } from './conversation-location';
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
  hasBeforeConfirm: boolean;
  onOpenWorkspaceOutput: (selection: WorkspaceOutputSelection) => void;
  onOpenWorkspaceFiles: (taskId: string) => void;
  onOpenWorkspaceFile: (taskId: string, filePath: string) => void;
  onOpenWorkspaceTrace: (taskId: string) => void;
  onOpenDelegatedTask: (taskId: string, childId: string) => void;
  onOpenWorkRef: (ref: WorkRef) => void;
  onSendStaged: (operationId: string) => Promise<unknown>;
  onEditRejected: (pending: PendingMessage) => void;
  onCancelTask: (task: PersonalTask) => Promise<void>;
  onRetryDelegatedTask: (task: PersonalTask, child: AgentDelegatedTask) => void;
  onModifyOutput: (
    taskId: string,
    output: BackendComponents['schemas']['AgentWorkspaceOutput'],
    rework?: boolean,
  ) => void;
  onInsertToDocument: (markdown: string, mode: AgentInsertMode) => void | Promise<void>;
  onCreatePageFromAnswer: (markdown: string) => void | Promise<void>;
  onBeforeConfirm: (id: string) => Promise<boolean>;
  onRestartCapture: (task: PersonalTask, providedText?: string) => Promise<void>;
  onReadCaptureText: (captureId: string) => Promise<string>;
  onAdjust: (task: PersonalTask, text: string) => void;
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
  hasBeforeConfirm,
  onOpenWorkspaceOutput,
  onOpenWorkspaceFiles,
  onOpenWorkspaceFile,
  onOpenWorkspaceTrace,
  onOpenDelegatedTask,
  onOpenWorkRef,
  onSendStaged,
  onEditRejected,
  onCancelTask,
  onRetryDelegatedTask,
  onModifyOutput,
  onInsertToDocument,
  onCreatePageFromAnswer,
  onBeforeConfirm,
  onRestartCapture,
  onReadCaptureText,
  onAdjust,
}: ConversationTimelineListProps) {
  return (
    <>
      {timelineEntries.map((entry, entryIndex) =>
        entry.kind === 'pending' ? (
          <div
            key={`pending:${entry.id}`}
            data-row-key={entry.id}
            className="mb-4 flex min-w-0 flex-col items-end gap-1"
          >
            <Message from="user" className="w-full">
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
              <div className="flex items-center gap-2 text-xs text-kb-danger" role="status">
                {entry.pending.status === 'rejected' ? '发送被拒绝，请检查后重新输入' : '发送结果未确认'}
                {entry.pending.status === 'unconfirmed' && (
                  <button
                    type="button"
                    className="ml-2 underline"
                    onClick={() => void onSendStaged(entry.pending.operationId)}
                  >
                    核实并重试
                  </button>
                )}
                {entry.pending.status === 'rejected' && (
                  <button
                    type="button"
                    className="ml-2 underline"
                    onClick={() => {
                      onEditRejected(entry.pending);
                    }}
                  >
                    编辑并重发
                  </button>
                )}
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
            busy={agent.busy || entry.task.id === withdrawingTaskId}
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
          />
        ),
      )}
    </>
  );
}
