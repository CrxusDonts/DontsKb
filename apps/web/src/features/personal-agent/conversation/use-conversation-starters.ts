import type { BackendComponents } from '@dontskb/api-client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { useBackendClient } from '../../../app/providers';
import { createCaptureApi } from '../../captures/capture-api';
import type { ArticleAction, TargetRefMeta } from '../composer/agent-draft-storage';
import { type AgentDelegatedTask, buildRetryDelegatedPrompt } from '../messages/delegated-task-meta';
import type { PersonalTask, WorkRef } from '../runtime/task-stream';
import type { usePersonalAgent } from '../runtime/use-personal-agent';
import type { AgentDocumentWorkflow, AgentSelection } from './agent-selection';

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

export interface ConversationStarterState {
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
}

export function useConversationStarters({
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
}: {
  backend: ReturnType<typeof useBackendClient>;
  agent: ReturnType<typeof usePersonalAgent>;
  tasks: PersonalTask[];
  composerScope: string;
  activeConversationKey: string;
  currentTask: PersonalTask | undefined;
  currentDocument?: { id: string; title: string; revision: number } | undefined;
  currentCapture?: { id: string; title: string; revision: number } | undefined;
  currentCaptures?: { id: string; title: string; revision: number }[] | undefined;
  selection?: AgentSelection | undefined;
  externalStarter?: ExternalStarterPayload | undefined;
  onExternalStarterConsumed?: (() => void) | undefined;
}) {
  const [approvalAdjustment, setApprovalAdjustment] = useState<{ taskId: string; goalRevision: number }>();
  const adjustingApproval =
    currentTask?.status === 'waiting_confirmation' &&
    !currentTask.workflow &&
    currentTask.id === approvalAdjustment?.taskId &&
    currentTask.goalRevision === approvalAdjustment.goalRevision;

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

  const [starter, setStarter] = useState<ConversationStarterState>();
  const [selectionTriggerDocId, setSelectionTriggerDocId] = useState<string | undefined>(undefined);
  const [selectionOrigin, setSelectionOrigin] = useState<{
    documentId: string;
    countAtSubmit: number;
    taskId?: string;
  } | null>(null);
  const selectionHandled = useRef<string | undefined>(undefined);
  const selectionSource = useRef<
    { id: string; document: { id: string; title: string; revision: number } | undefined } | undefined
  >(undefined);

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

  return {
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
  };
}
