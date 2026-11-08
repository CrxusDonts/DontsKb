import './personal-agent.css';
import { AgentResponse } from '@dontskb/ui/agent-response';
import { Button } from '@dontskb/ui/button';
import { Dialog } from '@dontskb/ui/dialog';
import {
  ArrowUpRight as ArrowSquareOutIcon,
  CircleCheck as CheckCircleIcon,
  FileText as FileTextIcon,
  Search as MagnifyingGlassIcon,
  Bot as RobotIcon,
  CircleAlert as WarningCircleIcon,
  X as XIcon,
} from 'lucide-react';
import { Link } from '@tanstack/react-router';
import { useRef, useState } from 'react';
import ReactMarkdown, { defaultUrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { MaterialViewer } from './material-viewer';
import type { ActionOutcome } from './operation-outcome';
import type { PersonalAgentApi } from './personal-agent-api';
import { ProposalViewer } from './proposal-viewer';
import { QueuedTaskEditor } from './queued-task-editor';
import type { PersonalTask } from './task-stream';

const labels: Record<PersonalTask['status'], string> = {
  queued: '排队中',
  running: '正在回答',
  stopping: '正在停止',
  completed: '回答已完成',
  blocked: '受阻',
  cancelled: '已取消',
  waiting_confirmation: '待你确认',
};
const reasons: Record<string, string> = {
  agent_model_unavailable: '模型配置已变化或暂不可用。输入与已有回答已保留。',
  session_revoked: '发起任务的设备会话已撤销或到期，执行已停止。',
  execution_interrupted: '上次执行中断，结果尚未完成。已有内容和用量已保留。',
  agent_budget_exhausted: '本次执行预算已用尽，已有内容已保留。',
  model_output_incomplete: '模型回答被截断、过滤或未正常结束，尚未完成。',
  model_execution_failed: '模型未能完成回答，已有内容已保留。',
  edit_check_failed: '已执行的修改保留正式回执，任务尚未完整覆盖目标。可继续检查剩余目标。',
  research_check_failed: '研究结果未通过模型完成自检。材料、计划与用量已保留，可补充要求后继续。',
  completion_check_failed: '执行已结束，但回答未通过完整性检查。',
  payload_too_large: '回答超过本次支持的大小，尚未完成。',
  revision_conflict: '文章已更新，原提案未应用。请重新读取文章并发起新修改。',
  proposal_expired: '提案已过期，请重新读取文章并生成提案。',
  proposal_rejected: '提案已拒绝。可调整要求后发起新任务。',
  execution_stopped: '本次执行已停止，已有内容已保留。',
};
function taskStatus(task: PersonalTask) {
  return task.proposals.some(p => p.status === 'unknown')
    ? '服务操作结果待核实'
    : task.proposals.some(p => p.status === 'executing')
      ? '正在执行服务操作'
      : task.kind === 'action' && task.status === 'completed'
        ? '服务操作已完成'
        : task.kind === 'research' && task.status === 'running'
          ? '正在研究'
          : task.kind === 'research' && task.status === 'completed'
            ? '研究已完成'
            : task.kind === 'edit' && task.status === 'running'
              ? '正在准备修改'
              : task.kind === 'edit' && task.status === 'completed'
                ? '修改已保存'
                : task.kind === 'collect' && task.status === 'running'
                  ? '正在整理收集'
                  : task.kind === 'collect' && task.status === 'completed'
                    ? '条目已收集'
                    : labels[task.status];
}
function actionLabel(action: string) {
  return (
    (
      {
        model: '正在生成与核对回答',
        search_knowledge: '正在检索知识文章',
        read_document: '正在阅读冻结材料',
        read_document_structure: '正在核对文章结构',
        prepare_document_edit: '正在准备修改提案',
        create_capture_note: '正在整理收集条目',
        list_connection_actions: '正在检查可用服务操作',
        prepare_connection_action: '正在准备服务操作提案',
        plan_enter: '正在梳理任务目标',
        plan_write: '正在更新工作计划',
        load_skill_through_path: '正在加载研究方法',
      } as Record<string, string>
    )[action] ?? '正在处理任务'
  );
}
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
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [proposalId, setProposalId] = useState<string | null>(null);
  const row = useRef<HTMLElement | null>(null);
  const [editing, setEditing] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const active = task.status === 'running' || task.status === 'stopping';
  const text = task.answer ?? task.partialText;
  return (
    <article ref={row} data-row-key={task.id} className="personal-task" data-kind={task.kind} data-state={task.status}>
      {task.kind !== 'answer' ? (
        <header className="personal-task-goal">
          <div className="personal-task-eyebrow">
            <span role="status" aria-live="polite" className="personal-status" data-state={task.status}>
              {taskStatus(task)}
            </span>
            <span>目标修订 {task.goalRevision}</span>
            {task.status === 'queued' || task.status === 'waiting_confirmation' ? (
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => void cancel(task.id)}>
                {task.status === 'queued' ? '撤销排队' : '停止'}
              </Button>
            ) : null}
          </div>
          <h3>{task.goal.length > 90 ? task.goal.slice(0, 90) + '…' : task.goal}</h3>
          {active && task.currentAction ? (
            <p className="personal-current-action">
              <MagnifyingGlassIcon aria-hidden />
              <span>当前：{actionLabel(task.currentAction)}</span>
            </p>
          ) : null}
        </header>
      ) : null}
      <div className="personal-user-message">
        <p>{task.goal}</p>
      </div>
      {task.kind === 'answer' ? (
        <div className="personal-answer-byline">
          <span className="personal-agent-glyph">
            <RobotIcon aria-hidden />
          </span>
          <span>Agent</span>
          <span role="status" aria-live="polite">
            {taskStatus(task)}
          </span>
          {task.status === 'queued' ? (
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => void cancel(task.id)}>
              撤销排队
            </Button>
          ) : null}
        </div>
      ) : null}
      {task.requestedKind === 'auto' && task.kind !== 'auto' ? (
        <p className="text-xs text-kb-fg-muted" aria-label="执行步骤">
          已判断为：
          {{ answer: '回答', research: '研究', edit: '修改文章', collect: '收集', action: '调用服务' }[task.kind]}
        </p>
      ) : null}
      {task.plan ? (
        <details className="personal-plan" open={active}>
          <summary>
            <RobotIcon aria-hidden />
            <span>工作计划</span>
          </summary>
          <div className="personal-plan-content">
            <ReactMarkdown
              skipHtml
              remarkPlugins={[remarkGfm]}
              components={{
                img: ({ alt }) => <span>[图片：{alt || '未加载'}]</span>,
                a: ({ href, children }) => (
                  <a href={href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
                    {children}
                  </a>
                ),
              }}
            >
              {task.plan}
            </ReactMarkdown>
          </div>
        </details>
      ) : null}
      {task.kind !== 'answer' && task.materials.length ? (
        <section className="personal-activity" aria-label="关键活动">
          <h4>关键活动</h4>
          <div className="personal-activity-list">
            <div className="personal-activity-row">
              <strong>材料已冻结</strong>
              <p>{task.materials.length} 份材料，后续更新不会改变本次依据。</p>
            </div>
            <div className="personal-activity-row" data-current={active}>
              <strong>{active && task.currentAction ? actionLabel(task.currentAction) : '阅读与核对'}</strong>
              <p>
                已读取 {task.materials.filter(item => item.readCharacters > 0).length}{' '}
                份材料的实际正文；引用可打开核对。
              </p>
            </div>
          </div>
        </section>
      ) : null}
      {text ? (
        <AgentResponse
          announce={false}
          showActions={false}
          status={active ? 'streaming' : task.status === 'completed' ? 'complete' : 'error'}
        >
          <div className="min-w-0 break-words text-sm leading-8 [&_p]:my-3 [&_h2]:mt-6 [&_h2]:text-lg [&_h3]:mt-5 [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-panel [&_pre]:p-4 [&_table]:block [&_table]:overflow-x-auto [&_a]:text-accent">
            <ReactMarkdown
              skipHtml
              urlTransform={value => (value.startsWith('dontskb-material:') ? value : defaultUrlTransform(value))}
              remarkPlugins={[remarkGfm]}
              components={{
                img: ({ alt }) => <span>[图片：{alt || '未加载'}]</span>,
                a: ({ href, children }) =>
                  href?.startsWith('dontskb-material:') ? (
                    task.materials.some(item => item.id === href.slice('dontskb-material:'.length)) ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="cursor-pointer text-accent underline underline-offset-4"
                        onClick={() => setSelected(href.slice('dontskb-material:'.length))}
                      >
                        {children}
                      </Button>
                    ) : (
                      <span>{children}（来源未核实）</span>
                    )
                  ) : (
                    <a href={href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
                      {children}
                    </a>
                  ),
              }}
            >
              {text}
            </ReactMarkdown>
          </div>
        </AgentResponse>
      ) : active ? (
        <p className="text-sm text-muted">等待模型响应…</p>
      ) : null}
      {task.blocker ? (
        <p className="personal-blocker" role="alert">
          <WarningCircleIcon aria-hidden />
          {reasons[task.blocker] ?? '本次任务尚未完成。已有内容已保留。'}
        </p>
      ) : null}
      {task.status === 'cancelled' && text ? <p className="text-xs text-muted">以上为停止前的未完成内容。</p> : null}
      {task.proposals?.map(item =>
        proposalId === item.id ? (
          <ProposalViewer
            key={item.id}
            proposal={item}
            presentation={item.kind === 'mcp_action' ? 'dialog' : 'responsive'}
            api={proposalApi}
            scope={approvalScope}
            sourceCount={task.materials.filter(material => material.readCharacters > 0).length}
            close={() => {
              setProposalId(null);
              requestAnimationFrame(() =>
                row.current
                  ?.querySelector<HTMLButtonElement>(`[data-proposal-id="${item.id}"]`)
                  ?.focus({ preventScroll: true }),
              );
            }}
            refresh={refreshAfterWrite}
            beforeConfirm={beforeConfirm}
          />
        ) : (
          <section key={item.id} className="personal-proposal-card" data-state={item.status}>
            <div className="personal-proposal-heading">
              <span className="personal-proposal-glyph">
                {item.status === 'applied' ? <CheckCircleIcon aria-hidden /> : <FileTextIcon aria-hidden />}
              </span>
              <div>
                <h4>{item.summary}</h4>
                <p>
                  {item.status === 'executing'
                    ? '正在执行或核实'
                    : item.status === 'unknown'
                      ? '结果未知，请核实原操作'
                      : item.status === 'pending'
                        ? '待确认 · 确认后才会正式写入'
                        : item.status === 'applied'
                          ? item.kind === 'mcp_action'
                            ? `服务结果已核实 · 修订 ${item.receipt?.revision}`
                            : item.kind === 'capture_note'
                              ? '收集条目已创建'
                              : `已保存修订 ${item.receipt?.revision}`
                          : item.status === 'conflicted'
                            ? '存在版本冲突 · 原提案未应用'
                            : item.status === 'expired'
                              ? '已过期'
                              : '已撤销或拒绝'}
                </p>
              </div>
            </div>
            <div className="personal-proposal-facts">
              <span>
                基准版本<strong>{item.baseRevision}</strong>
              </span>
              <span>
                目标修订<strong>{item.goalRevision}</strong>
              </span>
              <span>
                正式写入<strong>{item.status === 'applied' ? '回执已保存' : '逐项确认'}</strong>
              </span>
            </div>
            <div className="personal-proposal-actions">
              <Button
                variant={item.status === 'pending' ? 'primary' : 'secondary'}
                size="sm"
                data-proposal-id={item.id}
                onClick={() => {
                  setProposalId(item.id);
                }}
              >
                检查提案与回执
              </Button>
              {item.receipt?.action === 'document_edit' ? (
                <Link to="/documents/$documentId" params={{ documentId: item.receipt.targetId }}>
                  打开文章 <ArrowSquareOutIcon aria-hidden />
                </Link>
              ) : null}
              {item.receipt?.action === 'capture_note' ? (
                <Link to="/captures/$captureId" params={{ captureId: item.receipt.targetId }}>
                  打开收集条目 <ArrowSquareOutIcon aria-hidden />
                </Link>
              ) : null}
            </div>
          </section>
        ),
      )}
      {task.materials.length ? (
        <div className="personal-task-materials" aria-label="任务材料">
          {task.materials.map(item => (
            <Button
              key={item.id}
              size="sm"
              variant="ghost"
              className="personal-material-chip"
              onClick={() => setSelected(item.id)}
            >
              <FileTextIcon aria-hidden />
              <span className="truncate">
                {item.title} · v{item.revision}
              </span>
            </Button>
          ))}
        </div>
      ) : null}
      {task.status === 'blocked' ? (
        <Button disabled={busy} className="mt-3 min-h-11" onClick={() => void action(task, 'resume')}>
          继续任务（新预算）
        </Button>
      ) : null}
      {task.status === 'queued' ? (
        <Button
          disabled={busy}
          className="mt-3 min-h-11"
          onClick={() => {
            setEditing(true);
          }}
        >
          编辑排队目标
        </Button>
      ) : null}
      {task.rubric ? (
        <details className="mt-3 text-xs text-muted">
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
      {editing ? (
        <QueuedTaskEditor
          initialGoal={task.goal}
          pending={pendingEdit(task)}
          busy={busy}
          save={goal => action(task, 'edit', goal)}
          close={() => setEditing(false)}
        />
      ) : null}
      <div className="personal-execution-details">
        <Button variant="ghost" size="sm" onClick={() => setDetailsOpen(true)}>
          执行详情
        </Button>
      </div>
      {detailsOpen ? (
        <Dialog
          open
          aria-label="任务详情"
          onOpenChange={setDetailsOpen}
          className="personal-task-drawer personal-agent-screen"
        >
          <header>
            <h2>任务详情</h2>
            <Button variant="ghost" size="icon" aria-label="关闭任务详情" onClick={() => setDetailsOpen(false)}>
              <XIcon aria-hidden />
            </Button>
          </header>
          <div className="personal-details-body">
            <section>
              <h3>目标与范围</h3>
              <p>{task.goal}</p>
              <p>
                目标版本 {task.goalRevision} · 授权轮次 {task.authorization}
              </p>
              <p>
                {
                  {
                    auto: '正在判断任务类型',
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
                    className="personal-detail-material"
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
                  <p key={p.id} className="personal-diagnostic">
                    操作 {p.receipt?.operationId} · 结果修订 {p.receipt?.revision}
                  </p>
                ))}
            </section>
            <section>
              <h3>诊断</h3>
              <p className="personal-diagnostic">任务 {task.id}</p>
            </section>
          </div>
        </Dialog>
      ) : null}
    </article>
  );
}
