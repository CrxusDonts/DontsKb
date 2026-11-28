import type { BackendComponents } from '@dontskb/api-client';
import { Button } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import {
  ArrowDown,
  Clock,
  FileText,
  Inbox,
  Lightbulb,
  ListChecks,
  LoaderCircle,
  PenLine,
  Search,
  Sparkles,
  SpellCheck,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../../app/providers';
import { createAssetApi } from '../../assets/asset-api';
import { createCaptureApi } from '../../captures/capture-api';
import { createDocumentApi } from '../../documents/use-document';
import type { AgentInsertMode } from '../../editor/selection/ask-agent-context';
import { type ExternalReviewHost, ReviewHost } from '../approval/review-host';
import { AgentComposer, type SendOptions } from '../composer/agent-composer';
import {
  type AgentDraft,
  type ArticleAction,
  agentDraftKey,
  copyAgentDraftSnapshot,
  readAgentDraft,
  resolveModelSettingsHref,
  type TargetRefMeta,
  writeAgentDraft,
} from '../composer/agent-draft-storage';
import { groupModelChoices } from '../composer/agent-model-control';
import { AgentPresenceSpark } from '../messages/agent-presence-spark';
import { MaterialViewer } from '../messages/material-viewer';
import { StandaloneMessageRow } from '../messages/standalone-message';
import { TaskRow } from '../messages/task-row';
import {
  clearFrozenRequest,
  type PendingMessage,
  pendingStorageScope,
  readPendingMessages,
  removePendingMessage,
  writePendingMessage,
} from '../runtime/pending-messages';
import {
  type ConversationMessage,
  type PersonalTask,
  type WorkRef,
  type WorkRefSummary,
  workRefKey,
} from '../runtime/task-stream';
import type { usePersonalAgent } from '../runtime/use-personal-agent';
import { AgentMessagesSkeleton } from './agent-route-loading';
import type { AgentDocumentWorkflow, AgentSelection } from './agent-selection';
import type { ConversationFocusTarget } from './conversation-location';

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
  embeddedReview?: boolean;
  externalReviewHost?: ExternalReviewHost | undefined;
  onOpenWorkspaceOutput?: ((taskId: string, outputId: string) => void) | undefined;
  onOpenWorkspaceFiles?: ((taskId: string) => void) | undefined;
  onOpenWorkspaceFile?: ((taskId: string, filePath: string) => void) | undefined;
  onOpenProposalReview?: ((proposalId: string) => void) | undefined;
  activeWorkspaceOutputId?: string | null | undefined;
  scrollToTaskRequest?: { taskId: string; seq: number } | null | undefined;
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
  return (
    <ReviewHost
      embedded={props.embeddedReview}
      externalHost={props.externalReviewHost}
      scope={JSON.stringify([props.agent.origin, props.agent.owner, props.agent.conversationId])}
    >
      <AgentConversationContent {...props} />
    </ReviewHost>
  );
}

function AgentConversationContent({
  layout = 'panel',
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
  onOpenProposalReview,
  activeWorkspaceOutputId,
  scrollToTaskRequest,
  externalStarter,
  onExternalStarterConsumed,
}: AgentConversationProps) {
  const backend = useBackendClient();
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
  const [pendingByScope, setPendingByScope] = useState<Record<string, PendingMessage[]>>({});
  const pendingRef = useRef(pendingByScope);
  function pendingFor(scope: string): PendingMessage[] {
    if (!(scope in pendingRef.current)) {
      pendingRef.current = { ...pendingRef.current, [scope]: readPendingMessages(scope) };
    }
    return pendingRef.current[scope]!;
  }
  function changePending(scope: string, update: (entries: PendingMessage[]) => PendingMessage[]) {
    const before = pendingFor(scope);
    const next = update(before);
    for (const item of next) {
      const previous = before.find(value => value.operationId === item.operationId);
      if (!previous || JSON.stringify(previous) !== JSON.stringify(item)) writePendingMessage(scope, item);
    }
    for (const item of before) {
      if (!next.some(value => value.operationId === item.operationId)) removePendingMessage(scope, item.operationId);
    }
    pendingRef.current = { ...pendingRef.current, [scope]: next };
    setPendingByScope(pendingRef.current);
  }
  useEffect(() => {
    const refresh = (event: StorageEvent) => {
      if (event.key === null) {
        pendingRef.current = {};
      } else {
        const changedScope = pendingStorageScope(event.key);
        if (changedScope === null) return;
        const next = { ...pendingRef.current };
        delete next[changedScope];
        pendingRef.current = next;
      }
      setPendingByScope(pendingRef.current);
    };
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, [composerScope]);
  const pendingMessages = pendingFor(composerScope);
  const messages = agent.snapshot?.messages ?? [];
  const observedOperations = new Set(
    messages.flatMap(message => {
      const operation = 'operationId' in message ? message.operationId : undefined;
      return message.role === 'user' && typeof operation === 'string' ? [operation] : [];
    }),
  );
  const visiblePending = pendingMessages.filter(item => !observedOperations.has(item.operationId));
  useEffect(() => {
    if (!pendingMessages.some(item => observedOperations.has(item.operationId))) return;
    try {
      for (const item of pendingMessages)
        if (observedOperations.has(item.operationId)) clearFrozenRequest(composerScope, item.operationId);
      changePending(composerScope, items => items.filter(item => !observedOperations.has(item.operationId)));
    } catch {
      /* An observed message remains hidden even if storage is unavailable. */
    }
  }, [composerScope, agent.snapshot?.messages, pendingByScope]);
  const standaloneMessages = useMemo(() => {
    const triggerIds = new Set(tasks.map(task => task.triggerMessageId).filter(Boolean));
    const taskIds = new Set(tasks.map(task => task.id));
    return messages.filter(msg => !(msg.linkedTaskId && taskIds.has(msg.linkedTaskId)) && !triggerIds.has(msg.id));
  }, [agent.snapshot?.messages, tasks]);
  const referencesByKey = useMemo(() => {
    const map = new Map<string, WorkRefSummary>();
    for (const summary of agent.snapshot?.references ?? []) {
      map.set(workRefKey(summary.ref), summary);
    }
    for (const task of tasks) {
      if (task.sourceRef) {
        const key = workRefKey(task.sourceRef.ref);
        if (!map.has(key)) map.set(key, task.sourceRef);
      }
      for (const output of task.workspaceOutputs ?? []) {
        const ref: WorkRef = {
          refType: 'output',
          sourceTaskId: task.id,
          outputId: output.id,
          version: output.version ?? 1,
          sha256: output.sha256,
          relativePath: output.relativePath,
        };
        const key = workRefKey(ref);
        if (!map.has(key)) {
          map.set(key, {
            ref,
            title: output.fileName,
            versionLabel: `v${output.version ?? 1}`,
            status: output.role,
            sourceTaskId: task.id,
            goalRevision: task.goalRevision,
            touchedAt: output.updatedAt,
          });
        }
      }
      for (const delivery of task.deliveries ?? []) {
        if (delivery.ref) {
          const key = workRefKey(delivery.ref);
          if (!map.has(key)) {
            map.set(key, {
              ref: delivery.ref,
              title: delivery.label,
              versionLabel: delivery.ref.refType === 'output' ? `v${delivery.ref.version}` : null,
              status: delivery.status,
              sourceTaskId: task.id,
              goalRevision: task.goalRevision,
              touchedAt: task.updatedAt,
            });
          }
        }
      }
    }
    return map;
  }, [agent.snapshot?.references, tasks]);
  const timelineEntries = useMemo(() => {
    type Entry =
      | { kind: 'task'; id: string; time: number; rank: number; order: number; task: PersonalTask; taskIndex: number }
      | { kind: 'message'; id: string; time: number; rank: number; order: number; message: ConversationMessage }
      | { kind: 'pending'; id: string; time: number; rank: number; order: number; pending: PendingMessage };
    const entries: Entry[] = [
      ...visiblePending.map((pending, index) => ({
        kind: 'pending' as const,
        id: pending.operationId,
        time: Date.parse(pending.createdAt),
        rank: 0,
        order: index,
        pending,
      })),
      ...tasks.map((task, index) => {
        const parsed = Date.parse(task.createdAt);
        return {
          kind: 'task' as const,
          id: task.id,
          time: Number.isFinite(parsed) ? parsed : index,
          rank: 1,
          order: index,
          task,
          taskIndex: index,
        };
      }),
      ...standaloneMessages.map((message, index) => {
        const parsed = Date.parse(message.createdAt);
        return {
          kind: 'message' as const,
          id: message.id,
          time: Number.isFinite(parsed) ? parsed : tasks.length + index,
          rank: message.role === 'user' ? 0 : 2,
          order: index,
          message,
        };
      }),
    ];
    entries.sort((a, b) => a.time - b.time || a.rank - b.rank || a.order - b.order);
    return entries;
  }, [tasks, standaloneMessages, visiblePending]);
  const hasTimelineContent = timelineEntries.length > 0;
  const [openedMaterialRef, setOpenedMaterialRef] = useState<{ taskId: string; materialId: string } | null>(null);
  const available = agent.catalog?.data?.items.some(model => model.enabled && !model.archived) || false;
  const currentTask =
    tasks.find(task => task.status === 'running' || task.status === 'stopping') ??
    tasks.find(task => task.status === 'waiting_confirmation');
  const activeComposerTask =
    currentTask && (currentTask.status === 'running' || currentTask.status === 'stopping') && !currentTask.workflow
      ? currentTask
      : undefined;
  const hasActiveRunningTask = Boolean(currentTask);
  const stoppableTask = currentTask ?? tasks.find(task => task.status === 'queued');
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
  const [starter, setStarter] = useState<{
    id: string;
    text: string;
    prompt?: string | undefined;
    selection?: boolean;
    append?: boolean;
    document?: { id: string; title: string; revision?: number | undefined } | undefined;
    captures?: { id: string; title: string; revision?: number | undefined }[] | undefined;
    workflow?: AgentDocumentWorkflow | undefined;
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
  const creating = useRef(false);
  const scroll = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const returning = useRef(false);
  const content = useRef<HTMLDivElement>(null);
  const [away, setAway] = useState(false);
  const located = useRef<string | undefined>(undefined);
  const alignedTarget = useRef<HTMLElement | null>(null);
  const cotAnchorRef = useRef<{ el: Element; top: number; until: number } | null>(null);
  const wantsLocation = !!focusTarget && focusTarget.conversationId === agent.conversationId;
  const snapshotReady = wantsLocation && agent.snapshot?.conversation.id === focusTarget.conversationId;
  const targetTask = snapshotReady ? tasks.find(task => task.id === focusTarget.taskId) : undefined;
  const targetProposal = targetTask?.proposals.find(item => item.id === focusTarget?.proposalId);
  const locationNotice = !wantsLocation
    ? null
    : !snapshotReady
      ? agent.error
        ? '无法读取目标会话，请重新同步。'
        : '正在定位…'
      : !targetTask
        ? '这个任务已不可用，请查看会话中的最新记录。'
        : focusTarget.proposalId && !targetProposal
          ? '这项审批已不可用，请查看任务中的最新记录。'
          : focusTarget.proposalId && (targetProposal?.status === 'executing' || targetProposal?.status === 'unknown')
            ? '这项操作正在执行或核实，请查看原记录。'
            : focusTarget.proposalId && targetProposal?.status !== 'pending'
              ? '这项审批已处理，已定位到原记录。'
              : null;
  useEffect(() => {
    follow.current = !wantsLocation;
    setAway(wantsLocation);
    returning.current = false;
    if (!wantsLocation && scroll.current) {
      scroll.current.scrollTo?.({ top: hasTimelineContent ? scroll.current.scrollHeight : 0 });
    }
  }, [agent.conversationId, wantsLocation]);
  useEffect(() => {
    located.current = undefined;
    alignedTarget.current = null;
  }, [agent.conversationId, focusTarget?.requestKey]);
  useEffect(() => {
    if (
      !focusTarget ||
      !snapshotReady ||
      !targetTask ||
      (focusTarget.proposalId && !targetProposal) ||
      located.current === focusTarget.requestKey
    )
      return;
    let frame = 0;
    const tryFocus = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (
          document.querySelector(
            '[data-slot="sheet-content"][data-state="open"], [data-slot="dropdown-menu-content"][data-state="open"]',
          )
        )
          return;
        // Select only within this conversation and task; never activate a write action.
        const row = Array.from(content.current?.querySelectorAll<HTMLElement>('[data-row-key]') ?? []).find(
          node => node.dataset.rowKey === focusTarget.taskId,
        );
        const element = focusTarget.proposalId
          ? Array.from(row?.querySelectorAll<HTMLElement>('[data-proposal-id]') ?? []).find(
              node => node.dataset.proposalId === focusTarget.proposalId,
            )
          : row;
        if (!element || element.closest('[inert]') || element.dataset.locationReady === 'false') return;
        follow.current = false;
        returning.current = false;
        setAway(true);
        element.dataset.locationFocus = 'true';
        element.focus({ preventScroll: true });
        element.scrollIntoView({ block: 'start', behavior: 'instant' });
        if (document.activeElement === element) {
          alignedTarget.current = element;
          located.current = focusTarget.requestKey;
          observer.disconnect();
        }
      });
    };
    const observer = new MutationObserver(tryFocus);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['inert', 'data-state', 'data-location-ready'],
    });
    tryFocus();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [focusTarget, snapshotReady, agent.snapshot]);
  const timelineCountRef = useRef(timelineEntries.length);
  timelineCountRef.current = timelineEntries.length;
  useEffect(() => {
    if (follow.current && !wantsLocation && scroll.current) {
      scroll.current.scrollTop = hasTimelineContent ? scroll.current.scrollHeight : 0;
    }
  }, [agent.snapshot, wantsLocation, hasTimelineContent]);
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined' || !content.current) return;
    const observer = new ResizeObserver(() => {
      if (follow.current && timelineCountRef.current > 0 && scroll.current) {
        scroll.current.scrollTop = scroll.current.scrollHeight;
      } else if (cotAnchorRef.current && scroll.current) {
        const anchor = cotAnchorRef.current;
        if (!anchor.el.isConnected || Date.now() > anchor.until) {
          cotAnchorRef.current = null;
        } else {
          const delta = anchor.el.getBoundingClientRect().top - anchor.top;
          if (Math.abs(delta) > 1) {
            scroll.current.scrollTop += delta;
          }
        }
      }
      const target = alignedTarget.current;
      const viewport = scroll.current;
      if (!target || !viewport || !target.isConnected || document.activeElement !== target) return;
      const bounds = target.getBoundingClientRect();
      const view = viewport.getBoundingClientRect();
      if (!view.height || bounds.height > view.height) return;
      if (bounds.bottom > view.bottom) viewport.scrollTop += Math.ceil(bounds.bottom - view.bottom);
      else if (bounds.top < view.top) viewport.scrollTop += Math.floor(bounds.top - view.top);
    });
    observer.observe(content.current);
    if (scroll.current) observer.observe(scroll.current);
    return () => observer.disconnect();
  }, []);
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
  const handledScrollSeq = useRef<number>(0);
  useEffect(() => {
    if (!scrollToTaskRequest || handledScrollSeq.current === scrollToTaskRequest.seq) return;
    const row = Array.from(content.current?.querySelectorAll<HTMLElement>('[data-row-key]') ?? []).find(
      node => node.dataset.rowKey === scrollToTaskRequest.taskId,
    );
    if (!row) return;
    handledScrollSeq.current = scrollToTaskRequest.seq;
    alignedTarget.current = null;
    follow.current = false;
    returning.current = false;
    setAway(true);
    row.scrollIntoView?.({
      block: 'start',
      behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  }, [scrollToTaskRequest, tasks.length]);
  const isEmptyState = !hasTimelineContent && (!agent.conversationId || !!agent.snapshot);
  const isHeroLayout = layout === 'page' && isEmptyState;
  const restoreComposerFocus = useRef(false);
  const lastComposerScope = useRef(composerScope);
  if (lastComposerScope.current !== composerScope) {
    const active = document.activeElement;
    if (active instanceof HTMLTextAreaElement && active.getAttribute('aria-label') === '给 Agent 发送消息')
      restoreComposerFocus.current = true;
    lastComposerScope.current = composerScope;
  }
  const [draftSyncSeq, setDraftSyncSeq] = useState(0);
  const [draftSendingConversationId, setDraftSendingConversationId] = useState<string | null>(null);
  const baseComposerScope = JSON.stringify([agent.origin, agent.owner]);
  const composerSessionRef = useRef<{
    baseScope: string;
    conversationId: string | null;
    createdId: string | null;
    seq: number;
  }>({
    baseScope: baseComposerScope,
    conversationId: agent.conversationId ?? null,
    createdId: null,
    seq: 0,
  });
  const currentConversationId = agent.conversationId ?? null;
  if (composerSessionRef.current.baseScope !== baseComposerScope) {
    composerSessionRef.current = {
      baseScope: baseComposerScope,
      conversationId: currentConversationId,
      createdId: null,
      seq: composerSessionRef.current.seq + 1,
    };
  } else if (composerSessionRef.current.conversationId !== currentConversationId) {
    const isNewToCreated =
      composerSessionRef.current.conversationId === null &&
      currentConversationId !== null &&
      (creating.current ||
        composerSessionRef.current.createdId === currentConversationId ||
        draftSendingConversationId === currentConversationId);
    if (isNewToCreated) {
      composerSessionRef.current.conversationId = currentConversationId;
      composerSessionRef.current.createdId = null;
    } else {
      composerSessionRef.current = {
        baseScope: baseComposerScope,
        conversationId: currentConversationId,
        createdId: null,
        seq: composerSessionRef.current.seq + 1,
      };
    }
  }
  const composerSessionKey = `${baseComposerScope}:${composerSessionRef.current.seq}`;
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
  async function sendFromDraftConversation(
    operationId: string,
    goal: string,
    options?: SendOptions,
  ): Promise<boolean | 'rejected'> {
    if (agent.conversationId) return agent.send(operationId, goal, options);
    if (creating.current) return false;
    creating.current = true;
    let createdId: string | undefined;
    try {
      const effectiveSelection = agent.pendingCreate ? agent.pendingCreate.initialModelSelection : initialSelection;
      createdId = await agent.create(effectiveSelection);
    } finally {
      creating.current = false;
    }
    if (!createdId) {
      const stillPendingCreate = agent.hasPendingCreate ? agent.hasPendingCreate() : !!agent.pendingCreate;
      return stillPendingCreate ? false : 'rejected';
    }
    if (composerSessionRef.current.conversationId === null) {
      composerSessionRef.current.createdId = createdId;
    }
    const nextScope = JSON.stringify([agent.origin, agent.owner, createdId]);
    try {
      const existingDraft = localStorage.getItem(agentDraftKey(nextScope));
      if (!existingDraft) copyAgentDraftSnapshot(composerScope, nextScope);
    } catch {
      /* The original draft remains available. */
    }
    try {
      const source = pendingFor(composerScope).find(item => item.operationId === operationId);
      if (source) {
        changePending(nextScope, items =>
          items.some(item => item.operationId === operationId) ? items : [...items, source],
        );
        changePending(composerScope, items => items.filter(item => item.operationId !== operationId));
      }
    } catch {
      return false;
    }
    setDraftSendingConversationId(createdId);
    setDraftSyncSeq(value => value + 1);
    const nextOptions = options ? { ...options, expectedSelectionRevision: undefined } : undefined;
    let outcome: boolean | 'rejected' = false;
    try {
      outcome = await agent.send(operationId, goal, nextOptions, createdId);
    } catch {
      outcome = false;
    } finally {
      setDraftSendingConversationId(prev => (prev === createdId ? null : prev));
    }
    setDraftSyncSeq(value => value + 1);
    return outcome;
  }
  const onOpenWorkspaceOutputRef = useRef(onOpenWorkspaceOutput);
  onOpenWorkspaceOutputRef.current = onOpenWorkspaceOutput;
  const onOpenWorkspaceFilesRef = useRef(onOpenWorkspaceFiles);
  onOpenWorkspaceFilesRef.current = onOpenWorkspaceFiles;
  const onOpenWorkspaceFileRef = useRef(onOpenWorkspaceFile);
  onOpenWorkspaceFileRef.current = onOpenWorkspaceFile;
  const onOpenProposalReviewRef = useRef(onOpenProposalReview);
  onOpenProposalReviewRef.current = onOpenProposalReview;
  const onInsertToDocumentRef = useRef(onInsertToDocument);
  onInsertToDocumentRef.current = onInsertToDocument;
  const onCreatePageFromAnswerRef = useRef(onCreatePageFromAnswer);
  onCreatePageFromAnswerRef.current = onCreatePageFromAnswer;
  const beforeConfirmRef = useRef(beforeConfirm);
  beforeConfirmRef.current = beforeConfirm;
  const handleOpenWorkspaceOutput = useCallback((taskId: string, outputId: string) => {
    onOpenWorkspaceOutputRef.current?.(taskId, outputId);
  }, []);
  const handleOpenWorkspaceFiles = useCallback((taskId: string) => {
    onOpenWorkspaceFilesRef.current?.(taskId);
  }, []);
  const handleOpenWorkspaceFile = useCallback((taskId: string, filePath: string) => {
    onOpenWorkspaceFileRef.current?.(taskId, filePath);
  }, []);
  const handleOpenWorkRef = useCallback((ref: WorkRef) => {
    switch (ref.refType) {
      case 'output':
        onOpenWorkspaceOutputRef.current?.(ref.sourceTaskId, ref.outputId);
        return;
      case 'material':
        setOpenedMaterialRef({ taskId: ref.sourceTaskId, materialId: ref.materialId });
        return;
      case 'document':
        window.location.assign(`/documents/${encodeURIComponent(ref.documentId)}`);
        return;
      case 'capture':
        window.location.assign(`/captures/${encodeURIComponent(ref.captureId)}`);
        return;
      case 'proposal':
        if (onOpenProposalReviewRef.current) {
          onOpenProposalReviewRef.current(ref.proposalId);
        } else {
          const el = Array.from(content.current?.querySelectorAll<HTMLElement>('[data-proposal-id]') ?? []).find(
            node => node.dataset.proposalId === ref.proposalId,
          );
          el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
        return;
      case 'task': {
        const row = Array.from(content.current?.querySelectorAll<HTMLElement>('[data-row-key]') ?? []).find(
          node => node.dataset.rowKey === ref.taskId,
        );
        row?.scrollIntoView({ block: 'start', behavior: 'smooth' });
        return;
      }
    }
  }, []);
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
  const handleAdjust = useCallback((text: string) => {
    const currentConversationId = latestConversationIdRef.current;
    if (currentConversationId) {
      setStarter({ id: crypto.randomUUID(), conversationId: currentConversationId, text, append: true });
    }
  }, []);
  const heroSuggestions = currentCaptures?.length
    ? [
        {
          text: `综合这 ${currentCaptures.length} 张收集卡片，提炼核心要点并起草一篇新文章`,
          title: `整合 ${currentCaptures.length} 张卡片`,
          description: '提炼核心要点并起草一篇新文章',
          Icon: FileText,
        },
        {
          text: '梳理这些碎片的共同主题，并建议关联到哪些已有页面',
          title: '梳理共同主题',
          description: '发现关联线索并推荐归档页面',
          Icon: ListChecks,
        },
      ]
    : currentCapture
      ? [
          {
            text: '总结这张卡片的核心要点',
            title: '总结核心要点',
            description: '提炼关键论点、事实与结构化摘要',
            Icon: FileText,
          },
          {
            text: '在知识库中检索与这张卡片相关的笔记',
            title: '检索相关笔记',
            description: '查找已有文章与上下文关联线索',
            Icon: Search,
          },
          {
            text: '围绕这张卡片起草一篇文章',
            title: '起草一篇文章',
            description: '结合卡片内容生成完整文章草稿',
            Icon: Sparkles,
          },
          {
            text: '提取这张卡片里的行动项与待办',
            title: '提取行动项',
            description: '整理可执行步骤与后续计划',
            Icon: ListChecks,
          },
        ]
      : currentDocument
        ? [
            {
              text: '总结这个页面',
              title: '总结当前页面',
              description: '快速提炼核心论点与关键结论',
              Icon: FileText,
            },
            {
              text: '检查这篇文章的错别字',
              title: '校对错别字',
              description: '排查语病、错字与表达细节',
              Icon: SpellCheck,
            },
            {
              text: '整理这篇文章的要点',
              title: '提炼文章要点',
              description: '梳理结构化大纲与重点摘录',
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
              text: '解释一个概念',
              title: '拆解一个概念',
              Icon: Lightbulb,
            },
            {
              text: '帮我起草一篇结构清晰的笔记',
              title: '起草一篇笔记',
              Icon: PenLine,
            },
          ];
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
        }
      : {
          label: selectedInitialProfile?.name ?? '选择模型',
          selectedId: selectedInitialProfile?.id,
          groups: modelGroups,
          onChoose: async (id: string) => {
            setInitialModel(id);
          },
          pending: false,
          error: null,
          unresolved: !!agent.pendingCreate,
          loading: !!agent.pendingCreate,
        }
    : undefined;
  const composerAvailable = agent.conversationId
    ? !!available &&
      !!agent.snapshot &&
      !(agent.pendingModel && agent.modelError) &&
      (!agent.conversationModel || agent.conversationModel.data !== undefined)
    : !!available;
  function stageMessage(
    operationId: string,
    content: string,
    options?: SendOptions,
    draft?: AgentDraft,
    hadFocus?: boolean,
  ): boolean {
    if (!agent.owner) return false;
    if (hadFocus) restoreComposerFocus.current = true;
    try {
      changePending(composerScope, entries =>
        entries.some(item => item.operationId === operationId)
          ? entries
          : [
              ...entries,
              { operationId, content, options, draft, status: 'sending', createdAt: new Date().toISOString() },
            ],
      );
      return true;
    } catch {
      return false;
    }
  }
  async function sendStaged(operationId: string, content: string, options?: SendOptions) {
    const sourceScope = composerScope;
    try {
      changePending(sourceScope, entries =>
        entries.map(item => (item.operationId === operationId ? { ...item, status: 'sending' } : item)),
      );
    } catch {
      return false;
    }
    let outcome: boolean | 'rejected';
    try {
      outcome = agent.conversationId
        ? await agent.send(operationId, content, options)
        : await sendFromDraftConversation(operationId, content, options);
    } catch {
      outcome = false;
    }
    const destinations = Object.keys(pendingRef.current).filter(scope => {
      try {
        const [origin, owner] = JSON.parse(scope) as [string, string];
        return (
          origin === agent.origin &&
          owner === agent.owner &&
          pendingFor(scope).some(item => item.operationId === operationId)
        );
      } catch {
        return false;
      }
    });
    for (const scope of new Set([sourceScope, ...destinations])) {
      try {
        changePending(scope, entries =>
          entries.map(item =>
            item.operationId === operationId
              ? { ...item, status: outcome === true ? 'accepted' : outcome === 'rejected' ? 'rejected' : 'unconfirmed' }
              : item,
          ),
        );
      } catch {
        /* Keep the previously saved pending operation. */
      }
    }
    return outcome;
  }
  const renderComposer = (presentation: 'docked' | 'hero') => (
    <AgentComposer
      key={composerSessionKey}
      scope={composerScope}
      presentation={presentation}
      draftSyncSeq={draftSyncSeq}
      externalSending={!!agent.conversationId && draftSendingConversationId === agent.conversationId}
      running={running}
      available={composerAvailable}
      busy={agent.busy}
      onStage={stageMessage}
      concurrentSend={!!agent.conversationId}
      restoreFocus={restoreComposerFocus.current}
      onFocusRestored={() => {
        restoreComposerFocus.current = false;
      }}
      onSend={sendStaged}
      skillsApi={agent.owner ? agent.skillsApi : undefined}
      skillsScope={initialScope}
      assetApi={assetApi}
      activeTask={activeComposerTask}
      modelName={modelLabel}
      selectionRevision={
        agent.conversationId && agent.conversationModel?.data !== undefined
          ? changingModel && switchingModel
            ? switchingModel.baseSelectionRevision + 1
            : (choice?.revision ?? 0)
          : undefined
      }
      modelChoice={composerModelChoice}
      starter={
        starter?.conversationId === activeConversationKey && (!starter.scope || starter.scope === composerScope)
          ? starter
          : undefined
      }
      onSelectionTaskSubmitted={(_operationId, documentId) => {
        setSelectionOrigin({ documentId, countAtSubmit: tasks.length });
      }}
      onStarterConsumed={() => {
        if (starter?.workflow?.type === 'organize_capture') creating.current = false;
        if (starter?.selection) onSelectionConsumed?.();
        setStarter(undefined);
      }}
      onStop={
        stoppableTask && ['running', 'stopping', 'queued', 'waiting_confirmation'].includes(stoppableTask.status)
          ? () => void agent.cancel(stoppableTask.id)
          : undefined
      }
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
        'relative flex min-h-0 min-w-0 flex-1 flex-col text-kb-fg [html[data-platform=mobile]_&]:pb-[max(var(--mobile-safe-bottom,0px),var(--mobile-keyboard-overlap,0px))] [&_svg]:shrink-0 [&_svg]:size-4',
        layout === 'page' ? 'bg-kb-paper' : 'bg-kb-panel',
      )}
    >
      {locationNotice && !(agent.error && !snapshotReady) && (
        <div
          role="status"
          className="mx-3 mt-2 flex items-center gap-2 rounded-kb-control bg-kb-subtle/80 px-3 py-2 text-xs text-kb-fg-muted sm:mx-4"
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
          className="mx-3 mt-2 flex items-center gap-2 rounded-kb-control bg-kb-danger-tint px-3 py-2 text-xs text-kb-fg sm:mx-4"
        >
          <span className="flex-1">{agent.error}</span>
          <Button size="sm" variant="secondary" onClick={agent.retry}>
            重试
          </Button>
        </div>
      )}
      {!available && !agent.catalog?.isPending && (
        <div
          role="status"
          className="mx-3 mt-2 flex flex-wrap items-center gap-1.5 rounded-kb-control bg-kb-warning-tint px-3 py-2 text-xs text-kb-fg sm:mx-4"
        >
          <span className="mr-auto">模型尚未就绪，输入会保留在本机。</span>
          <Button size="sm" variant="ghost" asChild>
            <a href={resolveModelSettingsHref()}>配置模型服务</a>
          </Button>
          <Button size="sm" variant="ghost" onClick={() => void agent.catalog.refetch()}>
            重新检查模型
          </Button>
        </div>
      )}
      <div className="relative flex min-h-0 flex-1 flex-col">
        {agent.connected === false && agent.snapshot && !agent.error && (
          <div
            role="status"
            aria-label="正在连接对话"
            title="正在重新连接对话…"
            className="pointer-events-none absolute top-2 right-3 z-10 inline-flex items-center gap-1.5 rounded-full border border-kb-line bg-kb-surface/90 px-2.5 py-1 text-[11px] text-kb-fg-muted shadow-kb-card backdrop-blur-sm"
          >
            <span aria-hidden className="size-1.5 rounded-full bg-kb-accent motion-safe:animate-pulse" />
            <LoaderCircle aria-hidden className="size-3 animate-spin motion-reduce:animate-none" />
            <span className="sr-only">正在连接…</span>
          </div>
        )}
        <div
          ref={scroll}
          role="log"
          aria-label="Agent 对话"
          className={cn('min-h-0 flex-1 overflow-y-auto px-4', isHeroLayout ? 'py-4 sm:px-6' : 'pt-5 pb-16')}
          onClickCapture={event => {
            const trigger =
              event.target instanceof Element ? event.target.closest('summary, [data-cot-trigger]') : null;
            if (trigger) {
              alignedTarget.current = null;
              const isExpanding =
                trigger.getAttribute('aria-expanded') === 'false' ||
                (trigger.tagName === 'SUMMARY' && !trigger.parentElement?.hasAttribute('open'));
              cotAnchorRef.current = {
                el: trigger,
                top: trigger.getBoundingClientRect().top,
                until: Date.now() + 400,
              };
              const viewport = scroll.current;
              const nearBottom = viewport
                ? viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight <= 140
                : false;
              if (isExpanding || !nearBottom) {
                follow.current = false;
                returning.current = false;
                setAway(true);
              }
            }
          }}
          onWheel={() => {
            alignedTarget.current = null;
            cotAnchorRef.current = null;
            returning.current = false;
          }}
          onPointerDown={() => {
            alignedTarget.current = null;
          }}
          onTouchStart={() => {
            alignedTarget.current = null;
            cotAnchorRef.current = null;
            returning.current = false;
          }}
          onKeyDown={e => {
            if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(e.key)) {
              alignedTarget.current = null;
              cotAnchorRef.current = null;
            }
            if (['ArrowUp', 'PageUp', 'Home'].includes(e.key)) returning.current = false;
          }}
          onScroll={e => {
            const el = e.currentTarget;
            const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
            if (returning.current && distanceFromBottom >= 140) return;
            returning.current = false;
            follow.current = !wantsLocation && distanceFromBottom <= 140;
            setAway(!follow.current);
          }}
        >
          <div
            ref={content}
            className={
              hasTimelineContent || (agent.conversationId && !agent.snapshot) ? undefined : 'flex min-h-full flex-col'
            }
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
                    <p
                      className={cn(
                        'm-0 max-w-[82%] whitespace-pre-wrap break-words rounded-[20px] bg-kb-subtle px-4 py-2.5 text-[14.5px] leading-[1.65] text-kb-fg transition-opacity duration-200',
                        entry.pending.status === 'sending' && 'opacity-80',
                      )}
                    >
                      {entry.pending.content}
                    </p>
                    {entry.pending.status === 'sending' || entry.pending.status === 'accepted' ? (
                      <>
                        <span role="status" className="sr-only">
                          {entry.pending.status === 'sending' ? '发送中…' : '已发送'}
                        </span>
                        {hasActiveRunningTask ? (
                          <span title="等待当前任务完成后继续" className="inline-flex items-center text-kb-fg-faint">
                            <Clock aria-hidden className="size-3.5" />
                            <span className="sr-only">排队等待发送</span>
                          </span>
                        ) : entryIndex === timelineEntries.length - 1 ? (
                          <AgentPresenceSpark className="mt-1 self-start" />
                        ) : null}
                      </>
                    ) : (
                      <div className="flex items-center gap-2 text-xs text-kb-danger" role="status">
                        {entry.pending.status === 'rejected' ? '发送被拒绝，请检查后重新输入' : '发送结果未确认'}
                        {entry.pending.status === 'unconfirmed' && (
                          <button
                            type="button"
                            className="ml-2 underline"
                            onClick={() =>
                              void sendStaged(entry.pending.operationId, entry.pending.content, entry.pending.options)
                            }
                          >
                            核实并重试
                          </button>
                        )}
                        {entry.pending.status === 'rejected' && (
                          <button
                            type="button"
                            className="ml-2 underline"
                            onClick={() => {
                              const current = readAgentDraft(composerScope);
                              if (current.text.trim() || current.operationId || current.options?.outputContext) return;
                              const { operationId: _operationId, ...editable } = entry.pending.draft ?? {
                                text: entry.pending.content,
                                options: entry.pending.options,
                              };
                              try {
                                clearFrozenRequest(composerScope, entry.id);
                                writeAgentDraft(composerScope, editable);
                                changePending(composerScope, items =>
                                  items.filter(item => item.operationId !== entry.id),
                                );
                                setDraftSyncSeq(value => value + 1);
                              } catch {
                                /* Keep the rejected message for recovery. */
                              }
                            }}
                          >
                            编辑并重发
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ) : entry.kind === 'message' ? (
                  <div key={`msg:${entry.id}`}>
                    <StandaloneMessageRow
                      message={entry.message}
                      referencesByKey={referencesByKey}
                      isLatest={entryIndex === timelineEntries.length - 1}
                      onOpenWorkRef={handleOpenWorkRef}
                      onSelectTargetRef={(ref, meta) => handleSelectTargetRef(ref, meta, false)}
                    />
                    {entry.message.role === 'user' &&
                      'turnStatus' in entry.message &&
                      entry.message.turnStatus === 'queued' &&
                      (hasActiveRunningTask ? (
                        <div role="status" className="-mt-3 mb-4 flex justify-end">
                          <span title="等待当前任务完成后继续" className="inline-flex items-center text-kb-fg-faint">
                            <Clock aria-hidden className="size-3.5" />
                            <span className="sr-only">等待处理</span>
                          </span>
                        </div>
                      ) : !timelineEntries
                          .slice(entryIndex + 1)
                          .some(
                            next =>
                              next.kind === 'task' || (next.kind === 'message' && next.message.role === 'assistant'),
                          ) ? (
                        <AgentPresenceSpark className="-mt-1 mb-4" />
                      ) : null)}
                    {entry.message.role === 'user' &&
                      'turnStatus' in entry.message &&
                      entry.message.turnStatus === 'failed' && (
                        <p role="status" className="-mt-4 mb-4 text-right text-xs text-kb-warning">
                          处理失败，请重新发送。
                        </p>
                      )}
                  </div>
                ) : (
                  <TaskRow
                    key={entry.task.id}
                    task={entry.task}
                    onOpenWorkspaceOutput={onOpenWorkspaceOutput ? handleOpenWorkspaceOutput : undefined}
                    onOpenWorkspaceFiles={onOpenWorkspaceFiles ? handleOpenWorkspaceFiles : undefined}
                    onOpenWorkspaceFile={onOpenWorkspaceFile ? handleOpenWorkspaceFile : undefined}
                    onOpenWorkRef={handleOpenWorkRef}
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
                    activeWorkspaceOutputId={
                      activeWorkspaceOutputId &&
                      entry.task.workspaceOutputs?.some(item => item.id === activeWorkspaceOutputId)
                        ? activeWorkspaceOutputId
                        : undefined
                    }
                    isLatest={entryIndex === timelineEntries.length - 1}
                    busy={agent.busy}
                    cancel={agent.cancel}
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
            ) : isHeroLayout ? (
              <div className="mx-auto my-auto flex w-full max-w-[680px] flex-col items-center pb-8 pt-4 sm:pb-[10vh] sm:pt-6">
                <div
                  aria-hidden
                  className="mb-3 inline-flex size-8 items-center justify-center rounded-full bg-kb-accent-soft text-kb-accent sm:mb-3.5"
                >
                  <Sparkles className="size-4" />
                </div>
                <h2 className="m-0 text-center font-kb-serif text-[28px] font-semibold tracking-[-0.02em] text-kb-fg sm:text-[32px]">
                  今天想完成什么？
                </h2>
                <p className="mb-0 mt-1.5 text-center text-[13px] leading-6 text-kb-fg-muted sm:mt-2">
                  {currentCapture
                    ? `已挂载卡片「${currentCapture.title}」，可直接提问、检索或起草文章`
                    : currentDocument
                      ? `已关联页面「${currentDocument.title}」，可直接提问、核对或改写`
                      : '检索知识库、整合收集卡片，或调用技能展开深度协作'}
                </p>
                {agent.owner && <div className="mt-5 w-full sm:mt-6">{renderComposer('hero')}</div>}
                <div
                  aria-label="开始一个任务"
                  className="mt-3.5 flex w-full flex-wrap items-center justify-center gap-2 sm:mt-4"
                >
                  {heroSuggestions.map(({ text, title, Icon }) => (
                    <button
                      key={text}
                      type="button"
                      aria-label={text}
                      disabled={agent.busy}
                      onClick={() => suggest(text)}
                      className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border-0 bg-kb-surface px-3.5 text-xs font-medium text-kb-fg-muted shadow-kb-card transition-all duration-(--kb-dur-fast) hover:bg-kb-subtle/60 hover:text-kb-fg hover:shadow-kb-surface focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-kb-ring disabled:pointer-events-none disabled:opacity-50 pointer-coarse:min-h-11"
                    >
                      <Icon aria-hidden className="size-3.5 shrink-0 text-kb-accent" />
                      <span>{title}</span>
                    </button>
                  ))}
                </div>
                <p className="mb-0 mt-4 text-center text-[11.5px] text-kb-fg-faint sm:mt-5">
                  支持粘贴截图、拖入本地文件，或输入 @ 引用页面、/ 调用技能
                </p>
              </div>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 pb-10 text-center">
                <h2 className="m-0 font-kb-serif text-lg font-semibold text-kb-fg">今天想完成什么？</h2>
                <p className="m-0 max-w-xs text-xs leading-relaxed text-kb-fg-muted">
                  {currentCapture
                    ? `已挂载「${currentCapture.title}」，可直接发送需求或点击快捷提示`
                    : currentDocument
                      ? `围绕「${currentDocument.title}」提问、改写或调用技能`
                      : '在下方输入问题，或选择常用提示开始对话'}
                </p>
                <div className="flex flex-wrap justify-center gap-2 px-1" aria-label="开始一个任务">
                  {heroSuggestions.map(({ text, title, Icon }) => (
                    <button
                      key={text}
                      type="button"
                      disabled={agent.busy}
                      aria-label={currentCapture ? title : text}
                      onClick={() => suggest(text)}
                      className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border-0 bg-kb-surface px-3 text-xs font-medium text-kb-fg-muted shadow-kb-card transition-all duration-(--kb-dur-fast) hover:bg-kb-subtle/60 hover:text-kb-fg hover:shadow-kb-surface focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-kb-ring disabled:pointer-events-none disabled:opacity-50 pointer-coarse:min-h-11"
                    >
                      <Icon aria-hidden className="size-3.5 shrink-0 text-kb-accent" />
                      <span>{currentCapture ? title : text}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
        {!isHeroLayout && hasTimelineContent && (
          <div
            aria-hidden
            className={cn(
              'pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t to-transparent',
              layout === 'page' ? 'from-kb-paper via-kb-paper/80' : 'from-kb-panel via-kb-panel/80',
            )}
          />
        )}
        {away && (
          <div className="pointer-events-none absolute inset-x-0 bottom-4 z-10 flex justify-center px-4">
            <Button
              size="sm"
              variant="ghost"
              className="pointer-events-auto h-8 rounded-full border-0 bg-kb-surface px-3.5 text-xs font-medium text-kb-fg shadow-kb-overlay hover:bg-kb-subtle"
              onClick={() => {
                onClearFocus?.();
                follow.current = true;
                returning.current = true;
                setAway(false);
                scroll.current?.scrollTo({
                  top: scroll.current.scrollHeight,
                  behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
                });
              }}
            >
              <ArrowDown aria-hidden className="size-3.5" />
              回到最新
            </Button>
          </div>
        )}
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
          className="mx-3 mb-1.5 flex items-center gap-2 rounded-kb-control bg-kb-warning-tint/85 px-3 py-1.5 text-xs text-kb-warning sm:mx-4"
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
      {!isHeroLayout && agent.owner && renderComposer('docked')}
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
