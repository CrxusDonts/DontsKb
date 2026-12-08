import { cn } from '@dontskb/ui/kit/cn';
import { useNavigate } from '@tanstack/react-router';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { InlineNotice } from '../../ui/inline-notice';
import { InlineSidePanel } from '../../ui/inline-side-panel';
import { LoadingPlaceholder } from '../../ui/loading-placeholder';
import { useMediaQuery } from '../../ui/use-media-query';
import { createCaptureApi } from '../captures/capture-api';
import { createDocumentApi } from '../documents/use-document';
import { WorkspaceContent } from '../workspace/workspace-content';
import { AgentPageTopBar, AgentRecentConversations, AgentWorkspaceSheet } from './agent-page-chrome';
import { AgentSchedulePage } from './agent-schedule-page';
import { AgentHistory } from './conversation/agent-history';
import { AgentRouteLoading } from './conversation/agent-route-loading';
import { type ConversationAttention, conversationAttention } from './conversation/conversation-attention';
import type { AgentSearch } from './conversation/conversation-location';
import { Button } from './cuelark/button';
import {
  AgentOverviewRail,
  OVERVIEW_RAIL_WIDTH,
  readOverviewRailCollapsed,
  writeOverviewRailCollapsed,
} from './overview/agent-overview-rail';
import { usePersonalAgent } from './runtime/use-personal-agent';
import { useAgentWorkspaceController } from './use-agent-workspace-controller';
import { useWorkspacePaneResize } from './workspace/use-workspace-pane-resize';
import { WorkspacePane } from './workspace/workspace-pane';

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

  const desktopViewport = useMediaQuery('(min-width: 768px)', true);
  const splitViewport = useIsSplitViewport();
  const wideOverviewViewport = useMediaQuery('(min-width: 1280px)', true);
  const [overviewCollapsed, setOverviewCollapsed] = useState<boolean>(readOverviewRailCollapsed);
  const [mobileRenameOpen, setMobileRenameOpen] = useState(false);
  const mobileOpeningDialogRef = useRef(false);

  const toggleOverviewCollapsed = useCallback(() => {
    setOverviewCollapsed(prev => {
      const next = !prev;
      writeOverviewRailCollapsed(next);
      return next;
    });
  }, []);

  const collapseOverviewRail = useCallback(() => {
    setOverviewCollapsed(true);
    writeOverviewRailCollapsed(true);
  }, []);

  const ws = useAgentWorkspaceController({ agent, tasks, splitViewport });
  const resize = useWorkspacePaneResize(splitViewport && ws.workspaceOpen);

  const paneElement = (
    <WorkspacePane
      compact={!splitViewport}
      tasks={ws.visibleWorkspaceTasks}
      selectedTaskId={ws.currentWorkspaceTask?.taskId ?? (ws.selection?.kind === 'output' ? ws.selection.taskId : null)}
      onSelectTask={ws.handlePaneSelectTask}
      onLocateTask={ws.handleLocateTask}
      activeTab={ws.activeTab}
      onTabChange={ws.handlePaneTabChange}
      selection={ws.selection}
      onSelectItem={ws.handlePaneSelectItem}
      activeReviewProposalId={ws.activeReviewProposalId}
      reviewPortalRef={ws.setReviewPortalTarget}
      onOpenProposalReview={ws.handleOpenProposalFromWorkspace}
      onClose={ws.closeWorkspace}
      loadingWorkspace={ws.loadingWorkspace}
      retryWorkspace={ws.retryWorkspace}
      readMaterial={agent.material}
      readDelegatedTaskDetail={agent.delegatedTaskDetail}
      onCancelDelegatedTask={agent.cancelDelegatedTask}
      onPrefillDelegatedPrompt={ws.handlePrefillDelegatedPrompt}
      approvalMode={agent.approvalMode}
      approvalScope={agent.approvalScope}
      executionApi={agent.proposalApi}
      onOpenWorkspaceFile={ws.openWorkspaceFile}
      onArticleAction={ws.handleArticleAction}
      onModifyOutput={ws.handleModifyWorkspaceOutput}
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
  const canDockOverview = wideOverviewViewport && !home && !isEmptyConversation && !ws.workspaceOpen;
  const overviewDocked = canDockOverview && !overviewCollapsed;
  const splitWithWorkspace = splitViewport && ws.workspaceOpen;
  const openSkillsSettings = useCallback(
    () =>
      void navigate({
        to: '/settings',
        search: { section: 'agent', tab: 'skills', returnTo: '/agent' },
      }),
    [navigate],
  );
  const openConnectionsSettings = useCallback(
    () =>
      void navigate({
        to: '/settings',
        search: {
          section: 'connections',
          ...(agent.conversationId ? { conversation: agent.conversationId } : {}),
          returnTo: '/agent',
        },
      }),
    [navigate, agent.conversationId],
  );
  const openAgentSettings = useCallback(
    () =>
      void navigate({
        to: '/settings',
        search: { section: 'agent', returnTo: '/agent' },
      }),
    [navigate],
  );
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
        <AgentPageTopBar
          home={home}
          c={c}
          isEmptyConversation={isEmptyConversation}
          conversation={conversation}
          approvalScope={agent.approvalScope}
          desktopViewport={desktopViewport}
          mobileRenameOpen={mobileRenameOpen}
          setMobileRenameOpen={setMobileRenameOpen}
          mobileOpeningDialogRef={mobileOpeningDialogRef}
          overviewSummary={ws.overviewSummary}
          workspaceOpen={ws.workspaceOpen}
          canDockOverview={canDockOverview}
          overviewDocked={overviewDocked}
          onToggleOverviewDock={toggleOverviewCollapsed}
          activeDelegatedTask={ws.activeDelegatedTask}
          onRenameConversation={agent.renameConversation}
          onOpenReview={ws.openOverviewReview}
          onOpenOutputsOrFiles={ws.openOverviewOutputsOrFiles}
          onOpenTerminal={ws.openWorkspaceTerminal}
          onOpenTrace={ws.openWorkspaceTrace}
          onOpenSubagent={ws.openDelegatedTask}
          onOpenSkills={openSkillsSettings}
          onOpenConnections={openConnectionsSettings}
          onOpenSchedules={history.onSchedules}
          onOpenSettings={openAgentSettings}
          onCloseWorkspace={ws.closeWorkspace}
          onCreateConversation={history.onCreate}
        />
      }
      editor={
        <section
          className="cuelark-agent flex min-h-0 flex-1 overflow-hidden bg-background"
          aria-label={home ? 'Agent 首页' : 'Agent 完整页'}
        >
          <div
            className={cn(
              '@container flex min-h-0 min-w-0 flex-1 flex-col',
              (splitWithWorkspace || overviewDocked) && 'min-w-[360px]',
            )}
          >
            <div
              data-agent-main-column=""
              className={cn(
                'mx-auto flex min-h-0 min-w-0 w-full flex-1 flex-col motion-safe:transition-[max-width] motion-safe:duration-(--kb-dur-panel) motion-safe:ease-(--kb-ease-out)',
                splitWithWorkspace ? 'max-w-3xl' : 'max-w-[960px]',
              )}
            >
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
                    wideColumn={!splitWithWorkspace}
                    draftEntry={!c ? (home ? 'home' : 'new') : undefined}
                    recentConversations={
                      home ? (
                        <AgentRecentConversations
                          recent={recent}
                          desktopViewport={desktopViewport}
                          onSelect={history.onSelect}
                        />
                      ) : null
                    }
                    agent={agent}
                    currentCapture={contextKey ? routeContext?.capture : undefined}
                    currentDocument={contextKey ? routeContext?.document : undefined}
                    externalReviewHost={ws.externalReviewHost}
                    onOpenWorkspaceOutput={ws.openWorkspaceOutput}
                    onOpenWorkspaceFiles={ws.openWorkspaceFiles}
                    onOpenWorkspaceFile={ws.openWorkspaceFile}
                    onOpenWorkspaceTrace={ws.openWorkspaceTrace}
                    onOpenProposalReview={ws.handleOpenProposalFromWorkspace}
                    onOpenDelegatedTask={ws.openDelegatedTask}
                    activeDelegatedTask={ws.activeDelegatedTask}
                    activeWorkspaceOutput={ws.activeWorkspaceOutput}
                    scrollToTaskRequest={ws.scrollToTaskReq}
                    externalStarter={ws.externalStarter}
                    onExternalStarterConsumed={() => ws.setExternalStarter(undefined)}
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

          {canDockOverview && (
            <aside
              aria-label="概览"
              aria-hidden={!overviewDocked || undefined}
              inert={!overviewDocked}
              data-overview-docked={String(overviewDocked)}
              style={{ width: overviewDocked ? OVERVIEW_RAIL_WIDTH : 0 }}
              className={cn(
                'relative flex min-h-0 shrink-0 flex-col items-stretch justify-start self-stretch overflow-hidden bg-transparent motion-safe:transition-[width,opacity] motion-safe:duration-(--kb-dur-panel) motion-safe:ease-(--kb-ease-out)',
                overviewDocked ? 'opacity-100' : 'pointer-events-none opacity-0',
              )}
            >
              <div
                style={{ width: OVERVIEW_RAIL_WIDTH }}
                className={cn(
                  'flex max-h-full min-h-0 flex-col pt-2.5 pr-3 pb-3 pl-0 motion-safe:transition-transform motion-safe:duration-(--kb-dur-panel) motion-safe:ease-(--kb-ease-out)',
                  overviewDocked ? 'translate-x-0' : 'translate-x-3.5',
                )}
              >
                <AgentOverviewRail
                  summary={ws.overviewSummary}
                  activeSubagent={ws.activeDelegatedTask}
                  onCollapse={collapseOverviewRail}
                  onOpenReview={ws.openOverviewReview}
                  onOpenOutputsOrFiles={ws.openOverviewOutputsOrFiles}
                  onOpenTerminal={ws.openWorkspaceTerminal}
                  onOpenTrace={ws.openWorkspaceTrace}
                  onOpenSubagent={ws.openDelegatedTask}
                  onOpenSkills={openSkillsSettings}
                  onOpenConnections={openConnectionsSettings}
                  onOpenSchedules={history.onSchedules}
                  onOpenSettings={openAgentSettings}
                />
              </div>
            </aside>
          )}

          {splitViewport && (
            <>
              {resize.handle}
              <InlineSidePanel
                open={ws.workspaceOpen}
                keepMounted={ws.keepWorkspaceMounted}
                width={resize.width}
                resizing={resize.resizing || overviewDocked}
                className="bg-transparent p-2 pl-0"
              >
                {paneElement}
              </InlineSidePanel>
            </>
          )}

          {!splitViewport && (
            <AgentWorkspaceSheet
              open={ws.workspaceOpen}
              activeTab={ws.activeTab}
              activeReviewProposalId={ws.activeReviewProposalId}
              workspaceActionScope={ws.workspaceActionScope}
              workspaceStarterAfterClose={ws.workspaceStarterAfterClose}
              onClose={ws.closeWorkspace}
              onApplyStarter={ws.setExternalStarter}
            >
              {paneElement}
            </AgentWorkspaceSheet>
          )}
        </section>
      }
    />
  );
}
