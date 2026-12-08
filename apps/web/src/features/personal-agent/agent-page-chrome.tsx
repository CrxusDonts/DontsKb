import type { BackendComponents } from '@dontskb/api-client';
import { isImeComposing } from '@dontskb/editor/browser/ime';
import { cn } from '@dontskb/ui/kit/cn';
import { CalendarClock, History, MoreHorizontal, Pencil, Plus, SlidersHorizontal } from 'lucide-react';
import type { MutableRefObject, ReactNode } from 'react';
import type { ExternalStarterPayload } from './conversation/agent-conversation';
import { AgentRenameDialog } from './conversation/agent-rename-dialog';
import type { ConversationAttention } from './conversation/conversation-attention';
import { Button } from './cuelark/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './cuelark/dropdown-menu';
import { Sheet, SheetContent, SheetTitle } from './cuelark/sheet';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from './cuelark/tooltip';
import { AgentOverviewHub } from './overview/agent-overview-hub';
import type {
  ConversationOverviewSummary,
  OverviewOutputsTarget,
  OverviewReviewTarget,
} from './overview/overview-summary';
import type { WorkspaceTab } from './workspace/workspace-types';

type AgentConversationItem = BackendComponents['schemas']['AgentConversation'] & {
  attention?: ConversationAttention[] | undefined;
};

export function AgentPageTopBar({
  home,
  c,
  isEmptyConversation,
  conversation,
  approvalScope,
  desktopViewport,
  mobileRenameOpen,
  setMobileRenameOpen,
  mobileOpeningDialogRef,
  overviewSummary,
  workspaceOpen,
  canDockOverview,
  overviewDocked,
  onToggleOverviewDock,
  activeDelegatedTask,
  onRenameConversation,
  onOpenReview,
  onOpenOutputsOrFiles,
  onOpenTerminal,
  onOpenTrace,
  onOpenSubagent,
  onOpenSkills,
  onOpenConnections,
  onOpenSchedules,
  onOpenSettings,
  onCloseWorkspace,
  onCreateConversation,
}: {
  home: boolean;
  c?: string | undefined;
  isEmptyConversation: boolean;
  conversation: BackendComponents['schemas']['AgentConversation'] | undefined;
  approvalScope: string;
  desktopViewport: boolean;
  mobileRenameOpen: boolean;
  setMobileRenameOpen: (open: boolean) => void;
  mobileOpeningDialogRef: MutableRefObject<boolean>;
  overviewSummary: ConversationOverviewSummary;
  workspaceOpen: boolean;
  canDockOverview: boolean;
  overviewDocked: boolean;
  onToggleOverviewDock: () => void;
  activeDelegatedTask: { taskId: string; childId: string } | null;
  onRenameConversation: (id: string, title: string) => Promise<void>;
  onOpenReview: (target: OverviewReviewTarget) => void;
  onOpenOutputsOrFiles: (target: OverviewOutputsTarget) => void;
  onOpenTerminal: (taskId: string) => void;
  onOpenTrace: (taskId: string) => void;
  onOpenSubagent: (taskId: string, childId: string) => void;
  onOpenSkills: () => void;
  onOpenConnections: () => void;
  onOpenSchedules: () => void;
  onOpenSettings: () => void;
  onCloseWorkspace: () => void;
  onCreateConversation: () => void;
}) {
  return (
    <TooltipProvider>
      <header
        data-agent-header=""
        data-header-border={isEmptyConversation ? 'transparent' : 'visible'}
        className={cn(
          'cuelark-agent flex h-[48px] shrink-0 items-center gap-1.5 border-b-[0.5px] bg-transparent px-2.5 transition-colors duration-(--kb-dur-fast) sm:gap-2 sm:px-4',
          isEmptyConversation ? 'border-transparent' : 'border-kb-hairline',
        )}
      >
        <div className="flex min-w-0 flex-1 items-center gap-1">
          <h1
            className={cn(
              'min-w-0 truncate text-[15px]',
              isEmptyConversation ? 'font-medium text-kb-ink-2' : 'font-semibold text-kb-ink',
            )}
          >
            {home ? '新对话' : (conversation?.title ?? (c ? 'Agent' : '新对话'))}
          </h1>
          {conversation && desktopViewport && (
            <AgentRenameDialog
              key={JSON.stringify([approvalScope, conversation.id])}
              title={conversation.title}
              onSave={title => onRenameConversation(conversation.id, title)}
            />
          )}
          {conversation && !desktopViewport && (
            <AgentRenameDialog
              key={JSON.stringify([approvalScope, conversation.id])}
              open={mobileRenameOpen}
              onOpenChange={setMobileRenameOpen}
              hideTrigger
              title={conversation.title}
              onSave={title => onRenameConversation(conversation.id, title)}
            />
          )}
        </div>
        {!home && (
          <div className="flex shrink-0 items-center gap-1.5">
            <div
              aria-hidden={overviewDocked || undefined}
              inert={overviewDocked}
              className={cn(
                'flex shrink-0 items-center motion-safe:transition-[opacity,transform] motion-safe:duration-(--kb-dur-fast) motion-safe:ease-(--kb-ease-out)',
                overviewDocked ? 'pointer-events-none scale-95 opacity-0' : 'scale-100 opacity-100',
              )}
            >
              <AgentOverviewHub
                summary={overviewSummary}
                workspaceOpen={workspaceOpen}
                compact={!desktopViewport}
                dockMode={canDockOverview}
                docked={overviewDocked}
                onToggleDock={onToggleOverviewDock}
                activeSubagent={activeDelegatedTask}
                onOpenReview={onOpenReview}
                onOpenOutputsOrFiles={onOpenOutputsOrFiles}
                onOpenTerminal={onOpenTerminal}
                onOpenTrace={onOpenTrace}
                onOpenSubagent={onOpenSubagent}
                onOpenSkills={onOpenSkills}
                onOpenConnections={onOpenConnections}
                onOpenSchedules={onOpenSchedules}
                onOpenSettings={onOpenSettings}
                onCloseWorkspace={onCloseWorkspace}
              />
            </div>
            {!desktopViewport && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label="更多操作"
                    className="min-h-11 min-w-11 rounded-full text-kb-ink-2 hover:text-kb-ink"
                  >
                    <MoreHorizontal aria-hidden />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  onCloseAutoFocus={event => {
                    if (mobileOpeningDialogRef.current) {
                      event.preventDefault();
                      mobileOpeningDialogRef.current = false;
                    }
                  }}
                >
                  {conversation && (
                    <DropdownMenuItem
                      className="min-h-11"
                      onSelect={() => {
                        mobileOpeningDialogRef.current = true;
                        setMobileRenameOpen(true);
                      }}
                    >
                      <Pencil aria-hidden />
                      重命名对话
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem className="min-h-11" onSelect={onCreateConversation}>
                    <Plus aria-hidden />
                    新对话
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        )}
        {home && (
          <>
            <Button size="sm" variant="outline" onClick={onOpenSchedules}>
              <CalendarClock aria-hidden />
              定时任务
            </Button>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="icon"
                  variant="outline"
                  aria-label="Agent 设置"
                  className="text-kb-ink-2 hover:text-kb-ink"
                  onClick={onOpenSettings}
                >
                  <SlidersHorizontal aria-hidden />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Agent 设置</TooltipContent>
            </Tooltip>
          </>
        )}
      </header>
    </TooltipProvider>
  );
}

export function AgentRecentConversations({
  recent,
  desktopViewport,
  onSelect,
}: {
  recent: AgentConversationItem[];
  desktopViewport: boolean;
  onSelect: (id: string) => void;
}) {
  if (recent.length === 0) return null;

  return (
    <section aria-label="继续最近对话" className="mx-4 mt-5 sm:mx-6">
      {!desktopViewport && (
        <div className="mb-2 flex items-center justify-between px-[18px] text-[13px] font-semibold text-kb-ink-2">
          <span>继续最近对话</span>
        </div>
      )}
      <div className="kb-glass-panel overflow-hidden rounded-kb-panel divide-y-[0.5px] divide-kb-hairline">
        {recent.map(item => {
          const hasApproval = item.attention?.some(entry => entry.kind === 'approval') ?? false;
          const hasActiveTask = item.attention?.some(entry => entry.kind === 'task') ?? false;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item.id)}
              className="flex min-h-[48px] w-full min-w-0 cursor-pointer items-center gap-3 px-[18px] py-2.5 text-left text-[14px] text-kb-ink transition-colors hover:bg-kb-well/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-kb-ring pointer-coarse:min-h-[54px]"
            >
              {desktopViewport ? (
                <History
                  aria-hidden
                  className={cn('size-4 shrink-0', hasApproval ? 'text-kb-amber' : 'text-kb-ink-2')}
                />
              ) : (
                <span
                  aria-hidden
                  className={cn(
                    'size-1.5 shrink-0 rounded-full',
                    hasApproval ? 'bg-kb-amber' : hasActiveTask ? 'bg-kb-ink' : 'bg-kb-ink-3/60',
                  )}
                />
              )}
              <span className="min-w-0 flex-1 truncate font-medium">
                {desktopViewport && <span className="font-normal text-kb-ink-2">继续：</span>}
                {item.title}
              </span>
              {hasApproval && (
                <span className="shrink-0 rounded-full bg-kb-accent-soft px-2.5 py-0.5 text-[11px] font-medium text-kb-accent-fg">
                  待确认
                </span>
              )}
              <time dateTime={item.updatedAt} className="kb-tabular shrink-0 text-[12px] text-kb-ink-3">
                {new Date(item.updatedAt).toLocaleDateString('zh-CN')}
              </time>
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function AgentWorkspaceSheet({
  open,
  activeTab,
  activeReviewProposalId,
  workspaceActionScope,
  workspaceStarterAfterClose,
  onClose,
  onApplyStarter,
  children,
}: {
  open: boolean;
  activeTab: WorkspaceTab;
  activeReviewProposalId: string | null;
  workspaceActionScope: string;
  workspaceStarterAfterClose: MutableRefObject<ExternalStarterPayload | undefined>;
  onClose: () => void;
  onApplyStarter: (starter: ExternalStarterPayload) => void;
  children: ReactNode;
}) {
  return (
    <Sheet
      open={open}
      onOpenChange={nextOpen => {
        if (!nextOpen) onClose();
      }}
    >
      <SheetContent
        showClose={false}
        side="right"
        aria-describedby={undefined}
        className="cuelark-agent w-full max-w-none sm:max-w-[640px] gap-0 p-0 pb-[env(safe-area-inset-bottom)] "
        onCloseAutoFocus={event => {
          const starter = workspaceStarterAfterClose.current;
          workspaceStarterAfterClose.current = undefined;
          if (starter?.scope === workspaceActionScope) {
            event.preventDefault();
            onApplyStarter(starter);
          }
        }}
        onEscapeKeyDown={event => {
          if (isImeComposing(event)) {
            event.preventDefault();
            return;
          }
          if (
            event.target instanceof Element &&
            event.target.closest('[role="dialog"], dialog')?.getAttribute('data-slot') !== 'sheet-content'
          ) {
            event.preventDefault();
          }
        }}
      >
        <SheetTitle className="sr-only">
          {activeReviewProposalId
            ? '变更审阅'
            : activeTab === 'trace'
              ? '执行轨迹'
              : activeTab === 'subagents'
                ? '子任务详情'
                : activeTab === 'files' || activeTab === 'terminal'
                  ? '文件与终端'
                  : '产物预览'}
        </SheetTitle>
        {children}
      </SheetContent>
    </Sheet>
  );
}
