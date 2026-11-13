import { Button } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent, DialogTitle } from '@dontskb/ui/kit/dialog';
import { Textarea } from '@dontskb/ui/kit/textarea';
import { CirclePause, Clock, Square, TriangleExclamationPoint } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ActionOutcome } from './operation-outcome';
import type { PersonalTask } from './task-stream';

const reasons: Record<string, string> = {
  tavily_research_pending: 'Tavily 研究仍在运行，可稍后继续原任务获取报告。',
  tavily_research_unknown: 'Tavily 研究提交结果未知，不能自动重发；请先核实远端状态。',
  tavily_research_failed: 'Tavily 研究失败，已有材料已保留。',
  agent_model_unavailable: '模型配置已变化或暂不可用。',
  session_revoked: '设备会话已撤销或到期。',
  execution_interrupted: '上次执行被中断。',
  model_output_incomplete: '模型回答被截断或未正常结束。',
  model_execution_failed: '模型未能完成回答。',
  edit_check_failed: '尚未完整覆盖修改目标，正式回执已保留。',
  research_check_failed: '研究结果未通过完成自检。',
  completion_check_failed: '回答未通过完整性检查。',
  revision_conflict: '文章已更新，原提案未应用。',
  proposal_expired: '提案已过期。',
  proposal_rejected: '提案已拒绝。',
  execution_stopped: '本次执行已停止。',
};
export function TaskBanner({
  status,
  blocker,
  busy,
  onEdit,
  cancel,
  resume,
}: {
  status: PersonalTask['status'];
  blocker?: string | undefined;
  busy: boolean;
  onEdit: () => void;
  cancel: () => void;
  resume?: (() => void) | undefined;
}) {
  const queued = status === 'queued',
    blocked = status === 'blocked';
  if (!queued && !blocked && status !== 'cancelled') return null;
  const limit = blocked && (blocker === 'agent_budget_exhausted' || blocker === 'payload_too_large');
  const Icon = queued ? Clock : limit ? TriangleExclamationPoint : blocked ? CirclePause : Square;
  return (
    <div
      role="status"
      className={`my-2 flex flex-wrap items-center gap-2 rounded-kb-control px-3 py-2 text-xs ${limit ? 'bg-kb-danger-tint text-kb-danger' : blocked ? 'bg-kb-warning-tint text-kb-warning' : 'bg-kb-subtle text-kb-fg-muted'}`}
    >
      <Icon aria-hidden className="size-4 shrink-0" />
      <span className="min-w-0 flex-1">
        {queued
          ? '已排队 · 当前任务完成后开始'
          : limit
            ? blocker === 'payload_too_large'
              ? '回答大小超过上限，已停止。已生成的内容保留。'
              : '执行预算已用尽，已停止。服务端未提供具体耗尽项，已有内容已保留。'
            : blocked
              ? `受阻 · ${(blocker && reasons[blocker]) || '任务尚未完成。'}继续任务会使用新预算，保留已有内容。`
              : '已停止 · 已生成的内容保留'}
      </span>
      {queued && (
        <>
          <Button variant="secondary" size="sm" disabled={busy} onClick={onEdit}>
            编辑
          </Button>
          <Button variant="ghost" size="sm" disabled={busy} onClick={cancel}>
            撤销
          </Button>
        </>
      )}
      {blocked && resume && (
        <Button size="sm" disabled={busy} onClick={resume}>
          继续任务
        </Button>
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
