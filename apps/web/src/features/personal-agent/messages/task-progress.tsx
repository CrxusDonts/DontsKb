import { Button } from '@dontskb/ui/kit/button';
import {
  ChainOfThought,
  ChainOfThoughtContent,
  ChainOfThoughtStep,
  ChainOfThoughtSteps,
  ChainOfThoughtTrigger,
  ReasoningBlock,
} from '@dontskb/ui/kit/chain-of-thought';
import { cn } from '@dontskb/ui/kit/cn';
import { CheckCircle2, FilePenLine, LoaderCircle, Sparkles } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import type { PersonalTask } from '../runtime/task-stream';
import { type ExecutionApi, type ExecutionItem, ExecutionItemView } from './execution-item';
import { resolveToolIcon } from './execution-semantics';
import { MessageHistory } from './message-history';

const tools: Record<string, string> = {
  prepare_document_artifact: '生成图表作品',
  revise_document_artifact: '修订图表作品',
  inspect_document_artifact: '检查图表作品',
  read_block_source: '读取图表源码',
  execute: '运行代码',
  read_file: '读取代码文件',
  write_file: '编写代码文件',
  edit_file: '修改代码文件',
  list_files: '查看工作区',
  glob_files: '查找工作区文件',
  grep_files: '检索工作区内容',
  sync_materials_to_sandbox: '同步材料到沙箱',
  publish_workspace_output: '发布工作区产物',
  inspect_sandbox_image: '查看沙箱图片',
  tavily_search: '搜索互联网',
  tavily_extract: '提取网页',
  tavily_crawl: '爬取站点',
  tavily_research: '发起网络研究',
  tavily_research_result: '查询研究结果',
  search_knowledge: '搜索知识库',
  read_document: '读取材料',
  read_document_structure: '读取文章结构',
  read_document_blocks: '读取文章结构',
  get_document_capabilities: '了解文章格式',
  inspect_document_candidate: '检查文章候选',
  revise_document_candidate: '修订文章候选',
  apply_document_candidate: '保存文章',
  prepare_document_edit: '生成修改候选',
  prepare_document_create: '生成文章候选',
  read_capture: '读取收集条目',
  list_connection_tools: '查看可用服务',
  query_connection: '查询服务',
  create_capture_note: '整理收集条目',
  list_connection_actions: '检查可用服务操作',
  prepare_connection_action: '准备服务操作提案',
  plan_enter: '梳理任务目标',
  plan_write: '更新工作计划',
  load_skill_through_path: '加载技能',
  ask_user: '向用户确认',
};

function label(action: string) {
  if (action.startsWith('preparing:')) return `正在准备：${tools[action.slice('preparing:'.length)] ?? '工具操作'}`;
  return tools[action] ?? '工具操作';
}

export function TaskProgress({
  task,
  hasText,
  executionActions,
  api,
  scope,
  sources,
  onOpenWorkspaceFile,
}: {
  task: PersonalTask;
  hasText: boolean;
  executionActions?: ReactNode | undefined;
  api?: ExecutionApi | undefined;
  scope?: string | undefined;
  sources?: ReactNode | undefined;
  onOpenWorkspaceFile?: ((filePath: string) => void) | undefined;
}) {
  const [showAll, setShowAll] = useState(false);
  const active = task.status === 'running' || task.status === 'stopping';
  const live = (task.activityEvents ?? []).flatMap(event =>
    event.payload.executionItem ? [event.payload.executionItem] : [],
  );
  const [expanded, setExpanded] = useState(active && live.length > 0);
  const [saved, setSaved] = useState<ExecutionItem[]>([]);
  const [cursor, setCursor] = useState<string>();
  const [historyError, setHistoryError] = useState<'initial' | 'more' | null>(null);
  const historyRequest = useRef(0);
  const earlierAbort = useRef<AbortController | null>(null);
  const [savedTask, setSavedTask] = useState(task.id);
  const [resolvedTask, setResolvedTask] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [reload, setReload] = useState(0);
  const approvalRevision = (task.proposals ?? []).map(proposal => `${proposal.id}:${proposal.status}`).join('|');
  const autoOpened = useRef(false);
  const manuallyOpened = useRef(false);
  const manuallyClosed = useRef(false);
  const moving =
    active && task.status !== 'stopping' && (!hasText || (task.currentAction && task.currentAction !== 'model'));

  useEffect(() => {
    manuallyOpened.current = false;
    manuallyClosed.current = false;
    autoOpened.current = false;
  }, [task.id]);

  useEffect(() => {
    if (!active) {
      setExpanded(false);
      setShowAll(false);
      autoOpened.current = false;
      manuallyOpened.current = false;
      return;
    }
    if (hasText && !moving && autoOpened.current && !manuallyOpened.current) {
      setExpanded(false);
      autoOpened.current = false;
    }
  }, [active, hasText, moving]);

  useEffect(() => {
    if ((!expanded && (!active || manuallyClosed.current)) || !api?.executionItems) return;
    const abort = new AbortController();
    const request = ++historyRequest.current;
    earlierAbort.current?.abort();
    if (savedTask !== task.id) {
      setSaved([]);
      setCursor(undefined);
      setSavedTask(task.id);
    }
    setLoading(true);
    setHistoryError(null);
    void api
      .executionItems(task.id, undefined, abort.signal)
      .then(page => {
        if (abort.signal.aborted || request !== historyRequest.current) return;
        setSaved(page.items);
        setCursor(page.nextCursor);
      })
      .catch(() => {
        if (!abort.signal.aborted && request === historyRequest.current) setHistoryError('initial');
      })
      .finally(() => {
        if (!abort.signal.aborted && request === historyRequest.current) {
          setResolvedTask(task.id);
          setLoading(false);
        }
      });
    return () => {
      abort.abort();
      earlierAbort.current?.abort();
      historyRequest.current++;
    };
  }, [task.id, expanded, active, api, reload, approvalRevision]);

  const merged = new Map<string, ExecutionItem>();
  for (const item of [...[...(savedTask === task.id ? saved : [])].reverse(), ...live]) {
    const previous = merged.get(item.id);
    if (!previous || item.revision >= previous.revision) merged.set(item.id, item);
  }
  const items = [...merged.values()].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
  const visibleItems = items.filter(item => item.status !== 'final_candidate' || !hasText);
  const hasItems = visibleItems.length > 0;

  useEffect(() => {
    if (active && moving && hasItems && !autoOpened.current && !manuallyClosed.current) {
      setExpanded(true);
      autoOpened.current = true;
    }
  }, [active, moving, hasItems]);

  async function earlier() {
    if (!api || !cursor || loading) return;
    const abort = new AbortController();
    earlierAbort.current = abort;
    const request = ++historyRequest.current;
    setLoading(true);
    setHistoryError(null);
    try {
      const page = await api.executionItems(task.id, cursor, abort.signal);
      if (abort.signal.aborted || request !== historyRequest.current) return;
      setSaved(old => [...page.items, ...old]);
      setCursor(page.nextCursor);
    } catch {
      if (!abort.signal.aborted && request === historyRequest.current) setHistoryError('more');
    } finally {
      if (!abort.signal.aborted && request === historyRequest.current) setLoading(false);
    }
  }

  function handleOpenChange(next: boolean) {
    manuallyOpened.current = next;
    manuallyClosed.current = !next;
    setExpanded(next);
    if (!next) {
      earlierAbort.current?.abort();
      historyRequest.current++;
      setLoading(false);
    } else if (api?.executionItems) {
      setLoading(true);
    }
  }

  const activeMillis =
    typeof task.executionUsage?.activeMillis === 'number'
      ? task.executionUsage.activeMillis
      : task.activeMillis;
  const seconds = Math.floor(activeMillis / 1000);
  const formattedDuration = seconds >= 60 ? `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒` : `${seconds} 秒`;
  const toolAttempts = task.executionUsage?.toolAttempts ?? task.toolCalls;
  const attemptScope = task.executionUsage && (task.executionPolicy?.budgetEpoch ?? 1) > 1 ? '本次处理' : '';
  const read = task.materials.filter(item => item.readCharacters > 0);
  const summaryParts: string[] = [];
  if (read.length > 0) summaryParts.push(`${read.length} 个来源`);
  if (toolAttempts > 0) summaryParts.push(`${toolAttempts} 步`);
  if (seconds > 0) summaryParts.push(formattedDuration);
  const collapsedTitle =
    summaryParts.length > 0 ? `${attemptScope || '已处理'} · ${summaryParts.join(' · ')}` : '查看步骤';
  const title =
    task.status === 'stopping'
      ? '正在停止'
      : moving
        ? task.workflow
          ? {
              read_source: '正在读取材料',
              draft: task.workflow.type === 'organize_capture' ? '正在起草内容' : '正在生成新图',
              render: '正在渲染图表',
              visual_review: '正在检查图表',
              prepare_review: '正在准备审阅',
            }[task.workflow.step]
          : task.currentAction && task.currentAction !== 'model'
            ? label(task.currentAction)
            : '思考中'
        : active
          ? '正在回复'
          : collapsedTitle;

  const groups: { key: string; action: string; count: number }[] = [];
  const seen = new Set<string>();
  for (const event of task.activityEvents ?? []) {
    if (seen.has(event.eventId)) continue;
    seen.add(event.eventId);
    const action = event.kind === 'activity' ? event.payload.task?.currentAction : undefined;
    if (!action || action === 'model' || action.startsWith('preparing:')) continue;
    const previous = groups.at(-1);
    if (previous?.action === action) previous.count++;
    else groups.push({ key: event.eventId, action, count: 1 });
  }

  const thinking = (task.activityEvents ?? [])
    .filter(event => event.kind === 'thinking_delta')
    .map(event => event.payload.text ?? '')
    .join('');
  const lastEvent = (task.activityEvents ?? []).at(-1);
  const isThinkingStreaming =
    Boolean(thinking) &&
    active &&
    !hasText &&
    (!task.currentAction || task.currentAction === 'model') &&
    (!hasItems || lastEvent?.kind === 'thinking_delta');

  const showMessageHistoryFallback = !hasItems && !loading && (!api?.executionItems || resolvedTask === task.id);
  const activeStepWindow = 4;
  const renderedItems = active && !showAll ? visibleItems.slice(-activeStepWindow) : visibleItems;
  const hiddenActiveSteps = Math.max(0, visibleItems.length - activeStepWindow);
  const renderedGroups = showAll ? groups : groups.slice(-4);
  const completedCollapsed = !active && !expanded;

  return (
    <div
      role="group"
      aria-label="执行步骤"
      data-completed-collapsed={completedCollapsed ? 'true' : undefined}
      className={cn(
        'min-w-0 text-[13px] text-kb-fg-muted transition-opacity duration-(--kb-dur-fast)',
        completedCollapsed ? 'my-1.5 opacity-75 hover:opacity-100 focus-within:opacity-100' : 'my-2.5',
      )}
    >
      <ChainOfThought open={expanded} onOpenChange={handleOpenChange}>
        <ChainOfThoughtTrigger
          active={Boolean(moving)}
          statusRole={Boolean(moving)}
          className={completedCollapsed ? 'text-xs font-normal text-kb-fg-muted/90 hover:text-kb-fg' : undefined}
          icon={
            moving ? (
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden className="size-1.5 rounded-full bg-kb-primary motion-safe:animate-pulse" />
                <LoaderCircle
                  data-testid="agent-activity-indicator"
                  aria-hidden
                  className="text-kb-primary motion-safe:animate-spin motion-safe:[animation-duration:1.4s]"
                />
              </span>
            ) : task.status === 'completed' ? (
              <CheckCircle2 aria-hidden className="text-kb-success" />
            ) : (
              <Sparkles aria-hidden className="text-kb-fg-faint" />
            )
          }
          actions={executionActions}
        >
          {title}
        </ChainOfThoughtTrigger>

        <ChainOfThoughtContent keepMounted>
          <div className="min-w-0 space-y-2.5">
            {thinking && (
              <ReasoningBlock isStreaming={isThinkingStreaming} title={isThinkingStreaming ? '正在思考…' : '思考过程'}>
                {thinking}
              </ReasoningBlock>
            )}

            {showMessageHistoryFallback && (
              <MessageHistory key={`${scope ?? ''}:${task.id}:${task.goalRevision}`} task={task} api={api} />
            )}

            {hasItems ? (
              <div className="min-w-0">
                <ChainOfThoughtSteps>
                  {renderedItems.map(item => (
                    <ExecutionItemView
                      key={item.id}
                      item={item}
                      api={api}
                      label={label(item.name)}
                      visible={expanded}
                      onOpenWorkspaceFile={onOpenWorkspaceFile}
                    />
                  ))}
                </ChainOfThoughtSteps>
                {active && hiddenActiveSteps > 0 && (
                  <button
                    type="button"
                    className="mt-1 min-h-8 cursor-pointer border-0 bg-transparent pl-7 text-xs text-kb-fg-muted hover:text-kb-fg"
                    onClick={() => setShowAll(!showAll)}
                  >
                    {showAll ? '收起更早的步骤' : `展开更早的 ${hiddenActiveSteps} 步`}
                  </button>
                )}
              </div>
            ) : groups.length > 0 ? (
              <div className="min-w-0">
                <ChainOfThoughtSteps>
                  {renderedGroups.map(step => {
                    const { category, Icon } = resolveToolIcon(step.action);
                    return (
                      <ChainOfThoughtStep
                        key={step.key}
                        icon={<Icon aria-hidden data-tool-icon={category} />}
                        status="complete"
                        label={label(step.action)}
                        meta={
                          step.count > 1 ? (
                            <span className="text-xs tabular-nums text-kb-fg-faint">× {step.count}</span>
                          ) : undefined
                        }
                      >
                        <div className="rounded-kb-control border border-kb-line bg-kb-sidebar px-2.5 py-1.5 text-xs text-kb-fg-muted">
                          <span>工具标识：</span>
                          <code className="break-all font-mono text-kb-fg">{step.action}</code>
                        </div>
                      </ChainOfThoughtStep>
                    );
                  })}
                </ChainOfThoughtSteps>
                {groups.length > 4 && (
                  <button
                    type="button"
                    className="mt-1 min-h-8 cursor-pointer border-0 bg-transparent pl-7 text-left text-xs font-normal text-kb-fg-muted underline-offset-4 hover:text-kb-fg hover:underline pointer-coarse:min-h-11"
                    onClick={() => setShowAll(!showAll)}
                  >
                    {showAll ? '收起更早的步骤' : '展开更早的步骤'}
                  </button>
                )}
              </div>
            ) : !task.workflow && !historyError && !loading ? (
              <p className="m-0 py-1 text-xs text-kb-fg-faint">
                {toolAttempts > 0 || task.toolCalls > 0 ? '详细调用记录暂未同步。' : '尚无工具调用记录。'}
              </p>
            ) : null}

            {cursor && !historyError && !loading && (
              <div className="pl-6">
                <Button size="sm" variant="ghost" onClick={() => void earlier()}>
                  加载更早的步骤
                </Button>
              </div>
            )}

            {historyError && (
              <div role="alert" className="flex items-center gap-2 text-xs text-kb-fg-muted">
                <span>{historyError === 'more' || hasItems ? '其余步骤未能加载。' : '暂时无法加载执行步骤。'}</span>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => (historyError === 'more' ? void earlier() : setReload(value => value + 1))}
                >
                  重试
                </Button>
              </div>
            )}

            {loading && (
              <p role="status" className="m-0 flex items-center gap-2 text-xs text-kb-fg-muted">
                <LoaderCircle aria-hidden className="size-3.5! animate-spin motion-reduce:animate-none" />
                正在读取执行详情…
              </p>
            )}

            {task.plan && (
              <ChainOfThoughtSteps>
                <ChainOfThoughtStep icon={<FilePenLine aria-hidden />} status="complete" isLast label="工作计划">
                  <p className="m-0 whitespace-pre-wrap break-words rounded-kb-control border border-kb-line bg-kb-sidebar px-3 py-2 text-xs leading-6 text-kb-fg-muted">
                    {task.plan}
                  </p>
                </ChainOfThoughtStep>
              </ChainOfThoughtSteps>
            )}

            {expanded && sources}
          </div>
        </ChainOfThoughtContent>
      </ChainOfThought>
    </div>
  );
}
