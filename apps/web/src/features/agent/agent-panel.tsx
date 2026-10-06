import { Textarea } from '../../ui/textarea';
import { Combobox } from '../../ui/combobox';
import {
  AssistantRuntimeProvider,
  MessagePrimitive,
  type ThreadMessageLike,
  ThreadPrimitive,
  useAuiState,
  useExternalStoreRuntime,
} from '@assistant-ui/react';
import { MarkdownTextPrimitive } from '@assistant-ui/react-markdown';
import { type EditorDocument, extractPlainText, parseEditorDocument } from '@dontskb/editor';
import {
  ArrowsInIcon,
  ArrowsOutIcon,
  ClockCounterClockwiseIcon,
  PaperPlaneTiltIcon,
  PlusIcon,
  SparkleIcon,
  StopIcon,
  XIcon,
} from '@phosphor-icons/react';
import { Link } from '@tanstack/react-router';
import { createContext, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { getPlatform } from '../../platform/runtime';
import { Button } from '../../ui/button';
import { SegmentedControl } from '../../ui/segmented-control';
import { DraftStore } from '../documents/draft-store';
import type { SaveStatus } from '../documents/save-controller';
import { AgentAttachments } from './agent-attachments';
import { applicationIsPending } from './agent-provider';

export { attachSelectionToAgent } from './agent-provider';

import { affectedDocumentIds, applicationLockTarget, canApplyAgentProposal } from './agent-application-policy';
import { appliedChangeTarget } from './agent-change-target';
import { AgentHistory } from './agent-history';
import { type PreviewPosition, readAgentPreview } from './agent-preview';
import { AgentReview } from './agent-review';
import { agentDocumentTarget, safeAgentUrl } from './agent-stream';
import { AgentTaskProgress } from './agent-task-progress';
import { AgentTurnResult } from './agent-turn-result';
import { runMessageAnchor, agentStatusLabels as statusLabels } from './agent-turns';
import type { AgentContext, AgentProposal } from './agent-types';
import { useAgentConversation } from './use-agent-conversation';
import './agent-panel.css';

export interface AgentPanelProps {
  open: boolean;
  onClose: () => void;
  currentDocumentId?: string | undefined;
  documentTitle?: string | undefined;
  documentContent?: EditorDocument | undefined;
  documentRevision?: number | undefined;
  saveStatus?: SaveStatus | undefined;
  onOpenDocument?: ((documentId: string, blockId?: string) => void | Promise<void>) | undefined;
  beforeAgentApply?: ((documentId: string) => Promise<boolean>) | undefined;
  onApplied?: ((documentId: string) => void) | undefined;
  onApplyingChange?: ((documentId: string | null) => void) | undefined;
}

function Markdown() {
  return (
    <MarkdownTextPrimitive
      smooth={false}
      className="agent-markdown"
      skipHtml
      urlTransform={safeAgentUrl}
      components={{
        img: ({ alt }) => <span>[图片：{alt || '未加载外部图片'}]</span>,
        a: ({ href, children }) => {
          const target = href ? agentDocumentTarget(href, getPlatform().apiOrigin) : null;
          return target ? (
            <Link
              to="/documents/$documentId"
              params={{ documentId: target.documentId }}
              search={target.block ? { block: target.block } : {}}
            >
              {children}
            </Link>
          ) : href ? (
            <a href={href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
              {children}
            </a>
          ) : (
            <span>{children}</span>
          );
        },
      }}
    />
  );
}
const MessageExtras = createContext<(id: string) => React.ReactNode>(() => null);
function Message() {
  const id = useAuiState(state => state.message.id);
  const role = useAuiState(state => state.message.role);
  const extras = useContext(MessageExtras);
  return (
    <MessagePrimitive.Root
      className="agent-message group mb-8 min-w-0 text-sm leading-relaxed [overflow-wrap:anywhere]"
      data-message-id={id}
      data-role={role}
      data-live={id.startsWith('live-') || undefined}
    >
      <div className="agent-message-label mb-2.5 flex items-center gap-2 text-xs font-medium text-muted">
        {role === 'user' ? (
          '你'
        ) : (
          <>
            <span className="grid size-5 place-items-center rounded-md bg-selected text-accent">
              <SparkleIcon size={13} />
            </span>{' '}
            助手
          </>
        )}
      </div>
      <div className="agent-message-body min-w-0 leading-[1.85] group-data-[role=user]:rounded-xl group-data-[role=user]:bg-panel group-data-[role=user]:px-4 group-data-[role=user]:py-3">
        <MessagePrimitive.Parts components={{ Text: Markdown }} />
      </div>
      {extras(id)}
    </MessagePrimitive.Root>
  );
}

export function AgentPanel(props: AgentPanelProps) {
  const agent = useAgentConversation();
  const { draft, snapshot } = agent;
  const [reviewChatOpen, setReviewChatOpen] = useState(false);
  const previewTrigger = useRef<HTMLElement | null>(null);
  const focusComposerOnClose = useRef(false);
  const reviewPositions = useRef(new Map<string, PreviewPosition>());
  const [history, setHistory] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [width, setWidth] = useState(400);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [highlightToken, setHighlightToken] = useState(0);
  const openAppliedProposal = (item: AgentProposal) =>
    props.onOpenDocument?.(
      item.documentId,
      appliedChangeTarget(item, {
        id: props.currentDocumentId,
        revision: props.documentRevision,
        saved: props.saveStatus === 'saved',
        content: props.documentContent,
      }),
    );
  const [previewFailed, setPreviewFailed] = useState(false);
  const [previewReady, setPreviewReady] = useState(false);
  const [applying, setApplying] = useState<string | null>(null);
  const [unknownResult, setUnknownResult] = useState<string | null>(null);
  const [viewportWidth, setViewportWidth] = useState(() => window.innerWidth);
  const [present, setPresent] = useState(props.open);
  const [closing, setClosing] = useState(false);
  const overlay = viewportWidth < 768;
  const widthLimit = viewportWidth < 1440 ? Math.floor(viewportWidth * 0.44) : 560;
  const minimumWidth = Math.min(360, widthLimit);
  const visibleWidth = Math.max(minimumWidth, Math.min(width, widthLimit));
  const root = useRef<HTMLElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const focusCycle = useRef(0);
  const composing = useRef(false);
  const receiptRequest = agent.applicationRequest;
  const lockedProposal = agent.applicationRef;
  const [verifying, setVerifying] = useState(false);
  useEffect(() => {
    if (applicationIsPending(agent.application)) {
      setApplying(agent.application!.proposal.id);
      setUnknownResult(agent.application!.proposal.id);
    } else {
      setApplying(null);
      setUnknownResult(null);
    }
  }, [agent.application]);
  const active = snapshot?.runs.find(run => run.status === 'running' || run.status === 'waiting_confirmation');
  const currentTask = active
    ? snapshot?.tasks.find(task => task.id === active.taskId)
    : [...(snapshot?.tasks ?? [])]
        .reverse()
        .find(task => ['active', 'waiting_input', 'waiting_confirmation', 'blocked'].includes(task.status));
  const currentTaskRun = currentTask
    ? [...(snapshot?.runs ?? [])].reverse().find(run => run.taskId === currentTask.id)
    : undefined;
  const pending = snapshot?.proposals.filter(proposal => proposal.status === 'pending') ?? [];
  const sendFeedback = agent.sendFeedback?.owner === (agent.conversationId ?? 'new') ? agent.sendFeedback : undefined;
  const proposal = snapshot?.proposals.find(item => item.id === previewId);
  const preview = useMemo(() => (proposal ? readAgentPreview(proposal) : null), [proposal?.preview, proposal?.action]);
  if (proposal && !reviewPositions.current.has(proposal.id))
    reviewPositions.current.set(proposal.id, { scrollTop: 0, view: 'changes' });
  const models = agent.enabledModels;
  const modelDescriptionId = useId();
  const selectedModel = agent.selectedModelId;
  const unsupportedImage =
    draft.contexts.some(context => context.mimeType?.startsWith('image/')) &&
    !models.find(model => model.id === selectedModel)?.supportsImages;
  const messages = useMemo<ThreadMessageLike[]>(
    () => [
      ...(snapshot?.messages ?? []).map(message => ({
        id: message.id,
        role: message.role,
        content: [{ type: 'text' as const, text: message.text }],
        createdAt: new Date(message.createdAt),
      })),
      ...Object.entries(agent.live)
        .filter(
          ([runId]) => !snapshot?.messages.some(message => message.runId === runId && message.role === 'assistant'),
        )
        .map(([runId, text]) => ({
          id: `live-${runId}`,
          role: 'assistant' as const,
          content: [{ type: 'text' as const, text }],
        })),
      ...(snapshot?.runs ?? [])
        .filter(
          run =>
            ['queued', 'running', 'waiting_confirmation', 'interrupted', 'failed'].includes(run.status) &&
            !runMessageAnchor(run.id, snapshot?.messages ?? [], agent.live),
        )
        .map(run => ({
          id: `run-${run.id}`,
          role: 'assistant' as const,
          content: [
            {
              type: 'text' as const,
              text: run.status === 'waiting_confirmation' ? '有一项修改等待你确认。' : (statusLabels[run.status] ?? ''),
            },
          ],
        })),
    ],
    [snapshot?.messages, snapshot?.runs, agent.live],
  );
  const canSend =
    !!draft.text.trim() &&
    !!models.length &&
    !agent.busy &&
    !applying &&
    agent.uploads.length === 0 &&
    !unsupportedImage;
  const viewport = useRef<HTMLDivElement>(null);
  const messageContent = useRef<HTMLDivElement>(null);
  const scrollState = useRef({
    conversationId: agent.conversationId,
    top: 0,
    follow: true,
    anchorId: '',
    anchorOffset: 0,
  });
  const pagingAnchor = useRef<{ state: typeof scrollState.current; firstId: string } | null>(null);
  async function loadEarlierMessages() {
    const node = viewport.current;
    if (!node || agent.loadingEarlier || pagingAnchor.current) return;
    rememberScroll(node);
    const anchor = {
      state: { ...scrollState.current, follow: false },
      firstId: node.querySelector<HTMLElement>('[data-message-id]')?.dataset.messageId ?? '',
    };
    pagingAnchor.current = anchor;
    const loaded = await agent.loadEarlier();
    if (!loaded && pagingAnchor.current === anchor) pagingAnchor.current = null;
  }
  function rememberScroll(node: HTMLDivElement) {
    const state = scrollState.current;
    state.top = node.scrollTop;
    state.follow = node.scrollHeight - node.scrollTop - node.clientHeight < 48;
    const top = node.getBoundingClientRect().top;
    const anchor = [...node.querySelectorAll<HTMLElement>('[data-message-id]')].find(
      item => item.getBoundingClientRect().bottom > top,
    );
    if (anchor) {
      state.anchorId = anchor.dataset.messageId ?? '';
      state.anchorOffset = anchor.getBoundingClientRect().top - top;
    }
  }
  useLayoutEffect(() => {
    const node = viewport.current;
    const content = messageContent.current;
    if (!node || !content) return;
    if (scrollState.current.conversationId !== agent.conversationId) {
      pagingAnchor.current = null;
      scrollState.current = {
        conversationId: agent.conversationId,
        top: 0,
        follow: true,
        anchorId: '',
        anchorOffset: 0,
      };
    }
    const restore = () => {
      const state = pagingAnchor.current?.state ?? scrollState.current;
      if (state.follow) node.scrollTop = node.scrollHeight;
      else {
        const anchor = [...node.querySelectorAll<HTMLElement>('[data-message-id]')].find(
          item => item.dataset.messageId === state.anchorId,
        );
        node.scrollTop = anchor
          ? node.scrollTop + anchor.getBoundingClientRect().top - node.getBoundingClientRect().top - state.anchorOffset
          : state.top;
      }
      // Update the position before the programmatic scroll event; it must not request another page.
      state.top = node.scrollTop;
      if (
        pagingAnchor.current &&
        node.querySelector<HTMLElement>('[data-message-id]')?.dataset.messageId !== pagingAnchor.current.firstId
      ) {
        scrollState.current = { ...state };
        pagingAnchor.current = null;
      }
    };
    restore();
    // assistant-ui commits its external-store messages after the panel render. Observe the
    // content itself so that the first render, streamed Markdown, and prepends all settle.
    const observer = new ResizeObserver(restore);
    observer.observe(content);
    return () => observer.disconnect();
  }, [agent.conversationId, props.open, history, previewId]);
  const runtime = useExternalStoreRuntime({
    messages,
    convertMessage: message => message,
    isRunning: active?.status === 'running',
    onNew: async () => {
      await agent.send();
    },
    onCancel: async () => {
      if (active) await agent.cancel(active.id);
    },
  });
  useEffect(() => {
    const resize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  useEffect(() => {
    if (props.open) {
      setPresent(true);
      setClosing(false);
      return;
    }
    if (!present) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setPresent(false);
      setClosing(false);
      return;
    }
    setClosing(true);
    const timer = window.setTimeout(() => {
      setPresent(false);
      setClosing(false);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [present, props.open]);
  useEffect(() => {
    if (!props.open) {
      // WebKit blurs native buttons on mousedown, before the click opens this panel.
      // Remember the actual trigger while the panel is closed, before that default runs.
      const rememberTrigger = (event: PointerEvent | FocusEvent) => {
        const target =
          event.target instanceof Element
            ? event.target.closest<HTMLElement>(
                'button, a[href], input, textarea, select, [contenteditable="true"], [tabindex]:not([tabindex="-1"])',
              )
            : null;
        if (target && !root.current?.contains(target)) trigger.current = target;
      };
      document.addEventListener('pointerdown', rememberTrigger, true);
      document.addEventListener('focusin', rememberTrigger, true);
      return () => {
        document.removeEventListener('pointerdown', rememberTrigger, true);
        document.removeEventListener('focusin', rememberTrigger, true);
      };
    }
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body && !root.current?.contains(active))
      trigger.current = active;
    const previous = trigger.current;
    const cycle = ++focusCycle.current;
    return () => {
      // Wait for modal inert cleanup; a reopened panel or StrictMode replay supersedes this return.
      queueMicrotask(() => {
        if (cycle === focusCycle.current && previous?.isConnected) previous.focus({ preventScroll: true });
      });
    };
  }, [props.open]);
  useEffect(() => {
    if (props.open && present) input.current?.focus({ preventScroll: true });
  }, [present, props.open]);

  useEffect(() => {
    if (!props.open) return;
    const focus = () => requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
    window.addEventListener('dontskb:agent-focus', focus);
    return () => window.removeEventListener('dontskb:agent-focus', focus);
  }, [props.open]);

  useEffect(() => {
    if (!previewId) return;
    const previous = previewTrigger.current;
    root.current?.querySelector<HTMLElement>('.agent-review h2')?.focus({ preventScroll: true });
    return () => {
      if (focusComposerOnClose.current) {
        focusComposerOnClose.current = false;
        input.current?.focus({ preventScroll: true });
      } else if (previous?.isConnected) previous.focus({ preventScroll: true });
      else input.current?.focus({ preventScroll: true });
    };
  }, [previewId]);
  useEffect(() => {
    setPreviewId(null);
    setPreviewFailed(false);
    reviewPositions.current.clear();
  }, [agent.conversationId]);
  function refineProposal(item: AgentProposal) {
    agent.updateDraft({ refineProposalId: item.id });
    if (previewId) {
      focusComposerOnClose.current = true;
      setPreviewId(null);
    } else input.current?.focus();
  }
  function attachArticle() {
    if (!props.currentDocumentId) return;
    const context: AgentContext = {
      kind: props.saveStatus && props.saveStatus !== 'saved' ? 'draft' : 'document',
      documentId: props.currentDocumentId,
      title: props.documentTitle ?? '无标题',
      ...(props.documentContent ? { content: structuredClone(props.documentContent) } : {}),
      ...(props.documentRevision ? { baseRevision: props.documentRevision } : {}),
    };
    agent.updateDraft({ contexts: [...draft.contexts, context].slice(0, 12) });
  }
  const terminalProposal = (item: AgentProposal) =>
    ['applied', 'rejected', 'conflict', 'expired'].includes(item.status);
  function releaseApplication(item: AgentProposal) {
    if (!terminalProposal(item) || lockedProposal.current?.proposal.id !== item.id) return false;
    if (item.status === 'applied') props.onApplied?.(item.documentId);
    agent.setApplication({
      proposal: item,
      conversationId: lockedProposal.current?.conversationId ?? agent.conversationId!,
    });
    setApplying(null);
    setUnknownResult(null);
    props.onApplyingChange?.(null);
    if (item.status !== 'applied') agent.setError(statusLabels[item.status] ?? '修改未应用');
    return true;
  }
  useEffect(() => {
    const executing = snapshot?.proposals.find(item => item.status === 'executing');
    if (executing && !applicationIsPending(lockedProposal.current) && agent.conversationId) {
      agent.setApplication({ proposal: executing, conversationId: agent.conversationId });
      setApplying(executing.id);
      setUnknownResult(executing.id);
      props.onApplyingChange?.(applicationLockTarget(executing, props.currentDocumentId));
    }
    const current = snapshot?.proposals.find(item => item.id === lockedProposal.current?.proposal.id);
    if (current && applicationIsPending(lockedProposal.current) && terminalProposal(current) && !receiptRequest.current)
      releaseApplication(current);
  }, [snapshot]);
  useEffect(() => {
    if (applicationIsPending(lockedProposal.current))
      props.onApplyingChange?.(applicationLockTarget(lockedProposal.current!.proposal, props.currentDocumentId));
  }, [props.currentDocumentId]);
  async function approve(item: AgentProposal) {
    if (applicationIsPending(lockedProposal.current) || !agent.conversationId) return;
    agent.setApplication({ proposal: item, conversationId: agent.conversationId });
    setApplying(item.id);
    props.onApplyingChange?.(applicationLockTarget(item, props.currentDocumentId));
    agent.setError('');
    let started = false;
    try {
      const draftStore = new DraftStore();
      if (
        !(await canApplyAgentProposal(item, {
          readDraft: id => draftStore.get(id),
          beforeApply: props.beforeAgentApply,
          currentDocumentId: props.currentDocumentId,
          saveStatus: props.saveStatus,
        }))
      )
        throw new Error('此文章有未同步修改，请先保存并处理冲突');
      if (lockedProposal.current?.proposal.id !== item.id) return;
      started = true;
      receiptRequest.current = true;
      const result = await agent.decide(item, true);
      if (!releaseApplication(result)) setUnknownResult(item.id);
      await agent.refresh();
    } catch (failure) {
      if (started && lockedProposal.current) {
        setUnknownResult(item.id);
        agent.setError('');
        try {
          const state = await agent.refresh();
          const result = state?.proposals.find(value => value.id === item.id);
          if (result && terminalProposal(result)) releaseApplication(result);
        } catch {
          /* Keep the lock until the original operation is reconciled. */
        }
      } else if (!started) {
        agent.setApplication(null);
        setApplying(null);
        props.onApplyingChange?.(null);
        agent.setError(failure instanceof Error ? failure.message : '无法确认修改');
      }
    } finally {
      receiptRequest.current = false;
    }
  }
  async function verifyReceipt() {
    const locked = lockedProposal.current;
    if (!locked || !applicationIsPending(locked) || receiptRequest.current) return;
    receiptRequest.current = true;
    setVerifying(true);
    agent.setError('');
    try {
      // Reconcile the exact proposal and digest. A GET alone cannot finish a durable executing intent.
      const result = await agent.decide(locked.proposal, true);
      if (!releaseApplication(result)) setUnknownResult(locked.proposal.id);
      await agent.refresh(locked.conversationId);
    } catch {
      try {
        const state = await agent.refresh(locked.conversationId);
        const result = state?.proposals.find(value => value.id === locked.proposal.id);
        if (result && terminalProposal(result)) releaseApplication(result);
      } catch {
        /* The next explicit verification repeats the same original proposal. */
      }
    } finally {
      receiptRequest.current = false;
      setVerifying(false);
    }
  }

  // A modal review owns focus and makes the document behind it non-interactive.
  useEffect(() => {
    if (!props.open || !(overlay || expanded || proposal) || !root.current) return;
    const previous: Array<[HTMLElement, boolean]> = [];
    let child: HTMLElement = root.current;
    while (child.parentElement) {
      for (const sibling of child.parentElement.children) {
        if (sibling instanceof HTMLElement && sibling !== child && !sibling.classList.contains('agent-backdrop')) {
          previous.push([sibling, sibling.inert]);
          sibling.inert = true;
        }
      }
      child = child.parentElement;
      if (child === document.body) break;
    }
    return () => {
      for (const [element, inert] of previous) element.inert = inert;
    };
  }, [props.open, overlay, expanded, !!proposal]);
  function closeTop() {
    if (previewId) setPreviewId(null);
    else if (history) setHistory(false);
    else props.onClose();
  }
  if (!present) return null;
  const modal = overlay || expanded || !!proposal;
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      {modal ? (
        <Button
          variant="ghost"
          size="sm"
          className={`agent-backdrop${closing ? ' agent-backdrop-closing' : ''}`}
          aria-label="关闭助手覆盖层"
          onClick={closeTop}
          disabled={closing}
        />
      ) : null}
      <aside
        ref={root}
        className={`agent-panel${modal ? ' agent-panel-overlay' : ''}${expanded || proposal ? ' agent-panel-expanded' : ''}${proposal ? ' agent-panel-reviewing' : ''}${closing ? ' agent-panel-closing' : ''}`}
        style={{ '--agent-width': `${visibleWidth}px` } as React.CSSProperties}
        role={modal ? 'dialog' : 'complementary'}
        aria-modal={modal || undefined}
        aria-label="助手"
        aria-hidden={closing || undefined}
        inert={closing || undefined}
        onKeyDown={event => {
          if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
            event.stopPropagation();
            closeTop();
          }
          if (modal && event.key === 'Tab') {
            const elements = Array.from(
              root.current?.querySelectorAll<HTMLElement>(
                'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"], summary',
              ) ?? [],
            ).filter(element => element.getClientRects().length > 0);
            const first = elements[0];
            const last = elements.at(-1);
            if (event.shiftKey && document.activeElement === first) {
              event.preventDefault();
              last?.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
              event.preventDefault();
              first?.focus();
            }
          }
        }}
      >
        {!modal ? (
          <div
            className="agent-resize focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]"
            role="separator"
            tabIndex={0}
            aria-label="调整助手宽度"
            aria-orientation="vertical"
            aria-valuemin={minimumWidth}
            aria-valuemax={widthLimit}
            aria-valuenow={visibleWidth}
            onKeyDown={event => {
              if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                event.preventDefault();
                setWidth(value =>
                  Math.max(
                    minimumWidth,
                    Math.min(widthLimit, Math.min(value, widthLimit) + (event.key === 'ArrowLeft' ? 20 : -20)),
                  ),
                );
              }
            }}
            onPointerDown={event => {
              const start = event.clientX;
              const initial = visibleWidth;
              const handle = event.currentTarget;
              handle.setPointerCapture(event.pointerId);
              handle.onpointermove = move =>
                setWidth(Math.max(minimumWidth, Math.min(widthLimit, initial + start - move.clientX)));
              handle.onpointerup = () => {
                handle.onpointermove = null;
              };
            }}
          />
        ) : null}
        <header className="agent-header in-[.agent-panel-reviewing]:hidden flex min-h-14 flex-wrap shrink-0 items-center gap-0.5 border-b border-subtle px-3 py-2 max-md:pt-[max(8px,env(safe-area-inset-top))]">
          <div className="agent-title flex min-w-0 flex-[1_1_120px] items-center gap-2.5 pr-2">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-selected text-accent">
              <SparkleIcon size={18} />
            </span>
            <div className="min-w-0">
              <span className="block text-[0.8125rem] leading-4 text-subtle">知识助手</span>
              <h2
                className="m-0 truncate text-sm leading-5 font-semibold"
                title={snapshot?.conversation.title ?? '新对话'}
              >
                {snapshot?.conversation.title ?? '新对话'}
              </h2>
            </div>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="shrink-0"
            aria-label={history ? '返回对话' : '历史对话'}
            aria-pressed={history}
            disabled={!!applying}
            title="历史对话"
            onClick={() => {
              setHistory(value => !value);
              setPreviewId(null);
            }}
          >
            <ClockCounterClockwiseIcon size={19} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="shrink-0"
            aria-label="新建会话"
            disabled={!!applying}
            title="新建会话"
            onClick={() => {
              agent.setConversationId(null);
              setHistory(false);
            }}
          >
            <PlusIcon size={19} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="shrink-0"
            aria-label={expanded ? '收起宽阅读模式' : '展开宽阅读模式'}
            onClick={() => setExpanded(value => !value)}
          >
            {expanded ? <ArrowsInIcon size={19} /> : <ArrowsOutIcon size={19} />}
          </Button>
          <Button variant="ghost" size="icon" className="shrink-0" aria-label="关闭助手" onClick={props.onClose}>
            <XIcon size={19} />
          </Button>
        </header>
        {proposal && (
          <div className="agent-mobile-review-switch">
            <SegmentedControl
              label="助手工作区"
              className="w-full"
              value={reviewChatOpen ? 'chat' : 'preview'}
              items={[
                { value: 'preview', label: '修改预览' },
                { value: 'chat', label: '对话' },
              ]}
              onChange={value => setReviewChatOpen(value === 'chat')}
            />
          </div>
        )}
        <div
          className="agent-status shrink-0 border-b border-subtle bg-surface px-4 py-2 text-xs leading-relaxed text-muted empty:hidden"
          role="status"
          aria-live="polite"
        >
          {agent.connection}
        </div>
        {agent.error ? (
          <div
            className="agent-error shrink-0 bg-[var(--status-danger-surface)] px-4 py-3 text-sm text-danger [overflow-wrap:anywhere]"
            role="alert"
          >
            {agent.error}
          </div>
        ) : null}
        {unknownResult ? (
          <div
            className="agent-status shrink-0 border-b border-subtle bg-surface px-4 py-2 text-xs leading-relaxed text-muted empty:hidden"
            role="status"
          >
            修改结果待核实。
            <Button variant="ghost" disabled={verifying} onClick={() => void verifyReceipt()}>
              {verifying ? '正在核实…' : '核实修改结果'}
            </Button>
          </div>
        ) : null}
        {history ? (
          <AgentHistory agent={agent} onSelect={() => setHistory(false)} />
        ) : (
          <div
            className={`agent-workspace${proposal ? ` agent-workspace-review${reviewChatOpen ? ' with-chat' : ''}` : ''}`}
          >
            {proposal ? (
              <AgentReview
                key={proposal.id}
                proposal={proposal}
                preview={preview}
                position={reviewPositions.current.get(proposal.id)!}
                highlightToken={highlightToken}
                ready={previewReady}
                failed={previewFailed}
                applying={!!applying}
                unsaved={
                  !!props.currentDocumentId &&
                  affectedDocumentIds(proposal).includes(props.currentDocumentId) &&
                  !!props.saveStatus &&
                  props.saveStatus !== 'saved'
                }
                chatOpen={reviewChatOpen}
                onRefine={() => refineProposal(proposal)}
                onChatToggle={() => setReviewChatOpen(value => !value)}
                onClose={() => setPreviewId(null)}
                onReady={setPreviewReady}
                onFailure={() => setPreviewFailed(true)}
                onApply={() => void approve(proposal)}
                onReject={() =>
                  void agent.act(async () => {
                    await agent.decide(proposal, false);
                    await agent.refresh();
                  })
                }
                onRegenerate={() => {
                  agent.updateDraft({ text: `请重新读取文章并重新生成提案：${proposal.summary}` });
                  setPreviewId(null);
                }}
                onOpenDocument={() => {
                  void openAppliedProposal(proposal);
                }}
              />
            ) : null}
            <ThreadPrimitive.Root className="agent-thread min-h-0 min-w-0 flex-col">
              {currentTask ? (
                <AgentTaskProgress
                  task={currentTask}
                  artifacts={snapshot?.artifacts.filter(artifact => artifact.taskId === currentTask.id) ?? []}
                  busy={agent.busy || Boolean(active)}
                  onResume={
                    currentTask.status === 'blocked' && currentTaskRun
                      ? () => void agent.resume(currentTaskRun.id)
                      : undefined
                  }
                />
              ) : null}
              <ThreadPrimitive.Viewport
                ref={viewport}
                className="agent-messages relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-5 pt-6 pb-3 max-md:px-4"
                autoScroll={false}
                scrollToBottomOnRunStart={false}
                scrollToBottomOnInitialize={false}
                scrollToBottomOnThreadSwitch={false}
                onScroll={event => {
                  const node = event.currentTarget;
                  const previousTop = scrollState.current.top;
                  if (!pagingAnchor.current) rememberScroll(node);
                  if (node.scrollTop < previousTop && node.scrollTop < 80 && !agent.earlierError)
                    void loadEarlierMessages();
                }}
              >
                <div ref={messageContent} className="agent-message-content min-w-0">
                  {snapshot?.nextMessageCursor ? (
                    <div className="agent-earlier-messages grid justify-items-center pt-1 pb-4 text-xs text-muted">
                      <Button
                        variant="ghost"
                        type="button"
                        disabled={agent.loadingEarlier}
                        onClick={() => void loadEarlierMessages()}
                      >
                        {agent.loadingEarlier
                          ? '正在加载更早消息…'
                          : agent.earlierError
                            ? '重试加载更早消息'
                            : '加载更早消息'}
                      </Button>
                      {agent.earlierError ? <p role="alert">{agent.earlierError}</p> : null}
                    </div>
                  ) : null}
                  {agent.loadingConversation ? (
                    <section className="agent-conversation-loading" role="status" aria-label="正在读取当前会话">
                      <span />
                      <span />
                      <span />
                      <p>正在读取当前会话…</p>
                    </section>
                  ) : !messages.length && !sendFeedback ? (
                    <section className="agent-empty px-1 pt-9 pb-6 max-md:pt-6">
                      <div className="agent-empty-mark mb-6 grid size-10 place-items-center rounded-xl bg-selected text-accent">
                        <SparkleIcon size={28} weight="light" />
                      </div>
                      <h2 className="my-3 text-[1.375rem] leading-snug font-semibold tracking-tight">一起理清思路</h2>
                      <p className="mb-6 text-sm leading-relaxed text-muted">
                        从一个问题、一个想法，或眼前这篇文章开始。
                      </p>
                      {(props.currentDocumentId
                        ? ['解释这篇文章', '帮我精简这篇文章', '检索并补充资料']
                        : ['搜索知识库中的相关内容', '帮我整理一个新想法', '搜索网页资料']
                      ).map(text => (
                        <Button
                          variant="secondary"
                          className="agent-suggestion my-1 w-full justify-between rounded-lg border-0 bg-panel/50 px-3 py-2.5 text-left text-sm font-normal hover:bg-hover"
                          key={text}
                          onClick={() => {
                            agent.updateDraft({ text });
                            if (
                              props.currentDocumentId &&
                              !draft.contexts.some(context => context.documentId === props.currentDocumentId)
                            )
                              attachArticle();
                            input.current?.focus();
                          }}
                        >
                          <span>{text}</span>
                          <span className="text-subtle" aria-hidden="true">
                            ↗
                          </span>
                        </Button>
                      ))}
                      <p className="agent-muted text-xs leading-relaxed text-muted">
                        引用文章或选中文字，让回答更贴近你的内容。
                      </p>
                    </section>
                  ) : null}
                  {sendFeedback ? (
                    <section className="agent-send-feedback" role="status" aria-live="polite">
                      <p className="agent-send-feedback-stage flex items-center gap-2">
                        <span className="agent-run-status-dot" aria-hidden="true" />
                        {sendFeedback.phase === 'preparing'
                          ? '正在准备发送…'
                          : sendFeedback.phase === 'sending'
                            ? '正在发送请求…'
                            : '请求已接收，正在等待助手回复…'}
                      </p>
                      <p>{sendFeedback.draft.text.trim()}</p>
                    </section>
                  ) : null}
                  <MessageExtras.Provider
                    value={id => {
                      const message = snapshot?.messages.find(item => item.id === id);
                      const runs =
                        snapshot?.runs.filter(
                          run => (runMessageAnchor(run.id, snapshot.messages, agent.live) ?? `run-${run.id}`) === id,
                        ) ?? [];
                      return (
                        <>
                          {message?.role === 'user' && message.contexts.length ? (
                            <details className="agent-context-receipt mt-1 mb-3 text-xs text-muted">
                              <summary className="cursor-pointer rounded py-2 leading-relaxed [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]">
                                已引用 {message.contexts.length} 项上下文
                              </summary>
                              {message.contexts.map((context, index) => (
                                <ContextItem key={index} context={context} onOpen={props.onOpenDocument} />
                              ))}
                            </details>
                          ) : null}
                          {runs.map(run => (
                            <AgentTurnResult
                              key={run.id}
                              run={run}
                              proposals={snapshot?.proposals.filter(item => item.runId === run.id) ?? []}
                              events={agent.events}
                              busy={agent.busy || !!active}
                              onOpenDocument={props.onOpenDocument}
                              onOpenProposal={item => {
                                void openAppliedProposal(item);
                              }}
                              onCancel={() => void agent.cancel(run.id)}
                              onResume={() => void agent.resume(run.id)}
                              onRefine={refineProposal}
                              onPreview={item => {
                                previewTrigger.current =
                                  document.activeElement instanceof HTMLElement ? document.activeElement : null;
                                setHighlightToken(value => value + 1);
                                if (previewId !== item.id) {
                                  setPreviewFailed(false);
                                  setPreviewReady(false);
                                }
                                setPreviewId(item.id);
                              }}
                            />
                          ))}
                        </>
                      );
                    }}
                  >
                    <ThreadPrimitive.Messages components={{ Message }} />
                  </MessageExtras.Provider>
                  <ThreadPrimitive.ScrollToBottom className="agent-new-content sticky bottom-2 mx-auto mt-2 flex min-h-9 cursor-pointer items-center rounded-full border border-subtle bg-raised px-3.5 py-2 text-xs text-foreground shadow-sm hover:bg-hover disabled:hidden focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)] pointer-coarse:min-h-11">
                    有新内容 ↓
                  </ThreadPrimitive.ScrollToBottom>
                </div>
              </ThreadPrimitive.Viewport>
              <form
                className="agent-composer mx-3 mb-3 flex min-h-0 min-w-0 max-h-[60dvh] shrink-0 flex-col max-md:mb-[max(12px,env(safe-area-inset-bottom))]"
                onSubmit={event => {
                  event.preventDefault();
                  if (!composing.current && canSend) void agent.send();
                }}
              >
                <div className="agent-composer-content min-h-0 overflow-y-auto">
                  {agent.uploads.map(upload => (
                    <div
                      className="agent-upload mb-2 rounded-lg border border-subtle p-2 text-xs [overflow-wrap:anywhere]"
                      key={upload.id}
                    >
                      <span>
                        {upload.file.name} · {upload.status === 'uploading' ? '正在上传…' : '上传失败'}
                      </span>
                      {upload.status === 'uploading' ? (
                        <progress
                          className="block w-full accent-[var(--accent)]"
                          aria-label={`上传 ${upload.file.name}`}
                        />
                      ) : (
                        <>
                          <p role="alert">{upload.error}</p>
                          <Button variant="ghost" type="button" onClick={() => agent.retryUpload(upload.id)}>
                            重试上传
                          </Button>
                        </>
                      )}
                      <Button variant="ghost" type="button" onClick={() => agent.removeUpload(upload.id)}>
                        {upload.status === 'uploading' ? '取消上传' : '移除附件'}
                      </Button>
                    </div>
                  ))}
                  {draft.contexts.length ? (
                    <div className="agent-context-list mb-2 flex max-h-30 flex-wrap gap-1.5 overflow-auto">
                      {draft.contexts.map((context, index) => (
                        <div
                          key={index}
                          className="agent-context-chip flex max-w-full items-start gap-1 rounded-md border border-subtle bg-panel/60 pl-2 text-xs [&>details]:min-w-0 [&>details]:flex-1 [&>button]:shrink-0"
                        >
                          <ContextItem context={context} onOpen={props.onOpenDocument} />
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-7 min-h-7"
                            type="button"
                            aria-label={`移除${context.title ?? '上下文'}`}
                            onClick={() =>
                              agent.updateDraft({
                                contexts: draft.contexts.filter((_, position) => position !== index),
                              })
                            }
                          >
                            <XIcon size={16} />
                          </Button>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {unsupportedImage ? (
                    <p role="alert">当前模型不支持图片，请移除图片附件或选择支持图片的模型。</p>
                  ) : null}
                  {!models.length ? (
                    <p>
                      先配置一个模型连接。
                      <Link
                        className="text-accent underline focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]"
                        to="/settings"
                      >
                        前往设置
                      </Link>
                      ，已输入内容会保留。
                    </p>
                  ) : null}
                  <div className="agent-prompt-shell rounded-xl border border-control bg-raised p-2 transition-colors focus-within:border-[var(--focus-ring)] has-[textarea:focus-visible]:outline-2 has-[textarea:focus-visible]:outline-offset-2 has-[textarea:focus-visible]:outline-[var(--focus-ring)]">
                    <label className="agent-input-label sr-only" htmlFor="agent-message-input">
                      给助手的问题
                    </label>
                    <Textarea
                      variant="plain"
                      className="block max-h-[24dvh] min-h-20 w-full resize-none rounded-lg border-0 bg-transparent p-2 font-[inherit] text-sm leading-relaxed text-foreground outline-none [field-sizing:content] placeholder:text-subtle max-md:text-base"
                      id="agent-message-input"
                      ref={input}
                      value={draft.text}
                      maxLength={16000}
                      rows={2}
                      placeholder="问点什么，或描述你想做的修改…"
                      onChange={event => agent.updateDraft({ text: event.target.value })}
                      onCompositionStart={() => {
                        composing.current = true;
                      }}
                      onCompositionEnd={() => {
                        composing.current = false;
                      }}
                      onKeyDown={event => {
                        if (
                          event.key === 'Enter' &&
                          !event.shiftKey &&
                          !event.nativeEvent.isComposing &&
                          !composing.current &&
                          window.matchMedia('(pointer: fine)').matches
                        ) {
                          event.preventDefault();
                          if (canSend) void agent.send();
                        }
                      }}
                    />
                    {draft.refineProposalId ? (
                      <div className="agent-refinement-context m-1 rounded-lg bg-panel p-2 text-xs text-muted">
                        <span>
                          继续调整：
                          {snapshot?.proposals.find(item => item.id === draft.refineProposalId)?.summary ?? '已选提案'}
                        </span>
                        <Button
                          variant="ghost"
                          type="button"
                          onClick={() => agent.updateDraft({ refineProposalId: undefined })}
                        >
                          取消继续调整
                        </Button>
                        <p>保留上一版，新建议仍需确认后才会应用。</p>
                      </div>
                    ) : pending.length ? (
                      <p className="agent-muted text-xs leading-relaxed text-muted">
                        发送其他要求会放弃待确认提案。要保留修改基础，请先选择“继续调整”。
                      </p>
                    ) : null}
                  </div>
                </div>
                <div className="agent-composer-tools mt-1 flex min-w-0 shrink-0 flex-wrap items-center gap-1 rounded-lg border border-control bg-raised p-2">
                  <AgentAttachments
                    canAttachArticle={!!props.currentDocumentId}
                    disabled={draft.contexts.length + agent.uploads.length >= 12}
                    onArticle={attachArticle}
                    onFile={file => {
                      void agent.uploadFile(file);
                    }}
                  />
                  <span className="sr-only" id={modelDescriptionId}>
                    {models.find(model => model.id === selectedModel)?.name}
                  </span>
                  <Combobox
                    className="agent-model-select w-0 min-w-0 flex-1 text-xs [&>span:first-child]:line-clamp-2"
                    variant="ghost"
                    aria-label="选择助手模型"
                    aria-describedby={modelDescriptionId}
                    value={selectedModel}
                    disabled={!models.length}
                    onValueChange={modelId => agent.updateDraft({ modelId })}
                  >
                    {!models.length ? (
                      <option value="">未配置模型</option>
                    ) : (
                      models.map(model => (
                        <option key={`${model.connectionName}:${model.id}`} value={model.id}>
                          {model.name}
                        </option>
                      ))
                    )}
                  </Combobox>
                  {active?.status === 'running' ? (
                    <Button
                      variant="ghost"
                      type="button"
                      aria-label="停止运行"
                      disabled={agent.busy}
                      onClick={() => void agent.cancel(active.id)}
                    >
                      <StopIcon size={18} />
                    </Button>
                  ) : null}
                  <Button type="submit" variant="primary" className="min-w-18 whitespace-normal" disabled={!canSend}>
                    <PaperPlaneTiltIcon size={17} />
                    <span>{agent.busy ? '提交中…' : active?.status === 'running' ? '排队' : '发送'}</span>
                  </Button>
                </div>
                <p className="agent-composer-note m-0 shrink-0 px-2 pt-2 text-[0.8125rem] leading-4 text-subtle">
                  修改会先生成提案，由你确认后应用。
                </p>
              </form>
            </ThreadPrimitive.Root>
          </div>
        )}
      </aside>
    </AssistantRuntimeProvider>
  );
}
function ContextItem({ context, onOpen }: { context: AgentContext; onOpen?: ((id: string) => void) | undefined }) {
  return (
    <details>
      <summary className="cursor-pointer rounded py-2 leading-relaxed [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]">
        {context.proposalId
          ? '上一版提案'
          : context.kind === 'asset'
            ? '附件'
            : context.kind === 'selection'
              ? '选区'
              : context.kind === 'draft'
                ? '未保存草稿'
                : '文章'}{' '}
        · {context.title ?? '无标题'}
      </summary>
      {context.proposalId ? (
        <p>本轮基于此前保存的建议稿继续调整，正式文章尚未因此修改。可在上一轮「查看修改」中查看完整建议。</p>
      ) : context.kind === 'asset' ? (
        <p>附件将在发送时读取；不支持的格式只附加资源，不读取正文。</p>
      ) : context.text ? (
        <p className="agent-context-text max-h-40 overflow-auto whitespace-pre-wrap">{context.text}</p>
      ) : (
        <p className="agent-context-text max-h-40 overflow-auto whitespace-pre-wrap">{contextPlainText(context)}</p>
      )}
      {context.documentId ? (
        <Button
          variant="ghost"
          type="button"
          onClick={() => {
            if (context.documentId) onOpen?.(context.documentId);
          }}
        >
          打开当前文章
        </Button>
      ) : null}
    </details>
  );
}

function contextPlainText(context: AgentContext) {
  try {
    return extractPlainText(parseEditorDocument(context.content)) || '空文章';
  } catch {
    return '文章将在发送时读取。';
  }
}
