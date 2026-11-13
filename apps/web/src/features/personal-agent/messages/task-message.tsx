import { Button } from '@dontskb/ui/kit/button';
import { ChevronRight, Copy, FileText, Globe, Inbox } from 'lucide-react';
import { type ComponentProps, createContext, type ReactNode, useContext, useEffect, useRef, useState } from 'react';
import Markdown, { defaultUrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { MaterialViewer } from '../material-viewer';
import type { ActionOutcome } from '../operation-outcome';
import type { PersonalAgentApi } from '../personal-agent-api';
import { QueuedTaskEditor, TaskBanner } from '../task-banner';
import type { PersonalTask } from '../task-stream';

type Material = PersonalTask['materials'][number];
const prefix = 'dontskb-material:';
export const taskKindLabels = {
  agent: '助手',
  answer: '回答',
  research: '研究',
  edit: '修改文章',
  collect: '收集',
  action: '调用服务',
};
const tools: Record<string, string> = {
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
  request_document_approval: '请求文章确认',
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
  load_skill_through_path: '加载研究方法',
};
function materialIcon(material: Material) {
  return material.captureId ? Inbox : material.externalSource ? Globe : FileText;
}
function duration(millis: number) {
  const seconds = Math.floor(millis / 1000);
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}
function CopyButton({ text, label }: { text: string; label: string }) {
  const [status, setStatus] = useState('');
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        aria-label={label}
        onClick={() => {
          void navigator.clipboard
            ?.writeText(text)
            .then(() => setStatus('已复制'))
            .catch(() => setStatus('复制失败，请重试'));
        }}
      >
        <Copy aria-hidden />
        {label}
      </Button>
      <span role="status" className="text-xs text-kb-fg-muted">
        {status}
      </span>
    </>
  );
}
function SourceCard({
  material,
  taskId,
  number,
  read,
  open,
}: {
  material: Material;
  taskId: string;
  number: number;
  read: PersonalAgentApi['material'];
  open: () => void;
}) {
  const [excerpt, setExcerpt] = useState('');
  useEffect(() => {
    let active = true;
    void read(taskId, material.id, 0)
      .then(page => {
        if (active) setExcerpt(page.text);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [read, taskId, material.id]);
  const Icon = materialIcon(material);
  return (
    <button
      type="button"
      onClick={event => {
        event.currentTarget.focus({ preventScroll: true });
        open();
      }}
      className="min-w-0 rounded-kb-control border border-kb-line bg-kb-surface px-3 py-2 text-left text-xs text-kb-fg hover:bg-kb-subtle focus-visible:outline-2 focus-visible:outline-kb-primary pointer-coarse:min-h-11"
    >
      <span className="flex items-center gap-1.5">
        <Icon aria-hidden />
        <span className="truncate">
          [{number}]{material.title}
        </span>
      </span>
      <span className="mt-1 line-clamp-2 whitespace-pre-wrap break-words leading-relaxed text-kb-fg-muted">
        {excerpt || `冻结版本 ${material.revision}`}
      </span>
    </button>
  );
}
const CitationContext = createContext<{
  numbers: Map<string, number>;
  materials: Material[];
  open: (id: string) => void;
} | null>(null);
function MaterialLink({ href, children }: ComponentProps<'a'>) {
  const citations = useContext(CitationContext)!;
  if (!href?.startsWith(prefix))
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
        {children}
      </a>
    );
  const id = href.slice(prefix.length),
    number = citations.numbers.get(id);
  return number ? (
    <sup>
      <button
        type="button"
        aria-label={`来源 ${number}：${citations.materials.find(m => m.id === id)?.title}`}
        className="mx-0.5 rounded bg-kb-tint px-1 text-[11px] text-kb-tint-fg hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11"
        onClick={event => {
          event.currentTarget.focus({ preventScroll: true });
          citations.open(id);
        }}
      >
        [{number}]
      </button>
    </sup>
  ) : (
    <span>{children}（来源未核实）</span>
  );
}
function MaterialImage({ alt }: ComponentProps<'img'>) {
  return <span>[图片：{alt || '未加载'}]</span>;
}
export function TaskMessage({
  task,
  busy,
  pending,
  save,
  read,
  cancel,
  resume,
  executionActions,
}: {
  task: PersonalTask;
  busy: boolean;
  pending: string | null;
  save: (goal: string) => Promise<ActionOutcome>;
  read: PersonalAgentApi['material'];
  cancel?: (() => void) | undefined;
  resume?: (() => void) | undefined;
  executionActions?: ReactNode;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const editTrigger = useRef<HTMLButtonElement>(null);
  const restoreEditFocus = useRef(false);
  function closeEdit() {
    restoreEditFocus.current = true;
    setEditing(false);
  }
  useEffect(() => {
    if (editing) restoreEditFocus.current = true;
    setEditing(false);
  }, [task.goalRevision]);
  useEffect(() => {
    if (!editing && restoreEditFocus.current) {
      editTrigger.current?.focus({ preventScroll: true });
      restoreEditFocus.current = false;
    }
  }, [editing]);
  const active = task.status === 'running' || task.status === 'stopping';
  const [thinkingOpen, setThinkingOpen] = useState(active);
  useEffect(() => setThinkingOpen(active), [active]);
  const thinkingEvents = task.activityEvents?.filter(event => event.kind === 'thinking_delta') ?? [];
  const [expanded, setExpanded] = useState(active);
  const steps: { key: string; label: string }[] = [];
  for (const m of task.materials.filter(item => item.readCharacters > 0))
    steps.push({ key: `material:${m.id}`, label: `读取《${m.title}》` });
  let previous = '';
  for (const event of task.activityEvents ?? []) {
    const action = event.kind === 'activity' ? event.payload.task?.currentAction : undefined;
    // "model" 只表示一次模型请求，不作为步骤展示；连续相同的工具只显示一次。
    if (!action || action === 'model' || action === previous) continue;
    previous = action;
    steps.push({ key: event.eventId, label: tools[action] ?? action });
  }
  useEffect(() => setExpanded(active), [active]);
  const text = task.answer ?? task.partialText;
  const numbers = new Map<string, number>();
  // Markdown is react-markdown's synchronous, hook-free renderer. Collect actual parsed
  // links (including reference links), so code fences never consume citation numbers.
  type Node = { type: string; url?: string; identifier?: string; children?: Node[] };
  const content = Markdown({
    children: text,
    skipHtml: true,
    remarkPlugins: [
      remarkGfm,
      () => (tree: Node) => {
        const definitions = new Map<string, string>();
        function visit(node: Node, fn: (node: Node) => void) {
          fn(node);
          node.children?.forEach(child => visit(child, fn));
        }
        visit(tree, node => {
          if (node.type === 'definition' && node.identifier && node.url) definitions.set(node.identifier, node.url);
        });
        visit(tree, node => {
          const url =
            node.type === 'link'
              ? node.url
              : node.type === 'linkReference'
                ? definitions.get(node.identifier ?? '')
                : undefined;
          if (!url?.startsWith(prefix)) return;
          const id = url.slice(prefix.length);
          if (task.materials.some(m => m.id === id) && !numbers.has(id)) numbers.set(id, numbers.size + 1);
        });
      },
    ],
    urlTransform: url => (url.startsWith(prefix) ? url : defaultUrlTransform(url)),
    components: {
      img: MaterialImage,
      a: MaterialLink,
    },
  });
  const ordered = [...task.materials].sort((a, b) => (numbers.get(a.id) ?? Infinity) - (numbers.get(b.id) ?? Infinity));
  for (const material of ordered) if (!numbers.has(material.id)) numbers.set(material.id, numbers.size + 1);
  return (
    <>
      <div className="group flex flex-col items-end gap-1.5">
        {!!task.materials.length && (
          <div aria-label="消息关联材料" className="flex max-w-[80%] flex-wrap justify-end gap-1">
            {task.materials
              .filter(m => m.documentId || m.captureId)
              .map(m => {
                const Icon = materialIcon(m);
                return (
                  <span
                    key={m.id}
                    className="inline-flex max-w-full items-center gap-1 rounded-full bg-kb-tint px-2 py-1 text-xs text-kb-tint-fg"
                  >
                    <Icon aria-hidden />
                    <span className="truncate">{m.title}</span>
                  </span>
                );
              })}
          </div>
        )}
        {(!editing || task.status !== 'queued') && (
          <p className="m-0 max-w-[80%] whitespace-pre-wrap break-words rounded-[16px_16px_4px_16px] bg-kb-primary px-3.5 py-2.5 text-[13px] leading-relaxed text-kb-on-primary">
            {task.goal}
          </p>
        )}
        {task.status === 'queued' && (
          <div hidden={!editing} className="w-full">
            <QueuedTaskEditor
              key={task.goalRevision}
              inline
              active={editing}
              initialGoal={task.goal}
              pending={pending}
              busy={busy}
              save={save}
              close={closeEdit}
            />
          </div>
        )}
        <div className="flex min-h-8 items-center opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-100">
          {task.status === 'queued' && !editing && (
            <Button
              size="sm"
              variant="ghost"
              ref={editTrigger}
              aria-label="编辑消息"
              disabled={busy}
              onClick={() => setEditing(true)}
            >
              编辑
            </Button>
          )}
          <CopyButton text={task.goal} label="复制消息" />
        </div>
      </div>
      <TaskBanner
        status={task.status}
        blocker={task.blocker}
        busy={busy}
        cancel={() => cancel?.()}
        resume={resume}
        onEdit={() => setEditing(true)}
      />
      {thinkingEvents.length > 0 && (
        <details
          open={thinkingOpen}
          onToggle={event => setThinkingOpen(event.currentTarget.open)}
          className="my-3 text-xs text-kb-fg-muted"
        >
          <summary className="min-h-8 cursor-pointer content-center py-1 pointer-coarse:min-h-11">思考中…</summary>
          <p className="whitespace-pre-wrap break-words leading-relaxed">
            {thinkingEvents.map(event => event.payload.text ?? '').join('')}
          </p>
        </details>
      )}
      <div role="group" aria-label="执行步骤" className="relative my-3 text-xs text-kb-fg-muted">
        <details open={expanded} onToggle={e => setExpanded(e.currentTarget.open)} className="min-w-0">
          <summary
            className={`flex min-h-8 cursor-pointer list-none items-center gap-1.5 py-1 hover:text-kb-fg pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden ${executionActions ? 'pr-20 pointer-coarse:pr-24' : ''}`}
          >
            <ChevronRight
              aria-hidden
              className="size-3.5 shrink-0 overflow-visible transition-transform [details[open]_&]:rotate-90"
            />
            已阅读 {task.materials.filter(m => m.readCharacters > 0).length} 个来源 · 调用工具 {task.toolCalls} 次 ·
            用时 {duration(task.activeMillis)}
          </summary>
          <ol className="my-1.5 ml-[5px] list-none space-y-1 border-l border-kb-line py-0.5 pl-3.5 text-kb-fg-muted">
            {steps.map(step => (
              <li key={step.key} className="flex items-baseline gap-2">
                <span aria-hidden className="size-1 shrink-0 translate-y-[-2px] rounded-full bg-kb-fg-faint" />
                <span className="min-w-0 break-words">{step.label}</span>
              </li>
            ))}
            {active && task.currentAction && task.currentAction !== 'model' && (
              <li className="flex items-baseline gap-2 text-kb-fg">
                <span
                  aria-hidden
                  className="size-1 shrink-0 translate-y-[-2px] animate-pulse rounded-full bg-kb-primary"
                />
                <span>当前：{tools[task.currentAction] ?? task.currentAction}</span>
              </li>
            )}
          </ol>
          {task.plan && <div className="whitespace-pre-wrap break-words border-t border-kb-line py-2">{task.plan}</div>}
        </details>
        {executionActions && <div className="absolute right-0 top-0 flex items-center gap-0.5">{executionActions}</div>}
      </div>
      <div className="group min-w-0">
        {text ? (
          <>
            <div
              aria-label="Agent 回答"
              data-streaming={active}
              className="data-[streaming=true]:[&>p:last-of-type]:inline break-words text-[16px] leading-[1.8] [&_p]:my-3 [&_h2]:mt-6 [&_h2]:text-lg [&_h3]:mt-5 [&_pre]:overflow-x-auto [&_pre]:rounded-kb-control [&_pre]:bg-kb-subtle [&_pre]:p-4 [&_pre]:text-[13px] [&_code]:rounded [&_code]:bg-kb-subtle [&_code]:px-1 [&_code]:font-mono [&_table]:block [&_table]:overflow-x-auto [&_td]:border [&_td]:border-kb-line [&_td]:p-2 [&_th]:border [&_th]:border-kb-line [&_th]:p-2 [&_a]:text-kb-primary"
            >
              <CitationContext.Provider value={{ numbers, materials: task.materials, open: setSelected }}>
                {content}
              </CitationContext.Provider>
              {active && (
                <span
                  aria-label="正在输出"
                  className="ml-1 inline-block h-4 w-1.5 rounded-sm bg-kb-primary align-middle motion-safe:animate-pulse"
                />
              )}
            </div>
          </>
        ) : active ? (
          <p className="text-sm text-kb-fg-muted">等待模型响应…</p>
        ) : null}
        {!!ordered.length && (
          <section aria-label="来源" className="mt-3 grid grid-cols-2 gap-2">
            {ordered.map(m => (
              <SourceCard
                key={m.id}
                material={m}
                taskId={task.id}
                number={numbers.get(m.id)!}
                read={read}
                open={() => setSelected(m.id)}
              />
            ))}
          </section>
        )}
        {text && (
          <div className="mt-1 flex items-center opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-100">
            <CopyButton text={text} label="复制回答" />
          </div>
        )}
      </div>
      {selected && (
        <MaterialViewer
          key={selected}
          taskId={task.id}
          materialId={selected}
          read={read}
          close={() => setSelected(null)}
        />
      )}
    </>
  );
}
