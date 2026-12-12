import type { BackendComponents } from '@dontskb/api-client';
import { cn } from '@dontskb/ui/kit/cn';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { type ReactNode, useCallback, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../../app/providers';
import { createAssetApi } from '../../assets/asset-api';
import { createCaptureApi } from '../../captures/capture-api';
import { createDocumentApi } from '../../documents/use-document';
import type { AgentInsertMode } from '../../editor/selection/ask-agent-context';
import { type ExternalReviewHost, ReviewHost } from '../approval/review-host';
import { AgentComposer, type ReplaceEditRequest, type ReplaceTaskTarget } from '../composer/agent-composer';
import { Conversation, ConversationContent } from '../cuelark/conversation';
import { TooltipProvider } from '../cuelark/tooltip';
import { ConversationForkContext } from '../messages/conversation-fork-menu';
import { MaterialViewer } from '../messages/material-viewer';
import { isTaskAutoCompacting } from '../messages/task-progress-meta';
import { useAgentNavigate } from '../navigation';
import type { PersonalTask, WorkRef } from '../runtime/task-stream';
import type { usePersonalAgent } from '../runtime/use-personal-agent';
import type { WorkspaceOutputSelection } from '../workspace/workspace-types';
import { AgentMessagesSkeleton } from './agent-route-loading';
import type { AgentSelection } from './agent-selection';
import {
  ConversationEmptyState,
  ConversationFooterNotices,
  ConversationStatusBanners,
} from './conversation-empty-state';
import type { ConversationFocusTarget } from './conversation-location';
import { ConversationTimelineList } from './conversation-timeline-list';
import {
  buildReplaceDraftPayload,
  canEditLatestTask,
  isSupersededTask,
  taskHasAppliedSideEffects,
} from './latest-task-edit';
import { PendingTaskQueue } from './pending-task-queue';
import { useConversationModelChoice } from './use-conversation-model-choice';
import { type ExternalStarterPayload, useConversationStarters } from './use-conversation-starters';
import { useConversationSubmissions } from './use-conversation-submissions';
import { useConversationTimeline } from './use-conversation-timeline';
import { useConversationViewport } from './use-conversation-viewport';

export type { ExternalStarterPayload } from './use-conversation-starters';

export interface AgentConversationProps {
  layout?: 'page' | 'panel' | undefined;
  wideColumn?: boolean | undefined;
  draftEntry?: 'home' | 'new' | undefined;
  recentConversations?: ReactNode;
  embeddedReview?: boolean;
  externalReviewHost?: ExternalReviewHost | undefined;
  onOpenWorkspaceOutput?: ((selection: WorkspaceOutputSelection) => void) | undefined;
  onOpenWorkspaceFiles?: ((taskId: string) => void) | undefined;
  onOpenWorkspaceFile?: ((taskId: string, filePath: string) => void) | undefined;
  onOpenWorkspaceTrace?: ((taskId: string) => void) | undefined;
  onOpenProposalReview?: ((proposalId: string) => void) | undefined;
  onOpenDelegatedTask?: ((taskId: string, childId: string) => void) | undefined;
  activeDelegatedTask?: { taskId: string; childId: string } | null | undefined;
  activeWorkspaceOutput?: WorkspaceOutputSelection | null | undefined;
  scrollToTaskRequest?: { taskId: string; proposalId?: string | undefined; seq: number } | null | undefined;
  externalStarter?: ExternalStarterPayload | undefined;
  onExternalStarterConsumed?: (() => void) | undefined;
  agent: ReturnType<typeof usePersonalAgent>;
  focusTarget?: ConversationFocusTarget | undefined;
  onClearFocus?: (() => void) | undefined;
  currentDocument?: { id: string; title: string; revision: number } | undefined;
  currentCapture?: { id: string; title: string; revision: number } | undefined;
  currentCaptures?: { id: string; title: string; revision: number }[] | undefined;
  beforeConfirm?: ((id: string) => Promise<boolean>) | undefined;
  selection?: AgentSelection | undefined;
  onSelectionConsumed?: (() => void) | undefined;
  onInsertToDocument?: ((markdown: string, mode: AgentInsertMode) => void | Promise<void>) | undefined;
  onCreatePageFromAnswer?: ((markdown: string) => void | Promise<void>) | undefined;
  hasActiveSelection?: boolean | undefined;
}

export function AgentConversation(props: AgentConversationProps) {
  const { fork, forking } = props.agent;
  const currentFork = useRef(fork);
  currentFork.current = fork;
  const forkContext = useMemo(
    () => ({
      fork: (anchor: BackendComponents['schemas']['AgentConversationForkAnchor']) => currentFork.current(anchor),
      busy: forking,
    }),
    [forking],
  );
  return (
    <TooltipProvider>
      <ReviewHost
        embedded={props.embeddedReview}
        externalHost={props.externalReviewHost}
        scope={JSON.stringify([props.agent.origin, props.agent.owner, props.agent.conversationId])}
      >
        <ConversationForkContext.Provider value={typeof fork === 'function' ? forkContext : null}>
          <AgentConversationContent {...props} />
        </ConversationForkContext.Provider>
      </ReviewHost>
    </TooltipProvider>
  );
}

function AgentConversationContent({
  layout,
  wideColumn = false,
  draftEntry,
  recentConversations,
  agent,
  focusTarget,
  onClearFocus,
  currentDocument,
  currentCapture,
  currentCaptures,
  beforeConfirm,
  selection,
  onSelectionConsumed,
  onInsertToDocument,
  onCreatePageFromAnswer,
  hasActiveSelection,
  onOpenWorkspaceOutput,
  onOpenWorkspaceFiles,
  onOpenWorkspaceFile,
  onOpenWorkspaceTrace,
  onOpenProposalReview,
  onOpenDelegatedTask,
  activeDelegatedTask,
  activeWorkspaceOutput,
  scrollToTaskRequest,
  externalStarter,
  onExternalStarterConsumed,
}: AgentConversationProps) {
  const backend = useBackendClient();
  const navigateInternal = useAgentNavigate();
  const assetApi = useMemo(() => createAssetApi(backend), [backend]);
  const loadTargetDocument = useMemo(() => createDocumentApi(backend).getDocument, [backend]);
  const searchCaptures = useMemo(() => {
    const api = createCaptureApi(backend);
    return async (query: string) => {
      const page = await api.list({ q: query, limit: 20, view: 'all' });
      return page.items.map(item => ({
        id: item.id,
        title: item.displayTitle,
        revision: item.revision,
        snippet: (item.enrichment?.summary || item.snapshot?.description || item.rawText).slice(0, 120),
      }));
    };
  }, [backend]);
  const tasks = agent.snapshot?.tasks ?? [];
  const activeConversationKey = agent.conversationId ?? '__new__';
  const composerScope = JSON.stringify([agent.origin, agent.owner, activeConversationKey]);
  const currentTask =
    tasks.find(task => !isSupersededTask(task) && (task.status === 'running' || task.status === 'stopping')) ??
    tasks.find(task => !isSupersededTask(task) && task.status === 'waiting_confirmation');
  const activeComposerTask = currentTask?.status === 'running' && !currentTask.workflow ? currentTask : undefined;
  const hasActiveRunningTask = Boolean(currentTask);

  const orderedQueuedTasks = useMemo(
    () =>
      tasks
        .filter(task => task.status === 'queued' && !task.queueDisposition && !isSupersededTask(task))
        .sort(
          (a, b) =>
            a.createdAt.replace(/Z$/, '').localeCompare(b.createdAt.replace(/Z$/, '')) || a.id.localeCompare(b.id),
        ),
    [tasks],
  );
  const launchingTask = currentTask ? undefined : orderedQueuedTasks[0];
  const stoppableTask = currentTask ?? launchingTask;
  const pendingTasks = useMemo(
    () => orderedQueuedTasks.filter(task => task !== launchingTask && task.canManageQueuedTask && !task.workflow),
    [orderedQueuedTasks, launchingTask],
  );
  const pendingTaskIds = useMemo(() => new Set(pendingTasks.map(task => task.id)), [pendingTasks]);
  const [openedMaterialRef, setOpenedMaterialRef] = useState<{ taskId: string; materialId: string } | null>(null);

  const {
    adjustingApproval,
    setApprovalAdjustment,
    activeWithdrawal,
    cancelTask,
    withdrawingTaskId,
    starter,
    setStarter,
    selectionTriggerDocId,
    selectionOrigin,
    setSelectionOrigin,
    suggest,
    handleModifyOutput,
    handleRestartCapture,
    handleReadCaptureText,
    handleAdjust,
    handleRetryDelegatedTask,
  } = useConversationStarters({
    backend,
    agent,
    tasks,
    composerScope,
    activeConversationKey,
    currentTask,
    currentDocument,
    currentCapture,
    currentCaptures,
    selection,
    externalStarter,
    onExternalStarterConsumed,
  });

  const running = tasks.some(
    task =>
      !task.queueDisposition &&
      !isSupersededTask(task) &&
      ['running', 'stopping', 'queued', 'waiting_confirmation'].includes(task.status),
  );
  const initialScope = JSON.stringify([agent.origin, agent.owner]);
  const { available, modelLabel, initialSelection, composerModelChoice, composerAvailable, selectionRevision } =
    useConversationModelChoice(agent, initialScope);
  const { visiblePending, composerSessionKey, draftSyncSeq, stageMessage, sendStaged, editPending, discardPending } =
    useConversationSubmissions(agent, composerScope, initialSelection);
  const { timelineEntries, referencesByKey, triggerMessages } = useConversationTimeline(
    tasks,
    agent.snapshot?.messages,
    agent.snapshot?.references,
    visiblePending,
    pendingTaskIds,
  );
  const hasTimelineContent = timelineEntries.length > 0;
  const landing = draftEntry === 'home' && !hasTimelineContent;
  const { viewportProps, contentRef, queueRef, findTaskRow, locationNotice, away, returnToLatest } =
    useConversationViewport({
      conversationId: agent.conversationId,
      snapshot: agent.snapshot,
      loadingFailed: Boolean(agent.error),
      focusTarget,
      scrollToTaskRequest,
      timelineSize: timelineEntries.length,
    });

  const [replaceEditRequest, setReplaceEditRequest] = useState<ReplaceEditRequest>();
  const clearReplaceEditRequest = useCallback(() => setReplaceEditRequest(undefined), []);
  const handleEditLatestTask = useCallback(
    (task: PersonalTask) => {
      const hasSideEffects = taskHasAppliedSideEffects(
        task,
        agent.schedulesByTask?.get(task.id)?.length ?? 0,
        agent.snapshot?.memoryUpdates,
      );
      setReplaceEditRequest({
        id: crypto.randomUUID(),
        draft: buildReplaceDraftPayload(task, triggerMessages.get(task.id), hasSideEffects),
      });
    },
    [agent.schedulesByTask, agent.snapshot?.memoryUpdates, triggerMessages],
  );
  const canStillReplaceTask = useCallback(
    (target: ReplaceTaskTarget) => {
      if (!agent.snapshot || visiblePending.length > 0) return true;
      const found = agent.snapshot.tasks.find(item => item.id === target.id);
      return Boolean(
        found && found.goalRevision === target.goalRevision && canEditLatestTask(agent.snapshot, found, false),
      );
    },
    [agent.snapshot, visiblePending.length],
  );

  const onOpenWorkspaceOutputRef = useRef(onOpenWorkspaceOutput);
  onOpenWorkspaceOutputRef.current = onOpenWorkspaceOutput;
  const onOpenWorkspaceFilesRef = useRef(onOpenWorkspaceFiles);
  onOpenWorkspaceFilesRef.current = onOpenWorkspaceFiles;
  const onOpenWorkspaceFileRef = useRef(onOpenWorkspaceFile);
  onOpenWorkspaceFileRef.current = onOpenWorkspaceFile;
  const onOpenWorkspaceTraceRef = useRef(onOpenWorkspaceTrace);
  onOpenWorkspaceTraceRef.current = onOpenWorkspaceTrace;
  const onOpenProposalReviewRef = useRef(onOpenProposalReview);
  onOpenProposalReviewRef.current = onOpenProposalReview;
  const onOpenDelegatedTaskRef = useRef(onOpenDelegatedTask);
  onOpenDelegatedTaskRef.current = onOpenDelegatedTask;
  const onInsertToDocumentRef = useRef(onInsertToDocument);
  onInsertToDocumentRef.current = onInsertToDocument;
  const onCreatePageFromAnswerRef = useRef(onCreatePageFromAnswer);
  onCreatePageFromAnswerRef.current = onCreatePageFromAnswer;
  const beforeConfirmRef = useRef(beforeConfirm);
  beforeConfirmRef.current = beforeConfirm;

  const handleOpenWorkspaceOutput = useCallback((sel: WorkspaceOutputSelection) => {
    onOpenWorkspaceOutputRef.current?.(sel);
  }, []);
  const handleOpenWorkspaceFiles = useCallback((taskId: string) => {
    onOpenWorkspaceFilesRef.current?.(taskId);
  }, []);
  const handleOpenWorkspaceFile = useCallback((taskId: string, filePath: string) => {
    onOpenWorkspaceFileRef.current?.(taskId, filePath);
  }, []);
  const handleOpenWorkspaceTrace = useCallback((taskId: string) => {
    onOpenWorkspaceTraceRef.current?.(taskId);
  }, []);
  const handleOpenDelegatedTask = useCallback((taskId: string, childId: string) => {
    onOpenDelegatedTaskRef.current?.(taskId, childId);
  }, []);
  const handleOpenWorkRef = useCallback(
    (ref: WorkRef) => {
      switch (ref.refType) {
        case 'output':
          onOpenWorkspaceOutputRef.current?.({
            kind: 'output',
            taskId: ref.sourceTaskId,
            id: ref.outputId,
            version: ref.version,
            sha256: ref.sha256,
          });
          return;
        case 'material':
          setOpenedMaterialRef({ taskId: ref.sourceTaskId, materialId: ref.materialId });
          return;
        case 'document':
          navigateInternal(`/documents/${encodeURIComponent(ref.documentId)}`);
          return;
        case 'capture':
          navigateInternal(`/captures/${encodeURIComponent(ref.captureId)}`);
          return;
        case 'proposal':
          if (onOpenProposalReviewRef.current) {
            onOpenProposalReviewRef.current(ref.proposalId);
          } else {
            const el = Array.from(contentRef.current?.querySelectorAll<HTMLElement>('[data-proposal-id]') ?? []).find(
              node => node.dataset.proposalId === ref.proposalId,
            );
            el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
          }
          return;
        case 'task': {
          const row = findTaskRow(ref.taskId);
          row?.scrollIntoView({ block: 'start', behavior: 'smooth' });
          return;
        }
      }
    },
    [contentRef, findTaskRow, navigateInternal],
  );
  const handleInsertToDocument = useCallback((markdown: string, mode: AgentInsertMode) => {
    return onInsertToDocumentRef.current?.(markdown, mode);
  }, []);
  const handleCreatePageFromAnswer = useCallback((markdown: string) => {
    return onCreatePageFromAnswerRef.current?.(markdown);
  }, []);
  const handleBeforeConfirm = useCallback((id: string) => beforeConfirmRef.current!(id), []);
  const [quickVisualSending, setQuickVisualSending] = useState(false);
  const quickVisualSendingRef = useRef(false);
  const quickVisualSubmitRef = useRef({
    canSubmit: false,
    running: false,
    selectionRevision: undefined as number | undefined,
    stageMessage,
    sendStaged,
    setApprovalAdjustment,
  });
  quickVisualSubmitRef.current = {
    canSubmit: Boolean(agent.owner && composerAvailable && !agent.busy),
    running,
    selectionRevision,
    stageMessage,
    sendStaged,
    setApprovalAdjustment,
  };
  const handleQuickVisualFollowUp = useCallback(async (prompt: string) => {
    const current = quickVisualSubmitRef.current;
    if (!current.canSubmit || quickVisualSendingRef.current) return;
    const operationId = crypto.randomUUID();
    const options =
      current.running || current.selectionRevision !== undefined
        ? {
            ...(current.running ? { action: 'new_task' as const } : {}),
            ...(current.selectionRevision !== undefined
              ? { expectedSelectionRevision: current.selectionRevision }
              : {}),
          }
        : undefined;
    if (!current.stageMessage(operationId, prompt, options)) return;
    current.setApprovalAdjustment(undefined);
    quickVisualSendingRef.current = true;
    setQuickVisualSending(true);
    try {
      await current.sendStaged(operationId);
    } finally {
      quickVisualSendingRef.current = false;
      setQuickVisualSending(false);
    }
  }, []);

  return (
    <div
      className={cn(
        'cuelark-agent @container relative flex min-h-0 min-w-0 flex-1 flex-col bg-transparent text-kb-ink [html[data-platform=mobile]_&]:pb-[var(--mobile-keyboard-overlap,0px)] [html[data-platform=mobile][data-keyboard=open]_&]:pb-[max(var(--mobile-safe-bottom,0px),var(--mobile-keyboard-overlap,0px))] [&_svg.lucide]:shrink-0 [&_svg.lucide:not([class*="size-"])]:size-4',
        landing && 'overflow-y-auto pb-8 pt-[clamp(1rem,10vh,6rem)]',
      )}
    >
      <ConversationStatusBanners
        agent={agent}
        available={available}
        locationNotice={locationNotice}
        onClearFocus={onClearFocus}
        activeWithdrawal={activeWithdrawal}
        onRetryWithdraw={task => void cancelTask(task)}
      />
      <div className={cn('relative flex min-h-0 min-w-0 flex-1 flex-col', landing && 'flex-none')}>
        {agent.connected === false && agent.snapshot && !agent.error && (
          <div
            role="status"
            aria-label="正在连接对话"
            title="正在重新连接对话…"
            className="kb-glass-chrome pointer-events-none absolute top-2 right-3 z-10 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] text-kb-ink-2"
          >
            <Spinner />
            <span className="sr-only">正在连接…</span>
          </div>
        )}
        <Conversation
          viewport={viewportProps}
          hasMessages={hasTimelineContent}
          aria-label="Agent 对话"
          className="flex-1"
          atBottom={!away}
          scrollToBottom={() => {
            onClearFocus?.();
            returnToLatest();
          }}
        >
          <ConversationContent
            ref={contentRef}
            className={cn(
              'mx-auto w-full min-w-0 gap-3 px-4 pb-4 sm:px-6 motion-safe:transition-[max-width] motion-safe:duration-(--kb-dur-panel) motion-safe:ease-(--kb-ease-out)',
              layout === 'page' && wideColumn ? 'max-w-[960px]' : 'max-w-3xl',
              !hasTimelineContent && 'flex min-h-full flex-col',
            )}
          >
            {agent.conversationId && !agent.snapshot && !hasTimelineContent ? (
              !agent.error && <AgentMessagesSkeleton />
            ) : hasTimelineContent ? (
              <ConversationTimelineList
                agent={agent}
                composerScope={composerScope}
                timelineEntries={timelineEntries}
                tasks={tasks}
                referencesByKey={referencesByKey}
                triggerMessages={triggerMessages}
                hasActiveRunningTask={hasActiveRunningTask}
                withdrawingTaskId={withdrawingTaskId}
                focusTarget={focusTarget}
                activeDelegatedTask={activeDelegatedTask}
                activeWorkspaceOutput={activeWorkspaceOutput}
                hasActiveSelection={hasActiveSelection}
                currentDocument={currentDocument}
                selectionTriggerDocId={selectionTriggerDocId}
                selectionOrigin={selectionOrigin}
                hasOpenWorkspaceOutput={Boolean(onOpenWorkspaceOutput)}
                hasOpenWorkspaceFiles={Boolean(onOpenWorkspaceFiles)}
                hasOpenWorkspaceFile={Boolean(onOpenWorkspaceFile)}
                hasOpenWorkspaceTrace={Boolean(onOpenWorkspaceTrace)}
                hasOpenDelegatedTask={Boolean(onOpenDelegatedTask)}
                hasInsertToDocument={Boolean(onInsertToDocument)}
                hasCreatePageFromAnswer={Boolean(onCreatePageFromAnswer)}
                hasQuickVisualFollowUp={Boolean(agent.owner && composerAvailable)}
                quickVisualBusy={quickVisualSending}
                hasBeforeConfirm={Boolean(beforeConfirm)}
                onOpenWorkspaceOutput={handleOpenWorkspaceOutput}
                onOpenWorkspaceFiles={handleOpenWorkspaceFiles}
                onOpenWorkspaceFile={handleOpenWorkspaceFile}
                onOpenWorkspaceTrace={handleOpenWorkspaceTrace}
                onOpenDelegatedTask={handleOpenDelegatedTask}
                onOpenWorkRef={handleOpenWorkRef}
                onSendStaged={sendStaged}
                onEditPending={editPending}
                onDiscardPending={discardPending}
                onCancelTask={cancelTask}
                onRetryDelegatedTask={handleRetryDelegatedTask}
                onModifyOutput={handleModifyOutput}
                onInsertToDocument={handleInsertToDocument}
                onCreatePageFromAnswer={handleCreatePageFromAnswer}
                onQuickVisualFollowUp={handleQuickVisualFollowUp}
                onBeforeConfirm={handleBeforeConfirm}
                onRestartCapture={handleRestartCapture}
                onReadCaptureText={handleReadCaptureText}
                onAdjust={handleAdjust}
                hasPendingLocal={visiblePending.length > 0}
                onEditLatestTask={handleEditLatestTask}
              />
            ) : (
              <ConversationEmptyState
                draftEntry={draftEntry}
                landing={landing}
                busy={agent.busy}
                currentDocument={currentDocument}
                currentCapture={currentCapture}
                currentCaptures={currentCaptures}
                onSuggest={suggest}
              />
            )}
          </ConversationContent>
        </Conversation>
      </div>
      <ConversationFooterNotices agent={agent} currentTask={currentTask} />
      {agent.owner && (
        <>
          <div ref={queueRef} className="min-w-0 shrink-0">
            <PendingTaskQueue
              key={composerScope}
              tasks={pendingTasks}
              triggerMessages={triggerMessages}
              open={handleOpenWorkRef}
              activeTask={activeComposerTask}
              agent={agent}
            />
          </div>
          <AgentComposer
            key={composerSessionKey}
            scope={composerScope}
            focusEntry={draftEntry}
            draftSyncSeq={draftSyncSeq}
            running={running}
            available={composerAvailable}
            busy={agent.busy || (stoppableTask?.status === 'queued' && stoppableTask.id === withdrawingTaskId)}
            onStage={(...args) => {
              const staged = stageMessage(...args);
              if (staged) setApprovalAdjustment(undefined);
              return staged;
            }}
            concurrentSend={!!agent.conversationId}
            onSend={sendStaged}
            skillsApi={agent.owner ? agent.skillsApi : undefined}
            skillsScope={initialScope}
            assetApi={assetApi}
            activeTask={adjustingApproval ? currentTask : activeComposerTask}
            modelName={modelLabel}
            selectionRevision={selectionRevision}
            modelChoice={composerModelChoice}
            approvalControl={{
              mode: agent.approvalMode,
              onChange: agent.setApprovalMode,
              busy: agent.approvalModeBusy,
              error: agent.approvalModeError,
            }}
            compactionControl={
              agent.conversationId
                ? {
                    scopeKey: JSON.stringify([agent.approvalScope, agent.conversationId]),
                    tasks,
                    messages: agent.snapshot?.messages ?? [],
                    hasSnapshot: Boolean(agent.snapshot),
                    compacting: Boolean(agent.compacting),
                    autoCompacting: isTaskAutoCompacting(currentTask),
                    contextUsage: agent.snapshot?.contextUsage,
                    onCompact: agent.compactConversation,
                  }
                : undefined
            }
            starter={
              starter?.conversationId === activeConversationKey && (!starter.scope || starter.scope === composerScope)
                ? starter
                : undefined
            }
            onSelectionTaskSubmitted={(_operationId, documentId) => {
              setSelectionOrigin({ documentId, countAtSubmit: tasks.length });
            }}
            onStarterConsumed={() => {
              if (starter?.selection) onSelectionConsumed?.();
              setStarter(undefined);
            }}
            replaceEditRequest={replaceEditRequest}
            onReplaceEditConsumed={clearReplaceEditRequest}
            canStillReplaceTask={canStillReplaceTask}
            onStop={stoppableTask ? () => void cancelTask(stoppableTask) : undefined}
            stopLabel={stoppableTask?.status === 'queued' && stoppableTask.canManageQueuedTask ? '撤销排队' : undefined}
            onSearch={agent.searchContext}
            onSearchCaptures={searchCaptures}
            onLoadTargetDocument={loadTargetDocument}
            currentDocument={currentDocument}
            currentCapture={currentCapture}
            startWithDocument={!agent.conversationId && !hasTimelineContent}
            initialCaptures={
              currentCaptures?.length
                ? currentCaptures.slice(0, 5).map(item => ({ id: item.id, title: item.title, revision: item.revision }))
                : currentCapture
                  ? [{ id: currentCapture.id, title: currentCapture.title, revision: currentCapture.revision }]
                  : undefined
            }
          />
        </>
      )}
      {landing && recentConversations}
      {openedMaterialRef && (
        <MaterialViewer
          key={`${openedMaterialRef.taskId}:${openedMaterialRef.materialId}`}
          taskId={openedMaterialRef.taskId}
          materialId={openedMaterialRef.materialId}
          read={agent.material}
          close={() => setOpenedMaterialRef(null)}
        />
      )}
    </div>
  );
}
