import { Button, IconButton } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent, DialogTitle } from '@dontskb/ui/kit/dialog';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { FileText as FileTextIcon, Info, Square, X as XIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import { MaterialViewer } from '../material-viewer';
import type { ActionOutcome } from '../operation-outcome';
import type { PersonalAgentApi } from '../personal-agent-api';
import { ProposalViewer } from '../proposals/proposal-controller';
import type { PersonalTask } from '../task-stream';
import { TaskMessage, taskKindLabels } from './task-message';

export function TaskRow({
  task,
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
}: {
  task: PersonalTask;
  busy: boolean;
  cancel: (id: string) => Promise<void>;
  action: (task: PersonalTask, kind: 'resume' | 'edit', instruction?: string) => Promise<ActionOutcome>;
  pendingEdit: (task: PersonalTask) => string | null;
  material: PersonalAgentApi['material'];
  proposalApi: PersonalAgentApi;
  approvalScope: string;
  refreshAfterWrite: () => void;
  beforeConfirm?: ((id: string) => Promise<boolean>) | undefined;
  onAdjust?: ((text: string) => void) | undefined;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const row = useRef<HTMLElement | null>(null);
  const detailsTrigger = useRef<HTMLButtonElement>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  return (
    <article ref={row} data-row-key={task.id} className="mb-7 min-w-0" data-kind={task.kind} data-state={task.status}>
      <TaskMessage
        task={task}
        busy={busy}
        pending={pendingEdit(task)}
        save={goal => action(task, 'edit', goal)}
        read={material}
        cancel={() => void cancel(task.id)}
        resume={() => void action(task, 'resume')}
        executionActions={
          <TooltipProvider>
            <Tooltip content="执行详情">
              <IconButton
                ref={detailsTrigger}
                size="sm"
                label="执行详情"
                icon={<Info aria-hidden />}
                onClick={() => setDetailsOpen(true)}
              />
            </Tooltip>
            {['running', 'stopping', 'waiting_confirmation'].includes(task.status) && (
              <Tooltip content="停止">
                <IconButton
                  size="sm"
                  label="停止"
                  icon={<Square aria-hidden />}
                  disabled={busy || task.status === 'stopping'}
                  onClick={() => void cancel(task.id)}
                />
              </Tooltip>
            )}
          </TooltipProvider>
        }
      />
      {task.proposals?.map(item => (
        <ProposalViewer
          key={item.id}
          proposal={item}
          presentation="inline"
          api={proposalApi}
          scope={approvalScope}
          close={() => {}}
          refresh={refreshAfterWrite}
          beforeConfirm={beforeConfirm}
          onAdjust={onAdjust}
        />
      ))}
      {task.rubric ? (
        <details className="mt-3 text-xs text-kb-fg-muted">
          <summary className="min-h-11 cursor-pointer content-center">模型完成自检</summary>
          <p>
            目标覆盖：{task.rubric.covered ? '通过' : '有缺口'} · 材料依据：{task.rubric.grounded ? '通过' : '待核实'} ·
            限制说明：{task.rubric.limitations ? '通过' : '缺失'}
          </p>
          {task.rubric.missing.map((item, index) => (
            <p key={`${index}:${item}`}>{item}</p>
          ))}
          <p>这是模型自检，不证明语义正确。</p>
        </details>
      ) : null}
      {selected ? (
        <MaterialViewer
          key={selected}
          taskId={task.id}
          materialId={selected}
          read={material}
          close={() => setSelected(null)}
        />
      ) : null}
      {detailsOpen ? (
        <Dialog open onOpenChange={setDetailsOpen}>
          <DialogContent
            size="lg"
            aria-describedby={undefined}
            onCloseAutoFocus={event => {
              event.preventDefault();
              detailsTrigger.current?.focus({ preventScroll: true });
            }}
          >
            <header>
              <DialogTitle>任务详情</DialogTitle>
              <Button variant="ghost" size="sm" aria-label="关闭任务详情" onClick={() => setDetailsOpen(false)}>
                <XIcon aria-hidden />
              </Button>
            </header>
            <div className="max-h-[65dvh] space-y-5 overflow-y-auto text-sm leading-relaxed [&_h3]:text-sm [&_h3]:font-semibold">
              <section>
                <h3>目标与范围</h3>
                <p>{taskKindLabels[task.kind]}</p>
                <p>{task.goal}</p>
                <p>
                  目标版本 {task.goalRevision} · 授权轮次 {task.authorization}
                </p>
                <p>
                  {
                    {
                      agent: '由助手自行决定步骤，写入须逐项确认',
                      answer: '文字问答',
                      research: '本人知识与已授权只读服务',
                      edit: '文章修改须逐项确认',
                      collect: '仅新建未发布收集文字',
                      action: '外部服务操作须逐项确认',
                    }[task.kind]
                  }
                </p>
              </section>
              <section>
                <h3>材料与来源</h3>
                {task.materials.length ? (
                  task.materials.map(item => (
                    <Button
                      key={item.id}
                      variant="ghost"
                      size="sm"
                      className="h-auto max-w-full justify-start text-left [&_small]:block"
                      onClick={() => {
                        setDetailsOpen(false);
                        setSelected(item.id);
                      }}
                    >
                      <FileTextIcon aria-hidden />
                      <span>
                        {item.title}
                        <small>
                          冻结版本 {item.revision} · {item.byteSize} 字节
                        </small>
                      </span>
                    </Button>
                  ))
                ) : (
                  <p>尚无已冻结材料。</p>
                )}
              </section>
              <section>
                <h3>用量</h3>
                <p>
                  累计模型请求 {task.modelRequests} · 工具调用 {task.toolCalls} · 预算时间（含预留）{' '}
                  {Math.ceil(task.activeMillis / 1000)} 秒
                </p>
                <p>
                  每次执行授权最多12次模型请求、32次工具、300秒；引导不重置预算。外部核实使用明确授权的有界只读预算，累计用量保留。
                </p>
                <p>
                  会话上下文 {task.historyTurns} 轮
                  {task.historyOmitted ? `；已省略 ${task.historyOmitted} 轮较早或过长问答` : ''}
                </p>
              </section>
              <section>
                <h3>权限与回执</h3>
                <p>工具与资源权限由服务端复核，材料正文不会取得额外授权。</p>
                {task.proposals
                  .filter(p => p.receipt)
                  .map(p => (
                    <p key={p.id} className="break-all text-xs text-kb-fg-muted">
                      操作 {p.receipt?.operationId} · 结果修订 {p.receipt?.revision}
                    </p>
                  ))}
              </section>
              <section>
                <h3>诊断</h3>
                <p className="break-all text-xs text-kb-fg-muted">任务 {task.id}</p>
              </section>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
    </article>
  );
}
