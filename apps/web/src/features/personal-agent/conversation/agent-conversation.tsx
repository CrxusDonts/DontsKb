import { Button } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dontskb/ui/kit/select';
import {
  ArrowDown,
  ArrowUpRight,
  FileText,
  Inbox,
  Lightbulb,
  ListChecks,
  LoaderCircle,
  Search,
  Sparkles,
  SpellCheck,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../../app/providers';
import { createAssetApi } from '../../assets/asset-api';
import { createCaptureApi } from '../../captures/capture-api';
import type { AgentInsertMode } from '../../editor/selection/ask-agent-context';
import { type ExternalReviewHost, ReviewHost } from '../approval/review-host';
import { AgentComposer, type SendOptions } from '../composer/agent-composer';
import { TaskRow } from '../messages/task-row';
import type { PersonalTask } from '../runtime/task-stream';
import type { usePersonalAgent } from '../runtime/use-personal-agent';
import { AgentMessagesSkeleton } from './agent-route-loading';
import type { AgentDocumentWorkflow, AgentSelection } from './agent-selection';
import type { ConversationFocusTarget } from './conversation-location';
export interface AgentConversationProps {
  layout?: 'page' | 'panel' | undefined;
  embeddedReview?: boolean;
  externalReviewHost?: ExternalReviewHost | undefined;
  onOpenWorkspaceOutput?: ((taskId: string, outputId: string) => void) | undefined;
  onOpenWorkspaceFiles?: ((taskId: string) => void) | undefined;
  onOpenWorkspaceFile?: ((taskId: string, filePath: string) => void) | undefined;
  activeWorkspaceOutputId?: string | null | undefined;
  scrollToTaskRequest?: { taskId: string; seq: number } | null | undefined;
  externalStarter?: { id: string; text: string; append?: boolean } | undefined;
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
  activeWorkspaceOutputId,
  scrollToTaskRequest,
  externalStarter,
  onExternalStarterConsumed,
}: AgentConversationProps) {
  const backend = useBackendClient();
  const assetApi = useMemo(() => createAssetApi(backend), [backend]);
  const searchCaptures = useMemo(() => {
    const api = createCaptureApi(backend);
    return async (query: string) => {
      const page = await api.list({ q: query, limit: 20, view: 'all' });
      return page.items.map(item => ({
        id: item.id,
        title: item.displayTitle,
        snippet: (item.enrichment?.summary || item.snapshot?.description || item.rawText).slice(0, 120),
      }));
    };
  }, [backend]);
  const tasks = agent.snapshot?.tasks ?? [];
  const available = agent.catalog?.data?.items.some(model => model.enabled && !model.archived) || false;
  const currentTask =
    tasks.find(task => task.status === 'running' || task.status === 'stopping') ??
    tasks.find(task => task.status === 'waiting_confirmation');
  const catalog = agent.catalog?.data;
  const choice = agent.conversationModel?.data;
  const selectedId = choice?.selection?.profileId ?? (choice === null ? catalog?.defaultProfileId : undefined);
  const selectedProfile = catalog?.items.find(item => item.id === selectedId);
  const modelLabel = selectedProfile?.name ?? (choice === undefined ? '正在读取模型…' : '选择模型');
  const changingModel = agent.modelBusy || (!!agent.pendingModel && !agent.modelError);
  const pendingProfile = catalog?.items.find(item => item.id === agent.pendingModel?.selection.profileId);
  const modelChoices = catalog
    ? catalog.items.filter(item => item.enabled && !item.archived).map(item => ({ id: item.id, name: item.name }))
    : [];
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
    document?: { id: string; title: string } | undefined;
    captures?: { id: string; title: string }[] | undefined;
    workflow?: AgentDocumentWorkflow | undefined;
    autoSend?: boolean | undefined;
    conversationId: string;
  }>();
  const [selectionTriggerDocId, setSelectionTriggerDocId] = useState<string | undefined>(undefined);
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
      scroll.current.scrollTo?.({ top: tasks.length > 0 ? scroll.current.scrollHeight : 0 });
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
  const taskCountRef = useRef(tasks.length);
  taskCountRef.current = tasks.length;
  useEffect(() => {
    if (follow.current && !wantsLocation && scroll.current) {
      scroll.current.scrollTop = tasks.length > 0 ? scroll.current.scrollHeight : 0;
    }
  }, [agent.snapshot, wantsLocation, tasks.length]);
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined' || !content.current) return;
    const observer = new ResizeObserver(() => {
      if (follow.current && taskCountRef.current > 0 && scroll.current)
        scroll.current.scrollTop = scroll.current.scrollHeight;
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
  }, [currentDocument?.id, selectionTriggerDocId]);
  useEffect(() => {
    // Capture the source before session restoration or conversation creation can yield to navigation.
    if (selection && selectionSource.current?.id !== selection.id) {
      selectionSource.current = { id: selection.id, document: currentDocument };
      if (selection.text.trim()) {
        setSelectionTriggerDocId(currentDocument?.id);
      }
    }
    if (
      !agent.owner ||
      !agent.selectionReady ||
      !selection ||
      selectionHandled.current === selection.id ||
      creating.current
    )
      return;
    if (agent.conversationId) {
      selectionHandled.current = selection.id;
      setStarter({
        id: selection.id,
        text: selection.text,
        prompt: selection.prompt,
        autoSend: selection.autoSend,
        selection: true,
        workflow: selection.workflow,
        document: selectionSource.current?.document,
        conversationId: agent.conversationId,
      });
    } else {
      creating.current = true;
      void agent.create().finally(() => {
        creating.current = false;
      });
    }
  }, [selection?.id, agent.conversationId, agent.selectionReady, agent.owner]);
  const handledExternalStarter = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!externalStarter || handledExternalStarter.current === externalStarter.id || !agent.conversationId) return;
    handledExternalStarter.current = externalStarter.id;
    setStarter({
      id: externalStarter.id,
      conversationId: agent.conversationId,
      text: externalStarter.text,
      append: externalStarter.append ?? true,
    });
    onExternalStarterConsumed?.();
  }, [externalStarter?.id, agent.conversationId, onExternalStarterConsumed]);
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
  const isPageHeroEmpty =
    layout === 'page' && !currentCapture && tasks.length === 0 && (!agent.conversationId || !!agent.snapshot);
  const activeConversationKey = agent.conversationId ?? '__new__';
  const composerScope = JSON.stringify([agent.origin, agent.owner, activeConversationKey]);
  const [draftSyncSeq, setDraftSyncSeq] = useState(0);
  const [draftSendingConversationId, setDraftSendingConversationId] = useState<string | null>(null);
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

  async function suggest(text: string) {
    const attachedCaptures = currentCaptures?.length
      ? currentCaptures.slice(0, 5).map(item => ({ id: item.id, title: item.title }))
      : undefined;
    if (isPageHeroEmpty && !agent.conversationId) {
      setStarter({
        id: crypto.randomUUID(),
        conversationId: '__new__',
        text,
        ...(attachedCaptures ? { captures: attachedCaptures } : {}),
      });
      return;
    }
    const id = agent.conversationId ?? (await agent.create(initialSelection));
    if (id) {
      setStarter({
        id: crypto.randomUUID(),
        conversationId: id,
        text,
        ...(attachedCaptures ? { captures: attachedCaptures } : {}),
      });
    }
  }
  async function sendFromDraftConversation(
    operationId: string,
    goal: string,
    options?: SendOptions,
  ): Promise<boolean | 'rejected'> {
    if (agent.conversationId) return agent.send(operationId, goal, options);
    if (creating.current) return false;
    creating.current = true;
    const prevKey = `dontskb:personal-agent-draft:v2:${composerScope}`;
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
    const nextKey = `dontskb:personal-agent-draft:v2:${JSON.stringify([agent.origin, agent.owner, createdId])}`;
    const migratedRaw = (() => {
      try {
        return localStorage.getItem(prevKey);
      } catch {
        return null;
      }
    })();
    if (migratedRaw) {
      try {
        localStorage.setItem(nextKey, migratedRaw);
      } catch {
        /* Preserve draft storage safely. */
      }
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
    const switched = latestConversationIdRef.current === createdId;
    if (migratedRaw) {
      try {
        const currentNext = localStorage.getItem(nextKey);
        if (currentNext === migratedRaw) {
          const parsed = JSON.parse(migratedRaw) as { sendMode?: 'queue' | 'steer'; operationId?: string };
          if (outcome === true) {
            localStorage.setItem(
              nextKey,
              JSON.stringify({
                text: '',
                sendMode: parsed.sendMode,
                inputAssets: [],
                selectedSkills: [],
                options: { contexts: [], captures: [] },
              }),
            );
          } else if (outcome === 'rejected') {
            delete parsed.operationId;
            localStorage.setItem(nextKey, JSON.stringify(parsed));
          }
        }
        if (outcome === true || switched) {
          localStorage.removeItem(prevKey);
        }
      } catch {
        /* Draft cleanup is best-effort. */
      }
    } else if (outcome === true || switched) {
      try {
        localStorage.removeItem(prevKey);
      } catch {
        /* Draft cleanup is best-effort. */
      }
    }
    setDraftSyncSeq(value => value + 1);
    return outcome;
  }
  async function organizeCapture() {
    if (!currentCapture || creating.current || agent.busy) return;
    creating.current = true;
    const workflow: AgentDocumentWorkflow = {
      type: 'organize_capture',
      captureId: currentCapture.id,
      captureRevision: currentCapture.revision,
      sourceMode: 'auto',
    };
    const id = agent.conversationId ?? (await agent.create(initialSelection));
    if (!id) {
      creating.current = false;
      return;
    }
    setStarter({
      id: crypto.randomUUID(),
      conversationId: id,
      workflow,
      autoSend: true,
      text: '把这张收集卡片整理成一篇文章。',
    });
  }
  const onOpenWorkspaceOutputRef = useRef(onOpenWorkspaceOutput);
  onOpenWorkspaceOutputRef.current = onOpenWorkspaceOutput;
  const onOpenWorkspaceFilesRef = useRef(onOpenWorkspaceFiles);
  onOpenWorkspaceFilesRef.current = onOpenWorkspaceFiles;
  const onOpenWorkspaceFileRef = useRef(onOpenWorkspaceFile);
  onOpenWorkspaceFileRef.current = onOpenWorkspaceFile;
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
        autoSend: (task.outcome?.blocker ?? task.blocker) !== 'proposal_rejected',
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
            description: '提炼碎片要点并起草文章',
            Icon: Inbox,
          },
          {
            text: '查找知识库中的资料',
            title: '检索知识库',
            description: '跨文章查找依据与历史笔记',
            Icon: Search,
          },
          {
            text: '解释一个概念',
            title: '拆解一个概念',
            description: '梳理脉络并与笔记对照',
            Icon: Lightbulb,
          },
        ];
  const composerModelChoice = catalog
    ? agent.conversationId
      ? {
          label: changingModel && pendingProfile ? pendingProfile.name : modelLabel,
          selectedId: selectedId ?? undefined,
          choices: modelChoices,
          onChoose: agent.chooseModel,
          pending: changingModel || agent.conversationModel?.data === undefined,
          error: agent.modelError,
          unresolved: !!agent.pendingModel,
          onRetry: agent.retryModel,
        }
      : {
          label: selectedInitialProfile?.name ?? '选择模型',
          selectedId: selectedInitialProfile?.id,
          choices: modelChoices,
          onChoose: async (id: string) => {
            setInitialModel(id);
          },
          pending: false,
          error: null,
          unresolved: !!agent.pendingCreate,
        }
    : undefined;
  const composerAvailable = agent.conversationId
    ? !!available &&
      !!agent.snapshot &&
      !agent.modelBusy &&
      !agent.pendingModel &&
      (!agent.conversationModel || agent.conversationModel.data !== undefined)
    : !!available;
  const renderComposer = (presentation: 'docked' | 'hero') => (
    <AgentComposer
      key={composerScope}
      scope={composerScope}
      presentation={presentation}
      draftSyncSeq={draftSyncSeq}
      externalSending={!!agent.conversationId && draftSendingConversationId === agent.conversationId}
      running={running}
      available={composerAvailable}
      busy={agent.busy}
      onSend={agent.conversationId ? agent.send : sendFromDraftConversation}
      skillsApi={agent.skillsApi}
      assetApi={assetApi}
      activeTask={currentTask?.workflow ? undefined : currentTask}
      modelName={modelLabel}
      selectionRevision={
        agent.conversationId && agent.conversationModel?.data !== undefined ? (choice?.revision ?? 0) : undefined
      }
      modelChoice={composerModelChoice}
      starter={starter?.conversationId === activeConversationKey ? starter : undefined}
      onStarterConsumed={() => {
        if (starter?.workflow?.type === 'organize_capture') creating.current = false;
        if (starter?.selection) onSelectionConsumed?.();
        setStarter(undefined);
      }}
      onStop={
        currentTask && ['running', 'waiting_confirmation'].includes(currentTask.status)
          ? () => void agent.cancel(currentTask.id)
          : undefined
      }
      onSearch={agent.searchContext}
      onSearchCaptures={searchCaptures}
      currentDocument={currentDocument}
      currentCapture={currentCapture}
      initialCaptures={
        currentCaptures?.length
          ? currentCaptures.slice(0, 5).map(item => ({ id: item.id, title: item.title }))
          : undefined
      }
    />
  );
  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-kb-surface text-kb-fg [html[data-platform=mobile]_&]:pb-[max(var(--mobile-safe-bottom,0px),var(--mobile-keyboard-overlap,0px))] [&_svg]:shrink-0 [&_svg]:size-4">
      {locationNotice && !(agent.error && !snapshotReady) && (
        <div
          role="status"
          className="mx-3 mt-2 flex items-center gap-2 rounded-kb-control border border-kb-line bg-kb-subtle/80 px-3 py-2 text-xs text-kb-fg-muted sm:mx-4"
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
          className="mx-3 mt-2 flex items-center gap-2 rounded-kb-control border border-kb-danger/25 bg-kb-danger-tint/70 px-3 py-2 text-xs text-kb-fg sm:mx-4"
        >
          <span className="flex-1">{agent.error}</span>
          <Button size="sm" variant="secondary" onClick={agent.retry}>
            重试
          </Button>
        </div>
      )}
      {agent.connected === false && agent.snapshot && !agent.error && (
        <div
          role="status"
          aria-label="正在连接对话"
          className="mx-3 mt-2 flex items-center gap-2 rounded-kb-control border border-kb-line bg-kb-subtle/80 px-3 py-1.5 text-xs text-kb-fg-muted sm:mx-4"
        >
          <LoaderCircle aria-hidden className="size-3 animate-spin motion-reduce:animate-none" />
          正在连接…
        </div>
      )}
      {!available && !agent.catalog?.isPending && (
        <div
          role="status"
          className="mx-3 mt-2 flex flex-wrap items-center gap-1.5 rounded-kb-control border border-kb-warning/25 bg-kb-warning-tint/70 px-3 py-2 text-xs text-kb-fg sm:mx-4"
        >
          <span className="mr-auto">模型尚未就绪，输入会保留在本机。</span>
          <Button size="sm" variant="ghost" asChild>
            <a href="/settings?section=models&returnTo=/agent">配置模型服务</a>
          </Button>
          <Button size="sm" variant="ghost" onClick={() => void agent.catalog.refetch()}>
            重新检查模型
          </Button>
        </div>
      )}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={scroll}
          role="log"
          aria-label="Agent 对话"
          className={cn('min-h-0 flex-1 overflow-y-auto px-4', isPageHeroEmpty ? 'py-4 sm:px-6' : 'pt-5 pb-16')}
          onClickCapture={event => {
            if (event.target instanceof Element && event.target.closest('summary, [data-cot-trigger]')) {
              alignedTarget.current = null;
              follow.current = false;
              returning.current = false;
              setAway(true);
            }
          }}
          onWheel={() => {
            alignedTarget.current = null;
            returning.current = false;
          }}
          onPointerDown={() => {
            alignedTarget.current = null;
          }}
          onTouchStart={() => {
            alignedTarget.current = null;
            returning.current = false;
          }}
          onKeyDown={e => {
            if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(e.key))
              alignedTarget.current = null;
            if (['ArrowUp', 'PageUp', 'Home'].includes(e.key)) returning.current = false;
          }}
          onScroll={e => {
            const el = e.currentTarget;
            if (returning.current && el.scrollHeight - el.scrollTop - el.clientHeight >= 48) return;
            returning.current = false;
            follow.current = !wantsLocation && el.scrollHeight - el.scrollTop - el.clientHeight < 48;
            setAway(!follow.current);
          }}
        >
          <div
            ref={content}
            className={
              tasks.length || (agent.conversationId && !agent.snapshot) ? undefined : 'flex min-h-full flex-col'
            }
          >
            {agent.conversationId && !agent.snapshot ? (
              !agent.error && <AgentMessagesSkeleton />
            ) : tasks.length ? (
              tasks.map((task, index) => (
                <TaskRow
                  key={task.id}
                  task={task}
                  onOpenWorkspaceOutput={onOpenWorkspaceOutput ? handleOpenWorkspaceOutput : undefined}
                  onOpenWorkspaceFiles={onOpenWorkspaceFiles ? handleOpenWorkspaceFiles : undefined}
                  onOpenWorkspaceFile={onOpenWorkspaceFile ? handleOpenWorkspaceFile : undefined}
                  onInsertToDocument={onInsertToDocument ? handleInsertToDocument : undefined}
                  onCreatePageFromAnswer={onCreatePageFromAnswer ? handleCreatePageFromAnswer : undefined}
                  canReplaceSelection={Boolean(
                    hasActiveSelection ||
                      (index === tasks.length - 1 &&
                        currentDocument?.id &&
                        selectionTriggerDocId === currentDocument.id &&
                        task.goal.startsWith('> ')),
                  )}
                  activeWorkspaceOutputId={
                    activeWorkspaceOutputId && task.workspaceOutputs?.some(item => item.id === activeWorkspaceOutputId)
                      ? activeWorkspaceOutputId
                      : undefined
                  }
                  isLatest={index === tasks.length - 1}
                  busy={agent.busy}
                  cancel={agent.cancel}
                  action={agent.taskAction}
                  material={agent.material}
                  pendingEdit={agent.pendingEdit}
                  proposalApi={agent.proposalApi}
                  approvalScope={agent.approvalScope}
                  refreshAfterWrite={agent.refreshAfterWrite}
                  beforeConfirm={beforeConfirm ? handleBeforeConfirm : undefined}
                  onRestartCapture={task.workflow?.captureId ? handleRestartCapture : undefined}
                  onReadCaptureText={task.workflow?.captureId ? handleReadCaptureText : undefined}
                  onAdjust={handleAdjust}
                />
              ))
            ) : isPageHeroEmpty ? (
              <div className="mx-auto my-auto flex w-full max-w-[700px] flex-col items-center pb-6 pt-3 sm:pb-[8vh] sm:pt-4">
                <div
                  aria-hidden
                  className="mb-3 inline-flex size-10 items-center justify-center rounded-2xl border border-kb-primary/15 bg-kb-tint text-kb-tint-fg shadow-kb-card sm:mb-3.5"
                >
                  <Sparkles className="size-[18px]" />
                </div>
                <h2 className="m-0 text-center font-[family-name:var(--kb-font-reading-serif)] text-[26px] font-semibold tracking-[-0.02em] text-kb-fg sm:text-[32px]">
                  今天想完成什么？
                </h2>
                <p className="mb-0 mt-1.5 text-center text-[13px] leading-6 text-kb-fg-muted sm:mt-2 sm:text-[13.5px]">
                  检索知识库、整理收集卡片，或调用技能展开深度协作
                </p>
                {agent.owner && <div className="mt-5 w-full sm:mt-6">{renderComposer('hero')}</div>}
                <div
                  aria-label="开始一个任务"
                  className={cn(
                    'mt-3.5 grid w-full grid-cols-1 gap-2 sm:mt-4 sm:gap-2.5',
                    heroSuggestions.length === 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-3',
                  )}
                >
                  {heroSuggestions.map(({ text, title, description, Icon }) => (
                    <button
                      key={text}
                      type="button"
                      aria-label={text}
                      disabled={agent.busy}
                      onClick={() => void suggest(text)}
                      className="group flex cursor-pointer flex-row items-center gap-3 rounded-kb-card border border-kb-line bg-kb-surface p-3 text-left transition-all duration-(--kb-dur-fast) hover:border-kb-primary/35 hover:bg-kb-subtle/60 hover:shadow-kb-card focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-kb-ring disabled:pointer-events-none disabled:opacity-50 pointer-coarse:min-h-11 sm:flex-col sm:items-start sm:gap-2 sm:p-3.5 [[data-theme=dark]_&]:bg-kb-subtle/45 [[data-theme=dark]_&]:hover:bg-kb-subtle"
                    >
                      <div className="flex shrink-0 items-center justify-between sm:w-full">
                        <span
                          aria-hidden
                          className="inline-flex size-8 items-center justify-center rounded-lg bg-kb-tint text-kb-tint-fg sm:size-7"
                        >
                          <Icon className="size-3.5" />
                        </span>
                        <ArrowUpRight
                          aria-hidden
                          className="hidden size-3.5 text-kb-fg-faint opacity-0 transition-all duration-(--kb-dur-fast) group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100 motion-reduce:transition-none sm:inline-block"
                        />
                      </div>
                      <div className="min-w-0 flex-1 space-y-0.5 sm:flex-initial">
                        <div className="text-[13px] font-medium text-kb-fg">{title}</div>
                        <div className="text-[11.5px] leading-relaxed text-kb-fg-muted">{description}</div>
                      </div>
                    </button>
                  ))}
                </div>
                <p className="mb-0 mt-4 text-center text-[11.5px] text-kb-fg-faint sm:mt-5">
                  支持粘贴截图、拖入本地文件，或通过左下角挂载页面与技能
                </p>
              </div>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 pb-12 text-center">
                <h2 className="text-lg font-semibold">{currentCapture ? '整理这张卡片' : '今天想完成什么？'}</h2>
                <p className="text-sm text-kb-fg-muted">
                  {currentCapture ? currentCapture.title : '描述你的问题或想做的事。'}
                </p>
                {currentCapture && (
                  <p className="m-0 px-4 text-xs leading-6 text-kb-fg-muted">读取内容、提炼要点，准备文章供你确认。</p>
                )}
                {!currentCapture && (
                  <div className="flex flex-wrap justify-center gap-2" aria-label="开始一个任务">
                    {heroSuggestions.map(({ text, Icon }) => (
                      <Button
                        key={text}
                        variant="secondary"
                        size="sm"
                        disabled={agent.busy}
                        onClick={() => void suggest(text)}
                      >
                        <Icon aria-hidden className="size-3.5 text-kb-primary" />
                        {text}
                      </Button>
                    ))}
                  </div>
                )}
                {(!agent.conversationId || currentCapture) && (
                  <div className="flex flex-wrap items-center justify-center gap-2 px-3">
                    {!agent.conversationId && modelChoices.length > 0 && (
                      <Select value={initialModel} onValueChange={setInitialModel}>
                        <SelectTrigger aria-label="新会话模型">
                          <SelectValue placeholder="使用默认模型" />
                        </SelectTrigger>
                        <SelectContent>
                          {modelChoices.map(item => (
                            <SelectItem key={item.id} value={item.id}>
                              {item.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                    <Button
                      variant="primary"
                      busy={agent.busy}
                      disabled={agent.busy || (currentCapture && !available)}
                      onClick={() => (currentCapture ? void organizeCapture() : void agent.create(initialSelection))}
                    >
                      {currentCapture && agent.busy && (
                        <LoaderCircle aria-hidden className="animate-spin motion-reduce:animate-none" />
                      )}
                      {currentCapture ? (agent.busy ? '正在准备…' : '开始整理') : '新对话'}
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
        {!isPageHeroEmpty && tasks.length > 0 && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-kb-surface via-kb-surface/80 to-transparent"
          />
        )}
        {away && (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 z-10 flex justify-center px-4">
            <Button
              size="sm"
              variant="ghost"
              className="pointer-events-auto kb-glass h-8 rounded-full border border-kb-control/80 px-3.5 text-xs font-medium text-kb-fg shadow-kb-overlay hover:bg-kb-subtle"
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
          className="mx-3 mb-1.5 flex items-center gap-2 rounded-kb-control border border-kb-warning/25 bg-kb-warning-tint/70 px-3 py-1.5 text-xs text-kb-warning sm:mx-4"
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
      {!isPageHeroEmpty && agent.owner && agent.conversationId && renderComposer('docked')}
    </div>
  );
}
