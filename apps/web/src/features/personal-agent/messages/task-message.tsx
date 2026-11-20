import { Button } from '@dontskb/ui/kit/button';
import { Copy, FileCode2, FileSpreadsheet, FileText, Globe, Image as ImageIcon, Inbox, Paperclip, PanelRight } from 'lucide-react';
import { type ComponentProps, createContext, type ReactNode, useContext, useEffect, useRef, useState } from 'react';
import Markdown, { defaultUrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { formatAssetSize } from '../../assets/asset-node-view';
import type { CodeArtifactApi } from '../code/code-artifact-api';
import { CodeArtifactCard, type ReuseCodeArtifact } from '../code/code-artifact-card';
import type { PersonalAgentApi } from '../personal-agent-api';
import type { ActionOutcome } from '../runtime/operation-outcome';
import type { PersonalTask } from '../runtime/task-stream';
import { detectPreviewKind } from '../workspace/previewers/file-loader';
import type { ExecutionApi } from './execution-item';
import { MaterialViewer } from './material-viewer';
import { readableParagraphs } from './readable-paragraphs';
import { QueuedTaskEditor, TaskBanner } from './task-banner';
import { TaskProgress } from './task-progress';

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
function materialIcon(material: Material) {
  return material.captureId ? Inbox : material.externalSource ? Globe : FileText;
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
  executionApi,
  codeApi,
  onReuse,
  approvalScope,
  recovery,
  onOpenWorkspaceOutput,
}: {
  task: PersonalTask;
  approvalScope?: string | undefined;
  recovery?: ReactNode;
  codeApi?: CodeArtifactApi | undefined;
  onReuse?: ReuseCodeArtifact | undefined;
  onOpenWorkspaceOutput?: ((outputId: string) => void) | undefined;
  busy: boolean;
  pending: string | null;
  save: (goal: string) => Promise<ActionOutcome>;
  read: PersonalAgentApi['material'];
  cancel?: (() => void) | undefined;
  resume?: (() => void) | undefined;
  executionActions?: ReactNode;
  executionApi?: ExecutionApi | undefined;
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
  const segmentedWithoutCurrent =
    (task.messageHistory !== undefined || task.closedMessages !== undefined) && !task.currentMessageId;
  const text =
    task.outcome?.goalSatisfied === false
      ? (task.outcome.answer ?? '')
      : (task.outcome?.answer ??
        task.answer ??
        (segmentedWithoutCurrent ||
        (active && task.currentText !== undefined && task.currentAction && task.currentAction !== 'model')
          ? ''
          : (task.currentText ?? '')));
  const numbers = new Map<string, number>();
  // Markdown is react-markdown's synchronous, hook-free renderer. Collect actual parsed
  // links (including reference links), so code fences never consume citation numbers.
  type Node = { type: string; url?: string; identifier?: string; children?: Node[] };
  const content = Markdown({
    children: text,
    skipHtml: true,
    remarkPlugins: [
      remarkGfm,
      readableParagraphs,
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
  const sources = ordered.length > 0 && (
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
  );
  return (
    <>
      <div className="group flex flex-col items-end gap-1.5">
        {(task.materials.length > 0 || (task.inputAssets?.length ?? 0) > 0) && (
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
            {(task.inputAssets ?? []).map(asset => (
              <span
                key={`input:${asset.assetId}`}
                className="inline-flex max-w-full items-center gap-1 rounded-full border border-kb-line bg-kb-subtle px-2 py-1 text-xs text-kb-fg-muted"
              >
                <Paperclip aria-hidden className="size-3.5 shrink-0" />
                <span className="max-w-44 truncate">{asset.fileName}</span>
                <span className="shrink-0 tabular-nums text-[11px] text-kb-fg-faint">
                  {formatAssetSize(asset.size)}
                </span>
              </span>
            ))}
          </div>
        )}
        {(!editing || task.status !== 'queued') && (
          <p className="m-0 max-w-[80%] whitespace-pre-wrap break-words rounded-[16px_16px_4px_16px] bg-kb-primary px-3.5 py-2.5 text-[13px] leading-relaxed text-kb-on-primary">
            {task.goal}
          </p>
        )}
        {task.status === 'queued' && !task.workflow && (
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
          {task.status === 'queued' && !task.workflow && !editing && (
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
      {task.outcome?.goalSatisfied === false && !['queued', 'blocked', 'cancelled'].includes(task.status) ? (
        <div role="status" className="my-2 rounded-kb-control bg-kb-subtle px-3 py-2 text-xs text-kb-fg-muted">
          这次还没有完成目标。
        </div>
      ) : (
        <TaskBanner
          status={task.status}
          blocker={task.outcome?.blocker ?? task.blocker}
          busy={busy}
          cancel={() => cancel?.()}
          resume={resume}
          workflow={task.workflow}
          recovery={recovery}
          onEdit={() => setEditing(true)}
        />
      )}
      <TaskProgress
        task={task}
        hasText={!!text}
        executionActions={executionActions}
        api={executionApi}
        scope={approvalScope}
        sources={task.workflow ? sources : undefined}
      />
      <div className="group min-w-0">
        {text ? (
          <>
            <div
              aria-label="Agent 回答"
              data-streaming={active}
              className="min-w-0 max-w-[70ch] break-words text-[15px] leading-7 sm:text-base [&_p]:my-4 [&_h1]:mb-4 [&_h1]:text-xl [&_h1]:font-semibold [&_h2]:font-semibold [&_h3]:font-semibold [&_ul]:my-4 [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:pl-5 [&_ol]:my-4 [&_ol]:list-decimal [&_ol]:space-y-1.5 [&_ol]:pl-5 [&_blockquote]:border-l-2 [&_blockquote]:border-kb-line [&_blockquote]:pl-4 [&_blockquote]:text-kb-fg-muted [&_h2]:mt-6 [&_h2]:text-lg [&_h3]:mt-5 [&_pre]:overflow-x-auto [&_pre]:rounded-kb-control [&_pre]:bg-kb-subtle [&_pre]:p-4 [&_pre]:text-[13px] [&_code]:rounded [&_code]:bg-kb-subtle [&_code]:px-1 [&_code]:font-mono [&_table]:block [&_table]:overflow-x-auto [&_td]:border [&_td]:border-kb-line [&_td]:p-2 [&_th]:border [&_th]:border-kb-line [&_th]:p-2 [&_a]:text-kb-primary"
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
        ) : null}
        {(task.workspaceOutputs?.length ?? 0) > 0 && (
          <section aria-label="任务产物" className="my-3 flex flex-wrap gap-2">
            {task.workspaceOutputs!.map(output => {
              const kind = detectPreviewKind(output.fileName, output.contentType);
              const Icon =
                kind === 'html'
                  ? Globe
                  : kind === 'image' || kind === 'svg'
                    ? ImageIcon
                    : kind === 'csv'
                      ? FileSpreadsheet
                      : kind === 'markdown'
                        ? FileText
                        : FileCode2;
              return onOpenWorkspaceOutput ? (
                <button
                  key={output.id}
                  type="button"
                  onClick={() => onOpenWorkspaceOutput(output.id)}
                  className="inline-flex max-w-full cursor-pointer items-center gap-2 rounded-kb-control border border-kb-line bg-kb-surface px-3 py-2 text-left text-xs text-kb-fg transition-colors hover:border-kb-primary/40 hover:bg-kb-subtle pointer-coarse:min-h-11"
                >
                  <Icon aria-hidden className="size-4 shrink-0 text-kb-primary" />
                  <span className="min-w-0 truncate font-medium">{output.fileName}</span>
                  <span className="shrink-0 tabular-nums text-kb-fg-faint">{formatAssetSize(output.size)}</span>
                  <PanelRight aria-hidden className="size-3.5 shrink-0 text-kb-fg-muted" />
                </button>
              ) : (
                <span
                  key={output.id}
                  className="inline-flex max-w-full items-center gap-2 rounded-kb-control border border-kb-line bg-kb-subtle px-3 py-1.5 text-xs text-kb-fg-muted"
                >
                  <Icon aria-hidden className="size-3.5 shrink-0 text-kb-primary" />
                  <span className="min-w-0 truncate">{output.fileName}</span>
                  <span className="shrink-0 tabular-nums text-kb-fg-faint">{formatAssetSize(output.size)}</span>
                </span>
              );
            })}
          </section>
        )}
        {codeApi &&
          onReuse &&
          task.codeArtifacts?.map(artifact => (
            <CodeArtifactCard
              key={`${artifact.artifactId}:${artifact.version}`}
              artifact={artifact}
              api={codeApi}
              onReuse={onReuse}
              scope={approvalScope}
            />
          ))}
        {!task.workflow && sources}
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
