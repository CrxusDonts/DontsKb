import type { BackendComponents } from '@dontskb/api-client';
import { Button } from '@dontskb/ui/kit/button';
import { Sheet, SheetContent, SheetTitle } from '@dontskb/ui/kit/sheet';
import { Textarea } from '@dontskb/ui/kit/textarea';
import { Terminal } from 'lucide-react';
import { memo, useCallback, useMemo, useRef, useState } from 'react';
import type { AgentInsertMode } from '../../editor/selection/ask-agent-context';
import { AgentInternalLink } from '../navigation';
import type { PersonalAgentApi } from '../personal-agent-api';
import {
  CheckpointGroup,
  groupTaskProposals,
  isAutoAppliedEditCheckpoint,
  resolveCheckpointArticleTitle,
} from '../proposals/checkpoint-group';
import { isArticleProposal } from '../proposals/document-receipt';
import { ProposalViewer } from '../proposals/proposal-controller';
import type { ActionOutcome } from '../runtime/operation-outcome';
import type {
  ConversationMessage,
  MemoryUpdateEvent,
  PersonalTask,
  WorkRef,
  WorkRefSummary,
} from '../runtime/task-stream';
import { ScheduleReceipt } from '../schedules/schedule-receipt';
import type { Schedule, ScheduleChange } from '../schedules/use-conversation-schedules';
import { TraceTab } from '../workspace/trace-tab';
import type { WorkspaceOutputSelection } from '../workspace/workspace-types';
import { DelegatedTaskList } from './delegated-task-list';
import type { AgentDelegatedTask } from './delegated-task-meta';
import { MaterialViewer } from './material-viewer';
import { MemoryUpdatePill } from './memory-update-pill';
import { TaskMessage } from './task-message';

const NOOP = () => {};

export const TaskRow = memo(function TaskRow({
  task,
  triggerMessage,
  schedules,
  changeSchedule,
  busy,
  cancel,
  action,
  material,
  pendingEdit,
  proposalApi,
  approvalScope,
  refreshAfterWrite,
  beforeConfirm,
  onAdjust,
  onRestartCapture,
  onReadCaptureText,
  onOpenWorkspaceOutput,
  onOpenWorkspaceFiles,
  onOpenWorkspaceFile,
  onOpenWorkRef,
  onOpenDelegatedTask,
  activeDelegatedTask,
  onCancelDelegatedTask,
  onRetryDelegatedTask,
  onModifyOutput,
  activeWorkspaceOutput,
  onInsertToDocument,
  onCreatePageFromAnswer,
  onQuickVisualFollowUp,
  canReplaceSelection,
  references,
  focusedProposalId,
  onOpenWorkspaceTrace,
  memoryUpdates,
  onMemoryRevoked,
  canEditLatest = false,
  onEditLatestTask,
  isLatest = false,
}: {
  task: PersonalTask;
  triggerMessage?: ConversationMessage | undefined;
  schedules?: Schedule[] | undefined;
  changeSchedule?: ((id: string, body: ScheduleChange) => Promise<void>) | undefined;
  onOpenWorkspaceOutput?: ((selection: WorkspaceOutputSelection) => void) | undefined;
  onOpenWorkspaceFiles?: ((taskId: string) => void) | undefined;
  onOpenWorkspaceFile?: ((taskId: string, filePath: string) => void) | undefined;
  onOpenWorkspaceTrace?: ((taskId: string) => void) | undefined;
  onOpenWorkRef?: ((ref: WorkRef) => void) | undefined;
  onOpenDelegatedTask?: ((taskId: string, childId: string) => void) | undefined;
  activeDelegatedTask?: { taskId: string; childId: string } | null | undefined;
  onCancelDelegatedTask?: ((taskId: string, childId: string) => Promise<unknown>) | undefined;
  onRetryDelegatedTask?: ((task: PersonalTask, child: AgentDelegatedTask) => void) | undefined;
  onModifyOutput?:
    | ((taskId: string, output: BackendComponents['schemas']['AgentWorkspaceOutput'], rework?: boolean) => void)
    | undefined;
  activeWorkspaceOutput?: WorkspaceOutputSelection | null | undefined;
  onInsertToDocument?: ((markdown: string, mode: AgentInsertMode) => void | Promise<void>) | undefined;
  onCreatePageFromAnswer?: ((markdown: string) => void | Promise<void>) | undefined;
  onQuickVisualFollowUp?: ((prompt: string) => void | Promise<unknown>) | undefined;
  canReplaceSelection?: boolean | undefined;
  references?: readonly WorkRefSummary[] | undefined;
  focusedProposalId?: string | undefined;
  memoryUpdates?: readonly MemoryUpdateEvent[] | undefined;
  onMemoryRevoked?: ((memoryId: string, revision: number) => void) | undefined;
  canEditLatest?: boolean | undefined;
  onEditLatestTask?: ((task: PersonalTask) => void) | undefined;
  isLatest?: boolean | undefined;
  busy: boolean;
  cancel: (task: PersonalTask) => Promise<void>;
  action: (task: PersonalTask, kind: 'resume' | 'edit', instruction?: string) => Promise<ActionOutcome>;
  pendingEdit: (task: PersonalTask) => string | null;
  material: PersonalAgentApi['material'];
  proposalApi: PersonalAgentApi;
  approvalScope: string;
  refreshAfterWrite: () => void;
  beforeConfirm?: ((id: string) => Promise<boolean>) | undefined;
  onAdjust?: ((task: PersonalTask, text: string) => void) | undefined;
  onRestartCapture?: ((task: PersonalTask, providedText?: string) => Promise<void>) | undefined;
  onReadCaptureText?: ((captureId: string) => Promise<string>) | undefined;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const row = useRef<HTMLElement | null>(null);
  const [processSheetOpen, setProcessSheetOpen] = useState(false);
  const [supplement, setSupplement] = useState(false);
  const [providedText, setProvidedText] = useState('');
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [recoveryError, setRecoveryError] = useState(false);
  const blocker = task.blocker;
  const captureId = task.workflow?.captureId;
  const canRestartCapture = Boolean(captureId && onRestartCapture);
  const captureRecovery =
    task.status === 'blocked' &&
    task.workflow?.type === 'organize_capture' &&
    ['capture_source_unavailable', 'tavily_not_configured', 'scope_required'].includes(blocker ?? '');
  async function restartCapture(text?: string) {
    if (!canRestartCapture || !onRestartCapture || recoveryBusy) return;
    setRecoveryBusy(true);
    setRecoveryError(false);
    try {
      await onRestartCapture(task, text);
      setSupplement(false);
      setProvidedText('');
    } catch {
      setRecoveryError(true);
    } finally {
      setRecoveryBusy(false);
    }
  }
  function toggleSupplement() {
    setSupplement(!supplement);
    if (!supplement && !providedText && captureId && onReadCaptureText) {
      void onReadCaptureText(captureId)
        .then(text => setProvidedText(current => current || text))
        .catch(() => {});
    }
  }
  const handleOpenWorkspaceFile = useCallback(
    (filePath: string) => onOpenWorkspaceFile?.(task.id, filePath),
    [onOpenWorkspaceFile, task.id],
  );
  const handleModifyOutput = useCallback(
    (output: BackendComponents['schemas']['AgentWorkspaceOutput'], rework?: boolean) =>
      onModifyOutput?.(task.id, output, rework),
    [onModifyOutput, task.id],
  );
  const handleOpenWorkspaceFiles = useCallback(() => onOpenWorkspaceFiles?.(task.id), [onOpenWorkspaceFiles, task.id]);
  const handleOpenWorkspaceTrace = useCallback(() => {
    if (onOpenWorkspaceTrace) {
      onOpenWorkspaceTrace(task.id);
    } else {
      setProcessSheetOpen(true);
    }
  }, [onOpenWorkspaceTrace, task.id]);
  const handleSave = useCallback((goal: string) => action(task, 'edit', goal), [action, task]);
  const handleCancel = useCallback(() => {
    void cancel(task);
  }, [cancel, task]);
  const handleResume = useCallback(() => {
    void action(task, 'resume');
  }, [action, task]);
  const handleEditLatest = useMemo(
    () => (canEditLatest && onEditLatestTask ? () => onEditLatestTask(task) : undefined),
    [canEditLatest, onEditLatestTask, task],
  );
  const handleCloseMaterial = useCallback(() => setSelected(null), []);
  const handleRetryDelegated = useMemo(
    () => (onRetryDelegatedTask ? (child: AgentDelegatedTask) => onRetryDelegatedTask(task, child) : undefined),
    [onRetryDelegatedTask, task],
  );
  const activeDelegatedChildId = activeDelegatedTask?.taskId === task.id ? activeDelegatedTask.childId : null;
  const delegatedTasksNode = useMemo(
    () =>
      task.delegatedTasks?.length ? (
        <DelegatedTaskList
          taskId={task.id}
          tasks={task.delegatedTasks}
          mode="timeline"
          activeChildId={activeDelegatedChildId}
          onOpenDelegatedTask={onOpenDelegatedTask}
          onCancelDelegatedTask={onCancelDelegatedTask}
          onRetryDelegatedTask={handleRetryDelegated}
        />
      ) : undefined,
    [
      task.id,
      task.delegatedTasks,
      activeDelegatedChildId,
      onOpenDelegatedTask,
      onCancelDelegatedTask,
      handleRetryDelegated,
    ],
  );
  const hasSandboxFiles = Boolean(onOpenWorkspaceFiles && task.sandbox && task.sandbox.status !== 'not_started');
  const executionActions = useMemo(
    () =>
      hasSandboxFiles ? (
        <Button
          size="sm"
          variant="ghost"
          className="h-6 shrink-0 gap-1 rounded-full border-[0.5px] border-kb-hairline bg-kb-well/55 px-2.5 text-[11.5px] font-medium text-kb-ink-2 hover:bg-kb-well hover:text-kb-ink"
          onClick={handleOpenWorkspaceFiles}
        >
          <Terminal aria-hidden className="size-3!" />
          查看文件与终端
        </Button>
      ) : undefined,
    [hasSandboxFiles, handleOpenWorkspaceFiles],
  );
  function renderProposal(item: NonNullable<PersonalTask['proposals']>[number]) {
    const resolvedTitle = resolveCheckpointArticleTitle(item, references);
    const deferDetailFetch = isAutoAppliedEditCheckpoint(item) && Boolean(resolvedTitle);
    return (
      <ProposalViewer
        key={item.id}
        proposal={item}
        presentation="inline"
        resolvedTitle={resolvedTitle}
        deferDetailFetch={deferDetailFetch}
        api={proposalApi}
        scope={approvalScope}
        close={NOOP}
        refresh={refreshAfterWrite}
        beforeConfirm={beforeConfirm}
        workflow={task.workflow}
        onAdjust={task.workflow || !onAdjust ? undefined : text => onAdjust(task, text)}
      />
    );
  }
  const articleProposalNodes = useMemo(() => {
    const list = task.proposals?.filter(isArticleProposal);
    if (!list?.length) return undefined;
    return groupTaskProposals(list).map(segment =>
      segment.kind === 'single' ? (
        renderProposal(segment.proposal)
      ) : (
        <CheckpointGroup
          key={`ckpt-group:${segment.proposals[0]!.id}:${segment.proposals.at(-1)!.id}`}
          proposals={segment.proposals}
          references={references}
          api={proposalApi}
          scope={approvalScope}
          refresh={refreshAfterWrite}
          beforeConfirm={beforeConfirm}
          workflow={task.workflow}
          onAdjust={task.workflow || !onAdjust ? undefined : text => onAdjust(task, text)}
          focusedProposalId={focusedProposalId}
        />
      ),
    );
  }, [
    task.proposals,
    task.workflow,
    references,
    proposalApi,
    approvalScope,
    refreshAfterWrite,
    beforeConfirm,
    onAdjust,
    focusedProposalId,
  ]);

  return (
    <article
      ref={row}
      data-row-key={task.id}
      tabIndex={-1}
      aria-label={`任务：${task.goal.slice(0, 120)}`}
      className="mb-8 min-w-0 scroll-mt-4 rounded-kb-tile outline-none focus-visible:ring-2 focus-visible:ring-kb-amber data-[location-focus=true]:focus:ring-2 data-[location-focus=true]:focus:ring-kb-amber"
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) delete event.currentTarget.dataset.locationFocus;
      }}
      data-state={task.status}
    >
      <TaskMessage
        delegatedTasks={delegatedTasksNode}
        articleProposals={articleProposalNodes}
        task={task}
        createdSchedules={schedules?.length}
        triggerMessage={triggerMessage}
        executionApi={proposalApi}
        approvalScope={approvalScope}
        onOpenWorkspaceOutput={onOpenWorkspaceOutput}
        onOpenWorkspaceFiles={onOpenWorkspaceFiles ? handleOpenWorkspaceFiles : undefined}
        onOpenWorkspaceFile={onOpenWorkspaceFile ? handleOpenWorkspaceFile : undefined}
        onOpenWorkspaceTrace={handleOpenWorkspaceTrace}
        onOpenWorkRef={onOpenWorkRef}
        onModifyOutput={onModifyOutput ? handleModifyOutput : undefined}
        activeWorkspaceOutput={activeWorkspaceOutput}
        references={references}
        onInsertToDocument={onInsertToDocument}
        onCreatePageFromAnswer={onCreatePageFromAnswer}
        onQuickVisualFollowUp={onQuickVisualFollowUp}
        onEditLatest={handleEditLatest}
        canReplaceSelection={canReplaceSelection}
        isLatest={isLatest}
        busy={busy}
        pending={pendingEdit(task)}
        save={handleSave}
        read={material}
        cancel={handleCancel}
        resume={handleResume}
        recovery={
          captureRecovery && canRestartCapture ? (
            <>
              {blocker === 'tavily_not_configured' && (
                <>
                  <AgentInternalLink className="text-kb-primary hover:underline" href="/settings?section=connections">
                    连接网页读取
                  </AgentInternalLink>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy || recoveryBusy}
                    onClick={() => void restartCapture()}
                  >
                    重新读取并生成
                  </Button>
                </>
              )}
              <Button variant="ghost" size="sm" onClick={toggleSupplement}>
                补充正文
              </Button>
              {supplement && (
                <div className="grid w-full min-w-0 grid-cols-1 gap-2">
                  <Textarea
                    aria-label="补充正文"
                    value={providedText}
                    maxLength={20000}
                    onChange={event => setProvidedText(event.target.value)}
                  />
                  <Button
                    className="justify-self-end"
                    size="sm"
                    disabled={!providedText.trim() || recoveryBusy}
                    onClick={() => void restartCapture(providedText)}
                  >
                    用这段正文生成
                  </Button>
                </div>
              )}
              {recoveryError && <span role="alert">未能读取当前卡片，请重试。</span>}
            </>
          ) : task.status === 'blocked' && blocker === 'revision_conflict' && task.workflow?.documentId ? (
            <AgentInternalLink
              className="text-kb-primary hover:underline"
              href={`/documents/${encodeURIComponent(task.workflow.documentId)}`}
            >
              查看最新版本
            </AgentInternalLink>
          ) : task.status === 'blocked' && blocker === 'proposal_rejected' && canRestartCapture ? (
            <>
              <Button variant="ghost" size="sm" disabled={recoveryBusy} onClick={() => void restartCapture()}>
                重新读取并生成
              </Button>
              {recoveryError && <span role="alert">未能读取当前卡片，请重试。</span>}
            </>
          ) : task.status === 'blocked' && blocker === 'proposal_rejected' && task.workflow?.documentId ? (
            <AgentInternalLink
              className="text-kb-primary hover:underline"
              href={`/documents/${encodeURIComponent(task.workflow.documentId)}?block=${encodeURIComponent(task.workflow.blockId ?? '')}`}
            >
              回到文章重新选图
            </AgentInternalLink>
          ) : undefined
        }
        executionActions={executionActions}
        assistantExtras={
          <>
            {changeSchedule &&
              schedules?.map(schedule => (
                <ScheduleReceipt key={schedule.id} schedule={schedule} change={changeSchedule}>
                  <AgentInternalLink
                    className="shrink-0 text-xs font-medium text-kb-amber hover:underline"
                    href={'/agent?view=runs&schedule=' + encodeURIComponent(schedule.id)}
                  >
                    查看运行记录
                  </AgentInternalLink>
                </ScheduleReceipt>
              ))}
            {task.proposals?.filter(item => !isArticleProposal(item)).map(renderProposal)}
            {memoryUpdates?.length ? (
              <MemoryUpdatePill
                events={memoryUpdates}
                revokeMemory={proposalApi?.revokeMemory}
                onRevoked={onMemoryRevoked}
              />
            ) : null}
          </>
        }
      />
      {selected ? (
        <MaterialViewer
          key={selected}
          taskId={task.id}
          materialId={selected}
          read={material}
          close={handleCloseMaterial}
        />
      ) : null}
      {processSheetOpen ? (
        <Sheet open onOpenChange={setProcessSheetOpen}>
          <SheetContent
            side="right"
            aria-describedby={undefined}
            className="cuelark-agent flex w-full max-w-[34rem] flex-col gap-0 overflow-hidden border-0 p-0 sm:border-l"
          >
            <header className="shrink-0 border-b-[0.5px] border-kb-hairline px-4 py-4 sm:px-6">
              <SheetTitle>执行过程</SheetTitle>
              <p className="mt-1 mb-0 line-clamp-2 break-words [overflow-wrap:anywhere] text-[13px] text-kb-fg-muted">
                {task.goal}
              </p>
            </header>
            <TraceTab
              task={task}
              active
              scope={approvalScope}
              executionApi={proposalApi}
              onOpenWorkspaceFile={
                onOpenWorkspaceFile
                  ? (_tid, filePath) => {
                      setProcessSheetOpen(false);
                      onOpenWorkspaceFile(task.id, filePath);
                    }
                  : undefined
              }
              onOpenMaterial={(_tid, materialId) => {
                setProcessSheetOpen(false);
                setSelected(materialId);
              }}
            />
          </SheetContent>
        </Sheet>
      ) : null}
    </article>
  );
});
