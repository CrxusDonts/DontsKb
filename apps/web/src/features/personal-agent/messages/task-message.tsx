import { Button } from '@dontskb/ui/kit/button';
import { Textarea } from '@dontskb/ui/kit/textarea';
import { Copy, FileText, Globe, Inbox } from 'lucide-react';
import { createContext, useContext, useEffect, useRef, useState, type ComponentProps } from 'react';
import Markdown, { defaultUrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { MaterialViewer } from '../material-viewer';
import type { ActionOutcome } from '../operation-outcome';
import type { PersonalAgentApi } from '../personal-agent-api';
import type { PersonalTask } from '../task-stream';

type Material = PersonalTask['materials'][number];
const prefix = 'dontskb-material:';
const kinds = { answer: '回答', research: '研究', edit: '修改文章', collect: '收集', action: '调用服务' };
const tools: Record<string, string> = {
  search_knowledge: '搜索知识库',
  read_document: '读取材料',
  read_document_structure: '读取文章结构',
  prepare_document_edit: '准备修改提案',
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
      onClick={open}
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
        onClick={() => citations.open(id)}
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
}: {
  task: PersonalTask;
  busy: boolean;
  pending: string | null;
  save: (goal: string) => Promise<ActionOutcome>;
  read: PersonalAgentApi['material'];
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [goal, setGoal] = useState(pending ?? task.goal);
  const [frozen, setFrozen] = useState(pending !== null);
  const [saving, setSaving] = useState(false);
  const editTrigger = useRef<HTMLButtonElement>(null);
  const restoreEditFocus = useRef(false);
  function closeEdit() {
    restoreEditFocus.current = true;
    setEditing(false);
  }
  useEffect(() => {
    if (editing) restoreEditFocus.current = true;
    setEditing(false);
    setGoal(pending ?? task.goal);
    setFrozen(pending !== null);
  }, [task.goalRevision]);
  useEffect(() => {
    if (!editing && restoreEditFocus.current) {
      editTrigger.current?.focus({ preventScroll: true });
      restoreEditFocus.current = false;
    }
  }, [editing]);
  const active = task.status === 'running' || task.status === 'stopping';
  const [expanded, setExpanded] = useState(active);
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
  async function commit() {
    if (busy || saving || !goal.trim()) return;
    setSaving(true);
    setFrozen(true);
    try {
      const outcome = await save(goal);
      if (outcome === 'acknowledged') {
        closeEdit();
        setFrozen(false);
      } else if (outcome === 'rejected') setFrozen(false);
    } finally {
      setSaving(false);
    }
  }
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
        {editing && task.status === 'queued' ? (
          <div className="w-full space-y-2 rounded-kb-card border border-kb-line bg-kb-subtle p-3">
            <Textarea
              aria-label="新的排队目标"
              autoFocus
              value={goal}
              maxLength={18000}
              readOnly={frozen}
              onChange={e => setGoal(e.target.value)}
            />
            {frozen && (
              <p role="status" className="text-xs text-kb-fg-muted">
                上次编辑尚未确认，输入已冻结。核实完成前不能替换目标。
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={busy || saving || !goal.trim()} onClick={() => void commit()}>
                {frozen ? '核实上次编辑' : '保存排队目标'}
              </Button>
              <Button size="sm" variant="ghost" onClick={closeEdit}>
                关闭编辑
              </Button>
            </div>
          </div>
        ) : (
          <p className="m-0 max-w-[80%] whitespace-pre-wrap break-words rounded-[16px_16px_4px_16px] bg-kb-primary px-3.5 py-2.5 text-[13px] leading-relaxed text-kb-on-primary">
            {task.goal}
          </p>
        )}
        <div className="flex min-h-8 items-center opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-100">
          {task.status === 'queued' && !editing && (
            <Button
              size="sm"
              variant="ghost"
              ref={editTrigger}
              aria-label="编辑消息"
              disabled={busy}
              onClick={() => {
                if (!frozen || pending !== null) {
                  setGoal(pending ?? task.goal);
                  setFrozen(pending !== null);
                }
                setEditing(true);
              }}
            >
              编辑
            </Button>
          )}
          <CopyButton text={task.goal} label="复制消息" />
        </div>
      </div>
      <details
        open={expanded}
        onToggle={e => setExpanded(e.currentTarget.open)}
        className="my-3 border-l-2 border-kb-line pl-3 text-xs text-kb-fg-muted"
      >
        <summary className="cursor-pointer py-1 pointer-coarse:min-h-11">
          已阅读 {task.materials.filter(m => m.readCharacters > 0).length} 个来源 · 调用工具 {task.toolCalls} 次 · 用时{' '}
          {duration(task.activeMillis)}
        </summary>
        <ul className="my-2 space-y-1 pl-4">
          {task.requestedKind === 'auto' && task.kind !== 'auto' && <li>已判断为：{kinds[task.kind]}</li>}
          {task.materials
            .filter(m => m.readCharacters > 0)
            .map(m => (
              <li key={m.id}>
                已读取《{m.title}》 · {m.readCharacters} 字符
              </li>
            ))}
          {task.activityEvents
            ?.filter(e => e.kind === 'activity' && e.payload.task?.currentAction)
            .map(e => (
              <li key={e.eventId}>{tools[e.payload.task!.currentAction!] ?? e.payload.task!.currentAction}</li>
            ))}
          {active && task.currentAction && <li>当前：{tools[task.currentAction] ?? task.currentAction}</li>}
        </ul>
        {task.plan && <div className="whitespace-pre-wrap break-words border-t border-kb-line py-2">{task.plan}</div>}
      </details>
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
