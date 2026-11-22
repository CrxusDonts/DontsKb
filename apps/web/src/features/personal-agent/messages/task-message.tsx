import { Button } from '@dontskb/ui/kit/button';
import {
  ArrowDownToLine,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  CornerDownLeft,
  FileCode2,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  Globe,
  Image as ImageIcon,
  PanelRight,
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
import type { AgentInsertMode } from '../../editor/selection/ask-agent-context';
import type { PersonalAgentApi } from '../personal-agent-api';
import type { ActionOutcome } from '../runtime/operation-outcome';
import type { PersonalTask } from '../runtime/task-stream';
import { detectPreviewKind } from '../workspace/previewers/file-loader';
import { isPrimaryDeliverableOutput } from '../workspace/workspace-state';
import type { ExecutionApi } from './execution-item';
import { MaterialViewer, materialCardIcon } from './material-viewer';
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
function CopyButton({ text, label }: { text: string; label: string }) {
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
const INLINE_SOURCE_LIMIT = 3;
const GENERIC_SOURCE_TITLES = new Set(['网络搜索', '网页正文', '同站资料', '研究报告', '网页正文提取']);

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

function SourceChip({ material, number, open }: { material: Material; number: number; open: () => void }) {
  const card = material.card ?? null;
  const Icon = materialCardIcon(material);
  const { chipLabel, fullLabel } = describeSource(material);
  return (
    <button
      type="button"
      data-card-kind={card?.kind ?? 'legacy'}
      aria-label={`来源 ${number}：${fullLabel}`}
      title={fullLabel}
      onClick={event => {
        event.currentTarget.focus({ preventScroll: true });
        open();
      }}
      className="inline-flex h-7 max-w-[220px] cursor-pointer items-center gap-1.5 rounded-kb-menu-item border border-kb-line bg-kb-surface px-2.5 text-xs text-kb-fg-muted transition-colors hover:border-kb-line-strong hover:bg-kb-sidebar hover:text-kb-fg focus-visible:outline-2 focus-visible:outline-kb-primary pointer-coarse:min-h-11"
    >
      <span
        aria-hidden
        className="inline-flex size-4 shrink-0 items-center justify-center rounded-[4px] bg-kb-tint text-[10px] font-medium tabular-nums text-kb-tint-fg"
      >
        {number}
      </span>
      <Icon aria-hidden className="size-3 shrink-0 text-kb-fg-faint" />
      <span className="min-w-0 truncate">{chipLabel}</span>
    </button>
  );
}

function SourceListRow({ material, number, open }: { material: Material; number: number; open: () => void }) {
  const card = material.card ?? null;
  const Icon = materialCardIcon(material);
  const { primary, secondary, fullLabel } = describeSource(material);
  return (
    <button
      type="button"
      data-card-kind={card?.kind ?? 'legacy'}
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

  const spacing = hasText ? 'mt-3' : 'mt-1.5';

  if (ordered.length <= INLINE_SOURCE_LIMIT) {
    return (
      <section aria-label="来源" className={`${spacing} flex flex-wrap items-center gap-1.5`}>
        {ordered.map(m => (
          <SourceChip key={m.id} material={m} number={numbers.get(m.id)!} open={() => onOpen(m.id)} />
        ))}
      </section>
    );
  }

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

  const previewNames: string[] = [];
  for (const m of ordered) {
    const info = describeSource(m);
    if (info.isGeneric) continue;
    const shortName = info.primary.split(' · ')[0]?.trim();
    if (shortName && !previewNames.includes(shortName)) {
      previewNames.push(shortName);
      if (previewNames.length >= 2) break;
    }
  }
  const summaryHint =
    previewNames.length > 0
      ? `${previewNames.join('、')}${ordered.length > previewNames.length ? ' 等' : ''}`
      : undefined;

  return (
    <section aria-label="来源" className={spacing}>
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={() => setExpanded(value => !value)}
        className="inline-flex h-8 max-w-full cursor-pointer items-center gap-2 rounded-kb-menu-item border border-kb-line bg-kb-surface px-2.5 text-xs text-kb-fg-muted transition-colors hover:border-kb-line-strong hover:bg-kb-sidebar hover:text-kb-fg focus-visible:outline-2 focus-visible:outline-kb-primary pointer-coarse:min-h-11"
      >
        <span aria-hidden className="inline-flex shrink-0 items-center -space-x-1">
          {iconEntries.map(({ key, Icon }) => (
            <span
              key={key}
              className="inline-flex size-[18px] items-center justify-center rounded-[4px] border border-kb-line bg-kb-sidebar text-kb-fg-muted ring-1 ring-kb-surface"
            >
              <Icon className="size-2.5" />
            </span>
          ))}
        </span>
        <span className="shrink-0 font-medium tabular-nums text-kb-fg">{ordered.length} 个来源</span>
        {summaryHint && <span className="min-w-0 truncate text-kb-fg-faint">· {summaryHint}</span>}
        <ChevronDown
          aria-hidden
          className={`size-3.5 shrink-0 text-kb-fg-faint transition-transform duration-150 motion-reduce:transition-none ${expanded ? 'rotate-180' : ''}`}
        />
      </button>
      {expanded && (
        <div
          id={panelId}
          className="mt-2 max-w-[560px] overflow-hidden rounded-kb-card border border-kb-line bg-kb-surface"
        >
          <ul className="m-0 max-h-72 list-none divide-y divide-kb-line/60 overflow-y-auto p-0">
            {ordered.map(m => (
              <li key={m.id}>
                <SourceListRow material={m} number={numbers.get(m.id)!} open={() => onOpen(m.id)} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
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
  const sources = ordered.length > 0 && (
    <TaskSources ordered={ordered} numbers={numbers} onOpen={setSelected} hasText={!!text} />
  );
  return (
    <>
      <div className="group flex flex-col items-end gap-1.5">
        {(task.materials.length > 0 || (task.inputAssets?.length ?? 0) > 0) && (
          <div aria-label="消息关联材料" className="flex max-w-[80%] flex-wrap justify-end gap-1">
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
          <p className="m-0 max-w-[82%] whitespace-pre-wrap break-words rounded-kb-surface border border-kb-line bg-kb-subtle px-3.5 py-2.5 text-[14.5px] leading-[1.65] text-kb-fg">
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
        <div className="flex min-h-6 items-center opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-100">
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
          cancel={cancel ?? NOOP}
          resume={resume}
          workflow={task.workflow}
          recovery={recovery}
          onEdit={openEdit}
          compact={!!text || deliverableOutputs.length > 0}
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
      />
      <div className="group min-w-0">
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
          <section aria-label="任务产物" className="my-3 flex flex-wrap gap-2">
            {deliverableOutputs.map(output => {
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
              const isActive = activeWorkspaceOutputId === output.id;
              return onOpenWorkspaceOutput ? (
                <button
                  key={output.id}
                  type="button"
                  aria-pressed={isActive}
                  data-active={isActive ? 'true' : undefined}
                  onClick={() => onOpenWorkspaceOutput(output.id)}
                  className={`inline-flex max-w-full cursor-pointer items-center gap-2 rounded-kb-control border px-3 py-2 text-left text-xs transition-colors pointer-coarse:min-h-11 ${
                    isActive
                      ? 'border-kb-primary/40 bg-kb-tint text-kb-tint-fg'
                      : 'border-kb-line bg-kb-surface text-kb-fg hover:border-kb-line-strong hover:bg-kb-sidebar'
                  }`}
                >
                  <Icon aria-hidden className="size-4 shrink-0 text-kb-primary" />
                  <span className="min-w-0 truncate font-medium">{output.fileName}</span>
                  <span className="shrink-0 tabular-nums text-kb-fg-faint">{formatAssetSize(output.size)}</span>
                  <PanelRight
                    aria-hidden
                    className={`size-3.5 shrink-0 ${isActive ? 'text-kb-tint-fg' : 'text-kb-fg-muted'}`}
                  />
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
        {!task.workflow && sources}
        {text && (
          <div
            className={`mt-1 flex flex-wrap items-center gap-0.5 transition-opacity focus-within:opacity-100 pointer-coarse:opacity-100 ${
              isLatest ? 'opacity-60 hover:opacity-100 group-hover:opacity-100' : 'opacity-0 group-hover:opacity-100'
            }`}
          >
            <CopyButton text={text} label="复制回答" />
            {!active && task.status === 'completed' && (onInsertToDocument || onCreatePageFromAnswer) && (
              <AnswerReflowActions
                markdown={text}
                canReplaceSelection={canReplaceSelection}
                onInsertToDocument={onInsertToDocument}
                onCreatePageFromAnswer={onCreatePageFromAnswer}
              />
            )}
          </div>
        )}
      </div>
      {selected && (
        <MaterialViewer key={selected} taskId={task.id} materialId={selected} read={read} close={closeSelected} />
      )}
    </>
  );
});
