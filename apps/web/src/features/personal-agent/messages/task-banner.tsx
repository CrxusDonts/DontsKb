import { Button } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent, DialogTitle } from '@dontskb/ui/kit/dialog';
import { Textarea } from '@dontskb/ui/kit/textarea';
import { CirclePause, Clock, Square, TriangleExclamationPoint } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import type { ActionOutcome } from '../runtime/operation-outcome';
import type { PersonalTask } from '../runtime/task-stream';

const reasons: Record<string, string> = {
  agent_sandbox_unavailable: '执行环境暂不可用，请检查执行服务配置。',
  sandbox_unavailable: '执行环境暂不可用，已保存的代码作品不受影响。',
  sandbox_owner_busy: '另一个任务正在使用执行环境，请等待或停止该任务。',
  sandbox_command_unknown: '上次代码执行结果未获确认，不能自动重发。请先核对已经保存的输出。',
  sandbox_creation_unknown: '沙箱创建结果未获确认，正在核实并回收原实例。',
  sandbox_start_unconfirmed: '沙箱启动未获确认，正在核实原实例。',
  workspace_checkpoint_expired: '临时工作区检查点已过期；可以在新任务中复用已保存的代码作品。',
  workspace_checkpoint_unavailable: '临时工作区文件已不可用；可以在新任务中复用已保存的代码作品。',
  workspace_checkpoint_failed: '工作区变更未能保存检查点，执行已暂停；已发布的代码作品仍可使用。',
  workspace_restore_failed: '未能恢复工作区，已保存的代码作品仍可使用。',
  code_artifact_incomplete: '代码作品尚未完整保存，不能作为已交付结果。',
  code_version_conflict: '其他任务已发布新版本，本次候选没有覆盖它。请同步后明确选择版本。',
  code_skill_revoked: '本次任务使用的代码技能已撤销，执行已停止。',
  budget_exhausted_before_dispatch: '本次处理已达到执行上限，这项操作尚未执行。',
  tavily_research_pending: 'Tavily 研究仍在运行，可稍后继续原任务获取报告。',
  tavily_research_unknown: 'Tavily 研究提交结果未知，不能自动重发；请先核实远端状态。',
  tavily_research_failed: 'Tavily 研究失败，已有材料已保留。',
  agent_model_unavailable: '模型配置已变化或暂不可用。',
  scope_required: '材料可能超过当前模型的处理范围，请减少材料或更换模型后继续。',
  session_revoked: '登录已失效，请重新登录后继续。',
  execution_interrupted: '上次处理意外中断。',
  model_output_incomplete: '模型未能完整返回，本次处理已暂停。',
  document_candidate_pending: '文章或作品尚未完成，当前结果已保留。',
  model_execution_failed: '模型未能完成回答。',
  edit_check_failed: '尚未完整覆盖修改目标，正式回执已保留。',
  research_check_failed: '研究结果未通过完成自检。',
  completion_check_failed: '回答未通过完整性检查。',
  revision_conflict: '文章已更新，原提案未应用。',
  proposal_expired: '提案已过期。',
  proposal_rejected: '提案已拒绝。',
  tavily_not_configured: '连接网页读取服务后，可以重新整理这张卡片。',
  capture_source_unavailable: '这次未能取得网页正文。',
  diagram_preview_unavailable: '图表预览暂不可用。',
  diagram_visual_review_failed: '这张图还需要调整。',
  execution_stopped: '本次执行已停止。',
};
export function TaskBanner({
  status,
  blocker,
  busy,
  onEdit,
  cancel,
  resume,
  workflow,
  recovery,
  compact = false,
}: {
  status: PersonalTask['status'];
  blocker?: string | undefined;
  busy: boolean;
  onEdit: () => void;
  cancel: () => void;
  resume?: (() => void) | undefined;
  workflow?: PersonalTask['workflow'];
  recovery?: ReactNode;
  compact?: boolean | undefined;
}) {
  const queued = status === 'queued',
    blocked = status === 'blocked';
  if (!queued && !blocked && status !== 'cancelled') return null;
  const limit = blocked && (blocker === 'agent_budget_exhausted' || blocker === 'payload_too_large');
  const stopped = blocked && blocker === 'execution_stopped';
  const Icon = queued ? Clock : limit ? TriangleExclamationPoint : blocked ? CirclePause : Square;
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
  const warning = limit || (blocked && !stopped);
  return (
    <div
      role="status"
      className={`my-2 flex flex-wrap items-center gap-2 rounded-kb-control border px-3 text-xs ${compact ? 'py-1.5' : 'py-2'} ${warning ? 'border-kb-warning/25 bg-kb-warning-tint text-kb-warning' : 'border-kb-line bg-kb-subtle text-kb-fg-muted'}`}
    >
      <Icon aria-hidden className="size-4 shrink-0" />
      <span className="min-w-0 flex-1">
        {queued
          ? '已排队 · 当前任务完成后开始'
          : limit
            ? blocker === 'payload_too_large'
              ? '生成内容已达到本次长度上限，当前结果已保留。'
              : '本次处理已达到执行上限，当前结果已保留。'
            : stopped
              ? '已停止 · 已生成的内容保留'
              : blocked
                ? workflow?.step === 'visual_review' && blocker === 'agent_model_unavailable'
                  ? '选择支持图像的模型后，可以重新检查这张图。'
                  : (blocker && reasons[blocker]) || '处理已暂停，请稍后继续。'
                : '已停止 · 已生成的内容保留'}
      </span>
      {queued && (
        <>
          {!workflow && (
            <Button
              variant="ghost"
              size="sm"
              className="border border-kb-line bg-kb-surface text-kb-fg hover:bg-kb-subtle"
              disabled={busy}
              onClick={onEdit}
            >
              编辑
            </Button>
          )}
          <Button variant="ghost" size="sm" disabled={busy} onClick={cancel}>
            撤销
          </Button>
        </>
      )}
      {blocked && resume && (
        <Button
          size="sm"
          variant="ghost"
          className="border border-kb-line bg-kb-surface text-kb-fg hover:bg-kb-subtle"
          disabled={busy}
          onClick={resume}
        >
          {resumeLabel}
        </Button>
      )}
      {recovery}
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
}: {
  initialGoal: string;
  pending: string | null;
  busy: boolean;
  save: (goal: string) => Promise<ActionOutcome>;
  close: () => void;
  inline?: boolean;
  active?: boolean;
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
    <div className="w-full space-y-2 rounded-kb-card border border-kb-line bg-kb-subtle p-3">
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
      <DialogContent aria-describedby={undefined}>
        <DialogTitle>编辑排队目标</DialogTitle>
        {content}
      </DialogContent>
    </Dialog>
  );
}
