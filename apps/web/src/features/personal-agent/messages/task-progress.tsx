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
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { Check, FilePenLine, Sparkles } from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import type { PersonalTask } from '../runtime/task-stream';
import { type ExecutionApi, type ExecutionItem, ExecutionItemView } from './execution-item';
import { type HomogeneousReadGroupMeta, resolveHomogeneousReadGroup, resolveToolIcon } from './execution-semantics';
import { MessageHistory } from './message-history';

const tools: Record<string, string> = {
  prepare_document_artifact: '生成图表作品',
  revise_document_artifact: '修订图表作品',
  inspect_document_artifact: '检查图表作品',
  discard_document_artifact: '放弃图表作品',
  read_block_source: '读取图表源码',
  open_reference: '打开引用对象',
  read_execution_result: '读取执行结果',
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
  delegate_tasks: '分派子任务',
  read_document: '读取材料',
  read_document_blocks: '读取文章结构',
  get_document_capabilities: '了解文章格式',
  inspect_document_candidate: '检查文章候选',
  revise_document_candidate: '修订文章候选',
  discard_document_candidate: '放弃文章候选',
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

type TimelineNode =
  | { kind: 'single'; key: string; item: ExecutionItem }
  | { kind: 'read_group'; key: string; meta: HomogeneousReadGroupMeta; items: ExecutionItem[] };

function groupTimelineItems(items: ExecutionItem[]): TimelineNode[] {
  const nodes: TimelineNode[] = [];
  let index = 0;
  while (index < items.length) {
    const current = items[index]!;
    const groupMeta =
      current.kind === 'tool' && current.status === 'completed' ? resolveHomogeneousReadGroup(current.name) : null;
    if (!groupMeta) {
      nodes.push({ kind: 'single', key: current.id, item: current });
      index++;
      continue;
    }
    const batch: ExecutionItem[] = [current];
    let next = index + 1;
    while (next < items.length) {
      const candidate = items[next]!;
      const candidateGroup =
        candidate.kind === 'tool' && candidate.status === 'completed'
          ? resolveHomogeneousReadGroup(candidate.name)
          : null;
      if (candidateGroup?.key !== groupMeta.key) break;
      batch.push(candidate);
      next++;
    }
    if (batch.length >= 2) {
      nodes.push({
        kind: 'read_group',
        key: `group:${groupMeta.key}:${batch.map(entry => entry.id).join(',')}`,
        meta: groupMeta,
        items: batch,
      });
    } else {
      nodes.push({ kind: 'single', key: current.id, item: current });
    }
    index = next;
  }
  return nodes;
}

export function TaskProgress({
  task,
  hasText,
  executionActions,
  api,
  scope,
  sources,
  onOpenWorkspaceFile,
  onExpandedChange,
}: {
  task: PersonalTask;
  hasText: boolean;
  executionActions?: ReactNode | undefined;
  api?: ExecutionApi | undefined;
  scope?: string | undefined;
  sources?: ReactNode | undefined;
  onOpenWorkspaceFile?: ((filePath: string) => void) | undefined;
  onExpandedChange?: ((expanded: boolean) => void) | undefined;
}) {
  const [showAll, setShowAll] = useState(false);
  const active = task.status === 'running' || task.status === 'stopping';
  const live = (task.activityEvents ?? []).flatMap(event =>
    event.payload.executionItem ? [event.payload.executionItem] : [],
  );
  const [expanded, setExpanded] = useState(active && live.length > 0);
  const [expandedThinkingFull, setExpandedThinkingFull] = useState(false);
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
    setExpandedThinkingFull(false);
  }, [task.id]);

  useEffect(() => {
    onExpandedChange?.(expanded);
  }, [expanded, onExpandedChange]);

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
    typeof task.executionUsage?.activeMillis === 'number' ? task.executionUsage.activeMillis : task.activeMillis;
  const seconds = Math.floor(activeMillis / 1000);
  const formattedDuration = seconds >= 60 ? `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒` : `${seconds} 秒`;
  const toolAttempts = task.executionUsage?.toolAttempts ?? task.toolCalls;
  const isContinuationEpoch = Boolean(task.executionUsage && (task.executionPolicy?.budgetEpoch ?? 1) > 1);
  const read = task.materials.filter(item => item.readCharacters > 0);
  const allReadDocs = read.length > 0 && read.every(item => item.documentId && !item.captureId && !item.externalSource);
  const summaryParts: string[] = [];
  if (isContinuationEpoch) {
    if (seconds > 0) summaryParts.push(`本次处理 ${formattedDuration}`);
    else if (read.length > 0 || toolAttempts > 0) summaryParts.push('本次处理');
  } else if (seconds > 0) {
    summaryParts.push(`已思考 ${formattedDuration}`);
  } else if (read.length > 0 || toolAttempts > 0) {
    summaryParts.push('已处理');
  }
  if (read.length > 0) {
    summaryParts.push(allReadDocs ? `检索了 ${read.length} 篇知识库` : `参考了 ${read.length} 份资料`);
  }
  if (toolAttempts > 0) summaryParts.push(`${toolAttempts} 步`);
  const collapsedTitle = summaryParts.length > 0 ? summaryParts.join(' · ') : '查看步骤';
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
  const showCollapsedThinkingPreview = isThinkingStreaming && !expanded && !manuallyClosed.current;

  const sandboxExitByCallId = useMemo(() => {
    const map = new Map<string, number>();
    for (const command of task.sandboxCommands ?? []) {
      if (command.callId && typeof command.exitCode === 'number') {
        map.set(command.callId, command.exitCode);
      }
    }
    return map;
  }, [task.sandboxCommands]);

  const timelineNodes = useMemo(() => groupTimelineItems(visibleItems), [visibleItems]);
  const hasMessageItems = visibleItems.some(item => item.kind === 'message');
  const showMessageHistoryFallback = !hasMessageItems && !loading && (!api?.executionItems || resolvedTask === task.id);
  const activeStepWindow = 4;
  const renderedNodes = active && !showAll ? timelineNodes.slice(-activeStepWindow) : timelineNodes;
  const hiddenActiveSteps = Math.max(
    0,
    timelineNodes
      .slice(0, Math.max(0, timelineNodes.length - activeStepWindow))
      .reduce((sum, node) => sum + (node.kind === 'read_group' ? node.items.length : 1), 0),
  );
  const renderedGroups = showAll ? groups : groups.slice(-4);
  const completedCollapsed = !active && !expanded;

  return (
    <div
      role="group"
      aria-label="执行步骤"
      data-completed-collapsed={completedCollapsed ? 'true' : undefined}
      className={cn(
        'min-w-0 text-[13px] text-kb-fg-muted transition-opacity duration-(--kb-dur-fast)',
        completedCollapsed ? 'my-1 opacity-75 hover:opacity-100 focus-within:opacity-100' : 'my-2',
      )}
    >
      <ChainOfThought open={expanded} onOpenChange={handleOpenChange}>
        <ChainOfThoughtTrigger
          active={Boolean(moving)}
          statusRole={Boolean(moving)}
          stepCount={
            !moving && (visibleItems.length > 0 || toolAttempts > 0) ? visibleItems.length || toolAttempts : undefined
          }
          className={completedCollapsed ? 'text-xs font-normal text-kb-fg-muted/90 hover:text-kb-fg' : undefined}
          icon={
            moving ? (
              <span
                data-testid="agent-activity-indicator"
                aria-hidden
                className="inline-block size-1.5 rounded-full bg-kb-accent motion-safe:animate-pulse"
              />
            ) : task.status === 'completed' ? (
              <Check aria-hidden className="text-kb-fg-faint" />
            ) : (
              <Sparkles aria-hidden className="text-kb-fg-faint" />
            )
          }
          actions={executionActions}
        >
          {title}
        </ChainOfThoughtTrigger>

        {showCollapsedThinkingPreview && (
          <button
            type="button"
            data-slot="thinking-preview"
            aria-label="展开完整思考过程"
            onClick={() => {
              setExpandedThinkingFull(true);
              handleOpenChange(true);
            }}
            className="mt-1 ml-2.5 block max-h-[4.6em] max-w-[70ch] cursor-pointer overflow-hidden border-0 border-l border-kb-line bg-transparent py-0.5 pl-3 text-left text-xs leading-relaxed text-kb-fg-muted/90 whitespace-pre-wrap break-words [mask-image:linear-gradient(to_bottom,black_48%,transparent_100%)] transition-colors hover:text-kb-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-ring"
          >
            {thinking}
          </button>
        )}

        <ChainOfThoughtContent keepMounted>
          <div className="min-w-0 space-y-2.5 pl-1">
            {thinking && !showCollapsedThinkingPreview && (
              <ReasoningBlock
                isStreaming={isThinkingStreaming}
                defaultExpandedFull={expandedThinkingFull}
                title={isThinkingStreaming ? '正在思考…' : '思考过程'}
              >
                {thinking}
              </ReasoningBlock>
            )}

            {showMessageHistoryFallback && (
              <MessageHistory key={`${scope ?? ''}:${task.id}:${task.goalRevision}`} task={task} api={api} />
            )}

            {hasItems ? (
              <div className="min-w-0">
                <ChainOfThoughtSteps>
                  {renderedNodes.map((node, nodeIndex) => {
                    const isLastNode = nodeIndex === renderedNodes.length - 1;
                    if (node.kind === 'read_group') {
                      const { category, Icon } = resolveToolIcon(node.meta.iconTool);
                      const totalMillis = node.items.reduce((sum, entry) => sum + Math.max(0, entry.durationMillis), 0);
                      return (
                        <ChainOfThoughtStep
                          key={node.key}
                          icon={<Icon aria-hidden data-tool-icon={category} />}
                          status="complete"
                          isLast={isLastNode}
                          label={node.meta.formatLabel(node.items.length)}
                          meta={
                            totalMillis > 0 ? (
                              <span className="text-[11px] tabular-nums text-kb-fg-faint">
                                {(totalMillis / 1000).toFixed(1)}s
                              </span>
                            ) : undefined
                          }
                        >
                          <ChainOfThoughtSteps className="pt-0.5">
                            {node.items.map((child, childIndex) => (
                              <ExecutionItemView
                                key={child.id}
                                item={child}
                                api={api}
                                label={label(child.name)}
                                visible={expanded}
                                isLast={childIndex === node.items.length - 1}
                                sandboxExitCode={child.callId ? sandboxExitByCallId.get(child.callId) : undefined}
                                onOpenWorkspaceFile={onOpenWorkspaceFile}
                              />
                            ))}
                          </ChainOfThoughtSteps>
                        </ChainOfThoughtStep>
                      );
                    }
                    const item = node.item;
                    return (
                      <ExecutionItemView
                        key={item.id}
                        item={item}
                        api={api}
                        label={label(item.name)}
                        visible={expanded}
                        isLast={isLastNode}
                        sandboxExitCode={item.callId ? sandboxExitByCallId.get(item.callId) : undefined}
                        onOpenWorkspaceFile={onOpenWorkspaceFile}
                      />
                    );
                  })}
                </ChainOfThoughtSteps>
                {active && hiddenActiveSteps > 0 && (
                  <button
                    type="button"
                    className="mt-1 min-h-8 cursor-pointer border-0 bg-transparent pl-6 text-xs text-kb-fg-muted hover:text-kb-fg"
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
                        <div className="rounded-kb-control bg-kb-subtle/60 px-2.5 py-1.5 text-xs text-kb-fg-muted">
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
                    className="mt-1 min-h-8 cursor-pointer border-0 bg-transparent pl-6 text-left text-xs font-normal text-kb-fg-muted underline-offset-4 hover:text-kb-fg hover:underline pointer-coarse:min-h-11"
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
              <div role="status" className="space-y-1.5 py-1">
                <Skeleton className="h-3 w-48" />
                <Skeleton className="h-3 w-36" />
                <p className="m-0 text-[11px] text-kb-fg-faint">正在读取执行详情…</p>
              </div>
            )}

            {task.plan && (
              <ChainOfThoughtSteps>
                <ChainOfThoughtStep icon={<FilePenLine aria-hidden />} status="complete" isLast label="工作计划">
                  <p className="m-0 whitespace-pre-wrap break-words rounded-kb-control bg-kb-subtle/60 px-3 py-2 text-xs leading-6 text-kb-fg-muted">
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
