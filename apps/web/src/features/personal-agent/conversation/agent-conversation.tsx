import { Button } from '@dontskb/ui/kit/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dontskb/ui/kit/select';
import { ArrowDown, FileText, Inbox, Lightbulb, ListChecks, LoaderCircle, Search, SpellCheck } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../../app/providers';
import { createAssetApi } from '../../assets/asset-api';
import { createCaptureApi } from '../../captures/capture-api';
import { type ExternalReviewHost, ReviewHost } from '../approval/review-host';
import type { CodeArtifact } from '../code/code-artifact-api';
import { AgentComposer } from '../composer/agent-composer';
import { TaskRow } from '../messages/task-row';
import type { usePersonalAgent } from '../runtime/use-personal-agent';
import type { AgentDocumentWorkflow, AgentSelection } from './agent-selection';
import type { ConversationFocusTarget } from './conversation-location';
export interface AgentConversationProps {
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
  agent,
  focusTarget,
  onClearFocus,
  currentDocument,
  currentCapture,
  currentCaptures,
  beforeConfirm,
  selection,
  onSelectionConsumed,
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
      const page = await api.list({ query, limit: 20, trashed: false });
      return page.items.map(item => ({
        id: item.id,
        title: item.userTitle?.trim() || item.displayTitle,
        snippet: item.rawText.slice(0, 120),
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
    selection?: boolean;
    append?: boolean;
    reuse?: CodeArtifact | undefined;
    document?: { id: string; title: string } | undefined;
    captures?: { id: string; title: string }[] | undefined;
    workflow?: AgentDocumentWorkflow | undefined;
    autoSend?: boolean | undefined;
    conversationId: string;
  }>();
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
    if (!wantsLocation) scroll.current?.scrollTo?.({ top: scroll.current.scrollHeight });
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
  useEffect(() => {
    if (follow.current && !wantsLocation && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [agent.snapshot, wantsLocation]);
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined' || !content.current) return;
    const observer = new ResizeObserver(() => {
      if (follow.current && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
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
    // Capture the source before session restoration or conversation creation can yield to navigation.
    if (selection && selectionSource.current?.id !== selection.id) {
      selectionSource.current = { id: selection.id, document: currentDocument };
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
  async function suggest(text: string) {
    const id = agent.conversationId ?? (await agent.create(initialSelection));
    if (id) {
      const attachedCaptures = currentCaptures?.length
        ? currentCaptures.slice(0, 5).map(item => ({ id: item.id, title: item.title }))
        : undefined;
      setStarter({
        id: crypto.randomUUID(),
        conversationId: id,
        text,
        ...(attachedCaptures ? { captures: attachedCaptures } : {}),
      });
    }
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
  async function loadCapture(captureId: string) {
    const capture = await createCaptureApi(backend).get?.(captureId);
    if (!capture) throw new Error('当前卡片无法读取。');
    return capture;
  }
  async function restartCapture(captureId: string, text: string, providedText: string | undefined, autoSend: boolean) {
    if (!agent.conversationId) return;
    const capture = await loadCapture(captureId);
    const workflow: AgentDocumentWorkflow = {
      type: 'organize_capture',
      captureId,
      captureRevision: capture.revision,
      sourceMode: providedText ? 'provided_text' : 'auto',
      ...(providedText ? { providedText } : {}),
    };
    setStarter({ id: crypto.randomUUID(), conversationId: agent.conversationId, workflow, text, autoSend });
  }
  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-kb-surface text-kb-fg [html[data-platform=mobile]_&]:pb-[max(var(--mobile-safe-bottom,0px),var(--mobile-keyboard-overlap,0px))] [&_svg]:shrink-0 [&_svg]:size-4">
      {locationNotice && !(agent.error && !snapshotReady) && (
        <div
          role="status"
          className="flex items-center gap-2 border-b border-kb-line px-4 py-2 text-xs text-kb-fg-muted"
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
        <div role="alert" className="flex items-center gap-2 border-b border-kb-line p-3 text-xs">
          <span className="flex-1">{agent.error}</span>
          <Button size="sm" onClick={agent.retry}>
            重试
          </Button>
        </div>
      )}
      {agent.connected === false && agent.snapshot && !agent.error && (
        <div
          role="status"
          aria-label="正在连接对话"
          className="flex items-center gap-2 px-4 py-2 text-xs text-kb-fg-muted"
        >
          <LoaderCircle aria-hidden className="size-3 animate-spin motion-reduce:animate-none" />
          正在连接…
        </div>
      )}
      {!available && !agent.catalog?.isPending && (
        <div role="status" className="border-b border-kb-line p-3 text-xs text-kb-fg-muted">
          模型尚未就绪，输入会保留在本机。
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
          className="min-h-0 flex-1 overflow-y-auto px-4 pt-5 pb-16"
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
          <div ref={content} className={tasks.length || (agent.conversationId && !agent.snapshot) ? undefined : 'flex min-h-full flex-col'}>
            {agent.conversationId && !agent.snapshot ? (
              !agent.error && (
                <div
                  role="status"
                  aria-label="正在读取对话"
                  className="flex min-h-56 items-center justify-center gap-2 text-sm text-kb-fg-muted"
                >
                  <LoaderCircle aria-hidden className="size-4 animate-spin motion-reduce:animate-none" />
                  正在读取对话…
                </div>
              )
            ) : tasks.length ? (
              tasks.map((task, index) => (
                <TaskRow
                  key={task.id}
                  task={task}
                  codeApi={agent.codeApi}
                  onOpenWorkspaceOutput={
                    onOpenWorkspaceOutput ? outputId => onOpenWorkspaceOutput(task.id, outputId) : undefined
                  }
                  onOpenWorkspaceFiles={onOpenWorkspaceFiles ? () => onOpenWorkspaceFiles(task.id) : undefined}
                  onOpenWorkspaceFile={
                    onOpenWorkspaceFile ? filePath => onOpenWorkspaceFile(task.id, filePath) : undefined
                  }
                  activeWorkspaceOutputId={activeWorkspaceOutputId}
                  isLatest={index === tasks.length - 1}
                  onReuse={(artifact, mode) => {
                    if (agent.conversationId)
                      setStarter({
                        id: crypto.randomUUID(),
                        conversationId: agent.conversationId,
                        append: true,
                        reuse: artifact,
                        text:
                          mode === 'modify'
                            ? `继续修改《${artifact.title}》v${artifact.version}：`
                            : `使用《${artifact.title}》v${artifact.version}处理新的输入：`,
                      });
                  }}
                  busy={agent.busy}
                  cancel={agent.cancel}
                  action={agent.taskAction}
                  material={agent.material}
                  pendingEdit={agent.pendingEdit}
                  proposalApi={agent.proposalApi}
                  approvalScope={agent.approvalScope}
                  refreshAfterWrite={agent.refreshAfterWrite}
                  beforeConfirm={beforeConfirm}
                  onRestartCapture={
                    task.workflow?.captureId
                      ? text =>
                          restartCapture(
                            task.workflow!.captureId!,
                            task.goal,
                            text,
                            (task.outcome?.blocker ?? task.blocker) !== 'proposal_rejected',
                          )
                      : undefined
                  }
                  onReadCaptureText={
                    task.workflow?.captureId
                      ? async () => {
                          const capture = await loadCapture(task.workflow!.captureId!);
                          const raw = capture.rawText.trim();
                          return capture.kind === 'link' && /^https?:\/\/\S+$/i.test(raw) ? '' : raw;
                        }
                      : undefined
                  }
                  onAdjust={text => {
                    if (agent.conversationId)
                      setStarter({ id: crypto.randomUUID(), conversationId: agent.conversationId, text, append: true });
                  }}
                />
              ))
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
                    {(currentCaptures?.length
                      ? [
                          {
                            text: `综合这 ${currentCaptures.length} 张收集卡片，提炼核心要点并起草一篇新文章`,
                            Icon: FileText,
                          },
                          {
                            text: '梳理这些碎片的共同主题，并建议关联到哪些已有页面',
                            Icon: ListChecks,
                          },
                        ]
                      : currentDocument
                        ? [
                            { text: '总结这个页面', Icon: FileText },
                            { text: '检查这篇文章的错别字', Icon: SpellCheck },
                            { text: '整理这篇文章的要点', Icon: ListChecks },
                          ]
                        : [
                            { text: '解释一个概念', Icon: Lightbulb },
                            { text: '帮我整理收集箱里的卡片', Icon: Inbox },
                            { text: '查找知识库中的资料', Icon: Search },
                          ]
                    ).map(({ text, Icon }) => (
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
        {away && (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 z-10 flex justify-center px-4">
            <Button
              size="sm"
              variant="ghost"
              className="pointer-events-auto kb-glass h-8 rounded-full border border-kb-line px-3 text-xs text-kb-fg shadow-kb-card hover:bg-kb-subtle"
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
          <p role="status" className="px-3 text-xs text-kb-fg-muted">
            当前请求仍使用 {currentTask.inFlightModelRequest.model.name}，新选择将在下一次请求生效。
          </p>
        )}
      {(agent.catalog?.isError || agent.conversationModel?.isError) && (
        <p role="alert" className="px-3 text-xs text-kb-warning">
          无法读取会话模型。
          <Button
            size="sm"
            onClick={() => {
              void agent.catalog.refetch();
              void agent.conversationModel.refetch();
            }}
          >
            重试读取模型
          </Button>
        </p>
      )}
      {agent.owner && agent.conversationId && (
        <AgentComposer
          key={JSON.stringify([agent.origin, agent.owner, agent.conversationId])}
          scope={JSON.stringify([agent.origin, agent.owner, agent.conversationId])}
          running={running}
          available={
            !!available &&
            !!agent.snapshot &&
            !agent.modelBusy &&
            !agent.pendingModel &&
            (!agent.conversationModel || agent.conversationModel.data !== undefined)
          }
          busy={agent.busy}
          onSend={agent.send}
          codeApi={agent.codeApi}
          assetApi={assetApi}
          activeTask={currentTask?.workflow ? undefined : currentTask}
          modelName={modelLabel}
          selectionRevision={agent.conversationModel?.data !== undefined ? (choice?.revision ?? 0) : undefined}
          modelChoice={
            catalog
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
              : undefined
          }
          starter={starter?.conversationId === agent.conversationId ? starter : undefined}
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
      )}
    </div>
  );
}
