import { isImeComposing } from '@dontskb/editor/browser/ime';
import { cn } from '@dontskb/ui/kit/cn';
import { useNavigate } from '@tanstack/react-router';
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  Check,
  ChevronDown,
  ExternalLink,
  History,
  Maximize2,
  Pencil,
  Plus,
  X,
} from 'lucide-react';
import { lazy, type ReactNode, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AgentConversationProps, ExternalStarterPayload } from './conversation/agent-conversation';
import { AgentHistoryDialog } from './conversation/agent-history-dialog';
import { AgentRenameDialog } from './conversation/agent-rename-dialog';
import { AgentRouteLoading } from './conversation/agent-route-loading';
import { type ConversationAttention, conversationAttention } from './conversation/conversation-attention';
import { Button } from './cuelark/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './cuelark/dropdown-menu';
import { Sheet, SheetContent, SheetTitle } from './cuelark/sheet';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from './cuelark/tooltip';
import { delegatedRoleLabel } from './messages/delegated-task-meta';
import { MaterialViewer } from './messages/material-viewer';
import { AgentOverviewHub } from './overview/agent-overview-hub';
import { buildConversationOverview } from './overview/overview-summary';
import { usePersonalAgent } from './runtime/use-personal-agent';
import { SubagentInspector } from './workspace/subagents-tab';

const AgentConversation = lazy(() =>
  import('./conversation/agent-conversation').then(module => ({ default: module.AgentConversation })),
);

export function AgentPanel({
  onClose,
  onOpenFullPage,
  headerAccessory,
  ...props
}: Omit<AgentConversationProps, 'agent'> & {
  onClose: () => void;
  onOpenFullPage?: ((href: string) => void) | undefined;
  headerAccessory?: ReactNode | undefined;
}) {
  const selectionContext = props.currentCapture
    ? `capture:${props.currentCapture.id}`
    : props.currentCaptures?.length
      ? `captures:${props.currentCaptures
          .map(item => item.id)
          .sort()
          .join(',')}`
      : props.currentDocument
        ? `doc:${props.currentDocument.id}`
        : undefined;
  const agent = usePersonalAgent(undefined, undefined, selectionContext);
  const conversation = agent.conversation;
  const title = conversation?.title ?? 'Agent';
  const navigate = useNavigate();

  const [activeSubagent, setActiveSubagent] = useState<{ taskId: string; childId: string } | null>(null);
  const [panelStarter, setPanelStarter] = useState<ExternalStarterPayload | undefined>();
  const [openedMaterial, setOpenedMaterial] = useState<{ taskId: string; materialId: string } | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const openingDialogRef = useRef(false);
  const titleMenuTriggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setActiveSubagent(null);
    setOpenedMaterial(null);
    setRenameOpen(false);
  }, [agent.conversationId]);

  const tasks = agent.snapshot?.tasks ?? [];
  const subagentParent = activeSubagent ? tasks.find(item => item.id === activeSubagent.taskId) : undefined;
  const subagentBatch = subagentParent?.delegatedTasks ?? [];
  const selectedSubagent = activeSubagent
    ? (subagentBatch.find(item => item.id === activeSubagent.childId) ?? null)
    : null;
  const selectedSubagentIndex = selectedSubagent
    ? Math.max(
        0,
        subagentBatch.findIndex(item => item.id === selectedSubagent.id),
      )
    : 0;
  const showingSubagent = Boolean(activeSubagent && selectedSubagent);

  const buildFullPageSearch = useCallback(
    (
      overrideTaskId?: string,
      overrideProposalId?: string,
      overrideConversationId?: string,
    ): { c?: string; task?: string; proposal?: string; captureId?: string; docId?: string; view?: 'new' } => {
      const targetConversationId = overrideConversationId ?? agent.conversationId;
      if (targetConversationId) {
        const targetTask = overrideTaskId ?? (showingSubagent && activeSubagent ? activeSubagent.taskId : undefined);
        return {
          c: targetConversationId,
          ...(targetTask ? { task: targetTask } : {}),
          ...(overrideProposalId ? { proposal: overrideProposalId } : {}),
        };
      }
      return props.currentCapture
        ? { captureId: props.currentCapture.id }
        : props.currentDocument
          ? { docId: props.currentDocument.id }
          : { view: 'new' };
    },
    [agent.conversationId, showingSubagent, activeSubagent, props.currentCapture, props.currentDocument],
  );

  const openFullPage = useCallback(
    (overrideTaskId?: string, overrideProposalId?: string, overrideConversationId?: string) => {
      const targetSearch = buildFullPageSearch(overrideTaskId, overrideProposalId, overrideConversationId);
      if (onOpenFullPage) {
        const query = new URLSearchParams(
          Object.entries(targetSearch).filter((entry): entry is [string, string] => Boolean(entry[1])),
        ).toString();
        onOpenFullPage('/agent' + (query ? '?' + query : ''));
        return;
      }
      onClose();
      void navigate({ to: '/agent', search: targetSearch });
    },
    [buildFullPageSearch, onOpenFullPage, onClose, navigate],
  );

  const handleOpenWorkspaceOutput = useCallback(
    (selection: { taskId: string }) => {
      openFullPage(selection.taskId);
    },
    [openFullPage],
  );

  const handleOpenWorkspaceFiles = useCallback(
    (taskId: string) => {
      openFullPage(taskId);
    },
    [openFullPage],
  );

  const handleOpenWorkspaceFile = useCallback(
    (taskId: string) => {
      openFullPage(taskId);
    },
    [openFullPage],
  );

  const historyConversations = useMemo(
    () =>
      (agent.list.data ?? []).map(item =>
        item.id === agent.snapshot?.conversation.id ? { ...item, attention: conversationAttention(tasks) } : item,
      ),
    [agent.list.data, agent.snapshot?.conversation.id, tasks],
  );

  const handleLocateFromHistory = useCallback(
    (id: string, target: ConversationAttention) => {
      openFullPage(target.taskId, target.proposalId ?? undefined, id);
    },
    [openFullPage],
  );

  const panelScope = JSON.stringify([agent.origin, agent.owner, agent.conversationId ?? '__new__']);
  const schedulesCount = useMemo(() => {
    let total = 0;
    if (agent.schedulesByTask) {
      for (const items of agent.schedulesByTask.values()) total += items.length;
    }
    return total;
  }, [agent.schedulesByTask]);
  const overviewSummary = useMemo(
    () =>
      buildConversationOverview({
        tasks,
        approvalMode: agent.approvalMode,
        schedulesCount,
      }),
    [tasks, agent.approvalMode, schedulesCount],
  );

  return (
    <TooltipProvider>
      <section
        aria-label="Agent 面板"
        data-agent-panel
        className="cuelark-agent @container flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden bg-transparent text-kb-ink"
      >
        {showingSubagent && activeSubagent && selectedSubagent ? (
          <header className="flex h-[46px] shrink-0 items-center gap-1 border-b-[0.5px] border-kb-hairline bg-transparent px-2.5">
            <Button
              size="sm"
              variant="ghost"
              aria-label="返回对话"
              className="h-8 gap-1 px-2 text-xs text-kb-ink"
              onClick={() => setActiveSubagent(null)}
            >
              <ArrowLeft aria-hidden className="size-3.5" />
              返回对话
            </Button>

            <div className="flex min-w-0 flex-1 items-center justify-center gap-1.5 px-1">
              <span className="truncate text-[13px] font-semibold text-kb-ink">
                {delegatedRoleLabel(selectedSubagent)}
              </span>
              {selectedSubagent.status === 'succeeded' && (
                <span
                  aria-label="已完成"
                  className="inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-kb-success-tint text-kb-success"
                >
                  <Check aria-hidden className="size-2.5" />
                </span>
              )}
              {selectedSubagent.status === 'running' && (
                <span aria-label="运行中" className="relative inline-flex size-2 shrink-0 text-kb-amber">
                  <span className="absolute inset-0 animate-ping rounded-full bg-current opacity-60 motion-reduce:hidden" />
                  <span className="relative size-2 rounded-full bg-current" />
                </span>
              )}
              {selectedSubagent.status === 'failed' && (
                <AlertCircle aria-label="执行失败" className="size-3.5 shrink-0 text-kb-danger" />
              )}
              {selectedSubagent.status === 'cancelled' && (
                <Ban aria-label="已取消" className="size-3.5 shrink-0 text-kb-fg-muted" />
              )}
            </div>

            <div className="flex shrink-0 items-center gap-0.5">
              {subagentBatch.length > 1 && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      size="xs"
                      variant="ghost"
                      aria-label="切换同批子任务"
                      className="h-7 gap-0.5 px-1.5 font-mono text-[11px] tabular-nums text-kb-fg-muted"
                    >
                      {selectedSubagentIndex + 1} / {subagentBatch.length}
                      <ChevronDown aria-hidden className="size-3" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="max-h-[60dvh] max-w-[85vw] overflow-y-auto">
                    {subagentBatch.map((item, idx) => (
                      <DropdownMenuItem
                        key={item.id}
                        className="pointer-coarse:min-h-11"
                        onSelect={() => setActiveSubagent({ taskId: activeSubagent.taskId, childId: item.id })}
                      >
                        <span className="font-mono text-xs tabular-nums text-kb-fg-faint">{idx + 1}.</span>
                        <span className="truncate">{delegatedRoleLabel(item)}</span>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button size="icon-sm" variant="ghost" aria-label="在完整页打开" onClick={() => openFullPage()}>
                    <ExternalLink aria-hidden />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>在完整页打开</TooltipContent>
              </Tooltip>
            </div>
          </header>
        ) : (
          <header className="flex h-[46px] shrink-0 items-center gap-0.5 border-b-[0.5px] border-kb-hairline bg-transparent px-2.5">
            <div className="flex min-w-0 flex-1 items-center">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    ref={titleMenuTriggerRef}
                    aria-label={`${title}，会话菜单`}
                    variant="ghost"
                    size="sm"
                    className="h-8 min-w-0 max-w-full shrink justify-start gap-1 rounded-full px-2.5 text-[14px] font-semibold text-kb-ink hover:bg-kb-well/70"
                  >
                    <span className="truncate">{title}</span>
                    <ChevronDown className="size-3.5 shrink-0 text-kb-ink-2" aria-hidden />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  className="w-44"
                  onCloseAutoFocus={event => {
                    if (openingDialogRef.current) {
                      event.preventDefault();
                      openingDialogRef.current = false;
                    }
                  }}
                >
                  <DropdownMenuItem
                    onSelect={() => {
                      openingDialogRef.current = true;
                      setHistoryOpen(true);
                    }}
                  >
                    <History aria-hidden />
                    会话历史
                  </DropdownMenuItem>
                  {conversation && (
                    <DropdownMenuItem
                      onSelect={() => {
                        openingDialogRef.current = true;
                        setRenameOpen(true);
                      }}
                    >
                      <Pencil aria-hidden />
                      重命名对话
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
              <AgentHistoryDialog
                open={historyOpen}
                onOpenChange={setHistoryOpen}
                returnFocusRef={titleMenuTriggerRef}
                history={{
                  conversations: historyConversations,
                  selectedId: agent.conversationId,
                  onSelect: agent.select,
                  onLocate: handleLocateFromHistory,
                  onCreate: () => agent.select(null),
                  onSchedules: () => void navigate({ to: '/agent', search: { view: 'schedules' } }),
                  busy: agent.busy,
                  loading: agent.list.isPending,
                  error: agent.list.isError,
                  retry: () => void agent.list.refetch(),
                }}
              />
              {conversation && (
                <AgentRenameDialog
                  key={JSON.stringify([agent.approvalScope, conversation.id])}
                  open={renameOpen}
                  onOpenChange={setRenameOpen}
                  hideTrigger
                  title={title}
                  onSave={newTitle => agent.renameConversation(conversation.id, newTitle)}
                />
              )}
            </div>
            {headerAccessory}
            {tasks.length > 0 && (
              <AgentOverviewHub
                companion
                summary={overviewSummary}
                workspaceOpen={false}
                activeSubagent={activeSubagent}
                onOpenReview={target => openFullPage(target.taskId, target.proposalId)}
                onOpenOutputsOrFiles={target => openFullPage(target.taskId)}
                onOpenTerminal={taskId => openFullPage(taskId)}
                onOpenTrace={taskId => openFullPage(taskId)}
                onOpenSubagent={(taskId, childId) => setActiveSubagent({ taskId, childId })}
                onOpenSkills={() => {
                  onClose();
                  void navigate({ to: '/settings', search: { section: 'agent', tab: 'skills', returnTo: '/agent' } });
                }}
                onOpenConnections={() => {
                  onClose();
                  void navigate({
                    to: '/settings',
                    search: {
                      section: 'connections',
                      ...(agent.conversationId ? { conversation: agent.conversationId } : {}),
                      returnTo: '/agent',
                    },
                  });
                }}
                onOpenSchedules={() => {
                  onClose();
                  void navigate({ to: '/agent', search: { view: 'schedules' } });
                }}
                onOpenSettings={() => {
                  onClose();
                  void navigate({ to: '/settings', search: { section: 'agent', returnTo: '/agent' } });
                }}
              />
            )}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label="新对话"
                  disabled={agent.busy}
                  onClick={() => agent.select(null)}
                >
                  <Plus aria-hidden />
                </Button>
              </TooltipTrigger>
              <TooltipContent>新对话</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button size="icon-sm" variant="ghost" aria-label="展开为完整页" onClick={() => openFullPage()}>
                  <Maximize2 aria-hidden />
                </Button>
              </TooltipTrigger>
              <TooltipContent>展开为完整页</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button size="icon-sm" variant="ghost" aria-label="关闭 Agent" onClick={onClose}>
                  <X aria-hidden />
                </Button>
              </TooltipTrigger>
              <TooltipContent kbd="⌘J">关闭 Agent</TooltipContent>
            </Tooltip>
          </header>
        )}

        {showingSubagent && activeSubagent && selectedSubagent && (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            <SubagentInspector
              compact
              taskId={activeSubagent.taskId}
              task={selectedSubagent}
              enabled
              readDetail={agent.delegatedTaskDetail}
              onCancelDelegatedTask={agent.cancelDelegatedTask}
              onPrefillPrompt={text => {
                setPanelStarter({
                  id: crypto.randomUUID(),
                  scope: panelScope,
                  text,
                  append: true,
                });
                setActiveSubagent(null);
              }}
              onOpenMaterial={material => setOpenedMaterial({ taskId: activeSubagent.taskId, materialId: material.id })}
            />
          </div>
        )}

        <div className={cn('flex min-h-0 min-w-0 flex-1 flex-col', showingSubagent && 'hidden')}>
          <Suspense fallback={<AgentRouteLoading />}>
            <AgentConversation
              agent={agent}
              {...props}
              embeddedReview
              onOpenWorkspaceOutput={props.onOpenWorkspaceOutput ?? handleOpenWorkspaceOutput}
              onOpenWorkspaceFiles={props.onOpenWorkspaceFiles ?? handleOpenWorkspaceFiles}
              onOpenWorkspaceFile={props.onOpenWorkspaceFile ?? handleOpenWorkspaceFile}
              onOpenWorkspaceTrace={props.onOpenWorkspaceTrace ?? (taskId => openFullPage(taskId))}
              onOpenDelegatedTask={(taskId, childId) => setActiveSubagent({ taskId, childId })}
              activeDelegatedTask={showingSubagent ? activeSubagent : null}
              externalStarter={panelStarter ?? props.externalStarter}
              onExternalStarterConsumed={() => {
                if (panelStarter) setPanelStarter(undefined);
                else props.onExternalStarterConsumed?.();
              }}
            />
          </Suspense>
        </div>

        {openedMaterial && agent.material && (
          <MaterialViewer
            key={`${openedMaterial.taskId}:${openedMaterial.materialId}`}
            taskId={openedMaterial.taskId}
            materialId={openedMaterial.materialId}
            read={agent.material}
            close={() => setOpenedMaterial(null)}
          />
        )}
      </section>
    </TooltipProvider>
  );
}

export function ContextAgentSidebar({
  embedded = false,
  document,
  capture,
  captures,
  onClose,
  onOpenFullPage,
  beforeConfirm,
  onInsertToDocument,
  onCreatePageFromAnswer,
  hasActiveSelection,
}: {
  embedded?: boolean;
  document?: { id: string; title: string; revision: number } | undefined;
  capture?: { id: string; title: string; revision: number } | undefined;
  captures?: { id: string; title: string; revision: number }[] | undefined;
  onClose: () => void;
  onOpenFullPage?: ((href: string) => void) | undefined;
  beforeConfirm?: ((id: string) => Promise<boolean>) | undefined;
  onInsertToDocument?: AgentConversationProps['onInsertToDocument'];
  onCreatePageFromAnswer?: AgentConversationProps['onCreatePageFromAnswer'];
  hasActiveSelection?: boolean | undefined;
}) {
  const panelKey =
    capture?.id ??
    (captures?.length
      ? captures
          .map(item => item.id)
          .sort()
          .join(',')
      : document?.id
        ? `doc:${document.id}`
        : undefined);
  const content = (
    <AgentPanel
      key={panelKey}
      currentDocument={document}
      currentCapture={capture}
      currentCaptures={captures}
      onClose={onClose}
      onOpenFullPage={onOpenFullPage}
      beforeConfirm={beforeConfirm}
      onInsertToDocument={onInsertToDocument}
      onCreatePageFromAnswer={onCreatePageFromAnswer}
      hasActiveSelection={hasActiveSelection}
    />
  );
  if (embedded) return content;
  return (
    <Sheet
      open
      onOpenChange={open => {
        if (!open) onClose();
      }}
    >
      <SheetContent
        showClose={false}
        side="right"
        className="w-[min(92vw,340px)] gap-0 p-0 "
        aria-describedby={undefined}
        onEscapeKeyDown={e => {
          if (isImeComposing(e)) e.preventDefault();
        }}
      >
        <SheetTitle className="sr-only">情境 Agent</SheetTitle>
        {content}
      </SheetContent>
    </Sheet>
  );
}
