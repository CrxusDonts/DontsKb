import type { BackendComponents } from '@dontskb/api-client';
import { isImeComposing } from '@dontskb/editor/browser/ime';
import { cn } from '@dontskb/ui/kit/cn';
import { useNavigate } from '@tanstack/react-router';
import { CalendarClock, History, MoreHorizontal, Pencil, Plus, SlidersHorizontal } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { InlineNotice } from '../../ui/inline-notice';
import { InlineSidePanel } from '../../ui/inline-side-panel';
import { LoadingPlaceholder } from '../../ui/loading-placeholder';
import { notify } from '../../ui/notifications';
import { useMediaQuery } from '../../ui/use-media-query';
import { createCaptureApi } from '../captures/capture-api';
import { createDocumentApi } from '../documents/use-document';
import { WorkspaceContent } from '../workspace/workspace-content';
import { AgentSchedulePage } from './agent-schedule-page';
import type { ExternalReviewHost } from './approval/review-host';
import type { ExternalStarterPayload } from './conversation/agent-conversation';
import { AgentHistory } from './conversation/agent-history';
import { AgentRenameDialog } from './conversation/agent-rename-dialog';
import { AgentRouteLoading } from './conversation/agent-route-loading';
import { type ConversationAttention, conversationAttention } from './conversation/conversation-attention';
import type { AgentSearch } from './conversation/conversation-location';
import { Button } from './cuelark/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './cuelark/dropdown-menu';
import { Sheet, SheetContent, SheetTitle } from './cuelark/sheet';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from './cuelark/tooltip';
import { normalizeWorkspacePath } from './messages/execution-semantics';
import { AgentOverviewHub } from './overview/agent-overview-hub';
import {
  buildConversationOverview,
  type OverviewOutputsTarget,
  type OverviewReviewTarget,
} from './overview/overview-summary';
import { usePersonalAgent } from './runtime/use-personal-agent';
import { useWorkspacePaneResize } from './workspace/use-workspace-pane-resize';
import { WorkspacePane } from './workspace/workspace-pane';
import { buildWorkspaceTaskData, taskHasWorkspaceContent } from './workspace/workspace-state';
import type { WorkspaceOutputItem, WorkspaceSelection, WorkspaceTab } from './workspace/workspace-types';
import {
  matchesWorkspaceOutput,
  selectWorkspaceOutput,
  type WorkspaceOutputSelection,
} from './workspace/workspace-types';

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

  // Workspace pane state
  const desktopViewport = useMediaQuery('(min-width: 768px)', true);
  const splitViewport = useIsSplitViewport();
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [workspaceMounted, setWorkspaceMounted] = useState(false);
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
  const [scrollToTaskReq, setScrollToTaskReq] = useState<{
    taskId: string;
    proposalId?: string | undefined;
    seq: number;
  } | null>(null);
  const [mobileRenameOpen, setMobileRenameOpen] = useState(false);
  const mobileOpeningDialogRef = useRef(false);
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
  const lastActionScopeRef = useRef<string>(workspaceActionScope);
  const scopeReset = lastActionScopeRef.current !== workspaceActionScope;
  const keepWorkspaceMounted = !scopeReset && (workspaceOpen || workspaceMounted);

  useEffect(() => {
    if (workspaceOpen && !scopeReset) setWorkspaceMounted(true);
  }, [workspaceOpen, scopeReset]);

  // Reset per-conversation / per-account workspace UI state when switching conversations or accounts
  useEffect(() => {
    const scopeChanged = lastActionScopeRef.current !== workspaceActionScope;
    const conversationChanged = lastConversationRef.current !== agent.conversationId;
    if (!scopeChanged && !conversationChanged) return;
    lastActionScopeRef.current = workspaceActionScope;
    lastConversationRef.current = agent.conversationId;
    setWorkspaceOpen(false);
    setWorkspaceMounted(false);
    setSelectedTaskId(null);
    setSelection(null);
    setActiveTab('outputs');
    setActiveReviewProposalId(null);
    setWorkspaceRead(null);
    if (scopeChanged) setWorkspaceDetails({});
    workspaceBeforeReview.current = null;
  }, [agent.conversationId, workspaceActionScope]);

  const workspaceTasks = useMemo(
    () => tasks.map(item => buildWorkspaceTaskData(item, workspaceDetails[item.id])),
    [tasks, workspaceDetails],
  );

  const tasksWithContent = useMemo(
    () =>
      workspaceTasks.filter(
        item =>
          taskHasWorkspaceContent(item) ||
          (selection?.kind === 'output' && selection.taskId === item.taskId) ||
          (activeTab === 'trace' && item.taskId === selectedTaskId),
      ),
    [workspaceTasks, selection, activeTab, selectedTaskId],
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
  const workspaceRefreshKey = `${currentRawTask?.id ?? ''}:${currentRawTask?.goalRevision ?? ''}:${currentRawTask?.status ?? ''}:${currentRawTask?.workspaceOutputs?.length ?? 0}:${currentRawTask?.sandboxCommands?.length ?? 0}:${workspaceAttempt}`;
  const workspaceReadRef = useRef(workspaceRead);
  workspaceReadRef.current = workspaceRead;

  useEffect(() => {
    if (!shouldFetchWorkspace || !currentRawTask || !agent.workspaceApi) return;
    if (workspaceReadRef.current?.key === workspaceRefreshKey && !workspaceReadRef.current.failed) return;
    const controller = new AbortController();
    setWorkspaceRead(prev => (prev?.failed ? null : prev));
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

  const schedulesCount = useMemo(() => {
    let count = 0;
    if (agent.schedulesByTask) {
      for (const items of agent.schedulesByTask.values()) count += items.length;
    }
    return count;
  }, [agent.schedulesByTask]);

  const overviewSummary = useMemo(
    () =>
      buildConversationOverview({
        tasks,
        cachedWorkspaceDetails: workspaceDetails,
        approvalMode: agent.approvalMode,
        schedulesCount,
      }),
    [tasks, workspaceDetails, agent.approvalMode, schedulesCount],
  );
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

  const openWorkspaceFiles = useCallback(
    (taskId: string) => {
      setSelectedTaskId(taskId);
      setActiveTab('files');
      if (activeReviewProposalId) {
        setActiveReviewProposalId(null);
        setExternalReviewReq(prev => ({ id: null, seq: prev.seq + 1 }));
      }
      setWorkspaceOpen(true);
    },
    [activeReviewProposalId],
  );

  const openWorkspaceTerminal = useCallback(
    (taskId: string) => {
      setSelectedTaskId(taskId);
      setActiveTab('terminal');
      if (activeReviewProposalId) {
        setActiveReviewProposalId(null);
        setExternalReviewReq(prev => ({ id: null, seq: prev.seq + 1 }));
      }
      setWorkspaceOpen(true);
    },
    [activeReviewProposalId],
  );

  const openWorkspaceTrace = useCallback(
    (taskId: string) => {
      setSelectedTaskId(taskId);
      setActiveTab('trace');
      if (activeReviewProposalId) {
        setActiveReviewProposalId(null);
        setExternalReviewReq(prev => ({ id: null, seq: prev.seq + 1 }));
      }
      setWorkspaceOpen(true);
    },
    [activeReviewProposalId],
  );

  const openOverviewOutputsOrFiles = useCallback(
    (target: OverviewOutputsTarget) => {
      setSelectedTaskId(target.taskId);
      setActiveTab(target.kind === 'open-outputs' ? 'outputs' : 'files');
      setSelection(null);
      if (activeReviewProposalId) {
        setActiveReviewProposalId(null);
        setExternalReviewReq(prev => ({ id: null, seq: prev.seq + 1 }));
      }
      setWorkspaceOpen(true);
    },
    [activeReviewProposalId],
  );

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

  const openOverviewReview = useCallback(
    (target: OverviewReviewTarget) => {
      if (target.kind === 'scroll-proposal') {
        setScrollToTaskReq(prev => ({
          taskId: target.taskId,
          proposalId: target.proposalId,
          seq: (prev?.seq ?? 0) + 1,
        }));
        return;
      }
      handleOpenProposalFromWorkspace(target.proposalId);
    },
    [handleOpenProposalFromWorkspace],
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
      approvalScope={agent.approvalScope}
      executionApi={agent.proposalApi}
      onOpenWorkspaceFile={openWorkspaceFile}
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
  const attentionRank = (items: ConversationAttention[] | undefined) => {
    if (!items?.length) return 2;
    return items.some(entry => entry.kind === 'approval') ? 0 : 1;
  };
  const recent = home
    ? [...history.conversations]
        .sort(
          (a, b) => attentionRank(a.attention) - attentionRank(b.attention) || b.updatedAt.localeCompare(a.updatedAt),
        )
        .slice(0, desktopViewport ? 2 : 3)
    : [];

  return (
    <WorkspaceContent
      contentLayout="agent"
      sidebarContext={closeSidebar => (
        <div className="flex min-h-0 flex-1 flex-col">
          <AgentHistory
            {...history}
            expandAll={!desktopViewport}
            onSelect={id => {
              closeSidebar();
              history.onSelect(id);
            }}
            onCreate={() => {
              closeSidebar();
              history.onCreate();
            }}
            onSchedules={() => {
              closeSidebar();
              history.onSchedules();
            }}
            onLocate={(id, target) => {
              closeSidebar();
              history.onLocate(id, target);
            }}
          />
        </div>
      )}
      pageTopBar={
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
                  key={JSON.stringify([agent.approvalScope, conversation.id])}
                  title={conversation.title}
                  onSave={title => agent.renameConversation(conversation.id, title)}
                />
              )}
              {conversation && !desktopViewport && (
                <AgentRenameDialog
                  key={JSON.stringify([agent.approvalScope, conversation.id])}
                  open={mobileRenameOpen}
                  onOpenChange={setMobileRenameOpen}
                  hideTrigger
                  title={conversation.title}
                  onSave={title => agent.renameConversation(conversation.id, title)}
                />
              )}
            </div>
            {!home && (
              <div className="flex shrink-0 items-center gap-1.5">
                <AgentOverviewHub
                  summary={overviewSummary}
                  workspaceOpen={workspaceOpen}
                  compact={!desktopViewport}
                  activeSubagent={activeDelegatedTask}
                  onOpenReview={openOverviewReview}
                  onOpenOutputsOrFiles={openOverviewOutputsOrFiles}
                  onOpenTerminal={openWorkspaceTerminal}
                  onOpenTrace={openWorkspaceTrace}
                  onOpenSubagent={openDelegatedTask}
                  onOpenSkills={() =>
                    void navigate({
                      to: '/settings',
                      search: { section: 'agent', tab: 'skills', returnTo: '/agent' },
                    })
                  }
                  onOpenConnections={() =>
                    void navigate({
                      to: '/settings',
                      search: {
                        section: 'connections',
                        ...(agent.conversationId ? { conversation: agent.conversationId } : {}),
                        returnTo: '/agent',
                      },
                    })
                  }
                  onOpenSchedules={history.onSchedules}
                  onOpenSettings={() =>
                    void navigate({
                      to: '/settings',
                      search: { section: 'agent', returnTo: '/agent' },
                    })
                  }
                  onCloseWorkspace={closeWorkspace}
                />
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
                      <DropdownMenuItem className="min-h-11" onSelect={history.onCreate}>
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
                <Button size="sm" variant="outline" onClick={history.onSchedules}>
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
                      onClick={() =>
                        void navigate({
                          to: '/settings',
                          search: { section: 'agent', returnTo: '/agent' },
                        })
                      }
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
            <div className="mx-auto flex min-h-0 min-w-0 w-full max-w-3xl flex-1 flex-col">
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
                                  onClick={() => history.onSelect(item.id)}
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
                                  <time
                                    dateTime={item.updatedAt}
                                    className="kb-tabular shrink-0 text-[12px] text-kb-ink-3"
                                  >
                                    {new Date(item.updatedAt).toLocaleDateString('zh-CN')}
                                  </time>
                                </button>
                              );
                            })}
                          </div>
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
                    onOpenWorkspaceTrace={openWorkspaceTrace}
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
                keepMounted={keepWorkspaceMounted}
                width={resize.width}
                resizing={resize.resizing}
                className="bg-transparent p-2 pl-0"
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
                {paneElement}
              </SheetContent>
            </Sheet>
          )}
        </section>
      }
    />
  );
}
