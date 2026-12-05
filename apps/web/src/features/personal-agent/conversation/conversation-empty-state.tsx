import { cn } from '@dontskb/ui/kit/cn';
import { FileText, Inbox, ListChecks, PenLine, Search, Sparkles, SpellCheck } from 'lucide-react';
import { resolveModelSettingsHref } from '../composer/agent-draft-storage';
import { Button } from '../cuelark/button';
import { Suggestion, Suggestions } from '../cuelark/suggestions';
import { AgentInternalLink } from '../navigation';
import type { PersonalTask } from '../runtime/task-stream';
import type { usePersonalAgent } from '../runtime/use-personal-agent';

export interface ConversationEmptyStateProps {
  draftEntry?: 'home' | 'new' | undefined;
  landing: boolean;
  busy: boolean;
  currentDocument?: { id: string; title: string; revision: number } | undefined;
  currentCapture?: { id: string; title: string; revision: number } | undefined;
  currentCaptures?: { id: string; title: string; revision: number }[] | undefined;
  onSuggest: (text: string) => void;
}

export function ConversationEmptyState({
  draftEntry,
  landing,
  busy,
  currentDocument,
  currentCapture,
  currentCaptures,
  onSuggest,
}: ConversationEmptyStateProps) {
  const suggestions = currentCaptures?.length
    ? [
        {
          text: `综合这 ${currentCaptures.length} 张收集卡片，提炼核心要点并起草一篇新文章`,
          title: `整合 ${currentCaptures.length} 张卡片`,
          Icon: FileText,
        },
        {
          text: '梳理这些碎片的共同主题，并建议关联到哪些已有页面',
          title: '梳理共同主题',
          Icon: ListChecks,
        },
      ]
    : currentCapture
      ? [
          { text: '总结这张卡片的核心要点', title: '总结核心要点', Icon: FileText },
          { text: '在知识库中检索与这张卡片相关的笔记', title: '检索相关笔记', Icon: Search },
          { text: '围绕这张卡片起草一篇文章', title: '起草一篇文章', Icon: Sparkles },
          { text: '提取这张卡片里的行动项与待办', title: '提取行动项', Icon: ListChecks },
        ]
      : currentDocument
        ? [
            { text: '总结这个页面', title: '总结当前页面', Icon: FileText },
            { text: '检查这篇文章的错别字', title: '校对错别字', Icon: SpellCheck },
            { text: '整理这篇文章的要点', title: '提炼文章要点', Icon: ListChecks },
          ]
        : [
            { text: '帮我整理收集箱里的卡片', title: '整理收集箱', Icon: Inbox },
            { text: '查找知识库中的资料', title: '检索知识库', Icon: Search },
            { text: '帮我起草一篇结构清晰的笔记', title: '起草一篇笔记', Icon: PenLine },
          ];

  return (
    <div
      className={cn(
        'm-auto grid w-full min-w-0 grid-cols-1 justify-items-center gap-4 py-10 text-center',
        landing && 'py-1',
        draftEntry === 'new' && 'mt-auto mb-0 py-2',
      )}
    >
      <h2
        className={cn(
          'font-kb-ui font-bold tracking-[-0.015em] text-kb-ink',
          draftEntry === 'home' ? 'text-[28px] sm:text-[34px]' : 'text-[22px] sm:text-[26px]',
        )}
      >
        {draftEntry === 'home' ? '有什么可以帮你？' : '新对话'}
      </h2>
      {(currentCapture || currentDocument) && (
        <p className="max-w-full break-words [overflow-wrap:anywhere] text-sm text-muted-foreground">
          {currentCapture ? `已关联收集卡片「${currentCapture.title}」` : `已关联页面「${currentDocument?.title}」`}
        </p>
      )}
      <Suggestions aria-label="开始一个任务" className="max-w-full flex-wrap justify-center mask-none">
        {suggestions.map(({ text, title, Icon }) => (
          <Suggestion key={text} disabled={busy} onClick={() => onSuggest(text)}>
            <Icon aria-hidden className="size-3.5" />
            {title}
          </Suggestion>
        ))}
      </Suggestions>
    </div>
  );
}

export function ConversationStatusBanners({
  agent,
  available,
  locationNotice,
  onClearFocus,
  activeWithdrawal,
  onRetryWithdraw,
}: {
  agent: ReturnType<typeof usePersonalAgent>;
  available: boolean;
  locationNotice: string | null;
  onClearFocus?: (() => void) | undefined;
  activeWithdrawal?: { task: PersonalTask; status: 'pending' | 'unknown' | 'rejected' } | undefined;
  onRetryWithdraw: (task: PersonalTask) => void;
}) {
  return (
    <>
      {locationNotice && (
        <div
          role="status"
          className="mx-3 mt-2 flex items-center gap-2 rounded-kb-tile bg-kb-well/85 px-4 py-2.5 text-xs text-kb-ink-2 sm:mx-4"
        >
          <span className="flex-1">{locationNotice}</span>
          {onClearFocus && (
            <Button variant="ghost" size="sm" onClick={onClearFocus}>
              返回会话
            </Button>
          )}
        </div>
      )}
      {agent.error && (
        <div
          role="alert"
          className="mx-3 mt-2 flex items-center gap-2 rounded-kb-tile bg-kb-danger-tint px-4 py-2.5 text-xs text-kb-ink sm:mx-4"
        >
          <span className="flex-1">{agent.error}</span>
          <Button size="sm" variant="secondary" onClick={agent.retry}>
            重试
          </Button>
        </div>
      )}
      {agent.scheduleQuery?.isError && (
        <div role="status" className="mx-3 mt-2 flex items-center gap-2 px-4 py-1.5 text-xs text-kb-ink-2 sm:mx-4">
          未能读取本对话的定时任务。
          <Button size="sm" variant="ghost" onClick={() => void agent.scheduleQuery.refetch()}>
            重试
          </Button>
        </div>
      )}
      {activeWithdrawal && activeWithdrawal.status !== 'pending' && (
        <div
          role="status"
          className="mx-3 mt-2 flex items-center gap-2 rounded-kb-tile bg-kb-warning-tint px-4 py-2.5 text-xs text-kb-ink sm:mx-4"
        >
          <span className="mr-auto">
            {activeWithdrawal.status === 'unknown' ? '撤销尚未确认，请重试核实。' : '任务已变化，未能撤销排队。'}
          </span>
          {activeWithdrawal.status === 'unknown' && (
            <Button size="sm" variant="ghost" onClick={() => onRetryWithdraw(activeWithdrawal.task)}>
              重试撤销
            </Button>
          )}
        </div>
      )}
      {!available && !agent.catalog?.isPending && (
        <div
          role="status"
          className="mx-3 mt-2 flex flex-wrap items-center gap-1.5 rounded-kb-tile bg-kb-warning-tint px-4 py-2.5 text-xs text-kb-ink sm:mx-4"
        >
          <span className="mr-auto">模型尚未就绪，输入会保留在本机。</span>
          <Button size="sm" variant="ghost" asChild>
            <AgentInternalLink href={resolveModelSettingsHref()}>配置模型服务</AgentInternalLink>
          </Button>
          <Button size="sm" variant="ghost" onClick={() => void agent.catalog.refetch()}>
            重新检查模型
          </Button>
        </div>
      )}
    </>
  );
}

export function ConversationFooterNotices({
  agent,
  currentTask,
}: {
  agent: ReturnType<typeof usePersonalAgent>;
  currentTask: PersonalTask | undefined;
}) {
  const choice = agent.conversationModel?.data;
  return (
    <>
      {currentTask?.inFlightModelRequest &&
        choice &&
        currentTask.inFlightModelRequest.selectionRevision < choice.revision && (
          <p role="status" className="px-4 pb-1 text-xs text-kb-fg-muted">
            当前请求仍使用 {currentTask.inFlightModelRequest.model.name}，新选择将在下一次请求生效。
          </p>
        )}
      {(agent.catalog?.isError || agent.conversationModel?.isError) && (
        <p
          role="alert"
          className="mx-3 mb-1.5 flex items-center gap-2 rounded-kb-tile bg-kb-warning-tint/85 px-4 py-2 text-xs text-kb-warning sm:mx-4"
        >
          <span className="flex-1">无法读取会话模型。</span>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              void agent.catalog.refetch();
              void agent.conversationModel.refetch();
            }}
          >
            重试读取模型
          </Button>
        </p>
      )}
    </>
  );
}
