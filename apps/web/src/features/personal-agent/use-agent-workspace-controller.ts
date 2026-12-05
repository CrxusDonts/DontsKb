import type { BackendComponents } from '@dontskb/api-client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { notify } from '../../ui/notifications';
import type { ExternalReviewHost } from './approval/review-host';
import type { ExternalStarterPayload } from './conversation/agent-conversation';
import { normalizeWorkspacePath } from './messages/execution-semantics';
import {
  buildConversationOverview,
  type OverviewOutputsTarget,
  type OverviewReviewTarget,
} from './overview/overview-summary';
import type { PersonalTask } from './runtime/task-stream';
import type { usePersonalAgent } from './runtime/use-personal-agent';
import { buildWorkspaceTaskData, taskHasWorkspaceContent } from './workspace/workspace-state';
import {
  matchesWorkspaceOutput,
  selectWorkspaceOutput,
  type WorkspaceOutputItem,
  type WorkspaceOutputSelection,
  type WorkspaceSelection,
  type WorkspaceTab,
} from './workspace/workspace-types';

export function useAgentWorkspaceController({
  agent,
  tasks,
  splitViewport,
}: {
  agent: ReturnType<typeof usePersonalAgent>;
  tasks: PersonalTask[];
  splitViewport: boolean;
}) {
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
      const deliverableMatch = ownerTask?.outputs.find(
        output =>
          output.relativePath === normalized ||
          output.fileName === normalized ||
          output.relativePath.endsWith(`/${normalized}`),
      );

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

  const handlePaneSelectTask = useCallback(
    (taskId: string) => {
      setSelectedTaskId(taskId);
      setSelection(null);
      if (activeReviewProposalId) {
        setActiveReviewProposalId(null);
        setExternalReviewReq(prev => ({ id: null, seq: prev.seq + 1 }));
      }
    },
    [activeReviewProposalId],
  );

  const handlePaneTabChange = useCallback(
    (tab: WorkspaceTab) => {
      setActiveTab(tab);
      if (tab !== 'outputs' && activeReviewProposalId) {
        setActiveReviewProposalId(null);
        setExternalReviewReq(prev => ({ id: null, seq: prev.seq + 1 }));
      }
    },
    [activeReviewProposalId],
  );

  const handlePaneSelectItem = useCallback(
    (next: WorkspaceSelection) => {
      setSelection(next);
      if (next.kind === 'output' && activeReviewProposalId) {
        setActiveReviewProposalId(null);
        setExternalReviewReq(prev => ({ id: null, seq: prev.seq + 1 }));
      }
    },
    [activeReviewProposalId],
  );

  const loadingWorkspace = shouldFetchWorkspace && workspaceRead?.key !== workspaceRefreshKey;
  const retryWorkspace =
    shouldFetchWorkspace && workspaceRead?.key === workspaceRefreshKey && workspaceRead.failed
      ? () => setWorkspaceAttempt(value => value + 1)
      : undefined;

  return {
    workspaceOpen,
    keepWorkspaceMounted,
    activeTab,
    selection,
    activeReviewProposalId,
    setReviewPortalTarget,
    externalStarter,
    setExternalStarter,
    scrollToTaskReq,
    workspaceStarterAfterClose,
    workspaceActionScope,
    visibleWorkspaceTasks,
    currentWorkspaceTask,
    overviewSummary,
    activeWorkspaceOutput,
    activeDelegatedTask,
    loadingWorkspace,
    retryWorkspace,
    externalReviewHost,
    closeWorkspace,
    openWorkspaceOutput,
    openWorkspaceFiles,
    openWorkspaceTerminal,
    openWorkspaceTrace,
    openOverviewOutputsOrFiles,
    openDelegatedTask,
    openWorkspaceFile,
    handleOpenProposalFromWorkspace,
    openOverviewReview,
    handleArticleAction,
    handleModifyWorkspaceOutput,
    handleLocateTask,
    handlePrefillDelegatedPrompt,
    handlePaneSelectTask,
    handlePaneTabChange,
    handlePaneSelectItem,
  };
}
