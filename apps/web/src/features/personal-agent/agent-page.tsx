import {
  matchesWorkspaceOutput,
  selectWorkspaceOutput,
  type WorkspaceOutputSelection,
} from './workspace/workspace-types';
import type { BackendComponents } from '@dontskb/api-client';
import { isImeComposing } from '@dontskb/editor/browser/ime';
import { cn } from '@dontskb/ui/kit/cn';
import { useNavigate } from '@tanstack/react-router';
import {
  CalendarClock,
  ChevronRight,
  Clock,
  Cpu,
  FilePenLine,
  FolderOpen,
  GitFork,
  History,
  Info,
  Layers,
  Wrench,
} from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { InlineNotice } from '../../ui/inline-notice';
import { InlineSidePanel } from '../../ui/inline-side-panel';
import { LoadingPlaceholder } from '../../ui/loading-placeholder';
import { notify } from '../../ui/notifications';
import { useMediaQuery } from '../../ui/use-media-query';
import { createCaptureApi } from '../captures/capture-api';
import { createDocumentApi } from '../documents/use-document';
import { WorkspaceShell } from '../workspace/workspace-shell';
import { AgentSchedulePage } from './agent-schedule-page';
import type { ExternalReviewHost } from './approval/review-host';
import type { ExternalStarterPayload } from './conversation/agent-conversation';
import { AgentHistory } from './conversation/agent-history';
import { AgentHistoryDialog } from './conversation/agent-history-dialog';
import { AgentRenameDialog } from './conversation/agent-rename-dialog';
import { AgentRouteLoading } from './conversation/agent-route-loading';
import { ConversationCompactionPopover } from './conversation/conversation-compaction-popover';
import { type ConversationAttention, conversationAttention } from './conversation/conversation-attention';
import type { AgentSearch } from './conversation/conversation-location';
import { Button } from './cuelark/button';
import { Popover, PopoverContent, PopoverTrigger } from './cuelark/popover';
import { Sheet, SheetContent, SheetTitle } from './cuelark/sheet';
import { Tooltip, TooltipContent, TooltipTrigger } from './cuelark/tooltip';
import { normalizeWorkspacePath } from './messages/execution-semantics';
import { usePersonalAgent } from './runtime/use-personal-agent';
import { useWorkspacePaneResize } from './workspace/use-workspace-pane-resize';
import { WorkspacePane } from './workspace/workspace-pane';
import {
  buildWorkspaceTaskData,
  resolveCanvasToggleSummary,
  taskHasWorkspaceContent,
} from './workspace/workspace-state';
import type { WorkspaceOutputItem, WorkspaceSelection, WorkspaceTab } from './workspace/workspace-types';

const AgentConversation = lazy(() =>
  import('./conversation/agent-conversation').then(module => ({ default: module.AgentConversation })),
);

function useIsSplitViewport() {
  return useMediaQuery('(min-width: 1024px)', true);
}

export default function AgentPage(search: AgentSearch) {
  if (search.view === 'schedules' || search.view === 'runs') return <AgentSchedulePage search={search} />;
  return <ConversationPage {...search} />;
}

function ConversationPage({ c, view, task, proposal, captureId, docId }: AgentSearch) {
  const home = !c && !docId && !captureId && !view;
  const [locationRequest, setLocationRequest] = useState(0);
  const navigate = useNavigate();
  const backend = useBackendClient();
  const contextScope = !c && captureId ? `capture:${captureId}` : !c && docId ? `doc:${docId}` : undefined;
  const agent = usePersonalAgent(
    c ?? null,
    id => void navigate({ to: '/agent', search: { c: id } }),
    ...(contextScope ? [contextScope] : []),
  );
  const [contextAttempt, setContextAttempt] = useState(0);
  const contextKey =
    !c && (captureId || docId) ? JSON.stringify([agent.origin, agent.owner, captureId, docId, contextAttempt]) : null;
  type ContextItem = { id: string; title: string; revision: number };
  const [routeContext, setRouteContext] = useState<{
    key: string;
    capture?: ContextItem;
    document?: ContextItem;
    error?: boolean;
  } | null>(null);
  useEffect(() => {
    setRouteContext(null);
    if (!contextKey) return;
    const controller = new AbortController();
    void Promise.all([
      captureId ? createCaptureApi(backend).get(captureId, controller.signal) : undefined,
      docId ? createDocumentApi(backend).getDocument(docId, controller.signal) : undefined,
    ])
      .then(([capture, document]) => {
        if (controller.signal.aborted) return;
        setRouteContext({
          key: contextKey,
          ...(capture ? { capture: { id: capture.id, title: capture.displayTitle, revision: capture.revision } } : {}),
          ...(document
            ? { document: { id: document.id, title: document.title || '未命名页面', revision: document.revision } }
            : {}),
        });
      })
      .catch(() => {
        if (!controller.signal.aborted) setRouteContext({ key: contextKey, error: true });
      });
    return () => controller.abort();
  }, [backend, contextKey, captureId, docId]);

  const tasks = agent.snapshot?.tasks ?? [];
  const messages = agent.snapshot?.messages ?? [];
  const usage = tasks.reduce(
    (sum, item) => ({
      models: sum.models + item.modelRequests,
      tools: sum.tools + item.toolCalls,
      millis: sum.millis + item.activeMillis,
    }),
    { models: 0, tools: 0, millis: 0 },
  );
  const seconds = Math.floor(usage.millis / 1000);
  const duration = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;

  // Workspace pane state
  const splitViewport = useIsSplitViewport();
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('outputs');
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [selection, setSelection] = useState<WorkspaceSelection | null>(null);
  const [activeReviewProposalId, setActiveReviewProposalId] = useState<string | null>(null);
  const [reviewPortalTarget, setReviewPortalTarget] = useState<HTMLDivElement | null>(null);
  const [externalReviewReq, setExternalReviewReq] = useState<{ id: string | null; seq: number }>({
    id: null,
    seq: 0,
  });
  const [externalStarter, setExternalStarter] = useState<ExternalStarterPayload | undefined>();
  const [scrollToTaskReq, setScrollToTaskReq] = useState<{ taskId: string; seq: number } | null>(null);
  const workspaceStarterAfterClose = useRef<ExternalStarterPayload | undefined>(undefined);
  const workspaceActionScope = JSON.stringify([agent.origin, agent.owner, agent.conversationId ?? '__new__']);
  const [workspaceDetails, setWorkspaceDetails] = useState<
    Record<string, BackendComponents['schemas']['AgentTaskWorkspace']>
  >({});
  const [workspaceRead, setWorkspaceRead] = useState<{ key: string; failed: boolean } | null>(null);
  const [workspaceAttempt, setWorkspaceAttempt] = useState(0);
  const workspaceBeforeReview = useRef<{
    scope: string;
    open: boolean;
    taskId: string | null;
    tab: WorkspaceTab;
    selection: WorkspaceSelection | null;
  } | null>(null);
  const lastConversationRef = useRef<string | null>(agent.conversationId);

  // Reset per-conversation workspace UI state when switching conversations
  useEffect(() => {
    if (lastConversationRef.current === agent.conversationId) return;
    lastConversationRef.current = agent.conversationId;
    setWorkspaceOpen(false);
    setSelectedTaskId(null);
    setSelection(null);
    setActiveTab('outputs');
    setActiveReviewProposalId(null);
    workspaceBeforeReview.current = null;
  }, [agent.conversationId]);

  const workspaceTasks = useMemo(
    () => tasks.map(item => buildWorkspaceTaskData(item, workspaceDetails[item.id])),
    [tasks, workspaceDetails],
  );

  const tasksWithContent = useMemo(
    () =>
      workspaceTasks.filter(
        item => taskHasWorkspaceContent(item) || (selection?.kind === 'output' && selection.taskId === item.taskId),
      ),
    [workspaceTasks, selection],
  );
  const visibleWorkspaceTasks = tasksWithContent.length > 0 ? tasksWithContent : workspaceTasks;

  const currentWorkspaceTask = useMemo(() => {
    if (selectedTaskId) {
      const matched = visibleWorkspaceTasks.find(item => item.taskId === selectedTaskId);
      if (matched || selection?.kind === 'output') return matched ?? null;
    }
    return visibleWorkspaceTasks.at(-1) ?? null;
  }, [visibleWorkspaceTasks, selectedTaskId, selection?.kind]);

  const prevSplitRef = useRef(splitViewport);
  useEffect(() => {
    if (prevSplitRef.current && !splitViewport && !activeReviewProposalId) {
      // Do not cover mobile conversation with an unexpected modal sheet when shrinking viewport.
      setWorkspaceOpen(false);
    }
    prevSplitRef.current = splitViewport;
  }, [splitViewport, activeReviewProposalId]);
  // Lazy-fetch full task workspace details (files + terminal commands) only when open and task uses sandbox.
  const currentRawTask = tasks.find(item => item.id === currentWorkspaceTask?.taskId);
  const shouldFetchWorkspace =
    workspaceOpen &&
    !!currentRawTask &&
    !!agent.workspaceApi &&
    ((currentRawTask.sandbox !== undefined && currentRawTask.sandbox.status !== 'not_started') ||
      (currentRawTask.workspaceOutputs?.length ?? 0) > 0 ||
      (currentRawTask.inputAssets?.length ?? 0) > 0);
  const workspaceRefreshKey = `${currentRawTask?.id ?? ''}:${currentRawTask?.goalRevision ?? ''}:${currentRawTask?.status ?? ''}:${currentRawTask?.workspaceOutputs?.length ?? 0}:${currentRawTask?.sandboxCommands?.length ?? 0}:${activeTab}:${workspaceAttempt}`;

  useEffect(() => {
    if (!shouldFetchWorkspace || !currentRawTask || !agent.workspaceApi) return;
    const controller = new AbortController();
    setWorkspaceRead(null);
    void agent
      .workspaceApi(currentRawTask.id, controller.signal)
      .then(detail => {
        if (controller.signal.aborted) return;
        setWorkspaceDetails(prev => ({ ...prev, [currentRawTask.id]: detail }));
        setWorkspaceRead({ key: workspaceRefreshKey, failed: false });
      })
      .catch(() => {
        if (!controller.signal.aborted) setWorkspaceRead({ key: workspaceRefreshKey, failed: true });
      });
    return () => controller.abort();
  }, [shouldFetchWorkspace, workspaceRefreshKey, agent.workspaceApi]);

  const resize = useWorkspacePaneResize(splitViewport && workspaceOpen);

  const canvasSummary = useMemo(
    () => resolveCanvasToggleSummary(currentWorkspaceTask, activeReviewProposalId),
    [currentWorkspaceTask, activeReviewProposalId],
  );
  const topbarToggleSummary =
    canvasSummary ??
    (workspaceOpen
      ? {
          kind: 'files' as const,
          label: '文件' as const,
          paneTitle: '文件与终端' as const,
          count: 0,
          defaultTab: 'files' as const,
        }
      : null);
  const activeWorkspaceOutput = useMemo(() => {
    if (!workspaceOpen || activeTab !== 'outputs' || activeReviewProposalId || !currentWorkspaceTask) return null;
    const selected =
      selection?.kind === 'output'
        ? currentWorkspaceTask.outputs.find(item =>
            matchesWorkspaceOutput(selection, currentWorkspaceTask.taskId, item),
          )
        : currentWorkspaceTask.outputs[0];
    return selected ? selectWorkspaceOutput(currentWorkspaceTask.taskId, selected) : null;
  }, [workspaceOpen, activeTab, activeReviewProposalId, currentWorkspaceTask, selection]);

  const activeDelegatedTask = useMemo(() => {
    if (!workspaceOpen || activeTab !== 'subagents' || activeReviewProposalId || !currentWorkspaceTask) return null;
    const delegated = currentWorkspaceTask.delegatedTasks ?? [];
    if (!delegated.length) return null;
    const matched =
      selection?.kind === 'subagent' && selection.taskId === currentWorkspaceTask.taskId
        ? delegated.find(item => item.id === selection.childId)
        : delegated[0];
    return matched ? { taskId: currentWorkspaceTask.taskId, childId: matched.id } : null;
  }, [workspaceOpen, activeTab, activeReviewProposalId, currentWorkspaceTask, selection]);

  const closeWorkspace = useCallback(() => {
    setWorkspaceOpen(false);
    workspaceBeforeReview.current = null;
    if (activeReviewProposalId) {
      setActiveReviewProposalId(null);
      setExternalReviewReq(prev => ({ id: null, seq: prev.seq + 1 }));
    }
  }, [activeReviewProposalId]);

  const openWorkspaceOutput = useCallback((output: WorkspaceOutputSelection) => {
    setSelectedTaskId(output.taskId);
    setActiveTab('outputs');
    setSelection(output);
    setActiveReviewProposalId(null);
    setExternalReviewReq(prev => ({ id: null, seq: prev.seq + 1 }));
    setWorkspaceOpen(true);
  }, []);

  const openWorkspaceFiles = useCallback((taskId: string) => {
    setSelectedTaskId(taskId);
    setActiveTab('files');
    setWorkspaceOpen(true);
  }, []);

  const openDelegatedTask = useCallback(
    (taskId: string, childId: string) => {
      setSelectedTaskId(taskId);
      setActiveTab('subagents');
      setSelection({ kind: 'subagent', taskId, childId });
      if (activeReviewProposalId) {
        setActiveReviewProposalId(null);
        setExternalReviewReq(prev => ({ id: null, seq: prev.seq + 1 }));
      }
      setWorkspaceOpen(true);
    },
    [activeReviewProposalId],
  );

  const openWorkspaceFile = useCallback(
    (taskId: string, filePath: string) => {
      const normalized = normalizeWorkspacePath(filePath);
      const ownerTask = workspaceTasks.find(item => item.taskId === taskId);
      const deliverableMatch = ownerTask?.outputs.find(output => {
        return (
          output.relativePath === normalized ||
          output.fileName === normalized ||
          output.relativePath.endsWith(`/${normalized}`)
        );
      });

      setSelectedTaskId(taskId);
      if (activeReviewProposalId) {
        setActiveReviewProposalId(null);
        setExternalReviewReq(prev => ({ id: null, seq: prev.seq + 1 }));
      }
      if (deliverableMatch) {
        setActiveTab('outputs');
        setSelection(selectWorkspaceOutput(taskId, deliverableMatch));
      } else {
        setActiveTab('files');
        setSelection({ kind: 'file', path: normalized || filePath });
      }
      setWorkspaceOpen(true);
    },
    [workspaceTasks, activeReviewProposalId],
  );

  const openReview = useCallback(
    (proposalId: string) => {
      if (!activeReviewProposalId) {
        workspaceBeforeReview.current = {
          scope: workspaceActionScope,
          open: workspaceOpen,
          taskId: selectedTaskId,
          tab: activeTab,
          selection,
        };
      }
      const ownerTask = tasks.find(item => item.proposals?.some(p => p.id === proposalId));
      if (ownerTask) setSelectedTaskId(ownerTask.id);
      setActiveTab('outputs');
      setSelection({ kind: 'proposal', id: proposalId });
      setActiveReviewProposalId(proposalId);
      setWorkspaceOpen(true);
    },
    [activeReviewProposalId, workspaceActionScope, workspaceOpen, selectedTaskId, activeTab, selection, tasks],
  );

  const handleOpenProposalFromWorkspace = useCallback(
    (proposalId: string) => {
      openReview(proposalId);
      setExternalReviewReq(prev => ({ id: proposalId, seq: prev.seq + 1 }));
    },
    [openReview],
  );

  const externalReviewHost: ExternalReviewHost = useMemo(
    () => ({
      target: reviewPortalTarget,
      requestOpenId: externalReviewReq.id,
      requestOpenSeq: externalReviewReq.seq,
      onOpen: openReview,
      onClose: () => {
        const previous = workspaceBeforeReview.current;
        workspaceBeforeReview.current = null;
        setActiveReviewProposalId(null);
        if (previous?.scope !== workspaceActionScope) return;
        setWorkspaceOpen(previous.open);
        setSelectedTaskId(previous.taskId);
        setActiveTab(previous.tab);
        setSelection(previous.selection);
      },
    }),
    [reviewPortalTarget, externalReviewReq, openReview, workspaceActionScope],
  );

  const handleArticleAction = useCallback(
    (mode: 'create' | 'insert', output: WorkspaceOutputItem) => {
      const starter: ExternalStarterPayload = {
        id: crypto.randomUUID(),
        scope: workspaceActionScope,
        text: '',
        articleAction: {
          kind: mode,
          autoSend: true,
          source: {
            ref: {
              refType: 'output',
              sourceTaskId: output.taskId,
              outputId: output.id,
              version: output.version,
              sha256: output.sha256,
              relativePath: output.relativePath,
            },
            title: output.fileName,
          },
        },
      };
      if (!splitViewport) {
        workspaceStarterAfterClose.current = starter;
        closeWorkspace();
      } else {
        setExternalStarter(starter);
      }
    },
    [workspaceActionScope, splitViewport, closeWorkspace],
  );

  const handleModifyWorkspaceOutput = useCallback(
    (output: WorkspaceOutputItem, rework = false) => {
      const version = output.version;
      const starter: ExternalStarterPayload = {
        id: crypto.randomUUID(),
        scope: workspaceActionScope,
        text: '',
        targetRef: {
          refType: 'output',
          sourceTaskId: output.taskId,
          outputId: output.id,
          version,
          sha256: output.sha256,
          relativePath: output.relativePath,
        },
        targetRefMeta: {
          title: output.fileName,
          versionLabel: `v${version}`,
        },
        rework,
      };
      if (!splitViewport) {
        workspaceStarterAfterClose.current = starter;
        closeWorkspace();
      } else {
        setExternalStarter(starter);
        notify({
          topic: 'agent-workspace-modify-output',
          message: rework
            ? `已标记返工《${output.fileName}》v${version}`
            : `已选定修改《${output.fileName}》v${version}`,
          tone: 'success',
        });
      }
    },
    [workspaceActionScope, splitViewport, closeWorkspace],
  );

  const handleLocateTask = useCallback(
    (taskId: string) => {
      setScrollToTaskReq(prev => ({ taskId, seq: (prev?.seq ?? 0) + 1 }));
      if (!splitViewport) closeWorkspace();
    },
    [splitViewport, closeWorkspace],
  );

  const handlePrefillDelegatedPrompt = useCallback(
    (text: string, mode: 'retry' | 'adjust' | 'followup') => {
      const starter: ExternalStarterPayload = {
        id: crypto.randomUUID(),
        scope: workspaceActionScope,
        text,
        append: true,
      };
      if (!splitViewport) {
        workspaceStarterAfterClose.current = starter;
        closeWorkspace();
      } else {
        setExternalStarter(starter);
        notify({
          topic: 'agent-delegated-prompt',
          message:
            mode === 'followup'
              ? '已将追问草稿写入输入框'
              : mode === 'adjust'
                ? '已将调整要求草稿写入输入框'
                : '已将重新委派草稿写入输入框',
          tone: 'success',
        });
      }
    },
    [workspaceActionScope, splitViewport, closeWorkspace],
  );

  const paneElement = (
    <WorkspacePane
      compact={!splitViewport}
      tasks={visibleWorkspaceTasks}
      selectedTaskId={currentWorkspaceTask?.taskId ?? (selection?.kind === 'output' ? selection.taskId : null)}
      onSelectTask={taskId => {
        setSelectedTaskId(taskId);
        setSelection(null);
        if (activeReviewProposalId) {
          setActiveReviewProposalId(null);
          setExternalReviewReq(prev => ({ id: null, seq: prev.seq + 1 }));
        }
      }}
      onLocateTask={handleLocateTask}
      activeTab={activeTab}
      onTabChange={tab => {
        setActiveTab(tab);
        if (tab !== 'outputs' && activeReviewProposalId) {
          setActiveReviewProposalId(null);
          setExternalReviewReq(prev => ({ id: null, seq: prev.seq + 1 }));
        }
      }}
      selection={selection}
      onSelectItem={next => {
        setSelection(next);
        if (next.kind === 'output' && activeReviewProposalId) {
          setActiveReviewProposalId(null);
          setExternalReviewReq(prev => ({ id: null, seq: prev.seq + 1 }));
        }
      }}
      activeReviewProposalId={activeReviewProposalId}
      reviewPortalRef={setReviewPortalTarget}
      onOpenProposalReview={handleOpenProposalFromWorkspace}
      onClose={closeWorkspace}
      loadingWorkspace={shouldFetchWorkspace && workspaceRead?.key !== workspaceRefreshKey}
      retryWorkspace={
        shouldFetchWorkspace && workspaceRead?.key === workspaceRefreshKey && workspaceRead.failed
          ? () => setWorkspaceAttempt(value => value + 1)
          : undefined
      }
      readMaterial={agent.material}
      readDelegatedTaskDetail={agent.delegatedTaskDetail}
      onCancelDelegatedTask={agent.cancelDelegatedTask}
      onPrefillDelegatedPrompt={handlePrefillDelegatedPrompt}
      approvalMode={agent.approvalMode}
      onArticleAction={handleArticleAction}
      onModifyOutput={handleModifyWorkspaceOutput}
    />
  );

  const history = {
    scope: agent.approvalScope,
    conversations: (agent.list.data ?? []).map(item =>
      item.id === agent.snapshot?.conversation.id ? { ...item, attention: conversationAttention(tasks) } : item,
    ),
    selectedId: agent.conversationId,
    onSelect: agent.select,
    onLocate: (id: string, target: ConversationAttention) => {
      setLocationRequest(value => value + 1);
      void navigate({
        to: '/agent',
        search: { c: id, task: target.taskId, ...(target.proposalId ? { proposal: target.proposalId } : {}) },
      });
    },
    onCreate: () => void navigate({ to: '/agent', search: { view: 'new' } }),
    onSchedules: () => void navigate({ to: '/agent', search: { view: 'schedules' } }),
    busy: agent.busy,
    loading: agent.list.isPending,
    error: agent.list.isError,
    retry: () => void agent.list.refetch(),
  };

  const isEmptyConversation =
    tasks.length === 0 && messages.length === 0 && (!agent.conversationId || !!agent.snapshot);
  const conversation = agent.conversation;
  const recent = home
    ? [...history.conversations].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5)
    : [];

  return (
    <WorkspaceShell
      contentLayout="agent"
      sidebarContext={
        <div className="hidden min-h-0 flex-1 flex-col md:flex">
          <AgentHistory {...history} />
        </div>
      }
      pageTopBar={
        <>
          <header
            className={cn(
              'cuelark-agent flex h-[44px] shrink-0 items-center gap-2 border-b bg-kb-paper px-4 transition-colors duration-(--kb-dur-fast)',
              isEmptyConversation ? 'border-transparent' : 'border-kb-line/70',
            )}
          >
            <AgentHistoryDialog
              history={history}
              trigger={
                <Button
                  size={home ? 'sm' : 'icon'}
                  variant="ghost"
                  aria-label="会话历史"
                  className="min-h-11 min-w-11 md:hidden"
                >
                  <History aria-hidden />
                  {home && '历史'}
                </Button>
              }
            />
            <div className="flex min-w-0 flex-1 items-center gap-1">
              <h1
                className={cn(
                  'min-w-0 truncate text-[13.5px]',
                  isEmptyConversation ? 'font-normal text-kb-fg-muted' : 'font-medium text-kb-fg',
                )}
              >
                {home ? 'Agent' : (conversation?.title ?? (c ? 'Agent' : '新对话'))}
              </h1>
              {conversation && (
                <AgentRenameDialog
                  key={JSON.stringify([agent.approvalScope, conversation.id])}
                  title={conversation.title}
                  onSave={title => agent.renameConversation(conversation.id, title)}
                />
              )}
            </div>
            {topbarToggleSummary &&
              (() => {
                const ToggleIcon =
                  topbarToggleSummary.kind === 'review'
                    ? FilePenLine
                    : topbarToggleSummary.kind === 'files'
                      ? FolderOpen
                      : topbarToggleSummary.kind === 'subagents'
                        ? GitFork
                        : Layers;
                const actionLabel = workspaceOpen
                  ? `收起${topbarToggleSummary.paneTitle}`
                  : `打开${topbarToggleSummary.paneTitle}`;
                return (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        aria-label={actionLabel}
                        aria-expanded={workspaceOpen}
                        onClick={() => {
                          if (workspaceOpen) {
                            closeWorkspace();
                          } else if (topbarToggleSummary.kind === 'review' && topbarToggleSummary.defaultProposalId) {
                            handleOpenProposalFromWorkspace(topbarToggleSummary.defaultProposalId);
                          } else {
                            setActiveTab(topbarToggleSummary.defaultTab);
                            setWorkspaceOpen(true);
                          }
                        }}
                        className={cn(
                          'inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border-0 px-2.5 text-xs transition-all duration-(--kb-dur-fast) focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-kb-ring pointer-coarse:min-h-11',
                          workspaceOpen
                            ? 'bg-kb-subtle font-medium text-kb-fg shadow-kb-card'
                            : 'bg-kb-surface text-kb-fg-muted shadow-kb-card hover:bg-kb-subtle/70 hover:text-kb-fg',
                        )}
                      >
                        <ToggleIcon
                          aria-hidden
                          className={cn('size-3.5 shrink-0', workspaceOpen && 'text-kb-accent')}
                        />
                        <span className="tabular-nums">
                          {topbarToggleSummary.label}
                          {topbarToggleSummary.count > 0 ? ` · ${topbarToggleSummary.count}` : ''}
                        </span>
                        {topbarToggleSummary.kind === 'subagents' && topbarToggleSummary.runningSubagents && (
                          <span aria-hidden className="relative inline-flex size-1.5 shrink-0 text-kb-accent">
                            <span className="absolute inset-0 animate-ping rounded-full bg-current opacity-60 motion-reduce:hidden" />
                            <span className="relative size-1.5 rounded-full bg-current" />
                          </span>
                        )}
                      </button>
                    </TooltipTrigger>
                    <TooltipContent>{actionLabel}</TooltipContent>
                  </Tooltip>
                );
              })()}
            {home && (
              <Button size="sm" variant="ghost" className="pointer-coarse:min-h-11" onClick={history.onSchedules}>
                <CalendarClock aria-hidden />
                定时任务
              </Button>
            )}
            {c && (
              <ConversationCompactionPopover
                key={JSON.stringify([agent.approvalScope, c])}
                tasks={tasks}
                messages={messages}
                hasSnapshot={Boolean(agent.snapshot)}
                compacting={Boolean(agent.compacting)}
                onCompact={agent.compactConversation}
                buttonSize="icon"
              />
            )}
            {c && (
              <Popover>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <PopoverTrigger asChild>
                      <Button size="icon" variant="ghost" aria-label="会话用量">
                        <Info aria-hidden />
                      </Button>
                    </PopoverTrigger>
                  </TooltipTrigger>
                  <TooltipContent>会话用量</TooltipContent>
                </Tooltip>
                <PopoverContent align="end" className="w-60 p-3 text-xs">
                  <div className="mb-2 flex items-center justify-between border-b border-kb-line/70 pb-2">
                    <span className="font-semibold text-kb-fg">当前会话用量</span>
                    <span className="tabular-nums text-[11px] text-kb-fg-faint">{tasks.length} 次任务</span>
                  </div>
                  <ul className="m-0 list-none space-y-1.5 p-0">
                    <li className="flex items-center gap-2 rounded-kb-control bg-kb-subtle/80 px-2.5 py-1.5">
                      <Cpu aria-hidden className="size-3.5 shrink-0 text-kb-fg-muted" />
                      <p className="m-0 font-medium tabular-nums text-kb-fg">模型请求 {usage.models} 次</p>
                    </li>
                    <li className="flex items-center gap-2 rounded-kb-control bg-kb-subtle/80 px-2.5 py-1.5">
                      <Wrench aria-hidden className="size-3.5 shrink-0 text-kb-fg-muted" />
                      <p className="m-0 font-medium tabular-nums text-kb-fg">工具调用 {usage.tools} 次</p>
                    </li>
                    <li className="flex items-center gap-2 rounded-kb-control bg-kb-subtle/80 px-2.5 py-1.5">
                      <Clock aria-hidden className="size-3.5 shrink-0 text-kb-fg-muted" />
                      <p className="m-0 font-medium tabular-nums text-kb-fg">用时 {duration}</p>
                    </li>
                  </ul>
                </PopoverContent>
              </Popover>
            )}
          </header>
        </>
      }
      editor={
        <section
          className="cuelark-agent flex min-h-0 flex-1 overflow-hidden bg-background"
          aria-label={home ? 'Agent 首页' : 'Agent 完整页'}
        >
          <div
            className={cn(
              '@container flex min-h-0 min-w-0 flex-1 flex-col',
              splitViewport && workspaceOpen && 'min-w-[360px]',
            )}
          >
            <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col">
              {contextKey && routeContext?.key !== contextKey ? (
                <LoadingPlaceholder compact label="正在读取关联内容…" />
              ) : contextKey && routeContext?.error ? (
                <InlineNotice
                  tone="error"
                  action={
                    <Button size="sm" variant="ghost" onClick={() => setContextAttempt(value => value + 1)}>
                      重试读取关联内容
                    </Button>
                  }
                >
                  无法读取关联内容。
                </InlineNotice>
              ) : (
                <Suspense fallback={<AgentRouteLoading draft={!c} />}>
                  <AgentConversation
                    layout="page"
                    draftEntry={!c ? (home ? 'home' : 'new') : undefined}
                    recentConversations={
                      home && recent.length > 0 ? (
                        <section
                          aria-label="最近会话"
                          className="mx-4 mt-6 grid gap-1 border-t border-border pt-4 sm:mx-5"
                        >
                          <h3 className="mb-1 text-sm font-medium text-muted-foreground">最近会话</h3>
                          {recent.map(item => (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => history.onSelect(item.id)}
                              className="flex min-h-10 min-w-0 items-center gap-3 rounded-md px-2 text-left text-sm hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              <span className="min-w-0 flex-1 truncate">{item.title}</span>
                              <time dateTime={item.updatedAt} className="text-xs tabular-nums text-muted-foreground">
                                {new Date(item.updatedAt).toLocaleDateString('zh-CN')}
                              </time>
                              <ChevronRight aria-hidden className="size-3.5 text-muted-foreground" />
                            </button>
                          ))}
                        </section>
                      ) : null
                    }
                    agent={agent}
                    currentCapture={contextKey ? routeContext?.capture : undefined}
                    currentDocument={contextKey ? routeContext?.document : undefined}
                    externalReviewHost={externalReviewHost}
                    onOpenWorkspaceOutput={openWorkspaceOutput}
                    onOpenWorkspaceFiles={openWorkspaceFiles}
                    onOpenWorkspaceFile={openWorkspaceFile}
                    onOpenProposalReview={handleOpenProposalFromWorkspace}
                    onOpenDelegatedTask={openDelegatedTask}
                    activeDelegatedTask={activeDelegatedTask}
                    activeWorkspaceOutput={activeWorkspaceOutput}
                    scrollToTaskRequest={scrollToTaskReq}
                    externalStarter={externalStarter}
                    onExternalStarterConsumed={() => setExternalStarter(undefined)}
                    focusTarget={
                      c && task
                        ? {
                            conversationId: c,
                            taskId: task,
                            proposalId: proposal,
                            requestKey: JSON.stringify([c, task, proposal, locationRequest]),
                          }
                        : undefined
                    }
                    onClearFocus={() =>
                      void navigate({ to: '/agent', search: agent.conversationId ? { c: agent.conversationId } : {} })
                    }
                  />
                </Suspense>
              )}
            </div>
          </div>

          {splitViewport && (
            <>
              {resize.handle}
              <InlineSidePanel
                open={workspaceOpen}
                width={resize.width}
                resizing={resize.resizing}
                className="bg-kb-paper"
              >
                {paneElement}
              </InlineSidePanel>
            </>
          )}

          {!splitViewport && (
            <Sheet
              open={workspaceOpen}
              onOpenChange={open => {
                if (!open) closeWorkspace();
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
                    setExternalStarter(starter);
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
                <SheetTitle className="sr-only">{topbarToggleSummary?.paneTitle ?? '产物预览'}</SheetTitle>
                {paneElement}
              </SheetContent>
            </Sheet>
          )}
        </section>
      }
    />
  );
}
