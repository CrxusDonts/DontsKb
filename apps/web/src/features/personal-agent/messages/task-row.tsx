import type { BackendComponents } from '@dontskb/api-client';
import { Button, IconButton } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent, DialogTitle } from '@dontskb/ui/kit/dialog';
import { Textarea } from '@dontskb/ui/kit/textarea';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { FileText as FileTextIcon, Info, X as XIcon } from 'lucide-react';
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
import type { ConversationMessage, PersonalTask, WorkRef, WorkRefSummary } from '../runtime/task-stream';
import { ScheduleReceipt } from '../schedules/schedule-receipt';
import type { Schedule, ScheduleChange } from '../schedules/use-conversation-schedules';
import type { WorkspaceOutputSelection } from '../workspace/workspace-types';
import { DelegatedTaskList } from './delegated-task-list';
import type { AgentDelegatedTask } from './delegated-task-meta';
import { MaterialViewer } from './material-viewer';
import { TaskMessage } from './task-message';

const sandboxStatusLabels: Record<string, string> = {
  not_started: '尚未使用执行环境',
  creating: '正在创建隔离环境',
  running: '正在隔离环境中运行',
  idle: '执行环境热保持中',
  closing: '正在释放执行环境',
  closed: '执行环境已释放',
  failed: '执行环境启动失败',
  unknown: '执行结果尚未核实',
};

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
  canReplaceSelection,
  references,
  focusedProposalId,
  onOpenWorkspaceTrace,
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
  canReplaceSelection?: boolean | undefined;
  references?: readonly WorkRefSummary[] | undefined;
  focusedProposalId?: string | undefined;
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
  const detailsTrigger = useRef<HTMLButtonElement>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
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
  const handleOpenWorkspaceTrace = useCallback(() => onOpenWorkspaceTrace?.(task.id), [onOpenWorkspaceTrace, task.id]);
  const handleSave = useCallback((goal: string) => action(task, 'edit', goal), [action, task]);
  const handleCancel = useCallback(() => {
    void cancel(task);
  }, [cancel, task]);
  const handleResume = useCallback(() => {
    void action(task, 'resume');
  }, [action, task]);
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
    () => (
      <TooltipProvider>
        {hasSandboxFiles && (
          <Button
            size="sm"
            variant="ghost"
            className="h-6 px-2 text-xs text-kb-fg-muted hover:text-kb-fg"
            onClick={handleOpenWorkspaceFiles}
          >
            查看文件与终端
          </Button>
        )}
        <Tooltip content="执行详情">
          <IconButton
            ref={detailsTrigger}
            size="sm"
            className="size-6 text-kb-fg-faint opacity-45 transition-opacity hover:text-kb-fg-muted hover:opacity-100 focus-visible:opacity-100 group-hover/cot:opacity-75 group-focus-within/cot:opacity-100 pointer-coarse:opacity-80 [&_svg]:size-3!"
            label="执行详情"
            icon={<Info aria-hidden />}
            onClick={() => setDetailsOpen(true)}
          />
        </Tooltip>
      </TooltipProvider>
    ),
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
        onOpenWorkspaceFile={onOpenWorkspaceFile ? handleOpenWorkspaceFile : undefined}
        onOpenWorkspaceTrace={onOpenWorkspaceTrace ? handleOpenWorkspaceTrace : undefined}
        onOpenWorkRef={onOpenWorkRef}
        onModifyOutput={onModifyOutput ? handleModifyOutput : undefined}
        activeWorkspaceOutput={activeWorkspaceOutput}
        onInsertToDocument={onInsertToDocument}
        onCreatePageFromAnswer={onCreatePageFromAnswer}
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
      />
      {changeSchedule &&
        schedules?.map(schedule => (
          <ScheduleReceipt key={schedule.id} schedule={schedule} change={changeSchedule}>
            <AgentInternalLink
              className="mt-2 inline-block text-xs text-kb-amber hover:underline"
              href={'/agent?view=runs&schedule=' + encodeURIComponent(schedule.id)}
            >
              查看运行记录
            </AgentInternalLink>
          </ScheduleReceipt>
        ))}
      {task.proposals?.filter(item => !isArticleProposal(item)).map(renderProposal)}
      {selected ? (
        <MaterialViewer
          key={selected}
          taskId={task.id}
          materialId={selected}
          read={material}
          close={handleCloseMaterial}
        />
      ) : null}
      {detailsOpen ? (
        <Dialog open onOpenChange={setDetailsOpen}>
          <DialogContent
            size="lg"
            showCloseButton={false}
            aria-describedby={undefined}
            onCloseAutoFocus={event => {
              event.preventDefault();
              detailsTrigger.current?.focus({ preventScroll: true });
            }}
          >
            <IconButton
              className="absolute right-3 top-3"
              label="关闭任务详情"
              icon={<XIcon aria-hidden />}
              onClick={() => setDetailsOpen(false)}
            />
            <header className="min-w-0 pr-10">
              <DialogTitle>任务详情</DialogTitle>
              <p className="mt-1 line-clamp-2 break-words [overflow-wrap:anywhere] text-[13px] text-kb-fg-muted">
                {task.goal}
              </p>
            </header>
            <div className="max-h-[65dvh] min-w-0 space-y-5 overflow-x-hidden overflow-y-auto text-[13px] leading-relaxed [&_h3]:mb-2 [&_h3]:text-xs [&_h3]:font-medium [&_h3]:text-kb-fg-muted">
              <DelegatedTaskList
                taskId={task.id}
                tasks={task.delegatedTasks}
                mode="details"
                activeChildId={activeDelegatedChildId}
                onOpenDelegatedTask={
                  onOpenDelegatedTask
                    ? (tid, cid) => {
                        setDetailsOpen(false);
                        onOpenDelegatedTask(tid, cid);
                      }
                    : undefined
                }
                onCancelDelegatedTask={onCancelDelegatedTask}
                onRetryDelegatedTask={
                  handleRetryDelegated
                    ? child => {
                        setDetailsOpen(false);
                        handleRetryDelegated(child);
                      }
                    : undefined
                }
              />
              <section>
                <h3>{task.executionUsage ? '本次处理用量' : '用量'}</h3>
                <dl
                  aria-label={task.executionUsage ? '本次处理请求次数' : '任务用量'}
                  className="grid grid-cols-2 gap-2"
                >
                  {[
                    ['模型请求', `${task.executionUsage?.modelAttempts ?? task.modelRequests} 次`],
                    ['工具调用', `${task.executionUsage?.toolAttempts ?? task.toolCalls} 次`],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-kb-tile bg-kb-well px-3.5 py-2.5">
                      <dt className="text-xs text-kb-ink-2">{label}</dt>
                      <dd className="kb-tabular m-0 mt-0.5 text-base font-semibold text-kb-ink">{value}</dd>
                    </div>
                  ))}
                </dl>
                {task.executionUsage && typeof task.executionUsage.outputTokensReserved === 'number' && (
                  <div role="group" aria-label="输出用量" className="mt-3">
                    <dl className="m-0 divide-y-[0.5px] divide-kb-hairline text-xs">
                      {[
                        ['保留额度', `${task.executionUsage.outputTokensReserved.toLocaleString('zh-CN')} tokens`],
                        task.executionUsage.outputUsageUnknownAttempts > 0
                          ? ['用量未知', `${task.executionUsage.outputUsageUnknownAttempts} 次请求`]
                          : ['已核对输出', `${task.executionUsage.outputTokensUsed.toLocaleString('zh-CN')} tokens`],
                      ].map(([label, value]) => (
                        <div key={label} className="flex justify-between gap-4 py-2">
                          <dt className="text-kb-ink-2">{label}</dt>
                          <dd className="kb-tabular m-0">{value}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                )}
                <p className="mt-2 text-xs text-kb-ink-2">任务累计用时 {Math.ceil(task.activeMillis / 1000)} 秒</p>
                {task.executionPolicy && (
                  <div className="mt-4">
                    <h3>执行上限</h3>
                    <dl className="m-0 divide-y-[0.5px] divide-kb-hairline text-xs">
                      {[
                        ['模型请求', `${task.executionPolicy.limits.modelRequests} 次`],
                        ['工具调用', `${task.executionPolicy.limits.toolCalls} 次`],
                        ['主动执行时间', `${task.executionPolicy.limits.activeMillis / 60000} 分钟`],
                        ['输出 tokens', task.executionPolicy.limits.outputTokens.toLocaleString('zh-CN')],
                      ].map(([label, value]) => (
                        <div key={label} className="flex justify-between gap-4 py-2">
                          <dt className="text-kb-ink-2">{label}</dt>
                          <dd className="kb-tabular m-0">{value}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                )}
              </section>
              {task.sandbox != null && (
                <section>
                  <h3>执行记录</h3>
                  <p>
                    {sandboxStatusLabels[task.sandbox.status] ?? '执行状态暂不可用'} ·{' '}
                    {task.sandbox.resumable ? '工作区检查点可恢复' : '没有可恢复的工作区检查点'}
                  </p>
                </section>
              )}
              <section>
                <h3>任务</h3>
                <dl className="m-0 divide-y-[0.5px] divide-kb-hairline rounded-kb-tile border-[0.5px] border-kb-hairline bg-kb-well/50">
                  {[
                    ['目标版本', `第 ${task.goalRevision} 版`],
                    ...(task.sourceRef
                      ? [
                          [
                            '来源版本',
                            `《${task.sourceRef.title}》${task.sourceRef.versionLabel ? ` ${task.sourceRef.versionLabel}` : ''}`,
                          ],
                        ]
                      : []),
                    ...(task.deliveries?.length
                      ? [
                          [
                            '交付进度',
                            `${task.deliveries.filter(d => d.status === 'delivered').length}/${task.deliveries.length} 项已交付`,
                          ],
                        ]
                      : []),
                    [
                      '对话上下文',
                      `${task.historyTurns} 轮${task.historyOmitted ? `，省略了 ${task.historyOmitted} 轮较早内容` : ''}`,
                    ],
                  ].map(([label, value]) => (
                    <div key={label} className="flex items-baseline justify-between gap-4 px-3.5 py-2.5">
                      <dt className="text-kb-ink-2">{label}</dt>
                      <dd className="kb-tabular m-0 text-right">{value}</dd>
                    </div>
                  ))}
                </dl>
              </section>
              <section>
                <h3>任务材料</h3>
                {task.materials.length ? (
                  <ul className="m-0 list-none space-y-1 p-0">
                    {task.materials.map(item => (
                      <li key={item.id}>
                        <button
                          type="button"
                          className="flex w-full cursor-pointer items-center gap-2 rounded-full border-0 bg-transparent px-3 py-1.5 text-left text-kb-ink hover:bg-kb-well"
                          onClick={() => {
                            setDetailsOpen(false);
                            setSelected(item.id);
                          }}
                        >
                          <FileTextIcon aria-hidden className="size-4 shrink-0 text-kb-fg-muted" />
                          <span className="min-w-0 flex-1 truncate">{item.title}</span>
                          <span className="shrink-0 text-xs text-kb-fg-faint">第 {item.revision} 版</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-kb-fg-faint">此任务没有已保存的材料。</p>
                )}
              </section>
              {task.proposals.some(p => p.receipt && p.kind !== 'user_input' && p.kind !== 'mcp_access') && (
                <section>
                  <h3>写入回执</h3>
                  {task.proposals
                    .filter(p => p.receipt && p.kind !== 'user_input' && p.kind !== 'mcp_access')
                    .map(p => (
                      <p key={p.id} className="text-xs text-kb-fg-muted">
                        {p.kind === 'mcp_action'
                          ? '服务已返回成功回执'
                          : p.kind === 'document_create'
                            ? `已新建文章 · 第 ${p.receipt?.revision ?? 1} 版`
                            : `已写入文章 · 第 ${p.receipt?.revision ?? 1} 版`}
                      </p>
                    ))}
                </section>
              )}
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
    </article>
  );
});
