import { MessageSquarePlus, Pencil, RotateCcw, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button } from '../cuelark/button';
import { Queue } from '../cuelark/queue';
import { Tooltip, TooltipContent, TooltipTrigger } from '../cuelark/tooltip';
import { ConversationForkMenu } from '../messages/conversation-fork-menu';
import { SentReferences } from '../messages/sent-references';
import { QueuedTaskEditor } from '../messages/task-banner';
import type { ConversationMessage, PersonalTask, WorkRef } from '../runtime/task-stream';
import type { usePersonalAgent } from '../runtime/use-personal-agent';
import { ScheduleRunEvent } from '../schedules/schedule-run-event';

const queueIconClass = 'size-8 rounded-full pointer-coarse:min-h-10 pointer-coarse:min-w-10';

type QueueAgent = Pick<
  ReturnType<typeof usePersonalAgent>,
  'busy' | 'taskAction' | 'pendingEdit' | 'taskQueueAction' | 'pendingQueueAction'
>;

export function PendingTaskQueue({
  tasks,
  triggerMessages,
  open,
  activeTask,
  agent,
}: {
  tasks: PersonalTask[];
  triggerMessages?: Map<string, ConversationMessage>;
  open?: (ref: WorkRef) => void;
  activeTask: PersonalTask | undefined;
  agent: QueueAgent;
}) {
  if (!tasks.length) return null;
  return (
    <>
      <Queue
        items={tasks}
        aria-label="待处理任务"
        label="待处理任务"
        className="mx-3 mb-1 shrink-0 gap-1 p-1.5 sm:mx-4"
      >
        {tasks.map(task => (
          <PendingTaskRow
            key={task.id}
            task={task}
            references={triggerMessages?.get(task.id)?.sentReferences}
            open={open}
            activeTask={activeTask}
            agent={agent}
          />
        ))}
      </Queue>
    </>
  );
}

function PendingTaskRow({
  task,
  references,
  open,
  activeTask,
  agent,
}: {
  task: PersonalTask;
  references: ConversationMessage['sentReferences'];
  open: ((ref: WorkRef) => void) | undefined;
  activeTask: PersonalTask | undefined;
  agent: QueueAgent;
}) {
  const [editRevision, setEditRevision] = useState<number>();
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string>();
  const flight = useRef(false);
  const editButton = useRef<HTMLButtonElement>(null);
  const pending = agent.pendingQueueAction(task.id);
  const pendingEdit = agent.pendingEdit(task);
  const editable = !agent.busy && !working && !pending;
  const canApply = task.canApplyQueuedText && activeTask?.status === 'running' && !activeTask.workflow;
  const disabled = agent.busy || working || pendingEdit !== null;

  async function queueAction(kind: 'apply' | 'withdraw') {
    if (flight.current) return;
    flight.current = true;
    setWorking(true);
    setError(undefined);
    const outcome = await agent.taskQueueAction(task, kind, activeTask);
    if (outcome === 'acknowledged') return;
    flight.current = false;
    setWorking(false);
    setError(outcome === 'rejected' ? '任务状态已变化，操作未完成。' : '操作尚未确认，请重试核实。');
  }

  return (
    <li
      tabIndex={-1}
      data-id={task.id}
      data-row-key={task.id}
      aria-label={task.goal}
      className="m-0 min-w-0 rounded-kb-tile border-[0.5px] border-kb-hairline bg-kb-well/65 px-3 py-1 outline-none focus-visible:ring-2 focus-visible:ring-kb-ring pointer-coarse:py-0"
    >
      {task.scheduleTrigger && <ScheduleRunEvent task={task} trigger={task.scheduleTrigger} />}
      <div className="flex min-w-0 items-center gap-1.5">
        {!task.scheduleTrigger && (
          <p className="m-0 min-w-0 flex-1 truncate p-0 text-xs text-kb-fg" title={task.goal}>
            {task.goal}
          </p>
        )}
        <div className="flex shrink-0 items-center">
          <ConversationForkMenu anchor={{ kind: 'task_goal', id: task.id, goalRevision: task.goalRevision }} />
          {pending ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={pending.action === 'apply' ? '核实补充' : '核实移除'}
                  className={queueIconClass}
                  disabled={disabled}
                  onClick={() => void queueAction(pending.action)}
                >
                  <RotateCcw aria-hidden />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{pending.action === 'apply' ? '核实补充' : '核实移除'}</TooltipContent>
            </Tooltip>
          ) : (
            <>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={pendingEdit === null ? '编辑' : '核实编辑'}
                    className={queueIconClass}
                    disabled={!editable}
                    ref={editButton}
                    onClick={() => setEditRevision(task.goalRevision)}
                  >
                    <Pencil aria-hidden />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{pendingEdit === null ? '编辑' : '核实编辑'}</TooltipContent>
              </Tooltip>
              {canApply && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label="补充到当前任务"
                      className={queueIconClass}
                      disabled={disabled}
                      onClick={() => void queueAction('apply')}
                    >
                      <MessageSquarePlus aria-hidden />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>补充到当前任务</TooltipContent>
                </Tooltip>
              )}
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label="移除"
                    className={queueIconClass}
                    disabled={disabled}
                    onClick={() => void queueAction('withdraw')}
                  >
                    <X aria-hidden />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>移除</TooltipContent>
              </Tooltip>
            </>
          )}
        </div>
      </div>
      <SentReferences references={references} open={open} />
      {error && (
        <p role="status" className="m-0 text-xs text-kb-warning">
          {error}
        </p>
      )}
      {editRevision !== undefined && editRevision === task.goalRevision && (
        <QueuedTaskEditor
          initialGoal={task.goal}
          pending={pendingEdit}
          busy={!editable}
          close={() => setEditRevision(undefined)}
          returnFocus={() => editButton.current?.focus({ preventScroll: true })}
          save={goal => agent.taskAction(task, 'edit', goal)}
        />
      )}
    </li>
  );
}
