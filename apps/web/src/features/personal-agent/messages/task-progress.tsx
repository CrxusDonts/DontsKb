import { Button } from '@dontskb/ui/kit/button';
import { ChevronRight, LoaderCircle } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import type { PersonalTask } from '../runtime/task-stream';
import { type ExecutionApi, type ExecutionItem, ExecutionItemView } from './execution-item';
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
  deliver_artifact: '保存作品文件',
  prepare_code_artifact: '准备代码作品',
  commit_code_artifact: '发布代码作品回执',
  find_code_artifacts: '查找已保存代码',
  load_code_artifact: '装载固定版本代码',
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
  load_skill_through_path: '加载任务方法',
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
}: {
  task: PersonalTask;
  hasText: boolean;
  executionActions?: ReactNode | undefined;
  api?: ExecutionApi | undefined;
  scope?: string | undefined;
  sources?: ReactNode | undefined;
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
  const [loading, setLoading] = useState(false);
  const [reload, setReload] = useState(0);
  const approvalRevision = (task.proposals ?? []).map(proposal => `${proposal.id}:${proposal.status}`).join('|');
  const autoOpened = useRef(false);
  const manuallyClosed = useRef(false);
  useEffect(() => {
    manuallyClosed.current = false;
  }, [task.id]);
  useEffect(() => {
    if (!active) {
      setExpanded(false);
      autoOpened.current = false;
    }
  }, [active]);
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
        if (!abort.signal.aborted && request === historyRequest.current) setLoading(false);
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
    if (active && hasItems && !autoOpened.current) {
      setExpanded(true);
      autoOpened.current = true;
    }
  }, [active, hasItems]);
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

  const moving =
    active && task.status !== 'stopping' && (!hasText || (task.currentAction && task.currentAction !== 'model'));
  const seconds = Math.floor(task.activeMillis / 1000);
  const elapsed = `用时 ${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`;
  const toolAttempts = task.executionUsage?.toolAttempts ?? task.toolCalls;
  const attemptScope = task.executionUsage && (task.executionPolicy?.budgetEpoch ?? 1) > 1 ? '本次处理' : '';
  const title =
    task.status === 'stopping'
      ? '正在停止'
      : moving
        ? task.workflow
          ? {
              read_source: '正在读取材料',
              draft: task.workflow.type === 'organize_capture' ? '正在写草稿' : '正在生成新图',
              render: '正在渲染图表',
              visual_review: '正在检查图表',
              prepare_review: '正在准备审阅',
            }[task.workflow.step]
          : task.currentAction && task.currentAction !== 'model'
            ? label(task.currentAction)
            : '思考中'
        : active
          ? '正在回复'
          : seconds > 0
            ? elapsed
            : toolAttempts > 0
              ? `${attemptScope}调用了 ${toolAttempts} 次工具`
              : '查看步骤';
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
  const read = task.materials.filter(item => item.readCharacters > 0);
  return (
    <div role="group" aria-label="执行步骤" className="my-5 min-w-0 text-[13px] text-kb-fg-muted">
      <details
        open={expanded}
        onToggle={event => setExpanded(event.currentTarget.open)}
        className="group/process min-w-0"
      >
        <summary
          onClick={event => {
            event.preventDefault();
            manuallyClosed.current = expanded;
            setExpanded(!expanded);
            if (expanded) {
              earlierAbort.current?.abort();
              historyRequest.current++;
              setLoading(false);
            }
          }}
          className="flex min-h-11 w-fit max-w-full cursor-pointer list-none items-center gap-2 rounded-kb-control py-1 pr-2 transition-colors hover:text-kb-fg focus-visible:outline-2 focus-visible:outline-kb-primary [&::-webkit-details-marker]:hidden"
        >
          {moving ? (
            <LoaderCircle
              data-testid="agent-activity-indicator"
              aria-hidden
              className="size-4 shrink-0 text-kb-primary motion-safe:animate-spin motion-safe:[animation-duration:1.4s]"
            />
          ) : (
            <ChevronRight
              aria-hidden
              className="size-4 shrink-0 transition-transform duration-200 group-open/process:rotate-90 motion-reduce:transition-none"
            />
          )}
          <span role={moving ? 'status' : undefined}>{title}</span>
          {moving && (
            <ChevronRight aria-hidden className="size-3.5 transition-transform group-open/process:rotate-90" />
          )}
        </summary>
        <div className="mt-1 ml-2 max-w-[70ch] border-l border-kb-line py-1 pl-4">
          <MessageHistory key={`${scope ?? ''}:${task.id}:${task.goalRevision}`} task={task} api={api} />
          <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums">
            {read.length > 0 && <span>已阅读 {read.length} 个来源</span>}
            {toolAttempts > 0 && (
              <span>
                {attemptScope}工具调用 {toolAttempts} 次
              </span>
            )}
            {executionActions && <span className="ml-auto flex items-center">{executionActions}</span>}
          </div>
          {hasItems ? (
            <div className="min-w-0">
              {(active && !showAll ? visibleItems.slice(-6) : visibleItems).map(item => (
                <ExecutionItemView key={item.id} item={item} api={api} label={label(item.name)} visible={expanded} />
              ))}
              {active && visibleItems.length > 6 && (
                <button
                  type="button"
                  className="min-h-8 cursor-pointer border-0 bg-transparent p-0 text-xs text-kb-fg-muted hover:text-kb-fg"
                  onClick={() => setShowAll(!showAll)}
                >
                  {showAll ? '收起更早的步骤' : '展开更早的步骤'}
                </button>
              )}
            </div>
          ) : groups.length > 0 ? (
            <ol className="m-0 list-none space-y-0.5 p-0">
              {(showAll ? groups : groups.slice(-4)).map(step => (
                <li key={step.key}>
                  <details className="group/step">
                    <summary className="flex min-h-8 cursor-pointer list-none items-center gap-2 py-1 hover:text-kb-fg pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden">
                      <span aria-hidden className="size-1 shrink-0 rounded-full bg-kb-line" />
                      <span className="min-w-0 flex-1">{label(step.action)}</span>
                      <span className="shrink-0 text-xs">{step.count > 1 ? '× ' + step.count : ''}</span>
                      <ChevronRight aria-hidden className="size-3.5 shrink-0 group-open/step:rotate-90" />
                    </summary>
                    <div className="pb-2 pl-3 text-xs">
                      <span>工具标识：</span>
                      <code className="break-all font-mono">{step.action}</code>
                    </div>
                  </details>
                </li>
              ))}
            </ol>
          ) : !task.workflow && !historyError && !loading ? (
            <p className="my-2">
              {toolAttempts > 0 || task.toolCalls > 0 ? '详细调用记录暂未同步。' : '尚无工具调用记录。'}
            </p>
          ) : null}
          {!hasItems && groups.length > 4 && (
            <button
              type="button"
              className="mt-1 min-h-8 cursor-pointer border-0 bg-transparent p-0 text-left text-xs font-normal text-kb-fg-muted underline-offset-4 hover:text-kb-fg hover:underline pointer-coarse:min-h-11"
              onClick={() => setShowAll(!showAll)}
            >
              {showAll ? '收起更早的步骤' : '展开更早的步骤'}
            </button>
          )}
          {cursor && !historyError && !loading && (
            <Button size="sm" variant="ghost" onClick={() => void earlier()}>
              加载更早的步骤
            </Button>
          )}
          {historyError && (
            <div role="alert" className="mt-2 text-xs">
              {historyError === 'more' || hasItems ? '其余步骤未能加载。' : '暂时无法加载执行步骤。'}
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
            <p role="status" className="flex items-center gap-2 text-xs">
              <LoaderCircle aria-hidden className="size-4 animate-spin motion-reduce:animate-none" />
              正在读取执行详情…
            </p>
          )}
          {thinking && (
            <details className="mt-3 border-t border-kb-line pt-2">
              <summary className="min-h-11 cursor-pointer content-center">思考过程</summary>
              <p className="whitespace-pre-wrap break-words leading-6">{thinking}</p>
            </details>
          )}
          {task.plan && (
            <details className="mt-3 border-t border-kb-line pt-2">
              <summary className="min-h-11 cursor-pointer content-center">工作计划</summary>
              <p className="whitespace-pre-wrap break-words leading-6">{task.plan}</p>
            </details>
          )}
          {expanded && sources}
        </div>
      </details>
    </div>
  );
}
