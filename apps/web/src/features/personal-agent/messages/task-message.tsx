import type { BackendComponents } from '@dontskb/api-client';
import { Button } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import {
  ArrowDownToLine,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  CornerDownLeft,
  FileCode2,
  FilePenLine,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  Globe,
  Image as ImageIcon,
  Inbox,
  Layers,
  Paperclip,
  Replace,
} from 'lucide-react';
import {
  type ComponentProps,
  createContext,
  isValidElement,
  memo,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import Markdown, { defaultUrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { formatAssetSize } from '../../../ui/format-bytes';
import { readableParagraphs } from '../../../ui/readable-paragraphs';
import type { AgentInsertMode } from '../../editor/selection/ask-agent-context';
import type { PersonalAgentApi } from '../personal-agent-api';
import type { ActionOutcome } from '../runtime/operation-outcome';
import type { PersonalTask, WorkRef } from '../runtime/task-stream';
import { detectPreviewKind, type PreviewKind } from '../workspace/previewers/file-loader';
import { isPrimaryDeliverableOutput } from '../workspace/workspace-state';
import type { ExecutionApi } from './execution-item';
import { MaterialViewer, materialCardIcon } from './material-viewer';
import { InterimMarkdown, mergeMessages } from './message-history';
import { QueuedTaskEditor, TaskBanner } from './task-banner';
import { TaskProgress } from './task-progress';

type Material = PersonalTask['materials'][number];
const prefix = 'dontskb-material:';
function CopyButton({ text, label, compact = false }: { text: string; label: string; compact?: boolean | undefined }) {
  const [state, setState] = useState<'idle' | 'copied' | 'error'>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        aria-label={label}
        className={compact ? 'h-6 px-1.5 text-[11px] text-kb-fg-muted hover:text-kb-fg' : undefined}
        onClick={() => {
          if (timer.current !== null) {
            clearTimeout(timer.current);
            timer.current = null;
          }
          void navigator.clipboard
            ?.writeText(text)
            .then(() => {
              setState('copied');
              timer.current = setTimeout(() => {
                setState('idle');
                timer.current = null;
              }, 2000);
            })
            .catch(() => setState('error'));
        }}
      >
        {state === 'copied' ? <Check aria-hidden className="text-kb-primary" /> : <Copy aria-hidden />}
        {label}
      </Button>
      <span role="status" className="text-xs text-kb-fg-muted">
        {state === 'copied' ? '已复制' : state === 'error' ? '复制失败，请重试' : ''}
      </span>
    </>
  );
}
type ReflowFeedback = 'cursor' | 'append' | 'replace' | 'create_page';

function AnswerReflowActions({
  markdown,
  canReplaceSelection,
  onInsertToDocument,
  onCreatePageFromAnswer,
}: {
  markdown: string;
  canReplaceSelection: boolean;
  onInsertToDocument?: ((markdown: string, mode: AgentInsertMode) => void | Promise<void>) | undefined;
  onCreatePageFromAnswer?: ((markdown: string) => void | Promise<void>) | undefined;
}) {
  const [feedback, setFeedback] = useState<ReflowFeedback | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<ReflowFeedback | null>(null);
  const inFlight = useRef(false);
  const mounted = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      mounted.current = false;
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );

  const clearTimer = () => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  };

  const showFeedback = (kind: ReflowFeedback) => {
    if (!mounted.current) return;
    clearTimer();
    setError(null);
    setFeedback(kind);
    timer.current = setTimeout(() => {
      if (mounted.current) setFeedback(null);
      timer.current = null;
    }, 2000);
  };

  const showError = (err: unknown) => {
    if (!mounted.current) return;
    clearTimer();
    setFeedback(null);
    setError(err instanceof Error && err.message.trim() ? err.message : '操作未能完成，请重试。');
  };

  const runAction = (kind: ReflowFeedback, fn: () => void | Promise<void>) => {
    if (inFlight.current) return;
    setError(null);
    try {
      const result = fn();
      if (result && typeof (result as Promise<unknown>).then === 'function') {
        inFlight.current = true;
        setPendingAction(kind);
        void (result as Promise<unknown>)
          .then(
            () => showFeedback(kind),
            err => showError(err),
          )
          .finally(() => {
            inFlight.current = false;
            if (mounted.current) setPendingAction(null);
          });
      } else {
        showFeedback(kind);
      }
    } catch (err) {
      showError(err);
    }
  };

  const statusText = feedback === null ? '' : feedback === 'create_page' ? '已存为新页' : '已插入';
  const actionsDisabled = pendingAction !== null;

  return (
    <>
      {onInsertToDocument && (
        <>
          <Button
            size="sm"
            variant="ghost"
            aria-label="插入光标"
            disabled={actionsDisabled}
            busy={pendingAction === 'cursor'}
            onClick={() => runAction('cursor', () => onInsertToDocument(markdown, 'cursor'))}
          >
            {feedback === 'cursor' ? <Check aria-hidden className="text-kb-primary" /> : <CornerDownLeft aria-hidden />}
            插入光标
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label="追加文末"
            disabled={actionsDisabled}
            busy={pendingAction === 'append'}
            onClick={() => runAction('append', () => onInsertToDocument(markdown, 'append'))}
          >
            {feedback === 'append' ? (
              <Check aria-hidden className="text-kb-primary" />
            ) : (
              <ArrowDownToLine aria-hidden />
            )}
            追加文末
          </Button>
          {canReplaceSelection && (
            <Button
              size="sm"
              variant="ghost"
              aria-label="替换选区"
              disabled={actionsDisabled}
              busy={pendingAction === 'replace'}
              className="text-kb-tint-fg hover:bg-kb-tint hover:text-kb-tint-fg"
              onClick={() => runAction('replace', () => onInsertToDocument(markdown, 'replace'))}
            >
              {feedback === 'replace' ? <Check aria-hidden className="text-kb-primary" /> : <Replace aria-hidden />}
              替换选区
            </Button>
          )}
        </>
      )}
      {onCreatePageFromAnswer && (
        <Button
          size="sm"
          variant="ghost"
          aria-label="存为新页"
          disabled={actionsDisabled}
          busy={pendingAction === 'create_page'}
          onClick={() => runAction('create_page', () => onCreatePageFromAnswer(markdown))}
        >
          {feedback === 'create_page' ? <Check aria-hidden className="text-kb-primary" /> : <FilePlus2 aria-hidden />}
          存为新页
        </Button>
      )}
      <span role="status" className="text-xs text-kb-fg-muted">
        {statusText}
      </span>
      {error && (
        <span role="alert" className="text-xs text-kb-danger">
          {error}
        </span>
      )}
    </>
  );
}
function extractCodeText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractCodeText).join('');
  if (isValidElement<{ children?: ReactNode }>(node)) return extractCodeText(node.props.children);
  return '';
}
function MarkdownCodeBlock({ children }: ComponentProps<'pre'>) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );
  const codeElement = isValidElement<{ className?: string; children?: ReactNode }>(children) ? children : null;
  const className = codeElement?.props.className ?? '';
  const language = /language-([\w+-]+)/i.exec(className)?.[1] ?? '';
  const rawCode = extractCodeText(codeElement ? codeElement.props.children : children).replace(/\n$/, '');

  return (
    <div className="my-3 overflow-hidden rounded-kb-card border border-kb-line bg-kb-code-bg text-kb-code-fg">
      <div className="flex h-8 items-center justify-between border-b border-white/10 bg-kb-code-head px-3 text-[11px] text-kb-code-muted">
        <span className="truncate font-mono">{language || '代码'}</span>
        <button
          type="button"
          aria-label="复制代码"
          onClick={() => {
            if (timer.current !== null) {
              clearTimeout(timer.current);
              timer.current = null;
            }
            void navigator.clipboard
              ?.writeText(rawCode)
              .then(() => {
                setCopied(true);
                timer.current = setTimeout(() => {
                  setCopied(false);
                  timer.current = null;
                }, 2000);
              })
              .catch(() => {
                setCopied(false);
              });
          }}
          className="inline-flex cursor-pointer items-center gap-1 rounded-kb-menu-item border-0 bg-transparent px-1.5 py-0.5 text-[11px] text-kb-code-muted transition-colors hover:bg-white/10 hover:text-kb-code-fg focus-visible:outline-2 focus-visible:outline-kb-primary [&_svg]:size-3"
        >
          {copied ? <Check aria-hidden className="text-kb-primary" /> : <Copy aria-hidden />}
          <span>{copied ? '已复制' : '复制代码'}</span>
        </button>
      </div>
      <pre className="m-0 overflow-x-auto p-3.5 font-mono text-[13px] leading-6 text-kb-code-fg">{children}</pre>
    </div>
  );
}
const GENERIC_SOURCE_TITLES = new Set(['网络搜索', '网页正文', '同站资料', '研究报告', '网页正文提取']);

function describeArtifactType(fileName: string, kind: PreviewKind): string {
  const clean = fileName.split('/').pop() ?? fileName;
  const dot = clean.lastIndexOf('.');
  const ext = dot > 0 ? clean.slice(dot + 1).toLowerCase() : '';
  if (kind === 'svg') return 'SVG 矢量图';
  if (kind === 'html') return 'HTML 交互页';
  if (kind === 'markdown') return 'Markdown 文档';
  if (kind === 'csv') return ext === 'tsv' ? 'TSV 表格' : 'CSV 表格';
  if (kind === 'image') {
    if (ext === 'png') return 'PNG 图片';
    if (ext === 'jpg' || ext === 'jpeg') return 'JPG 图片';
    if (ext === 'webp') return 'WebP 图片';
    if (ext === 'gif') return 'GIF 动图';
    return '图片产物';
  }
  if (kind === 'code') {
    if (ext === 'py') return 'Python 脚本';
    if (ext === 'ts' || ext === 'tsx') return 'TypeScript 代码';
    if (ext === 'js' || ext === 'jsx') return 'JavaScript 代码';
    if (ext === 'json') return 'JSON 数据';
    if (ext === 'yaml' || ext === 'yml') return 'YAML 配置';
    if (ext === 'sql') return 'SQL 脚本';
    if (ext === 'mmd' || ext === 'mermaid') return 'Mermaid 图表';
    if (ext === 'txt' || ext === 'log') return '文本文件';
    return '代码文件';
  }
  return ext ? `${ext.toUpperCase()} 文件` : '附件文件';
}

function stripVendorPrefix(title: string): string {
  return title
    .replace(/^Tavily\s*(?:搜索|网页|站点|研究)\s*·\s*/i, '')
    .replace(/^Tavily\s+/i, '')
    .trim();
}

function describeSource(material: Material): {
  chipLabel: string;
  primary: string;
  secondary?: string | undefined;
  fullLabel: string;
  isGeneric: boolean;
} {
  const card = material.card ?? null;
  const subtitle = card?.subtitle?.trim() || undefined;
  const cleanedTitle = stripVendorPrefix(material.title) || material.title;
  const fullLabel = subtitle && subtitle !== material.title ? `${material.title} · ${subtitle}` : material.title;
  const isWeb = card?.kind === 'web_page' || card?.kind === 'web_search';
  const isGenericTitle = GENERIC_SOURCE_TITLES.has(cleanedTitle);

  const chipLabel = isWeb && subtitle ? subtitle : cleanedTitle;

  let primary: string;
  let secondary: string | undefined;

  if (isWeb && subtitle) {
    if (!isGenericTitle && cleanedTitle !== subtitle) {
      primary = cleanedTitle;
      secondary = subtitle;
    } else {
      primary = subtitle;
      secondary = undefined;
    }
  } else {
    primary = cleanedTitle;
    if (subtitle && subtitle !== cleanedTitle) {
      secondary = subtitle;
    } else if (!card && material.characters > 0) {
      secondary = `${material.characters.toLocaleString('zh-CN')} 字`;
    }
  }

  return {
    chipLabel,
    primary,
    secondary,
    fullLabel,
    isGeneric: !subtitle && isGenericTitle,
  };
}

function collectSourceIconEntries(ordered: Material[]) {
  const iconEntries: { key: string; Icon: ReturnType<typeof materialCardIcon> }[] = [];
  for (const m of ordered) {
    const Icon = materialCardIcon(m);
    const key =
      m.card?.kind ??
      (m.captureId
        ? 'capture'
        : m.externalSource
          ? m.title.includes('搜索')
            ? 'web_search'
            : 'web_page'
          : 'document');
    if (!iconEntries.some(entry => entry.key === key)) {
      iconEntries.push({ key, Icon });
      if (iconEntries.length >= 3) break;
    }
  }
  return iconEntries;
}

function SourceListRow({ material, number, open }: { material: Material; number: number; open: () => void }) {
  const Icon = materialCardIcon(material);
  const { primary, secondary, fullLabel } = describeSource(material);
  return (
    <button
      type="button"
      aria-label={`来源 ${number}：${fullLabel}`}
      title={fullLabel}
      onClick={event => {
        event.currentTarget.focus({ preventScroll: true });
        open();
      }}
      className="flex w-full cursor-pointer items-center gap-2.5 border-0 bg-transparent px-3 py-2 text-left text-xs text-kb-fg transition-colors hover:bg-kb-hover focus-visible:bg-kb-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-kb-primary pointer-coarse:min-h-11"
    >
      <span
        aria-hidden
        className="inline-flex size-5 shrink-0 items-center justify-center rounded-[4px] bg-kb-tint text-[11px] font-medium tabular-nums text-kb-tint-fg"
      >
        {number}
      </span>
      <Icon aria-hidden className="size-3.5 shrink-0 text-kb-fg-muted" />
      <span className="min-w-0 flex-1 truncate font-medium text-kb-fg">{primary}</span>
      {secondary && (
        <span className="max-w-[42%] shrink-0 truncate text-[11px] tabular-nums text-kb-fg-faint">{secondary}</span>
      )}
      <ChevronRight aria-hidden className="size-3.5 shrink-0 text-kb-fg-faint" />
    </button>
  );
}

function SourcesTriggerButton({
  ordered,
  expanded,
  panelId,
  onToggle,
}: {
  ordered: Material[];
  expanded: boolean;
  panelId: string;
  onToggle: () => void;
}) {
  const iconEntries = useMemo(() => collectSourceIconEntries(ordered), [ordered]);
  return (
    <button
      type="button"
      data-slot="sources-trigger"
      aria-expanded={expanded}
      aria-controls={panelId}
      onClick={onToggle}
      className="inline-flex h-7 max-w-full cursor-pointer items-center gap-1.5 rounded-kb-menu-item border-0 bg-transparent px-2 text-xs text-kb-fg-muted transition-colors hover:bg-kb-hover hover:text-kb-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-ring pointer-coarse:min-h-11"
    >
      <span aria-hidden className="inline-flex shrink-0 items-center -space-x-1">
        {iconEntries.map(({ key, Icon }) => (
          <span
            key={key}
            className="inline-flex size-[17px] items-center justify-center rounded-[4px] border border-kb-line bg-kb-sidebar text-kb-fg-muted ring-1 ring-kb-paper"
          >
            <Icon className="size-2.5" />
          </span>
        ))}
      </span>
      <span className="shrink-0 font-medium tabular-nums">{ordered.length} 份参考来源</span>
      <ChevronDown
        aria-hidden
        className={cn(
          'size-3.5 shrink-0 text-kb-fg-faint transition-transform duration-150 motion-reduce:transition-none',
          expanded && 'rotate-180',
        )}
      />
    </button>
  );
}

function SourcesExpandedPanel({
  ordered,
  numbers,
  onOpen,
  panelId,
}: {
  ordered: Material[];
  numbers: Map<string, number>;
  onOpen: (id: string) => void;
  panelId: string;
}) {
  return (
    <section
      id={panelId}
      aria-label="来源"
      className="mt-2 max-w-[560px] overflow-hidden rounded-kb-card border border-kb-line bg-kb-surface shadow-kb-card"
    >
      <ul className="m-0 max-h-72 list-none divide-y divide-kb-line/60 overflow-y-auto p-0">
        {ordered.map(m => (
          <li key={m.id}>
            <SourceListRow material={m} number={numbers.get(m.id)!} open={() => onOpen(m.id)} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function TaskSources({
  ordered,
  numbers,
  onOpen,
  hasText,
}: {
  ordered: Material[];
  numbers: Map<string, number>;
  onOpen: (id: string) => void;
  hasText: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();
  if (ordered.length === 0) return null;

  const spacing = hasText ? 'mt-2' : 'mt-1.5';
  return (
    <div className={spacing}>
      <SourcesTriggerButton
        ordered={ordered}
        expanded={expanded}
        panelId={panelId}
        onToggle={() => setExpanded(value => !value)}
      />
      {expanded && <SourcesExpandedPanel ordered={ordered} numbers={numbers} onOpen={onOpen} panelId={panelId} />}
    </div>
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
        aria-label={`引用 ${number}：${citations.materials.find(m => m.id === id)?.title}`}
        className="mx-0.5 inline-flex h-[18px] min-w-[18px] cursor-pointer items-center justify-center rounded-[5px] border border-kb-primary/20 bg-kb-tint px-1 text-[10.5px] font-medium tabular-nums text-kb-tint-fg transition-colors hover:border-kb-primary hover:bg-kb-primary hover:text-kb-on-primary focus-visible:outline-2 focus-visible:outline-kb-primary pointer-coarse:min-h-11 pointer-coarse:min-w-11"
        onClick={event => {
          event.currentTarget.focus({ preventScroll: true });
          citations.open(id);
        }}
      >
        {number}
      </button>
    </sup>
  ) : (
    <span>{children}（来源未核实）</span>
  );
}
function MaterialImage({ alt }: ComponentProps<'img'>) {
  return <span>[图片：{alt || '未加载'}]</span>;
}
type MarkdownNode = { type: string; url?: string; identifier?: string; children?: MarkdownNode[] };
const NOOP = () => {};
function transformMaterialUrl(url: string) {
  return url.startsWith(prefix) ? url : defaultUrlTransform(url);
}
const markdownComponents = {
  img: MaterialImage,
  a: MaterialLink,
  pre: MarkdownCodeBlock,
};
export const TaskMessage = memo(function TaskMessage({
  task,
  busy,
  pending,
  save,
  read,
  cancel,
  resume,
  executionActions,
  executionApi,
  approvalScope,
  recovery,
  onOpenWorkspaceOutput,
  onOpenWorkspaceFile,
  onOpenWorkRef,
  onModifyOutput,
  activeWorkspaceOutputId,
  onInsertToDocument,
  onCreatePageFromAnswer,
  canReplaceSelection = false,
  isLatest = false,
}: {
  task: PersonalTask;
  approvalScope?: string | undefined;
  recovery?: ReactNode;
  onOpenWorkspaceOutput?: ((outputId: string) => void) | undefined;
  onOpenWorkspaceFile?: ((filePath: string) => void) | undefined;
  onOpenWorkRef?: ((ref: WorkRef) => void) | undefined;
  onModifyOutput?: ((output: BackendComponents['schemas']['AgentWorkspaceOutput'], rework?: boolean) => void) | undefined;
  activeWorkspaceOutputId?: string | null | undefined;
  onInsertToDocument?: ((markdown: string, mode: AgentInsertMode) => void | Promise<void>) | undefined;
  onCreatePageFromAnswer?: ((markdown: string) => void | Promise<void>) | undefined;
  canReplaceSelection?: boolean | undefined;
  isLatest?: boolean | undefined;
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
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [progressExpanded, setProgressExpanded] = useState(false);
  const sourcesPanelId = useId();
  const [editing, setEditing] = useState(false);
  const editTrigger = useRef<HTMLButtonElement>(null);
  const restoreEditFocus = useRef(false);
  const closeEdit = useCallback(() => {
    restoreEditFocus.current = true;
    setEditing(false);
  }, []);
  const openEdit = useCallback(() => setEditing(true), []);
  const closeSelected = useCallback(() => setSelected(null), []);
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
  const hasSegmentedMessages = task.messageHistory !== undefined || task.closedMessages !== undefined;
  const text =
    task.answer ??
    (task.currentMessageId ? (task.currentText ?? '') : hasSegmentedMessages ? '' : (task.currentText ?? ''));
  const interimMessages = useMemo(() => {
    if (text || progressExpanded) return [];
    const merged = mergeMessages(task.messageHistory?.items ?? [], task.closedMessages ?? []);
    return merged.filter(item => item.text.trim().length > 0);
  }, [text, progressExpanded, task.messageHistory?.items, task.closedMessages]);
  const { content, numbers, ordered } = useMemo(() => {
    const nextNumbers = new Map<string, number>();
    const materialIds = new Set(task.materials.map(m => m.id));
    // Markdown is react-markdown's synchronous, hook-free renderer. Collect actual parsed
    // links (including reference links), so code fences never consume citation numbers.
    const rendered = text
      ? Markdown({
          children: text,
          skipHtml: true,
          remarkPlugins: [
            remarkGfm,
            readableParagraphs,
            () => (tree: MarkdownNode) => {
              const definitions = new Map<string, string>();
              function visit(node: MarkdownNode, fn: (node: MarkdownNode) => void) {
                fn(node);
                node.children?.forEach(child => visit(child, fn));
              }
              visit(tree, node => {
                if (node.type === 'definition' && node.identifier && node.url) {
                  definitions.set(node.identifier, node.url);
                }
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
                if (materialIds.has(id) && !nextNumbers.has(id)) nextNumbers.set(id, nextNumbers.size + 1);
              });
            },
          ],
          urlTransform: transformMaterialUrl,
          components: markdownComponents,
        })
      : null;
    const nextOrdered = [...task.materials].sort(
      (a, b) => (nextNumbers.get(a.id) ?? Infinity) - (nextNumbers.get(b.id) ?? Infinity),
    );
    for (const material of nextOrdered) {
      if (!nextNumbers.has(material.id)) nextNumbers.set(material.id, nextNumbers.size + 1);
    }
    return { content: rendered, numbers: nextNumbers, ordered: nextOrdered };
  }, [text, task.materials]);
  const citationContextValue = useMemo(
    () => ({ numbers, materials: task.materials, open: setSelected }),
    [numbers, task.materials],
  );
  const deliverableOutputs = useMemo(
    () =>
      (task.workspaceOutputs ?? []).filter(output =>
        isPrimaryDeliverableOutput({
          role: output.role,
          sourceKind: output.sourceKind,
        }),
      ),
    [task.workspaceOutputs],
  );
  const deliveries = task.deliveries ?? [];
  const settledOrBlocked = !active && task.status !== 'queued' && task.status !== 'waiting_confirmation';
  const unfulfilledDeliveries = useMemo(
    () =>
      settledOrBlocked
        ? deliveries.filter(
            item => item.required && item.status !== 'delivered' && item.status !== 'pending_approval',
          )
        : [],
    [deliveries, settledOrBlocked],
  );
  const outputDeliveryStatusById = useMemo(() => {
    const map = new Map<string, (typeof deliveries)[number]['status']>();
    for (const item of deliveries) {
      if (item.ref?.refType === 'output') {
        map.set(item.ref.outputId, item.status);
        if (item.ref.relativePath) map.set(`path:${item.ref.relativePath}`, item.status);
      }
    }
    return map;
  }, [deliveries]);
  const openableNonOutputDeliveries = useMemo(
    () =>
      deliveries.filter(
        item =>
          (item.status === 'delivered' || item.status === 'draft') &&
          item.ref != null &&
          (item.ref.refType === 'document' || item.ref.refType === 'capture'),
      ),
    [deliveries],
  );
  const hasMixedOrPartialDeliveries =
    unfulfilledDeliveries.length > 0 || deliveries.some(item => item.status === 'draft');
  const sourceRef = task.sourceRef ?? null;
  const sourceRefActive = ['queued', 'running', 'stopping', 'waiting_confirmation'].includes(task.status);
  const sourceRefLabel = sourceRef
    ? `${sourceRefActive ? '正在修改' : '基于'}《${sourceRef.title}》${sourceRef.versionLabel ?? ''}`
    : null;
  const sources = ordered.length > 0 && (
    <TaskSources ordered={ordered} numbers={numbers} onOpen={setSelected} hasText={!!text} />
  );
  return (
    <>
      <div className="group relative flex flex-col items-end gap-1.5">
        {(sourceRef || task.materials.length > 0 || (task.inputAssets?.length ?? 0) > 0) && (
          <div aria-label="消息关联材料" className="flex max-w-[80%] flex-wrap justify-end gap-1">
            {sourceRef && sourceRefLabel && (
              <button
                type="button"
                data-slot="source-ref-badge"
                onClick={() => onOpenWorkRef?.(sourceRef.ref)}
                className="inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-kb-menu-item border border-kb-primary/20 bg-kb-tint px-2.5 py-1 text-xs font-medium text-kb-tint-fg transition-colors hover:border-kb-primary/40 hover:bg-kb-tint/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-ring"
              >
                <Layers aria-hidden className="size-3.5 shrink-0" />
                <span className="truncate">{sourceRefLabel}</span>
                {task.reworkOfTaskId && (
                  <span className="shrink-0 rounded bg-kb-surface/70 px-1 py-0.5 text-[10px] font-medium text-kb-tint-fg">
                    返工
                  </span>
                )}
              </button>
            )}
            {task.materials
              .filter(m => m.documentId || m.captureId)
              .map(m => {
                const Icon = materialCardIcon(m);
                return (
                  <span
                    key={m.id}
                    className="inline-flex max-w-full items-center gap-1 rounded-kb-menu-item border border-kb-primary/15 bg-kb-tint px-2 py-1 text-xs text-kb-tint-fg"
                  >
                    <Icon aria-hidden />
                    <span className="truncate">{m.title}</span>
                  </span>
                );
              })}
            {(task.inputAssets ?? []).map(asset => (
              <span
                key={`input:${asset.assetId}`}
                className="inline-flex max-w-full items-center gap-1 rounded-kb-menu-item border border-kb-line bg-kb-surface px-2 py-1 text-xs text-kb-fg-muted"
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
          <p className="m-0 max-w-[82%] whitespace-pre-wrap break-words rounded-[18px] border border-kb-line bg-kb-subtle px-4 py-2.5 text-[14.5px] leading-[1.65] text-kb-fg">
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
        <div
          className={cn(
            'flex items-center gap-0.5 transition-opacity',
            task.status === 'queued' && !task.workflow
              ? 'opacity-80 group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-100'
              : 'pointer-events-none absolute right-0 top-full z-10 pt-0.5 opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 pointer-coarse:static pointer-coarse:pointer-events-auto pointer-coarse:opacity-100',
          )}
        >
          {task.status === 'queued' && !task.workflow && !editing && (
            <Button
              size="sm"
              variant="ghost"
              ref={editTrigger}
              aria-label="编辑消息"
              className="h-6 px-1.5 text-[11px] text-kb-fg-muted hover:text-kb-fg"
              disabled={busy}
              onClick={() => setEditing(true)}
            >
              编辑
            </Button>
          )}
          <CopyButton text={task.goal} label="复制消息" compact />
        </div>
      </div>
      {task.status === 'queued' && (
        <TaskBanner
          status={task.status}
          blocker={task.blocker}
          busy={busy}
          cancel={cancel ?? NOOP}
          resume={resume}
          workflow={task.workflow}
          recovery={recovery}
          onEdit={openEdit}
        />
      )}
      <TaskProgress
        task={task}
        hasText={!!text}
        executionActions={executionActions}
        api={executionApi}
        scope={approvalScope}
        sources={task.workflow ? sources : undefined}
        onOpenWorkspaceFile={onOpenWorkspaceFile}
        onExpandedChange={setProgressExpanded}
      />
      <div className="group min-w-0">
        {interimMessages.length > 0 && (
          <div data-slot="interim-prose" className="my-2 space-y-2.5">
            {interimMessages.map(message => (
              <InterimMarkdown key={message.id} text={message.text} />
            ))}
          </div>
        )}
        {text ? (
          <>
            <div
              aria-label="Agent 回答"
              data-streaming={active}
              className="min-w-0 max-w-[70ch] break-words text-[15px] leading-[1.78] sm:text-[15.5px] [&>*:first-child]:mt-0 [&>*:last-child]:mb-0 [&_p]:my-4 [&_h1]:mb-4 [&_h1]:text-xl [&_h1]:font-semibold [&_h1]:text-balance [&_h2]:mt-6 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-balance [&_h3]:mt-5 [&_h3]:font-semibold [&_h3]:text-balance [&_ul]:my-4 [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:pl-5 [&_ol]:my-4 [&_ol]:list-decimal [&_ol]:space-y-1.5 [&_ol]:pl-5 [&_blockquote]:border-l-2 [&_blockquote]:border-kb-line [&_blockquote]:pl-4 [&_blockquote]:text-kb-fg-muted [&_:not(pre)>code]:rounded [&_:not(pre)>code]:border [&_:not(pre)>code]:border-kb-line/60 [&_:not(pre)>code]:bg-kb-subtle [&_:not(pre)>code]:px-1.5 [&_:not(pre)>code]:py-0.5 [&_:not(pre)>code]:font-mono [&_:not(pre)>code]:text-[0.88em] [&_table]:block [&_table]:overflow-x-auto [&_table]:border-collapse [&_td]:border [&_td]:border-kb-line [&_td]:px-2.5 [&_td]:py-1.5 [&_th]:border [&_th]:border-kb-line [&_th]:bg-kb-sidebar [&_th]:px-2.5 [&_th]:py-1.5 [&_th]:font-medium [&_a]:text-kb-primary"
            >
              <CitationContext.Provider value={citationContextValue}>{content}</CitationContext.Provider>
              {active && (
                <span
                  aria-label="正在输出"
                  className="ml-1 inline-block h-[15px] w-0.5 rounded-[1px] bg-kb-primary align-middle motion-safe:animate-pulse"
                />
              )}
            </div>
          </>
        ) : null}
        {deliverableOutputs.length > 0 && (
          <section aria-label="任务产物" className="my-3.5 grid max-w-[540px] gap-2">
            {deliverableOutputs.map(output => {
              const kind = detectPreviewKind(output.fileName, output.contentType);
              const kindLabel = describeArtifactType(output.fileName, kind);
              const deliveryStatus =
                outputDeliveryStatusById.get(output.id) ?? outputDeliveryStatusById.get(`path:${output.relativePath}`);
              const isDraft = deliveryStatus === 'draft';
              const showDeliveredPill = hasMixedOrPartialDeliveries && deliveryStatus === 'delivered';
              const versionLabel = typeof output.version === 'number' && output.version >= 1 ? `v${output.version}` : null;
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
              const isActive = activeWorkspaceOutputId === output.id;
              const cardBody = (
                <>
                  <span
                    aria-hidden
                    className={cn(
                      'inline-flex size-10 shrink-0 items-center justify-center rounded-kb-surface border transition-colors',
                      isActive
                        ? 'border-kb-primary/25 bg-kb-tint text-kb-primary'
                        : 'border-kb-primary/15 bg-kb-tint/70 text-kb-primary',
                    )}
                  >
                    <Icon className="size-[18px]" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="min-w-0 truncate text-[13.5px] font-medium text-kb-fg">{output.fileName}</span>
                      {versionLabel && (
                        <span className="shrink-0 rounded border border-kb-line bg-kb-sidebar px-1.5 py-0.5 text-[10.5px] font-medium tabular-nums text-kb-fg-muted">
                          {versionLabel}
                        </span>
                      )}
                      {isDraft ? (
                        <span className="shrink-0 rounded border border-kb-warning/30 bg-kb-warning-tint px-1.5 py-0.5 text-[10.5px] font-medium text-kb-warning">
                          草稿
                        </span>
                      ) : showDeliveredPill ? (
                        <span className="shrink-0 rounded border border-kb-primary/20 bg-kb-tint px-1.5 py-0.5 text-[10.5px] font-medium text-kb-tint-fg">
                          已交付
                        </span>
                      ) : null}
                    </span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-kb-fg-muted">
                      <span>{kindLabel}</span>
                      <span aria-hidden className="text-kb-fg-faint">
                        ·
                      </span>
                      <span className="tabular-nums text-kb-fg-faint">{formatAssetSize(output.size)}</span>
                      {isActive && (
                        <>
                          <span aria-hidden className="text-kb-fg-faint">
                            ·
                          </span>
                          <span className="inline-flex items-center gap-1 font-medium text-kb-primary">
                            <span
                              aria-hidden
                              className="inline-block size-1.5 rounded-full bg-kb-primary motion-safe:animate-pulse"
                            />
                            正在右侧预览
                          </span>
                        </>
                      )}
                    </span>
                  </span>
                  {onOpenWorkspaceOutput && (
                    <ChevronRight
                      aria-hidden
                      className={cn(
                        'size-4 shrink-0 transition-transform duration-(--kb-dur-fast)',
                        isActive
                          ? 'translate-x-0.5 text-kb-primary'
                          : 'text-kb-fg-faint group-hover/artifact:translate-x-0.5 group-hover/artifact:text-kb-fg-muted',
                      )}
                    />
                  )}
                </>
              );
              const cardNode = onOpenWorkspaceOutput ? (
                <button
                  type="button"
                  data-slot="artifact-entry-card"
                  aria-pressed={isActive}
                  data-active={isActive ? 'true' : undefined}
                  onClick={() => onOpenWorkspaceOutput(output.id)}
                  className={cn(
                    'group/artifact flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-xl border bg-kb-surface px-3.5 py-2.5 text-left transition-all duration-(--kb-dur-fast) focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-kb-ring pointer-coarse:min-h-14',
                    isActive
                      ? 'border-kb-primary/40 ring-2 ring-kb-primary/10'
                      : 'border-kb-line shadow-kb-card hover:border-kb-line-strong hover:bg-kb-sidebar/40',
                  )}
                >
                  {cardBody}
                </button>
              ) : (
                <div
                  data-slot="artifact-entry-card"
                  className="flex min-w-0 flex-1 items-center gap-3 rounded-xl border border-kb-line bg-kb-surface px-3.5 py-2.5 text-left"
                >
                  {cardBody}
                </div>
              );
              return (
                <div key={output.id} className="group/artifact-row flex items-center gap-1.5">
                  {cardNode}
                  {onModifyOutput && settledOrBlocked && (
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`修改 ${output.fileName}`}
                      onClick={() => onModifyOutput(output, false)}
                      className="h-8 shrink-0 rounded-kb-menu-item border border-transparent px-2 text-xs text-kb-fg-muted opacity-0 transition-opacity hover:border-kb-line hover:bg-kb-surface hover:text-kb-fg group-hover/artifact-row:opacity-100 group-focus-within/artifact-row:opacity-100 pointer-coarse:opacity-100"
                    >
                      <FilePenLine aria-hidden className="size-3.5" />
                      修改这版
                    </Button>
                  )}
                </div>
              );
            })}
          </section>
        )}
        {openableNonOutputDeliveries.length > 0 && (
          <section aria-label="已交付对象" className="my-2.5 flex max-w-[540px] flex-wrap gap-1.5">
            {openableNonOutputDeliveries.map(item => {
              const ref = item.ref!;
              const isDraft = item.status === 'draft';
              const Icon = ref.refType === 'capture' ? Inbox : FileText;
              const href =
                ref.refType === 'document'
                  ? `/documents/${encodeURIComponent(ref.documentId)}`
                  : ref.refType === 'capture'
                    ? `/captures/${encodeURIComponent(ref.captureId)}`
                    : undefined;
              const pill = (
                <>
                  <Icon aria-hidden className="size-3.5 shrink-0 text-kb-primary" />
                  <span className="truncate font-medium text-kb-fg">{item.label}</span>
                  <span
                    className={cn(
                      'shrink-0 rounded px-1.5 py-0.5 text-[10.5px] font-medium',
                      isDraft
                        ? 'border border-kb-warning/30 bg-kb-warning-tint text-kb-warning'
                        : 'border border-kb-primary/20 bg-kb-tint text-kb-tint-fg',
                    )}
                  >
                    {isDraft ? '草稿' : '已交付'}
                  </span>
                </>
              );
              return onOpenWorkRef ? (
                <button
                  key={item.deliveryId}
                  type="button"
                  data-slot="delivery-ref-card"
                  onClick={() => onOpenWorkRef(ref)}
                  className="inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-kb-menu-item border border-kb-line bg-kb-surface px-2.5 py-1.5 text-xs shadow-kb-card transition-colors hover:border-kb-line-strong hover:bg-kb-sidebar focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-ring"
                >
                  {pill}
                </button>
              ) : (
                <a
                  key={item.deliveryId}
                  data-slot="delivery-ref-card"
                  href={href}
                  className="inline-flex max-w-full items-center gap-1.5 rounded-kb-menu-item border border-kb-line bg-kb-surface px-2.5 py-1.5 text-xs no-underline shadow-kb-card transition-colors hover:border-kb-line-strong hover:bg-kb-sidebar"
                >
                  {pill}
                </a>
              );
            })}
          </section>
        )}
        {(text || (!task.workflow && ordered.length > 0)) && (
          <div className="mt-1.5">
            <div
              className={cn(
                'flex flex-wrap items-center gap-1 transition-opacity focus-within:opacity-100 pointer-coarse:opacity-100',
                !task.workflow && ordered.length > 0
                  ? 'opacity-85 hover:opacity-100 group-hover:opacity-100'
                  : isLatest
                    ? 'opacity-60 hover:opacity-100 group-hover:opacity-100'
                    : 'opacity-0 group-hover:opacity-100',
              )}
            >
              {text && <CopyButton text={text} label="复制回答" />}
              {text && !active && task.status === 'completed' && (onInsertToDocument || onCreatePageFromAnswer) && (
                <AnswerReflowActions
                  markdown={text}
                  canReplaceSelection={canReplaceSelection}
                  onInsertToDocument={onInsertToDocument}
                  onCreatePageFromAnswer={onCreatePageFromAnswer}
                />
              )}
              {!task.workflow && ordered.length > 0 && (
                <>
                  {text && <span aria-hidden className="mx-1 h-3.5 w-px bg-kb-line" />}
                  <SourcesTriggerButton
                    ordered={ordered}
                    expanded={sourcesOpen}
                    panelId={sourcesPanelId}
                    onToggle={() => setSourcesOpen(value => !value)}
                  />
                </>
              )}
            </div>
            {!task.workflow && ordered.length > 0 && sourcesOpen && (
              <SourcesExpandedPanel
                ordered={ordered}
                numbers={numbers}
                onOpen={setSelected}
                panelId={sourcesPanelId}
              />
            )}
          </div>
        )}
      </div>
      {task.status !== 'queued' && (
        <TaskBanner
          status={task.status}
          blocker={task.blocker}
          deliveries={unfulfilledDeliveries}
          busy={busy}
          cancel={cancel ?? NOOP}
          resume={resume}
          workflow={task.workflow}
          recovery={recovery}
          onEdit={openEdit}
          compact={!!text || deliverableOutputs.length > 0}
        />
      )}
      {selected && (
        <MaterialViewer key={selected} taskId={task.id} materialId={selected} read={read} close={closeSelected} />
      )}
    </>
  );
});
