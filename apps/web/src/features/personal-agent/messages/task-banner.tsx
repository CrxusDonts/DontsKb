import { CirclePause, Clock, Square, TriangleExclamationPoint } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Button } from '../cuelark/button';
import { Dialog, DialogContent, DialogTitle } from '../cuelark/dialog';
import { Textarea } from '../cuelark/textarea';
import type { ActionOutcome } from '../runtime/operation-outcome';
import type { DeliveryItem, PersonalTask } from '../runtime/task-stream';

export const blockerReasons: Record<string, string> = {
  agent_sandbox_unavailable: '执行环境暂不可用，请检查执行服务配置。',
  sandbox_unavailable: '执行环境暂不可用，请稍后重试。',
  sandbox_lost: '执行环境已失效，已保存成果仍可打开。',
  sandbox_owner_busy: '另一个任务正在使用执行环境，请等待或停止该任务。',
  sandbox_command_unknown: '上次代码执行结果未获确认，不能自动重发。请先核对已经保存的输出。',
  sandbox_creation_unknown: '沙箱创建结果未获确认，正在核实并回收原实例。',
  sandbox_start_unconfirmed: '沙箱启动未获确认，正在核实原实例。',
  workspace_checkpoint_expired: '临时工作区检查点已过期，请重新发起任务。',
  workspace_checkpoint_unavailable: '临时工作区文件已不可用，请重新发起任务。',
  workspace_checkpoint_failed: '工作区变更未能保存检查点，执行已暂停。',
  workspace_restore_failed: '未能恢复工作区，请稍后重试。',
  budget_exhausted_before_dispatch: '本次处理已达到执行上限，这项操作尚未执行。',
  agent_model_unavailable: '模型配置已变化或暂不可用。',
  agent_vision_required: '本任务包含图片。请选择支持图片输入的模型，再继续任务。',
  scope_required: '材料可能超过当前模型的处理范围，请减少材料或更换模型后继续。',
  session_revoked: '登录已失效，请重新登录后继续。',
  execution_interrupted: '上次处理意外中断。',
  model_output_incomplete: '模型未能完整返回，本次处理已暂停。',
  model_stream_interrupted: '模型连接在回复完成前中断。已完成的工作已保留。',
  model_output_limit: '模型已达到单次输出上限。你可以继续任务，也可以直接发送新问题。',
  model_request_timeout: '等待模型响应超时，任务已暂停。',
  model_execution_failed: '模型未能完成回答。',
  edit_check_failed: '尚未完整覆盖修改目标，正式回执已保留。',
  answer_citations_unverified: '回答中的引用缺少阅读记录。',
  research_check_failed: '研究结果尚未核实。',
  completion_check_failed: '回答未通过完整性检查。',
  no_progress_stopped: '多次尝试未取得新进展，已自动停止，当前结果已保留。',
  external_outcome_unknown: '外部操作结果尚未核实，请先核对原操作后再继续。',
  partial_delivery: '已完成部分交付成果，其余项目仍待继续处理。',
  approval_required: '需要你确认后继续执行。',
  revision_conflict: '文章已更新，原提案未应用。',
  proposal_expired: '提案已过期。',
  proposal_rejected: '已放弃这份提案。',
  tavily_not_configured: '连接网页读取服务后，可以重新抓取并读取该网页。',
  capture_source_unavailable: '这次未能取得网页正文。',
  diagram_preview_unavailable: '图表预览暂不可用。',
  diagram_visual_review_failed: '这张图还需要调整。',
  execution_stopped: '本次执行已停止。',
};

export const deliveryStatusLabels: Record<DeliveryItem['status'], string> = {
  pending: '待处理',
  delivered: '已交付',
  pending_approval: '待确认',
  draft: '草稿',
  incomplete: '未完成',
  failed: '失败',
  unknown: '待核实',
};

function formatDeliveryReason(reason: string | null | undefined) {
  if (reason === 'output_unpublished') return '文件尚未正式发布。';
  if (reason === 'output_missing') return '尚未生成所需文件。';
  return reason && Object.hasOwn(blockerReasons, reason) ? blockerReasons[reason] : undefined;
}

function editProgressSummary(progress: NonNullable<PersonalTask['editProgress']>) {
  const { savedSegments, lastSavedLabel, lastSavedRevision, nextSegmentLabel } = progress;
  if (!Number.isSafeInteger(savedSegments) || savedSegments < 0) return null;
  let summary = progress.readBeforeSave ? '本次已读取文章，尚无文章修改的保存回执' : '当前编辑目标尚无分段保存回执';
  if (savedSegments > 0) {
    summary = `已保存 ${savedSegments} 段`;
    if (lastSavedLabel) summary += `，最近保存「${lastSavedLabel}」`;
    if (lastSavedRevision != null) summary += `（版本 ${lastSavedRevision}）`;
  }
  if (!nextSegmentLabel) return summary + '。';
  const anotherDocument =
    progress.nextDocumentId && progress.documentId && progress.nextDocumentId !== progress.documentId;
  return `${summary}。${anotherDocument ? '另一篇文章的下一段' : '下一段'}是「${nextSegmentLabel}」。`;
}

export function TaskBanner({
  status,
  blocker,
  blockerMessage,
  deliveries,
  editProgress,
  busy,
  onEdit,
  cancel,
  resume,
  workflow,
  recovery,
  hasAnswer = false,
  compact = false,
}: {
  status: PersonalTask['status'];
  blocker?: string | undefined;
  blockerMessage?: string | null | undefined;
  deliveries?: DeliveryItem[] | undefined;
  editProgress?: PersonalTask['editProgress'];
  busy: boolean;
  onEdit?: (() => void) | undefined;
  cancel: () => void;
  resume?: (() => void) | undefined;
  workflow?: PersonalTask['workflow'];
  recovery?: ReactNode;
  hasAnswer?: boolean;
  compact?: boolean | undefined;
}) {
  const queued = status === 'queued';
  const blocked = status === 'blocked';
  const cancelled = status === 'cancelled';
  if (!queued && !blocked && !cancelled && status !== 'completed') return null;
  const declined = blocked && blocker === 'proposal_rejected';
  const interruptedReview = declined || (blocked && blocker === 'revision_conflict');
  const stopped = cancelled || (blocked && blocker === 'execution_stopped');
  const stoppedLabel = hasAnswer ? '已停止 · 已保留生成的回答' : '已停止 · 尚未生成回答';
  const unfulfilled = (deliveries ?? []).filter(item => {
    if (stopped && item.kind === 'answer' && (item.status === 'pending' || item.status === 'incomplete')) return false;
    // An interrupted review already explains why the task has no final answer.
    if (interruptedReview && item.kind === 'answer' && item.status === 'incomplete') return false;
    return item.required && item.status !== 'delivered' && item.status !== 'pending_approval';
  });
  const hasDeliveryGap = unfulfilled.length > 0;
  if (!queued && !blocked && !cancelled && !hasDeliveryGap) return null;

  const requiresVerification =
    blocker === 'external_outcome_unknown' || (deliveries ?? []).some(item => item.status === 'unknown');
  const serverBlockerReason = blockerMessage?.trim() || undefined;
  const reason = serverBlockerReason ?? formatDeliveryReason(blocker);
  const saved =
    blocked && blocker === 'model_request_timeout' && editProgress ? editProgressSummary(editProgress) : null;
  const gapHeadline = requiresVerification ? blockerReasons.external_outcome_unknown : '还有以下交付项尚未完成。';

  const limit = blocked && (blocker === 'agent_budget_exhausted' || blocker === 'payload_too_large');
  const Icon = queued
    ? Clock
    : stopped
      ? Square
      : limit
        ? TriangleExclamationPoint
        : blocked || hasDeliveryGap
          ? CirclePause
          : Square;
  const resumeLabel = !workflow
    ? '继续任务'
    : blocker === 'proposal_expired'
      ? '重新审阅'
      : {
          read_source: '重试读取',
          draft: '重试生成',
          render: '重试渲染',
          visual_review: '重新检查图',
          prepare_review: '重试准备审阅',
        }[workflow.step];
  const warning =
    limit ||
    requiresVerification ||
    unfulfilled.some(item => item.status === 'failed') ||
    (((blocked && !declined) || hasDeliveryGap) && !stopped);
  const headline = queued
    ? '排队中'
    : limit
      ? (serverBlockerReason ??
        (blocker === 'payload_too_large'
          ? '生成内容已达到本次长度上限，当前结果已保留。'
          : '本次处理已达到执行上限，当前结果已保留。'))
      : stopped
        ? stoppedLabel
        : blocked
          ? workflow?.step === 'visual_review' && blocker === 'agent_model_unavailable'
            ? '选择支持图像的模型后，可以重新检查这张图。'
            : reason || (hasDeliveryGap ? gapHeadline : '处理已暂停，请稍后继续。')
          : gapHeadline;

  if (queued) {
    return (
      <div
        role="status"
        data-slot="task-banner"
        className="flex w-full min-w-0 flex-wrap items-center gap-2 rounded-[14px] border-[0.5px] border-kb-hairline bg-kb-well/40 px-3.5 py-2 text-xs text-kb-ink-2"
      >
        <span title="当前任务完成后自动开始" className="inline-flex items-center gap-1.5 text-kb-ink-2">
          <Clock aria-hidden className="size-3.5 shrink-0 text-kb-ink-3" />
          <span>{headline}</span>
        </span>
        <div className="ml-auto flex items-center gap-1">
          {!workflow && onEdit && (
            <Button
              variant="ghost"
              size="sm"
              className="h-6 px-2 text-[11.5px] text-kb-ink-2 hover:text-kb-ink"
              disabled={busy}
              onClick={onEdit}
            >
              编辑
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            className="h-6 px-2 text-[11.5px] text-kb-ink-2 hover:text-kb-ink"
            disabled={busy}
            onClick={cancel}
          >
            撤销
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div
      role="status"
      data-slot="task-banner"
      className={`w-full min-w-0 rounded-[14px] px-4 text-xs ${compact ? 'py-2.5' : 'py-3'} ${warning ? 'bg-kb-warning-tint text-kb-warning' : 'bg-kb-well text-kb-ink-2'}`}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Icon aria-hidden className="size-4 shrink-0" />
        <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
          {headline}
          {stopped && requiresVerification && (
            <span className="mt-1 block leading-relaxed">{blockerReasons.external_outcome_unknown}</span>
          )}
          {saved && <span className="mt-1 block leading-relaxed">{saved}</span>}
        </span>
        {blocked && !requiresVerification && resume && (
          <Button size="sm" variant="outline" disabled={busy} onClick={resume}>
            {resumeLabel}
          </Button>
        )}
        {recovery}
      </div>

      {unfulfilled.length > 0 && (
        <ul
          aria-label="未完成交付项"
          className="m-0 mt-2 list-none space-y-1 border-t-[0.5px] border-current/15 pt-2 pl-6"
        >
          {unfulfilled.map(item => {
            const itemReason =
              item.kind === 'answer' && item.reason === 'model_output_incomplete'
                ? undefined
                : formatDeliveryReason(item.reason ?? undefined);
            return (
              <li key={item.deliveryId} className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 leading-5">
                <span className="break-words [overflow-wrap:anywhere] font-medium text-kb-ink">{item.label}</span>
                <span className="kb-glass-chrome shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-medium text-kb-ink-2">
                  {stopped && item.status === 'pending' ? '未完成' : deliveryStatusLabels[item.status]}
                </span>
                {itemReason && itemReason !== headline && (
                  <span className="break-words [overflow-wrap:anywhere] text-kb-ink-2">{itemReason}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function QueuedTaskEditor({
  initialGoal,
  pending,
  busy,
  save,
  close,
  inline = false,
  active = true,
  returnFocus,
}: {
  initialGoal: string;
  pending: string | null;
  busy: boolean;
  save: (goal: string) => Promise<ActionOutcome>;
  close: () => void;
  inline?: boolean;
  active?: boolean;
  returnFocus?: () => void;
}) {
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (active) input.current?.focus({ preventScroll: true });
  }, [active]);
  const [goal, setGoal] = useState(pending ?? initialGoal);
  const [frozen, setFrozen] = useState(pending !== null);
  const [sending, setSending] = useState(false);
  useEffect(() => {
    if (pending !== null) {
      setGoal(pending);
      setFrozen(true);
    }
  }, [pending]);
  async function commit() {
    if (sending || busy || !goal.trim()) return;
    setSending(true);
    setFrozen(true);
    try {
      const result = await save(goal);
      if (result === 'acknowledged') close();
      else if (result === 'rejected') setFrozen(false);
    } finally {
      setSending(false);
    }
  }
  const content = (
    <div className="kb-glass-panel w-full space-y-2.5 rounded-kb-panel p-4">
      <Textarea
        ref={input}
        aria-label="新的排队目标"
        value={goal}
        maxLength={18000}
        readOnly={frozen}
        onChange={event => {
          if (!frozen) setGoal(event.target.value);
        }}
      />
      {frozen && (
        <p role="status" className="text-xs text-kb-fg-muted">
          上次编辑尚未确认，输入已冻结。核实完成前不能替换目标。
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={busy || sending || !goal.trim()} onClick={() => void commit()}>
          {frozen ? '核实上次编辑' : '保存排队目标'}
        </Button>
        <Button size="sm" variant="ghost" onClick={close}>
          关闭编辑
        </Button>
      </div>
    </div>
  );
  return inline ? (
    content
  ) : (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) close();
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        onCloseAutoFocus={event => {
          if (!returnFocus) return;
          event.preventDefault();
          returnFocus();
        }}
      >
        <DialogTitle>编辑排队目标</DialogTitle>
        {content}
      </DialogContent>
    </Dialog>
  );
}
