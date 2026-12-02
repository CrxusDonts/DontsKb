import type { BackendComponents } from '@dontskb/api-client';
import { Button } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import {
  Bot,
  ChevronRight,
  FileCode2,
  FilePenLine,
  FileSpreadsheet,
  FileText,
  Globe,
  Image as ImageIcon,
  Inbox,
  Layers,
  Paperclip,
} from 'lucide-react';
import {
  type ComponentProps,
  createContext,
  memo,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import Markdown, { defaultUrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { formatAssetSize } from '../../../ui/format-bytes';
import { readableParagraphs } from '../../../ui/readable-paragraphs';
import type { AgentInsertMode } from '../../editor/selection/ask-agent-context';
import { Message, MessageActions, MessageAvatar, MessageContent } from '../cuelark/message';
import { Sources } from '../cuelark/sources';
import type { PersonalAgentApi } from '../personal-agent-api';
import type { ActionOutcome } from '../runtime/operation-outcome';
import type { ConversationMessage, PersonalTask, WorkRef } from '../runtime/task-stream';
import { ScheduleRunEvent } from '../schedules/schedule-run-event';
import { detectPreviewKind, type PreviewKind } from '../workspace/previewers/file-loader';
import { isPrimaryDeliverableOutput } from '../workspace/workspace-state';
import { ConversationForkMenu } from './conversation-fork-menu';
import type { ExecutionApi } from './execution-item';
import { MarkdownCodeBlock, MarkdownStreamingContext } from './markdown-code-block';
import { MarkdownBlockquote, MarkdownTable } from './markdown-rich-elements';
import { MaterialViewer } from './material-viewer';
import { ClosedMessage, InterimMarkdown, mergeMessages } from './message-history';
import { SentReferences } from './sent-references';
import { AnswerReflowActions, CopyButton } from './task-answer-actions';
import { QueuedTaskEditor, TaskBanner } from './task-banner';
import { TaskProgress } from './task-progress';

type Material = PersonalTask['materials'][number];
const prefix = 'dontskb-material:';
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
  primary: string;
  secondary?: string | undefined;
  fullLabel: string;
} {
  const card = material.card ?? null;
  const subtitle = card?.subtitle?.trim() || undefined;
  const cleanedTitle = stripVendorPrefix(material.title) || material.title;
  const revisionLabel = material.documentId && material.revision > 0 ? `修订 v${material.revision}` : undefined;
  const isWeb = card?.kind === 'web_page' || card?.kind === 'web_search';
  const isGenericTitle = GENERIC_SOURCE_TITLES.has(cleanedTitle);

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
    if (revisionLabel) {
      secondary =
        subtitle && subtitle !== cleanedTitle && subtitle !== revisionLabel
          ? `${revisionLabel} · ${subtitle}`
          : revisionLabel;
    } else if (subtitle && subtitle !== cleanedTitle) {
      secondary = subtitle;
    } else if (!card && material.characters > 0) {
      secondary = `${material.characters.toLocaleString('zh-CN')} 字`;
    }
  }

  const description = revisionLabel ? secondary : subtitle;
  return {
    primary,
    secondary,
    fullLabel: description && description !== material.title ? `${material.title} · ${description}` : material.title,
  };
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
        className="mx-0.5 inline-flex h-[18px] min-w-[18px] cursor-pointer items-center justify-center rounded-[5px] border-0 bg-kb-subtle px-1 text-[10.5px] font-medium tabular-nums text-kb-fg transition-colors hover:bg-kb-primary hover:text-kb-on-primary focus-visible:outline-2 focus-visible:outline-kb-primary pointer-coarse:min-h-11 pointer-coarse:min-w-11"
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
  blockquote: MarkdownBlockquote,
  table: MarkdownTable,
};
export const TaskMessage = memo(function TaskMessage({
  task,
  triggerMessage,
  busy,
  pending,
  save,
  read,
  cancel,
  resume,
  createdSchedules,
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
  createdSchedules?: number | undefined;
  triggerMessage?: ConversationMessage | undefined;
  approvalScope?: string | undefined;
  recovery?: ReactNode;
  onOpenWorkspaceOutput?: ((outputId: string) => void) | undefined;
  onOpenWorkspaceFile?: ((filePath: string) => void) | undefined;
  onOpenWorkRef?: ((ref: WorkRef) => void) | undefined;
  onModifyOutput?:
    | ((output: BackendComponents['schemas']['AgentWorkspaceOutput'], rework?: boolean) => void)
    | undefined;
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
  const [selected, setSelected] = useState<{ taskId: string; materialId: string } | null>(null);
  const openSource = useCallback(
    (materialId: string) => {
      const source = task.usedSources?.find(item => item.material.id === materialId);
      if (source) setSelected({ taskId: source.sourceTaskId, materialId });
    },
    [task.usedSources],
  );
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
    task.answer ?? (active && (task.currentMessageId || !hasSegmentedMessages) ? (task.currentText ?? '') : '');
  const closedMessages = useMemo(() => {
    if (text) return [];
    const merged = mergeMessages(task.messageHistory?.items ?? [], task.closedMessages ?? []);
    return merged.filter(item => item.text.trim().length > 0);
  }, [text, task.messageHistory?.items, task.closedMessages]);
  const unclosedText =
    !text &&
    !active &&
    task.currentText &&
    (task.currentMessageId ? !closedMessages.some(item => item.id === task.currentMessageId) : !closedMessages.length)
      ? task.currentText
      : '';
  const usedMaterials = useMemo(() => task.usedSources?.map(item => item.material) ?? [], [task.usedSources]);
  const { content, numbers, ordered } = useMemo(() => {
    const nextNumbers = new Map<string, number>();
    const materialIds = new Set(usedMaterials.map(m => m.id));
    // Markdown is react-markdown's synchronous, hook-free renderer. Collect actual parsed
    // links (including reference links), so code fences never consume citation numbers.
    const rendered = text
      ? Markdown({
          children: text,
          skipHtml: true,
          remarkPlugins: [
            remarkGfm,
            [readableParagraphs, { incremental: true }],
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
    const nextOrdered = [...usedMaterials].sort(
      (a, b) => (nextNumbers.get(a.id) ?? Infinity) - (nextNumbers.get(b.id) ?? Infinity),
    );
    for (const material of nextOrdered) {
      if (!nextNumbers.has(material.id)) nextNumbers.set(material.id, nextNumbers.size + 1);
    }
    return { content: rendered, numbers: nextNumbers, ordered: nextOrdered };
  }, [text, usedMaterials]);
  const citationContextValue = useMemo(
    () => ({ numbers, materials: usedMaterials, open: openSource }),
    [numbers, usedMaterials, openSource],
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
        ? deliveries.filter(item => item.required && item.status !== 'delivered' && item.status !== 'pending_approval')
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
  const sourceRef =
    task.sourceRef?.ref.refType === 'output' &&
    !triggerMessage?.sentReferences?.some(item => item.ref.refType === 'output' && item.purpose === 'edit_target')
      ? task.sourceRef
      : null;
  const sourceRefActive = ['queued', 'running', 'stopping', 'waiting_confirmation'].includes(task.status);
  const sourceRefLabel = sourceRef
    ? `${sourceRefActive ? '正在修改' : '基于'}《${sourceRef.title}》${sourceRef.versionLabel ?? ''}`
    : null;
  return (
    <>
      <Message
        from={task.scheduleTrigger ? 'system' : triggerMessage ? 'user' : 'task'}
        className={cn('flex-col gap-1.5', triggerMessage && !task.scheduleTrigger && 'items-end')}
      >
        {task.scheduleTrigger && <ScheduleRunEvent task={task} trigger={task.scheduleTrigger} />}
        {!task.scheduleTrigger && !triggerMessage && <span className="text-xs text-muted-foreground">任务目标</span>}
        {(sourceRef || (task.inputAssets?.length ?? 0) > 0) && (
          <div aria-label="消息关联材料" className="flex max-w-[80%] flex-wrap justify-end gap-1">
            {sourceRef && sourceRefLabel && (
              <button
                type="button"
                data-slot="source-ref-badge"
                onClick={() => onOpenWorkRef?.(sourceRef.ref)}
                className="inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-kb-menu-item border-0 bg-kb-subtle px-2 py-0.5 text-[11.5px] font-medium text-kb-fg-muted transition-colors hover:bg-kb-hover hover:text-kb-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-ring"
              >
                <Layers aria-hidden className="size-3 shrink-0" />
                <span className="truncate">{sourceRefLabel}</span>
                {task.reworkOfTaskId && (
                  <span className="shrink-0 rounded bg-kb-surface px-1 py-0.5 text-[10px] font-medium text-kb-fg-muted">
                    返工
                  </span>
                )}
              </button>
            )}
            {(task.inputAssets ?? []).map(asset => (
              <span
                key={`input:${asset.assetId}`}
                className="inline-flex max-w-full items-center gap-1 rounded-kb-menu-item bg-kb-subtle/80 px-2 py-0.5 text-[11.5px] text-kb-fg-muted"
              >
                <Paperclip aria-hidden className="size-3 shrink-0" />
                <span className="max-w-44 truncate">{asset.fileName}</span>
                <span className="shrink-0 tabular-nums text-[11px] text-kb-fg-faint">
                  {formatAssetSize(asset.size)}
                </span>
              </span>
            ))}
          </div>
        )}
        {!task.scheduleTrigger && (!editing || task.status !== 'queued') && (
          <MessageContent className="whitespace-pre-wrap break-words">
            {triggerMessage?.content ?? task.goal}
          </MessageContent>
        )}
        <SentReferences references={triggerMessage?.sentReferences} open={onOpenWorkRef} />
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
        <MessageActions className={task.status === 'queued' ? 'opacity-100' : undefined}>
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
          <CopyButton
            text={task.scheduleTrigger ? task.goal : (triggerMessage?.content ?? task.goal)}
            label={triggerMessage && !task.scheduleTrigger ? '复制消息' : '复制任务目标'}
            compact
          />
          {!editing && (
            <ConversationForkMenu anchor={{ kind: 'task_goal', id: task.id, goalRevision: task.goalRevision }} />
          )}
        </MessageActions>
      </Message>
      {task.status === 'queued' && (
        <TaskBanner
          status={task.status}
          blocker={task.blocker}
          busy={busy}
          cancel={cancel ?? NOOP}
          resume={task.canResume ? resume : undefined}
          workflow={task.workflow}
          recovery={recovery}
          onEdit={openEdit}
        />
      )}
      <Message from="assistant">
        <MessageAvatar aria-hidden className="mt-0.5 bg-foreground text-background">
          <Bot />
        </MessageAvatar>
        <MessageContent>
          <TaskProgress
            task={task}
            hasText={!!text}
            createdSchedules={createdSchedules}
            executionActions={executionActions}
            api={executionApi}
            scope={approvalScope}
            onOpenWorkspaceFile={onOpenWorkspaceFile}
          />
          <div className="group min-w-0">
            {(closedMessages.length > 0 || unclosedText) && (
              <div data-slot="interim-prose" className="my-2 space-y-2.5">
                {closedMessages.map(message => (
                  <ClosedMessage key={message.id} message={message} />
                ))}
                {unclosedText && <InterimMarkdown text={unclosedText} />}
              </div>
            )}
            {text ? (
              <div className="relative">
                <div
                  aria-label="Agent 回答"
                  data-streaming={active}
                  className="min-w-0 max-w-[70ch] break-words text-[15px] leading-[1.78] sm:text-[15.5px] [&>*:first-child]:mt-0 [&>*:last-child]:mb-0 [&_p]:my-4 [&_h1]:mb-4 [&_h1]:text-xl [&_h1]:font-semibold [&_h1]:text-balance [&_h2]:mt-6 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-balance [&_h3]:mt-5 [&_h3]:font-semibold [&_h3]:text-balance [&_ul]:my-4 [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:pl-5 [&_ol]:my-4 [&_ol]:list-decimal [&_ol]:space-y-1.5 [&_ol]:pl-5 [&_:not(pre)>code]:rounded-[5px] [&_:not(pre)>code]:bg-kb-subtle [&_:not(pre)>code]:px-1.5 [&_:not(pre)>code]:py-0.5 [&_:not(pre)>code]:font-mono [&_:not(pre)>code]:text-[0.88em] [&_a]:text-kb-accent [&_a]:underline-offset-2"
                >
                  <MarkdownStreamingContext.Provider value={active}>
                    <CitationContext.Provider value={citationContextValue}>{content}</CitationContext.Provider>
                  </MarkdownStreamingContext.Provider>
                </div>
                {active && (
                  <span
                    aria-label="正在输出"
                    className="pointer-events-none absolute bottom-[0.42em] -start-1.5 h-[15px] w-0.5 rounded-[1px] bg-kb-accent motion-safe:animate-pulse"
                  />
                )}
              </div>
            ) : null}
            {deliverableOutputs.length > 0 && (
              <section aria-label="任务产物" className="my-3.5 grid max-w-[540px] gap-2">
                {deliverableOutputs.map(output => {
                  const kind = detectPreviewKind(output.fileName, output.contentType);
                  const kindLabel = describeArtifactType(output.fileName, kind);
                  const deliveryStatus =
                    outputDeliveryStatusById.get(output.id) ??
                    outputDeliveryStatusById.get(`path:${output.relativePath}`);
                  const isDraft = deliveryStatus === 'draft';
                  const showDeliveredPill = hasMixedOrPartialDeliveries && deliveryStatus === 'delivered';
                  const versionLabel =
                    typeof output.version === 'number' && output.version >= 1 ? `v${output.version}` : null;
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
                        className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground"
                      >
                        <Icon className="size-4" />
                      </span>
                      <span className="grid min-w-0 flex-1 gap-1 text-left">
                        <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
                          <span className="min-w-0 truncate">{output.fileName}</span>
                          {versionLabel && (
                            <span className="font-mono text-xs text-muted-foreground">{versionLabel}</span>
                          )}
                          {isDraft && <span className="text-xs text-warning">草稿</span>}
                          {showDeliveredPill && <span className="text-xs text-success">已交付</span>}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {[kindLabel, formatAssetSize(output.size), isActive && '正在右侧预览']
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </span>
                      {onOpenWorkspaceOutput && <ChevronRight aria-hidden className="size-4 text-muted-foreground" />}
                    </>
                  );
                  const cardStyle =
                    'flex min-w-0 flex-1 items-center gap-3 rounded-xl border border-border bg-card px-3 py-2.5 text-card-foreground';
                  const cardNode = onOpenWorkspaceOutput ? (
                    <button
                      type="button"
                      data-slot="artifact-entry-card"
                      aria-pressed={isActive}
                      onClick={() => onOpenWorkspaceOutput(output.id)}
                      className={cn(
                        cardStyle,
                        'hover:bg-muted/50 aria-pressed:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
                      )}
                    >
                      {cardBody}
                    </button>
                  ) : (
                    <div data-slot="artifact-entry-card" className={cardStyle}>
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
                          isDraft ? 'bg-kb-warning-tint text-kb-warning' : 'bg-kb-tint text-kb-tint-fg',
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
                      className="inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-[12px] border-0 bg-kb-surface px-2.5 py-1.5 text-xs shadow-kb-card transition-all hover:shadow-kb-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-ring"
                    >
                      {pill}
                    </button>
                  ) : (
                    <a
                      key={item.deliveryId}
                      data-slot="delivery-ref-card"
                      href={href}
                      className="inline-flex max-w-full items-center gap-1.5 rounded-[12px] bg-kb-surface px-2.5 py-1.5 text-xs no-underline shadow-kb-card transition-all hover:shadow-kb-surface"
                    >
                      {pill}
                    </a>
                  );
                })}
              </section>
            )}
            {(text || ordered.length > 0) && (
              <div className="mt-1.5">
                <MessageActions
                  className={
                    isLatest
                      ? 'opacity-55 group-hover/message:opacity-100 group-focus-within/message:opacity-100 pointer-coarse:opacity-100'
                      : undefined
                  }
                >
                  {text && <CopyButton text={text} label="复制回答" />}
                  {!active && task.answer?.trim() && (
                    <ConversationForkMenu
                      anchor={{ kind: 'task_answer', id: task.id, goalRevision: task.goalRevision }}
                    />
                  )}
                  {text && !active && task.status === 'completed' && (onInsertToDocument || onCreatePageFromAnswer) && (
                    <AnswerReflowActions
                      markdown={text}
                      canReplaceSelection={canReplaceSelection}
                      onInsertToDocument={onInsertToDocument}
                      onCreatePageFromAnswer={onCreatePageFromAnswer}
                    />
                  )}
                </MessageActions>
                {ordered.length > 0 && (
                  <Sources
                    className="mt-2"
                    onSelect={openSource}
                    sources={ordered.map(material => {
                      const { primary, secondary, fullLabel } = describeSource(material);
                      const kind =
                        material.card?.kind ??
                        (material.documentId ? 'document' : material.captureId ? 'capture' : 'text');
                      return { id: material.id, kind, title: primary, detail: secondary, label: fullLabel };
                    })}
                  />
                )}
              </div>
            )}
          </div>
        </MessageContent>
      </Message>
      {task.status !== 'queued' && (
        <TaskBanner
          status={task.status}
          blocker={task.blocker}
          deliveries={deliveries}
          busy={busy}
          cancel={cancel ?? NOOP}
          resume={task.canResume ? resume : undefined}
          workflow={task.workflow}
          recovery={recovery}
          onEdit={openEdit}
          compact={!!text || deliverableOutputs.length > 0}
        />
      )}
      {selected && (
        <MaterialViewer
          key={selected.taskId + selected.materialId}
          taskId={selected.taskId}
          materialId={selected.materialId}
          read={read}
          close={closeSelected}
        />
      )}
    </>
  );
});
