import type { BackendComponents } from '@dontskb/api-client';
import { Button } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Bot, FileText, Inbox, Layers, Paperclip } from 'lucide-react';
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
import { InlineCitation } from '../cuelark/inline-citation';
import { Message, MessageActions, MessageAvatar, MessageContent } from '../cuelark/message';
import { type SourceKind, Sources } from '../cuelark/sources';
import { AgentInternalLink } from '../navigation';
import type { PersonalAgentApi } from '../personal-agent-api';
import { articleReceipt, hasArticleReceipt, isArticleProposal } from '../proposals/document-receipt';
import type { ActionOutcome } from '../runtime/operation-outcome';
import type { ConversationMessage, PersonalTask, WorkRef } from '../runtime/task-stream';
import { ScheduleRunEvent } from '../schedules/schedule-run-event';
import { isPrimaryDeliverableOutput } from '../workspace/workspace-state';
import type { WorkspaceOutputSelection } from '../workspace/workspace-types';
import { normalizeAgentCitationMarkdown } from './citation-markdown';
import { ConversationForkMenu } from './conversation-fork-menu';
import type { ExecutionApi } from './execution-item';
import { MarkdownCodeBlock, MarkdownStreamingContext } from './markdown-code-block';
import { MarkdownBlockquote, MarkdownTable } from './markdown-rich-elements';
import { MaterialViewer } from './material-viewer';
import { ClosedMessage, InterimMarkdown, mergeMessages } from './message-history';
import { SentReferences } from './sent-references';
import { AnswerReflowActions, CopyButton } from './task-answer-actions';
import { QueuedTaskEditor, TaskBanner } from './task-banner';
import { TaskFiles } from './task-files';
import { TaskProgress } from './task-progress';

type Material = PersonalTask['materials'][number];
const prefix = 'dontskb-material:';
const GENERIC_SOURCE_TITLES = new Set(['网络搜索', '网页正文', '同站资料', '研究报告', '网页正文提取']);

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
  const material = number ? citations.materials.find(m => m.id === id) : undefined;
  if (number && material) {
    const { primary, secondary } = describeSource(material);
    const kind: SourceKind =
      material.card?.kind ?? (material.documentId ? 'document' : material.captureId ? 'capture' : 'text');
    const excerpt = material.card?.summary?.trim() || undefined;
    const url = material.card?.url?.trim() || undefined;
    return (
      <InlineCitation
        index={number}
        ariaLabel={`引用 ${number}：${material.title}`}
        source={{
          title: primary,
          kind,
          detail: secondary,
          excerpt,
          url,
        }}
        onSelect={() => citations.open(id)}
      />
    );
  }
  return <span>{children}（来源未核实）</span>;
}
function MaterialImage({ alt }: ComponentProps<'img'>) {
  return <span>[图片：{alt || '未加载'}]</span>;
}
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
const taskRemarkPlugins: NonNullable<ComponentProps<typeof Markdown>['remarkPlugins']> = [
  remarkGfm,
  [readableParagraphs, { incremental: true }],
];

function stripFencedCodeBlocks(markdown: string): string {
  const lines = markdown.split(/\r?\n/);
  const kept: string[] = [];
  let fenceChar = '';
  let fenceLen = 0;
  for (const line of lines) {
    const match = /^[ \t]{0,3}(`{3,}|~{3,})/.exec(line);
    if (!fenceChar) {
      if (match) {
        const marker = match[1]!;
        if (marker[0] === '`' && line.slice(match[0].length).includes('`')) {
          kept.push(line);
        } else {
          fenceChar = marker[0]!;
          fenceLen = marker.length;
        }
      } else {
        kept.push(line);
      }
    } else {
      const closeMatch = /^[ \t]{0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
      if (closeMatch && closeMatch[1]![0] === fenceChar && closeMatch[1]!.length >= fenceLen) {
        fenceChar = '';
        fenceLen = 0;
      }
    }
  }
  return kept.join('\n');
}

function stripInlineCodeSpans(text: string): string {
  let out = '';
  let i = 0;
  while (i < text.length) {
    if (text[i] === '`') {
      let ticks = 1;
      while (i + ticks < text.length && text[i + ticks] === '`') ticks++;
      const closing = text.indexOf('`'.repeat(ticks), i + ticks);
      if (closing >= 0) {
        i = closing + ticks;
        continue;
      }
      out += '`'.repeat(ticks);
      i += ticks;
      continue;
    }
    out += text[i];
    i++;
  }
  return out;
}

function collectCitedMaterialNumbers(markdown: string, materialIds: ReadonlySet<string>): Map<string, number> {
  const numbers = new Map<string, number>();
  if (!markdown || materialIds.size === 0) return numbers;
  const withoutFences = stripFencedCodeBlocks(markdown);
  const definitions = new Map<string, string>();
  const defPattern = /^[ \t]{0,3}\[([^\]]+)\]:[ \t]*<?(dontskb-material:[^\s>]+)>?/gm;
  for (let match = defPattern.exec(withoutFences); match !== null; match = defPattern.exec(withoutFences)) {
    const label = match[1]!.trim().replace(/\s+/g, ' ').toLowerCase();
    const url = match[2]!;
    if (!definitions.has(label)) definitions.set(label, url);
  }
  const prose = stripInlineCodeSpans(withoutFences.replace(defPattern, ''));
  const tokenPattern = /\[((?:[^\]\\]|\\.)*)\](?:\(\s*<?(dontskb-material:[^\s)>]+)>?[^)]*\)|\[([^\]]*)\])?/g;
  for (let match = tokenPattern.exec(prose); match !== null; match = tokenPattern.exec(prose)) {
    const labelText = match[1] ?? '';
    const inlineUrl = match[2];
    const refLabel = match[3];
    let url: string | undefined;
    if (inlineUrl) {
      url = inlineUrl;
    } else if (refLabel !== undefined) {
      const lookup = (refLabel.trim() || labelText.trim()).replace(/\s+/g, ' ').toLowerCase();
      url = definitions.get(lookup);
    } else if (definitions.size > 0) {
      const nextChar = prose[tokenPattern.lastIndex];
      if (nextChar !== '(' && nextChar !== '[' && nextChar !== ':') {
        const lookup = labelText.trim().replace(/\s+/g, ' ').toLowerCase();
        url = definitions.get(lookup);
      }
    }
    if (!url?.startsWith(prefix)) continue;
    const id = url.slice(prefix.length);
    if (materialIds.has(id) && !numbers.has(id)) {
      numbers.set(id, numbers.size + 1);
    }
  }
  return numbers;
}

const TaskAnswerMarkdown = memo(function TaskAnswerMarkdown({ text }: { text: string }) {
  return (
    <Markdown
      skipHtml
      remarkPlugins={taskRemarkPlugins}
      urlTransform={transformMaterialUrl}
      components={markdownComponents}
    >
      {text}
    </Markdown>
  );
});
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
  delegatedTasks,
  articleProposals,
  assistantExtras,
  recovery,
  onOpenWorkspaceOutput,
  onOpenWorkspaceFile,
  onOpenWorkspaceTrace,
  onOpenWorkRef,
  onModifyOutput,
  activeWorkspaceOutput,
  onInsertToDocument,
  onCreatePageFromAnswer,
  canReplaceSelection = false,
  isLatest = false,
}: {
  task: PersonalTask;
  createdSchedules?: number | undefined;
  triggerMessage?: ConversationMessage | undefined;
  approvalScope?: string | undefined;
  delegatedTasks?: ReactNode;
  articleProposals?: ReactNode;
  assistantExtras?: ReactNode;
  recovery?: ReactNode;
  onOpenWorkspaceOutput?: ((selection: WorkspaceOutputSelection) => void) | undefined;
  onOpenWorkspaceFile?: ((filePath: string) => void) | undefined;
  onOpenWorkspaceTrace?: (() => void) | undefined;
  onOpenWorkRef?: ((ref: WorkRef) => void) | undefined;
  onModifyOutput?:
    | ((output: BackendComponents['schemas']['AgentWorkspaceOutput'], rework?: boolean) => void)
    | undefined;
  activeWorkspaceOutput?: WorkspaceOutputSelection | null | undefined;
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
  const text = task.answer ?? (active && task.currentMessageId ? (task.currentText ?? '') : '');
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
  const { numbers, ordered } = useMemo(() => {
    const materialIds = new Set(usedMaterials.map(m => m.id));
    const nextNumbers = collectCitedMaterialNumbers(text, materialIds);
    const nextOrdered = [...usedMaterials].sort(
      (a, b) => (nextNumbers.get(a.id) ?? Infinity) - (nextNumbers.get(b.id) ?? Infinity),
    );
    for (const material of nextOrdered) {
      if (!nextNumbers.has(material.id)) nextNumbers.set(material.id, nextNumbers.size + 1);
    }
    return { numbers: nextNumbers, ordered: nextOrdered };
  }, [text, usedMaterials]);
  const citationContextValue = useMemo(
    () => ({ numbers, materials: usedMaterials, open: openSource }),
    [numbers, usedMaterials, openSource],
  );
  const displayText = useMemo(() => {
    if (!text || usedMaterials.length === 0) return text;
    const verifiedTitles = new Map<string, string>();
    for (const material of usedMaterials) {
      if (!verifiedTitles.has(material.id)) {
        verifiedTitles.set(material.id, describeSource(material).primary);
      }
    }
    return normalizeAgentCitationMarkdown(text, verifiedTitles, {
      stripTrailingReferenceSection: !active,
    });
  }, [text, usedMaterials, active]);
  const deliverableOutputs = useMemo(
    () => (task.workspaceOutputs ?? []).filter(isPrimaryDeliverableOutput),
    [task.workspaceOutputs],
  );
  const deliveries = task.deliveries ?? [];
  const settledOrBlocked = !active && task.status !== 'queued' && task.status !== 'waiting_confirmation';
  const openableNonOutputDeliveries = useMemo(
    () =>
      deliveries.filter(
        item =>
          (item.status === 'delivered' || item.status === 'draft') &&
          item.ref != null &&
          (!articleProposals || !hasArticleReceipt(item, task.proposals ?? [])) &&
          (item.ref.refType === 'document' || item.ref.refType === 'capture'),
      ),
    [deliveries, articleProposals, task.proposals],
  );
  const hasPrimaryObject =
    openableNonOutputDeliveries.length > 0 ||
    !!task.proposals?.some(
      proposal =>
        isArticleProposal(proposal) &&
        (proposal.status === 'pending' ||
          proposal.status === 'executing' ||
          proposal.status === 'unknown' ||
          !!articleReceipt(proposal)),
    );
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
                className="inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-full border-0 bg-kb-well px-2.5 py-0.5 text-[11.5px] font-medium text-kb-ink-2 transition-colors hover:bg-kb-well/80 hover:text-kb-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-ring"
              >
                <Layers aria-hidden className="size-3 shrink-0" />
                <span className="min-w-0 truncate">{sourceRefLabel}</span>
                {task.reworkOfTaskId && (
                  <span className="kb-glass-chrome shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium text-kb-ink-2">
                    返工
                  </span>
                )}
              </button>
            )}
            {(task.inputAssets ?? []).map(asset => (
              <span
                key={`input:${asset.assetId}`}
                className="inline-flex max-w-full items-center gap-1 rounded-full bg-kb-well/85 px-2.5 py-0.5 text-[11.5px] text-kb-ink-2"
              >
                <Paperclip aria-hidden className="size-3 shrink-0" />
                <span className="min-w-0 max-w-44 truncate">{asset.fileName}</span>
                <span className="kb-tabular shrink-0 text-[11px] text-kb-ink-3">{formatAssetSize(asset.size)}</span>
              </span>
            ))}
          </div>
        )}
        {!task.scheduleTrigger && (!editing || task.status !== 'queued') && (
          <MessageContent className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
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
      <Message from="assistant">
        <MessageAvatar aria-hidden className="mt-0.5 bg-kb-well text-kb-ink-2 @max-[460px]:hidden">
          <Bot />
        </MessageAvatar>
        <MessageContent>
          {task.status === 'queued' ? (
            <TaskBanner
              status={task.status}
              blocker={task.blocker}
              blockerMessage={task.blockerMessage}
              busy={busy}
              cancel={cancel ?? NOOP}
              resume={task.canResume ? resume : undefined}
              workflow={task.workflow}
              recovery={recovery}
            />
          ) : (
            <TaskProgress
              task={task}
              hasText={!!text}
              createdSchedules={createdSchedules}
              executionActions={executionActions}
              api={executionApi}
              scope={approvalScope}
              onOpenWorkspaceFile={onOpenWorkspaceFile}
              onOpenWorkspaceTrace={onOpenWorkspaceTrace}
            />
          )}
          {delegatedTasks}
          {(closedMessages.length > 0 ||
            unclosedText ||
            text ||
            articleProposals ||
            openableNonOutputDeliveries.length > 0 ||
            deliverableOutputs.length > 0 ||
            ordered.length > 0) && (
            <div className="group grid min-w-0 grid-cols-1 gap-3">
              {(closedMessages.length > 0 || unclosedText) && (
                <div data-slot="interim-prose" className="space-y-2.5">
                  {closedMessages.map(message => (
                    <ClosedMessage key={message.id} message={message} />
                  ))}
                  {unclosedText && <InterimMarkdown text={unclosedText} />}
                </div>
              )}
              {text ? (
                <div className="min-w-0">
                  <div
                    aria-label="Agent 回答"
                    data-streaming={active}
                    className="min-w-0 max-w-[70ch] break-words [overflow-wrap:anywhere] text-[15.5px] leading-[1.8] text-kb-ink sm:text-[16px] [&>*:first-child]:mt-0 [&>*:last-child]:mb-0 [&_p]:my-4 [&_h1]:mb-4 [&_h1]:text-xl [&_h1]:font-semibold [&_h1]:text-balance [&_h2]:mt-6 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-balance [&_h3]:mt-5 [&_h3]:font-semibold [&_h3]:text-balance [&_ul]:my-4 [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:pl-5 [&_ol]:my-4 [&_ol]:list-decimal [&_ol]:space-y-1.5 [&_ol]:pl-5 [&_:not(pre)>code]:rounded-kb-track [&_:not(pre)>code]:bg-kb-well [&_:not(pre)>code]:px-1.5 [&_:not(pre)>code]:py-0.5 [&_:not(pre)>code]:font-mono [&_:not(pre)>code]:text-[0.88em] [&_a]:text-kb-amber [&_a]:underline-offset-2"
                  >
                    <MarkdownStreamingContext.Provider value={active}>
                      <CitationContext.Provider value={citationContextValue}>
                        <TaskAnswerMarkdown text={displayText} />
                      </CitationContext.Provider>
                    </MarkdownStreamingContext.Provider>
                  </div>
                  {active && (
                    <span
                      aria-label="正在输出"
                      className="mt-1 inline-block h-3.5 w-1.5 rounded-[2px] bg-kb-amber align-middle motion-safe:animate-pulse"
                    />
                  )}
                </div>
              ) : null}
              {articleProposals}
              {openableNonOutputDeliveries.length > 0 && (
                <section aria-label="已交付对象" className="flex w-full min-w-0 max-w-[580px] flex-wrap gap-1.5">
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
                        <Icon aria-hidden className="size-3.5 shrink-0 text-kb-ink-2" />
                        <span className="min-w-0 truncate font-medium text-kb-ink">{item.label}</span>
                        <span
                          className={cn(
                            'shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-medium',
                            isDraft ? 'bg-kb-warning-tint text-kb-warning' : 'bg-kb-accent-soft text-kb-accent-fg',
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
                        className="kb-glass-panel inline-flex min-w-0 max-w-full cursor-pointer items-center gap-2 rounded-[14px] px-3.5 py-2 text-xs transition-all hover:bg-kb-well/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-ring"
                      >
                        {pill}
                      </button>
                    ) : (
                      <AgentInternalLink
                        key={item.deliveryId}
                        data-slot="delivery-ref-card"
                        href={href}
                        className="kb-glass-panel inline-flex min-w-0 max-w-full items-center gap-2 rounded-[14px] px-3.5 py-2 text-xs no-underline transition-all hover:bg-kb-well/60"
                      >
                        {pill}
                      </AgentInternalLink>
                    );
                  })}
                </section>
              )}
              <TaskFiles
                key={task.id}
                taskId={task.id}
                outputs={deliverableOutputs}
                deliveries={deliveries}
                hasPrimaryObject={hasPrimaryObject}
                activeOutput={activeWorkspaceOutput}
                openOutput={onOpenWorkspaceOutput}
                modifyOutput={settledOrBlocked ? onModifyOutput : undefined}
              />
              {(text || ordered.length > 0) && (
                <div className="min-w-0">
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
          )}
          {task.status !== 'queued' && (
            <TaskBanner
              status={task.status}
              blocker={task.blocker}
              blockerMessage={task.blockerMessage}
              deliveries={deliveries}
              editProgress={task.editProgress}
              busy={busy}
              cancel={cancel ?? NOOP}
              resume={task.canResume ? resume : undefined}
              workflow={task.workflow}
              recovery={recovery}
              onEdit={openEdit}
              compact={!!text || deliverableOutputs.length > 0}
            />
          )}
          {assistantExtras}
        </MessageContent>
      </Message>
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
