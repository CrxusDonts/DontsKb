import { BackendApiError } from '@dontskb/api-client';
import { isImeComposing } from '@dontskb/editor/browser/ime';
import { Clock3 } from 'lucide-react';
import { type ReactNode, useRef, useState } from 'react';
import { Button } from '../cuelark/button';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '../cuelark/dialog';
import { Input } from '../cuelark/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../cuelark/select';
import { Textarea } from '../cuelark/textarea';
import { dateTimeInput, formatLocalScheduleDate, recurrenceLabel, scheduleInstant } from './schedule-time';
import type { Schedule, ScheduleChange } from './use-conversation-schedules';

type Change = (id: string, body: ScheduleChange) => Promise<void>;
const statuses = { active: '已安排', paused: '已暂停', completed: '已触发', cancelled: '已取消' };
const fieldClass = 'grid min-w-0 gap-1.5 text-[13px] text-kb-fg';

export function ScheduleReceipt({
  schedule,
  change,
  children,
}: {
  schedule: Schedule;
  change: Change;
  children?: ReactNode;
}) {
  const [editing, setEditing] = useState<{ base: Schedule } | null>(null);
  const base = editing?.base;
  const editable = schedule.status === 'active' || schedule.status === 'paused';
  const zone = schedule.timeZone === 'Asia/Shanghai' ? '上海时间' : schedule.timeZone;
  const reason = schedule.status === 'paused' ? schedule.pauseReason : null;
  const pauseMessage =
    reason === 'conversation_full'
      ? '会话已满，请在新会话中重新安排。'
      : reason === 'session_expired'
        ? '原登录已失效，可恢复计划以继续执行。'
        : null;
  const period = schedule.type === 'cron' ? recurrenceLabel(schedule.cron) : '仅执行一次';
  const next = schedule.status === 'active' ? schedule.nextRunAt : null;
  const when = next ?? (schedule.type === 'once' ? schedule.runAt : null);
  return (
    <div
      role="region"
      aria-label="定时任务"
      className="kb-glass-panel flex w-full min-w-0 max-w-[580px] flex-col gap-3 rounded-[16px] px-4 py-3.5 text-kb-ink"
    >
      <div className="flex items-start gap-3">
        <Clock3 aria-hidden className="mt-0.5 size-[18px] shrink-0 text-kb-amber" />
        <div className="min-w-0 flex-1">
          <p
            title={schedule.instruction}
            className="m-0 line-clamp-2 break-words text-[14px] font-semibold text-kb-ink"
          >
            {schedule.instruction}
          </p>
          <p className="m-0 mt-0.5 text-xs text-kb-ink-2">
            {statuses[schedule.status]} · {period}
            {schedule.type === 'cron' && ` · 计划时区 ${zone}`}
          </p>
        </div>
        <Dialog open={editing !== null} onOpenChange={open => setEditing(open ? { base: schedule } : null)}>
          {editable && (
            <DialogTrigger asChild>
              <Button size="sm" variant="ghost" className="text-kb-fg-muted">
                编辑
              </Button>
            </DialogTrigger>
          )}
          {base && (
            <DialogContent
              size="sm"
              aria-describedby={undefined}
              onEscapeKeyDown={event => {
                if (isImeComposing(event)) event.preventDefault();
              }}
            >
              <DialogTitle>编辑定时任务</DialogTitle>
              <ScheduleEditor
                key={base.version}
                base={base}
                latest={schedule}
                change={change}
                reload={() => setEditing({ base: schedule })}
                close={() => setEditing(current => (current === editing ? null : current))}
              />
            </DialogContent>
          )}
        </Dialog>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t-[0.5px] border-kb-hairline pt-2.5 text-xs leading-relaxed text-kb-ink-2">
        <p className="m-0 min-w-0">
          {when && (
            <>
              {next ? '下次执行' : '原定时间'}{' '}
              <time dateTime={when} className="kb-tabular font-medium text-kb-ink">
                {formatLocalScheduleDate(when)}
              </time>
            </>
          )}
          {schedule.type === 'once' && <span className="block">计划时区 {zone}</span>}
          {pauseMessage && <span className="mt-1 block">{pauseMessage}</span>}
        </p>
        {children}
      </div>
    </div>
  );
}

function ScheduleEditor({
  base,
  latest,
  change,
  reload,
  close,
}: {
  base: Schedule;
  latest: Schedule;
  change: Change;
  reload: () => void;
  close: () => void;
}) {
  const [instruction, setInstruction] = useState(base.instruction);
  const [type, setType] = useState(base.type);
  const [cron, setCron] = useState(base.cron ?? '');
  const [timeZone, setTimeZone] = useState(base.timeZone);
  const [wall, setWall] = useState(() => dateTimeInput(base.runAt ?? base.nextRunAt, base.timeZone));
  const [error, setError] = useState('');
  const [pendingAction, setPendingAction] = useState<ScheduleChange['action']>();
  const inFlight = useRef(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const stale = latest.version !== base.version;
  const busy = !!pendingAction;
  const locked = busy || stale;

  async function submit(action: ScheduleChange['action']) {
    if (inFlight.current || stale) return;
    const body: ScheduleChange = { action, expectedVersion: base.version };
    if (action === 'edit') {
      const zone = timeZone.trim();
      try {
        new Intl.DateTimeFormat('zh-CN', { timeZone: zone });
      } catch {
        setError('请输入有效的 IANA 时区，例如 Asia/Shanghai。');
        return;
      }
      const runAt = type === 'once' ? scheduleInstant(wall, zone, base.runAt) : null;
      if (type === 'once' && !runAt) {
        setError('该时区没有这个当地时间，请重新选择。');
        return;
      }
      if (type === 'cron' && cron.trim().split(/\s+/).length !== 5) {
        setError('Cron 表达式需要五个字段，依次为分、时、日、月、周。');
        return;
      }
      Object.assign(body, {
        instruction: instruction.trim(),
        type,
        timeZone: zone,
        cron: type === 'cron' ? cron.trim() : null,
        runAt,
      });
    }
    inFlight.current = true;
    setPendingAction(action);
    setError('');
    try {
      await change(base.id, body);
      close();
    } catch (cause) {
      setError(cause instanceof BackendApiError ? cause.desc : '变更尚未确认，请重试。');
    } finally {
      inFlight.current = false;
      setPendingAction(undefined);
    }
  }

  return (
    <form
      className="grid gap-4"
      onSubmit={event => {
        event.preventDefault();
        if (!confirmCancel) void submit('edit');
      }}
    >
      <label className={fieldClass}>
        任务指令
        <Textarea
          value={instruction}
          required
          disabled={busy}
          rows={3}
          onChange={event => setInstruction(event.target.value)}
        />
      </label>
      <div className={fieldClass}>
        <label htmlFor={`schedule-type-${base.id}`}>执行方式</label>
        <Select value={type} disabled={busy} onValueChange={value => setType(value === 'once' ? 'once' : 'cron')}>
          <SelectTrigger id={`schedule-type-${base.id}`} aria-label="执行方式" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="once">仅一次</SelectItem>
            <SelectItem value="cron">重复执行</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {type === 'once' ? (
        <label className={fieldClass}>
          执行时间
          <Input
            type="datetime-local"
            className="kb-tabular"
            required
            value={wall}
            disabled={busy}
            onChange={event => setWall(event.target.value)}
          />
        </label>
      ) : (
        <label className={fieldClass}>
          Cron 表达式
          <Input
            required
            className="font-mono"
            value={cron}
            placeholder="0 18 * * 5"
            disabled={busy}
            onChange={event => setCron(event.target.value)}
          />
          <span className="text-xs text-kb-fg-muted">分　时　日　月　周</span>
        </label>
      )}
      <label className={fieldClass}>
        时区
        <Input
          required
          value={timeZone}
          placeholder="Asia/Shanghai"
          disabled={busy}
          onChange={event => setTimeZone(event.target.value)}
        />
      </label>
      {stale ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-1 text-xs text-kb-fg-muted">
          计划已更新，请核对最新内容。
          <Button size="sm" onClick={latest.status === 'active' || latest.status === 'paused' ? reload : close}>
            {latest.status === 'active' || latest.status === 'paused' ? '载入最新版本' : '关闭'}
          </Button>
        </div>
      ) : (
        error && (
          <p role="alert" className="m-0 text-xs text-kb-danger">
            {error}
          </p>
        )
      )}
      <div className="flex flex-wrap items-center gap-1 border-t-[0.5px] border-kb-hairline pt-3">
        {confirmCancel ? (
          <>
            <Button
              size="sm"
              variant="destructive"
              loading={pendingAction === 'cancel'}
              disabled={locked}
              onClick={() => void submit('cancel')}
            >
              确认取消计划
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirmCancel(false)}>
              返回
            </Button>
          </>
        ) : (
          <>
            {!(base.status === 'paused' && base.pauseReason === 'conversation_full') && (
              <Button
                size="sm"
                variant="ghost"
                disabled={locked}
                loading={pendingAction === 'pause' || pendingAction === 'resume'}
                onClick={() => void submit(base.status === 'paused' ? 'resume' : 'pause')}
              >
                {base.status === 'paused' ? '恢复计划' : '暂停计划'}
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              className="text-kb-fg-muted"
              disabled={locked}
              onClick={() => setConfirmCancel(true)}
            >
              取消计划
            </Button>
            <Button
              type="submit"
              size="sm"
              variant="primary"
              className="ml-auto"
              loading={pendingAction === 'edit'}
              disabled={locked || !instruction.trim()}
            >
              保存
            </Button>
          </>
        )}
      </div>
    </form>
  );
}
