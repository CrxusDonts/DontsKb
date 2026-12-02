import { IconButton } from '@dontskb/ui/kit/button';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { MessageSquarePlus, Pencil, RotateCcw, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { ConversationForkMenu } from '../messages/conversation-fork-menu';
import { SentReferences } from '../messages/sent-references';
import { QueuedTaskEditor } from '../messages/task-banner';
import type { ConversationMessage, PersonalTask, WorkRef } from '../runtime/task-stream';
import type { usePersonalAgent } from '../runtime/use-personal-agent';

const queueIconClass = 'size-8 rounded-md pointer-coarse:min-h-10 pointer-coarse:min-w-10';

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
    <TooltipProvider>
      <section aria-label="待处理任务" className="shrink-0 px-3 pb-1 sm:px-4">
        <div className="rounded-kb-control border border-kb-line/60 bg-kb-subtle/40 px-2.5 py-1.5">
          <h2 className="m-0 px-0.5 py-0 text-xs font-medium leading-5 text-kb-fg-muted">
            待处理任务（{tasks.length}）
          </h2>
          <ol className="m-0 max-h-[min(24dvh,9rem)] list-decimal overflow-y-auto overscroll-contain p-0 pl-5 marker:text-xs marker:text-kb-fg-muted">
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
          </ol>
        </div>
      </section>
    </TooltipProvider>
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
      data-row-key={task.id}
      aria-label={task.goal}
      className="m-0 p-0 pl-0.5 outline-none focus-visible:ring-2 focus-visible:ring-kb-ring"
    >
      <div className="flex min-w-0 items-center gap-1.5">
        <p className="m-0 min-w-0 flex-1 truncate p-0 text-xs text-kb-fg" title={task.goal}>
          {task.goal}
        </p>
        <div className="flex shrink-0 items-center">
          <ConversationForkMenu anchor={{ kind: 'task_goal', id: task.id, goalRevision: task.goalRevision }} />
          {pending ? (
            <Tooltip content={pending.action === 'apply' ? '核实补充' : '核实移除'}>
              <IconButton
                label={pending.action === 'apply' ? '核实补充' : '核实移除'}
                icon={<RotateCcw aria-hidden />}
                size="sm"
                className={queueIconClass}
                disabled={disabled}
                onClick={() => void queueAction(pending.action)}
              />
            </Tooltip>
          ) : (
            <>
              <Tooltip content={pendingEdit === null ? '编辑' : '核实编辑'}>
                <IconButton
                  label={pendingEdit === null ? '编辑' : '核实编辑'}
                  icon={<Pencil aria-hidden />}
                  size="sm"
                  className={queueIconClass}
                  disabled={!editable}
                  ref={editButton}
                  onClick={() => setEditRevision(task.goalRevision)}
                />
              </Tooltip>
              {canApply && (
                <Tooltip content="补充到当前任务">
                  <IconButton
                    label="补充到当前任务"
                    icon={<MessageSquarePlus aria-hidden />}
                    size="sm"
                    className={queueIconClass}
                    disabled={disabled}
                    onClick={() => void queueAction('apply')}
                  />
                </Tooltip>
              )}
              <Tooltip content="移除">
                <IconButton
                  label="移除"
                  icon={<X aria-hidden />}
                  size="sm"
                  className={queueIconClass}
                  disabled={disabled}
                  onClick={() => void queueAction('withdraw')}
                />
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
