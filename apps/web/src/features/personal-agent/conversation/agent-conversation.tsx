import type { BackendComponents } from '@dontskb/api-client';
import { cn } from '@dontskb/ui/kit/cn';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { Clock, FileText, Inbox, ListChecks, PenLine, Search, Sparkles, SpellCheck } from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../../app/providers';
import { createAssetApi } from '../../assets/asset-api';
import { createCaptureApi } from '../../captures/capture-api';
import { createDocumentApi } from '../../documents/use-document';
import type { AgentInsertMode } from '../../editor/selection/ask-agent-context';
import { type ExternalReviewHost, ReviewHost } from '../approval/review-host';
import { AgentComposer } from '../composer/agent-composer';
import { type ArticleAction, resolveModelSettingsHref, type TargetRefMeta } from '../composer/agent-draft-storage';
import { groupModelChoices } from '../composer/agent-model-control';
import { submissionReferences } from '../composer/submission-references';
import { Button } from '../cuelark/button';
import { Conversation, ConversationContent } from '../cuelark/conversation';
import { Message, MessageContent } from '../cuelark/message';
import { Suggestion, Suggestions } from '../cuelark/suggestions';
import { TooltipProvider } from '../cuelark/tooltip';
import { CompactionSummaryDivider } from '../messages/compaction-summary-divider';
import { ConversationForkContext } from '../messages/conversation-fork-menu';
import { type AgentDelegatedTask, buildRetryDelegatedPrompt } from '../messages/delegated-task-meta';
import { MaterialViewer } from '../messages/material-viewer';
import { SentReferences } from '../messages/sent-references';
import { StandaloneMessageRow } from '../messages/standalone-message';
import { TaskRow } from '../messages/task-row';
import { AgentInternalLink, useAgentNavigate } from '../navigation';
import type { PersonalTask, WorkRef } from '../runtime/task-stream';
import type { usePersonalAgent } from '../runtime/use-personal-agent';
import type { WorkspaceOutputSelection } from '../workspace/workspace-types';
import { AgentMessagesSkeleton } from './agent-route-loading';
import type { AgentDocumentWorkflow, AgentSelection } from './agent-selection';
import type { ConversationFocusTarget } from './conversation-location';
import { PendingTaskQueue } from './pending-task-queue';
import { useConversationSubmissions } from './use-conversation-submissions';
import { useConversationTimeline } from './use-conversation-timeline';
import { useConversationViewport } from './use-conversation-viewport';

export interface ExternalStarterPayload {
  id: string;
  scope: string;
  text: string;
  append?: boolean | undefined;
  articleAction?: ArticleAction | undefined;
  targetRef?: WorkRef | undefined;
  targetRefMeta?: TargetRefMeta | undefined;
  rework?: boolean | undefined;
}

export interface AgentConversationProps {
  layout?: 'page' | 'panel' | undefined;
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
    tasks.find(task => task.status === 'running' || task.status === 'stopping') ??
    tasks.find(task => task.status === 'waiting_confirmation');
  const activeComposerTask = currentTask?.status === 'running' && !currentTask.workflow ? currentTask : undefined;
  const hasActiveRunningTask = Boolean(currentTask);
  const [approvalAdjustment, setApprovalAdjustment] = useState<{ taskId: string; goalRevision: number }>();
  const adjustingApproval =
    currentTask?.status === 'waiting_confirmation' &&
    !currentTask.workflow &&
    currentTask.id === approvalAdjustment?.taskId &&
    currentTask.goalRevision === approvalAdjustment.goalRevision;
  const orderedQueuedTasks = useMemo(
    () =>
      tasks
        .filter(task => task.status === 'queued' && !task.queueDisposition)
        .sort(
          (a, b) =>
            a.createdAt.replace(/Z$/, '').localeCompare(b.createdAt.replace(/Z$/, '')) || a.id.localeCompare(b.id),
        ),
    [tasks],
  );
  const launchingTask = currentTask ? undefined : orderedQueuedTasks[0];
  const stoppableTask = currentTask ?? launchingTask;
  const [withdrawal, setWithdrawal] = useState<{
    scope: string;
    task: PersonalTask;
    status: 'pending' | 'unknown' | 'rejected';
  }>();
  const withdrawalsInFlight = useRef(new Set<string>());
  const activeWithdrawal = withdrawal?.scope === composerScope ? withdrawal : undefined;
  const { cancel, taskQueueAction } = agent;
  const cancelTask = useCallback(
    async (task: PersonalTask) => {
      if (task.status !== 'queued' || !task.canManageQueuedTask) {
        await cancel(task.id);
        return;
      }
      const key = JSON.stringify([composerScope, task.id]);
      if (withdrawalsInFlight.current.has(key)) return;
      withdrawalsInFlight.current.add(key);
      const request = { scope: composerScope, task, status: 'pending' as const };
      setWithdrawal(request);
      try {
        const outcome = await taskQueueAction(task, 'withdraw').catch(() => 'unknown' as const);
        setWithdrawal(current =>
          current === request ? (outcome === 'acknowledged' ? undefined : { ...request, status: outcome }) : current,
        );
      } finally {
        withdrawalsInFlight.current.delete(key);
      }
    },
    [cancel, composerScope, taskQueueAction],
  );
  const withdrawingTaskId = activeWithdrawal?.status === 'pending' ? activeWithdrawal.task.id : undefined;
  const pendingTasks = useMemo(
    () => orderedQueuedTasks.filter(task => task !== launchingTask && task.canManageQueuedTask && !task.workflow),
    [orderedQueuedTasks, launchingTask],
  );
  const pendingTaskIds = useMemo(() => new Set(pendingTasks.map(task => task.id)), [pendingTasks]);
  const [openedMaterialRef, setOpenedMaterialRef] = useState<{ taskId: string; materialId: string } | null>(null);
  const available = agent.catalog?.data?.items.some(model => model.enabled && !model.archived) || false;
  const catalog = agent.catalog?.data;
  const choice = agent.conversationModel?.data;
  const selectedId = choice?.selection?.profileId ?? (choice === null ? catalog?.defaultProfileId : undefined);
  const selectedProfile = catalog?.items.find(item => item.id === selectedId);
  const modelLabel = selectedProfile?.name ?? (choice === undefined ? '正在读取模型…' : '选择模型');
  const changingModel = agent.modelBusy || (!!agent.pendingModel && !agent.modelError);
  const switchingModel = agent.switchingModel ?? agent.pendingModel;
  const pendingProfile = catalog?.items.find(item => item.id === switchingModel?.selection?.profileId);
  const modelGroups = useMemo(() => groupModelChoices(catalog?.items ?? [], catalog?.providers ?? []), [catalog]);
  const running = tasks.some(task => ['running', 'stopping', 'queued', 'waiting_confirmation'].includes(task.status));
  const initialScope = JSON.stringify([agent.origin, agent.owner]);
  const [initialChoice, setInitialChoice] = useState({ scope: initialScope, value: '' });
  const initialModel = initialChoice.scope === initialScope ? initialChoice.value : '';
  const setInitialModel = (value: string) => setInitialChoice({ scope: initialScope, value });
  const initialProfile = catalog?.items.find(item => item.id === initialModel && item.enabled && !item.archived);
  const initialSelection =
    catalog && initialProfile
      ? {
          source: 'personal' as const,
          profileId: initialProfile.id,
          expectedRevision: initialProfile.revision,
          expectedModelVersion: initialProfile.configurationVersionId,
          catalogRevision: catalog.revision,
        }
      : undefined;
  const { visiblePending, composerSessionKey, draftSyncSeq, stageMessage, sendStaged, editRejected } =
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
  const [starter, setStarter] = useState<{
    id: string;
    text: string;
    prompt?: string | undefined;
    selection?: boolean;
    append?: boolean;
    document?: { id: string; title: string; revision?: number | undefined } | undefined;
    captures?: { id: string; title: string; revision?: number | undefined }[] | undefined;
    workflow?: AgentDocumentWorkflow | undefined;
    workflowTitle?: string | undefined;
    articleAction?: ArticleAction | undefined;
    targetRef?: WorkRef | undefined;
    targetRefMeta?: TargetRefMeta | undefined;
    rework?: boolean | undefined;
    autoSend?: boolean | undefined;
    conversationId: string;
    scope?: string | undefined;
  }>();
  const [selectionTriggerDocId, setSelectionTriggerDocId] = useState<string | undefined>(undefined);
  const [selectionOrigin, setSelectionOrigin] = useState<{
    documentId: string;
    countAtSubmit: number;
    taskId?: string;
  } | null>(null);
  const selectionHandled = useRef<string | undefined>(undefined);
  const selectionSource = useRef<{ id: string; document: AgentConversationProps['currentDocument'] } | undefined>(
    undefined,
  );
  const { viewportProps, contentRef, queueRef, findTaskRow, locationNotice, away, returnToLatest } =
    useConversationViewport({
      conversationId: agent.conversationId,
      snapshot: agent.snapshot,
      loadingFailed: Boolean(agent.error),
      focusTarget,
      scrollToTaskRequest,
      timelineSize: timelineEntries.length,
    });
  useEffect(() => {
    if (selectionTriggerDocId && currentDocument?.id !== selectionTriggerDocId) {
      setSelectionTriggerDocId(undefined);
    }
    if (selectionOrigin && currentDocument?.id !== selectionOrigin.documentId) {
      setSelectionOrigin(null);
    }
  }, [currentDocument?.id, selectionTriggerDocId, selectionOrigin]);
  useEffect(() => {
    setSelectionOrigin(null);
  }, [agent.conversationId]);
  useEffect(() => {
    if (!selectionOrigin || selectionOrigin.taskId) return;
    if (tasks.length > selectionOrigin.countAtSubmit) {
      const latest = tasks.at(-1);
      if (latest) {
        setSelectionOrigin(prev => (prev ? { ...prev, taskId: latest.id } : null));
      }
    }
  }, [tasks, selectionOrigin]);
  useEffect(() => {
    // Capture the source before session restoration or sending from a lazy draft conversation.
    if (selection && selectionSource.current?.id !== selection.id) {
      selectionSource.current = { id: selection.id, document: currentDocument };
      if (selection.text.trim()) {
        setSelectionTriggerDocId(currentDocument?.id);
      }
    }
    if (!agent.owner || !agent.selectionReady || !selection || selectionHandled.current === selection.id) return;
    selectionHandled.current = selection.id;
    setStarter({
      id: selection.id,
      text: selection.text,
      prompt: selection.prompt,
      autoSend: selection.autoSend,
      selection: true,
      workflow: selection.workflow,
      document: selectionSource.current?.document,
      conversationId: agent.conversationId ?? '__new__',
    });
  }, [selection?.id, agent.conversationId, agent.selectionReady, agent.owner]);
  const handledExternalStarter = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!externalStarter || handledExternalStarter.current === externalStarter.id || !agent.conversationId) return;
    handledExternalStarter.current = externalStarter.id;
    if (externalStarter.scope === composerScope) {
      setStarter({
        ...externalStarter,
        conversationId: agent.conversationId,
        append: externalStarter.append ?? true,
      });
    }
    onExternalStarterConsumed?.();
  }, [externalStarter?.id, agent.conversationId, composerScope, onExternalStarterConsumed]);
  const latestConversationIdRef = useRef(agent.conversationId);
  latestConversationIdRef.current = agent.conversationId;
  const pendingCreateProfileId = agent.pendingCreate?.initialModelSelection?.profileId;
  const pendingCreateProfile = pendingCreateProfileId
    ? catalog?.items.find(item => item.id === pendingCreateProfileId)
    : undefined;
  const selectedInitialProfile =
    pendingCreateProfile ??
    initialProfile ??
    catalog?.items.find(item => item.id === catalog.defaultProfileId && item.enabled && !item.archived);

  function suggest(text: string) {
    const attachedCaptures = currentCaptures?.length
      ? currentCaptures.slice(0, 5).map(item => ({ id: item.id, title: item.title, revision: item.revision }))
      : currentCapture
        ? [{ id: currentCapture.id, title: currentCapture.title, revision: currentCapture.revision }]
        : undefined;
    setStarter({
      id: crypto.randomUUID(),
      conversationId: activeConversationKey,
      text,
      ...(attachedCaptures ? { captures: attachedCaptures } : {}),
    });
  }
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
  const handleOpenWorkspaceOutput = useCallback((selection: WorkspaceOutputSelection) => {
    onOpenWorkspaceOutputRef.current?.(selection);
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
    [findTaskRow, navigateInternal],
  );
  const handleSelectTargetRef = useCallback((ref: WorkRef, meta: TargetRefMeta, rework = false) => {
    const currentConversationId = latestConversationIdRef.current ?? '__new__';
    setStarter({
      id: crypto.randomUUID(),
      conversationId: currentConversationId,
      text: '',
      targetRef: ref,
      targetRefMeta: meta,
      rework,
    });
  }, []);
  const handleModifyOutput = useCallback(
    (taskId: string, output: BackendComponents['schemas']['AgentWorkspaceOutput'], rework = false) => {
      const version = typeof output.version === 'number' && output.version >= 1 ? output.version : 1;
      handleSelectTargetRef(
        {
          refType: 'output',
          sourceTaskId: taskId,
          outputId: output.id,
          version,
          sha256: output.sha256,
          relativePath: output.relativePath,
        },
        { title: output.fileName, versionLabel: `v${version}` },
        rework,
      );
    },
    [handleSelectTargetRef],
  );
  const handleInsertToDocument = useCallback((markdown: string, mode: AgentInsertMode) => {
    return onInsertToDocumentRef.current?.(markdown, mode);
  }, []);
  const handleCreatePageFromAnswer = useCallback((markdown: string) => {
    return onCreatePageFromAnswerRef.current?.(markdown);
  }, []);
  const handleBeforeConfirm = useCallback((id: string) => beforeConfirmRef.current!(id), []);
  const loadCapture = useCallback(
    async (captureId: string) => {
      const capture = await createCaptureApi(backend).get?.(captureId);
      if (!capture) throw new Error('当前卡片无法读取。');
      return capture;
    },
    [backend],
  );
  const handleRestartCapture = useCallback(
    async (task: PersonalTask, providedText?: string) => {
      const captureId = task.workflow?.captureId;
      const currentConversationId = latestConversationIdRef.current;
      if (!captureId || !currentConversationId) return;
      const capture = await loadCapture(captureId);
      const workflow: AgentDocumentWorkflow = {
        type: 'organize_capture',
        captureId,
        captureRevision: capture.revision,
        sourceMode: providedText ? 'provided_text' : 'auto',
        ...(providedText ? { providedText } : {}),
      };
      setStarter({
        id: crypto.randomUUID(),
        conversationId: currentConversationId,
        workflow,
        workflowTitle: capture.displayTitle,
        text: task.goal,
        autoSend: task.blocker !== 'proposal_rejected',
      });
    },
    [loadCapture],
  );
  const handleReadCaptureText = useCallback(
    async (captureId: string) => {
      const capture = await loadCapture(captureId);
      const readable = capture.snapshot?.readableMarkdown?.trim();
      if (readable) return readable;
      const raw = capture.rawText.trim();
      return capture.kind === 'link' && /^https?:\/\/\S+$/i.test(raw) ? '' : raw;
    },
    [loadCapture],
  );
  const handleAdjust = useCallback((task: PersonalTask, text: string) => {
    const currentConversationId = latestConversationIdRef.current;
    if (currentConversationId === task.conversationId) {
      setApprovalAdjustment({ taskId: task.id, goalRevision: task.goalRevision });
      setStarter({ id: crypto.randomUUID(), conversationId: currentConversationId, text, append: true });
    }
  }, []);
  const handleRetryDelegatedTask = useCallback((task: PersonalTask, child: AgentDelegatedTask) => {
    const currentConversationId = latestConversationIdRef.current;
    if (currentConversationId === task.conversationId) {
      setStarter({
        id: crypto.randomUUID(),
        conversationId: currentConversationId,
        text: buildRetryDelegatedPrompt(child),
        append: true,
      });
    }
  }, []);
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
          {
            text: '总结这张卡片的核心要点',
            title: '总结核心要点',

            Icon: FileText,
          },
          {
            text: '在知识库中检索与这张卡片相关的笔记',
            title: '检索相关笔记',

            Icon: Search,
          },
          {
            text: '围绕这张卡片起草一篇文章',
            title: '起草一篇文章',

            Icon: Sparkles,
          },
          {
            text: '提取这张卡片里的行动项与待办',
            title: '提取行动项',

            Icon: ListChecks,
          },
        ]
      : currentDocument
        ? [
            {
              text: '总结这个页面',
              title: '总结当前页面',

              Icon: FileText,
            },
            {
              text: '检查这篇文章的错别字',
              title: '校对错别字',

              Icon: SpellCheck,
            },
            {
              text: '整理这篇文章的要点',
              title: '提炼文章要点',

              Icon: ListChecks,
            },
          ]
        : [
            {
              text: '帮我整理收集箱里的卡片',
              title: '整理收集箱',
              Icon: Inbox,
            },
            {
              text: '查找知识库中的资料',
              title: '检索知识库',
              Icon: Search,
            },
            {
              text: '帮我起草一篇结构清晰的笔记',
              title: '起草一篇笔记',
              Icon: PenLine,
            },
          ];
  const hasReasoningModels = Boolean(
    catalog?.items.some(item => item.enabled && !item.archived && (item.effectiveSupportedEfforts?.length ?? 0) >= 2),
  );
  const activeConversationProfile = changingModel && pendingProfile ? pendingProfile : selectedProfile;
  const activeProfile = agent.conversationId ? activeConversationProfile : selectedInitialProfile;
  const activeEffectiveSupportedEfforts = activeProfile?.effectiveSupportedEfforts ?? [];
  const activeModelDefaultEffort = activeProfile?.options?.reasoningEffort ?? null;
  const sessionEffort = agent.reasoningEffort ?? null;
  const composerModelChoice = catalog
    ? agent.conversationId
      ? {
          label: changingModel && pendingProfile ? pendingProfile.name : modelLabel,
          selectedId: changingModel ? pendingProfile?.id : (selectedId ?? undefined),
          groups: modelGroups,
          onChoose: agent.chooseModel,
          pending: changingModel || agent.conversationModel?.data === undefined,
          error: agent.modelError,
          unresolved: !!agent.pendingModel && !!agent.modelError,
          loading: agent.conversationModel?.data === undefined,
          onRetry: agent.retryModel,
          effectiveSupportedEfforts: activeEffectiveSupportedEfforts,
          modelDefaultEffort: activeModelDefaultEffort,
          sessionEffort,
          onChooseEffort: agent.setReasoningEffort,
          effortPending: Boolean(agent.reasoningEffortBusy),
          effortError: agent.reasoningEffortError ?? null,
          hasReasoningModels,
        }
      : {
          label: selectedInitialProfile?.name ?? '选择模型',
          selectedId: selectedInitialProfile?.id,
          groups: modelGroups,
          onChoose: async (id: string) => {
            setInitialModel(id);
            const nextProfile = catalog.items.find(item => item.id === id && item.enabled && !item.archived);
            const nextSupported = nextProfile?.effectiveSupportedEfforts ?? [];
            if (sessionEffort && !nextSupported.includes(sessionEffort)) {
              await agent.setReasoningEffort?.(null);
            }
          },
          pending: false,
          error: null,
          unresolved: !!agent.pendingCreate,
          loading: !!agent.pendingCreate,
          effectiveSupportedEfforts: activeEffectiveSupportedEfforts,
          modelDefaultEffort: activeModelDefaultEffort,
          sessionEffort,
          onChooseEffort: agent.setReasoningEffort,
          effortPending: false,
          effortError: null,
          hasReasoningModels,
        }
    : undefined;
  const composerAvailable = agent.conversationId
    ? !!available &&
      !!agent.snapshot &&
      !(agent.pendingModel && agent.modelError) &&
      (!agent.conversationModel || agent.conversationModel.data !== undefined)
    : !!available;
  const renderComposer = () => (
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
      selectionRevision={
        agent.conversationId && agent.conversationModel?.data !== undefined
          ? changingModel && switchingModel
            ? switchingModel.baseSelectionRevision + 1
            : (choice?.revision ?? 0)
          : undefined
      }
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
      onStop={stoppableTask ? () => void cancelTask(stoppableTask) : undefined}
      stopLabel={stoppableTask?.status === 'queued' && stoppableTask.canManageQueuedTask ? '撤销排队' : undefined}
      onSearch={agent.searchContext}
      onSearchCaptures={searchCaptures}
      onLoadTargetDocument={loadTargetDocument}
      currentDocument={currentDocument}
      currentCapture={currentCapture}
      initialCaptures={
        currentCaptures?.length
          ? currentCaptures.slice(0, 5).map(item => ({ id: item.id, title: item.title, revision: item.revision }))
          : currentCapture
            ? [{ id: currentCapture.id, title: currentCapture.title, revision: currentCapture.revision }]
            : undefined
      }
    />
  );
  return (
    <div
      className={cn(
        'cuelark-agent @container relative flex min-h-0 min-w-0 flex-1 flex-col bg-transparent text-kb-ink [html[data-platform=mobile]_&]:pb-[var(--mobile-keyboard-overlap,0px)] [html[data-platform=mobile][data-keyboard=open]_&]:pb-[max(var(--mobile-safe-bottom,0px),var(--mobile-keyboard-overlap,0px))] [&_svg]:shrink-0 [&_svg]:size-4',
        landing && 'overflow-y-auto pb-8 pt-[clamp(1rem,10vh,6rem)]',
      )}
    >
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
            <Button size="sm" variant="ghost" onClick={() => void cancelTask(activeWithdrawal.task)}>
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
              'mx-auto w-full min-w-0 max-w-3xl gap-3 px-4 pb-4 sm:px-6',
              !hasTimelineContent && 'flex min-h-full flex-col',
            )}
          >
            {agent.conversationId && !agent.snapshot && !hasTimelineContent ? (
              !agent.error && <AgentMessagesSkeleton />
            ) : hasTimelineContent ? (
              timelineEntries.map((entry, entryIndex) =>
                entry.kind === 'pending' ? (
                  <div
                    key={`pending:${entry.id}`}
                    data-row-key={entry.id}
                    className="mb-4 flex min-w-0 flex-col items-end gap-1"
                  >
                    <Message from="user" className="w-full">
                      <MessageContent
                        className={cn(
                          'whitespace-pre-wrap break-words [overflow-wrap:anywhere]',
                          entry.pending.status === 'sending' && 'opacity-80',
                        )}
                      >
                        {entry.pending.content}
                      </MessageContent>
                    </Message>
                    <SentReferences references={submissionReferences(entry.pending.options)} open={handleOpenWorkRef} />
                    {entry.pending.status === 'sending' || entry.pending.status === 'accepted' ? (
                      <>
                        <span role="status" className="sr-only">
                          {entry.pending.status === 'sending' ? '发送中…' : '已发送'}
                        </span>
                        {hasActiveRunningTask && !entry.pending.options?.steer ? (
                          <span title="等待当前任务完成后继续" className="inline-flex items-center text-kb-fg-faint">
                            <Clock aria-hidden className="size-3.5" />
                            <span className="sr-only">排队等待发送</span>
                          </span>
                        ) : entryIndex === timelineEntries.length - 1 ? (
                          <Spinner label="Agent 正在响应" className="mt-1 self-start text-kb-amber" />
                        ) : null}
                      </>
                    ) : (
                      <div className="flex items-center gap-2 text-xs text-kb-danger" role="status">
                        {entry.pending.status === 'rejected' ? '发送被拒绝，请检查后重新输入' : '发送结果未确认'}
                        {entry.pending.status === 'unconfirmed' && (
                          <button
                            type="button"
                            className="ml-2 underline"
                            onClick={() => void sendStaged(entry.pending.operationId)}
                          >
                            核实并重试
                          </button>
                        )}
                        {entry.pending.status === 'rejected' && (
                          <button
                            type="button"
                            className="ml-2 underline"
                            onClick={() => {
                              editRejected(entry.pending);
                            }}
                          >
                            编辑并重发
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ) : entry.kind === 'message' && entry.message.kind === 'compaction_summary' ? (
                  <CompactionSummaryDivider key={`msg:${entry.id}`} message={entry.message} />
                ) : entry.kind === 'message' ? (
                  <StandaloneMessageRow
                    key={`msg:${entry.id}`}
                    message={entry.message}
                    referencesByKey={referencesByKey}
                    isLatest={entryIndex === timelineEntries.length - 1}
                    onOpenWorkRef={handleOpenWorkRef}
                  />
                ) : (
                  <TaskRow
                    key={JSON.stringify([composerScope, entry.task.id])}
                    schedules={agent.schedulesByTask?.get(entry.task.id)}
                    changeSchedule={agent.changeSchedule}
                    task={entry.task}
                    triggerMessage={triggerMessages.get(entry.task.id)}
                    onOpenWorkspaceOutput={onOpenWorkspaceOutput ? handleOpenWorkspaceOutput : undefined}
                    onOpenWorkspaceFiles={onOpenWorkspaceFiles ? handleOpenWorkspaceFiles : undefined}
                    onOpenWorkspaceFile={onOpenWorkspaceFile ? handleOpenWorkspaceFile : undefined}
                    onOpenWorkspaceTrace={onOpenWorkspaceTrace ? handleOpenWorkspaceTrace : undefined}
                    onOpenWorkRef={handleOpenWorkRef}
                    references={agent.snapshot?.references}
                    focusedProposalId={focusTarget?.taskId === entry.task.id ? focusTarget.proposalId : undefined}
                    onOpenDelegatedTask={onOpenDelegatedTask ? handleOpenDelegatedTask : undefined}
                    activeDelegatedTask={
                      activeDelegatedTask?.taskId === entry.task.id ? activeDelegatedTask : undefined
                    }
                    onCancelDelegatedTask={agent.cancelDelegatedTask}
                    onRetryDelegatedTask={handleRetryDelegatedTask}
                    onModifyOutput={handleModifyOutput}
                    onInsertToDocument={onInsertToDocument ? handleInsertToDocument : undefined}
                    onCreatePageFromAnswer={onCreatePageFromAnswer ? handleCreatePageFromAnswer : undefined}
                    canReplaceSelection={Boolean(
                      hasActiveSelection ||
                        (entry.taskIndex === tasks.length - 1 &&
                          currentDocument?.id &&
                          selectionTriggerDocId === currentDocument.id &&
                          selectionOrigin &&
                          selectionOrigin.documentId === currentDocument.id &&
                          (!selectionOrigin.taskId || selectionOrigin.taskId === entry.task.id)),
                    )}
                    activeWorkspaceOutput={
                      activeWorkspaceOutput?.taskId === entry.task.id ? activeWorkspaceOutput : undefined
                    }
                    isLatest={entryIndex === timelineEntries.length - 1}
                    busy={agent.busy || entry.task.id === withdrawingTaskId}
                    cancel={cancelTask}
                    action={agent.taskAction}
                    material={agent.material}
                    pendingEdit={agent.pendingEdit}
                    proposalApi={agent.proposalApi}
                    approvalScope={agent.approvalScope}
                    refreshAfterWrite={agent.refreshAfterWrite}
                    beforeConfirm={beforeConfirm ? handleBeforeConfirm : undefined}
                    onRestartCapture={entry.task.workflow?.captureId ? handleRestartCapture : undefined}
                    onReadCaptureText={entry.task.workflow?.captureId ? handleReadCaptureText : undefined}
                    onAdjust={handleAdjust}
                  />
                ),
              )
            ) : (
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
                    {currentCapture
                      ? `已关联收集卡片「${currentCapture.title}」`
                      : `已关联页面「${currentDocument?.title}」`}
                  </p>
                )}
                <Suggestions aria-label="开始一个任务" className="max-w-full flex-wrap justify-center mask-none">
                  {suggestions.map(({ text, title, Icon }) => (
                    <Suggestion key={text} disabled={agent.busy} onClick={() => suggest(text)}>
                      <Icon aria-hidden className="size-3.5" />
                      {title}
                    </Suggestion>
                  ))}
                </Suggestions>
              </div>
            )}
          </ConversationContent>
        </Conversation>
      </div>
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
          {renderComposer()}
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
