import type { AgentMessagePosition } from '@dontskb/ui/agent-scroller';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { DraftStore } from '../documents/draft-store';
import { applicationLockTarget, canApplyAgentProposal } from './agent-application-policy';
import { appliedChangeTarget } from './agent-change-target';
import { composeAgentContexts } from './agent-context-policy';
import type { AgentPanelProps } from './agent-panel-props';
import { type PreviewPosition, readAgentPreview } from './agent-preview';
import { applicationIsPending } from './agent-provider';
import { agentStatusLabels as statusLabels } from './agent-turns';
import type { AgentContext, AgentProposal } from './agent-types';
import { useAgentConversation } from './use-agent-conversation';

export function useAgentPanelController(props: AgentPanelProps) {
  const agent = useAgentConversation();
  const { draft, snapshot } = agent;
  const [reviewChatOpen, setReviewChatOpen] = useState(false);
  const previewTrigger = useRef<HTMLElement | null>(null);
  const reviewPositions = useRef(new Map<string, PreviewPosition>());
  const messagePositions = useRef(new Map<string, AgentMessagePosition>());
  const [history, setHistory] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [width, setWidth] = useState(370);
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
  const overlay = props.presentation !== 'mobile-main' && viewportWidth < 768;
  const widthLimit = viewportWidth < 1440 ? Math.floor(viewportWidth * 0.44) : 480;
  const minimumWidth = Math.min(320, widthLimit);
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
  const active =
    snapshot?.runs.find(run => run.status === 'running') ?? snapshot?.runs.find(run => run.status === 'queued');
  const currentTask = active
    ? snapshot?.tasks.find(task => task.id === active.taskId)
    : [...(snapshot?.tasks ?? [])]
        .reverse()
        .find(task => ['active', 'waiting_input', 'waiting_confirmation', 'blocked'].includes(task.status));
  const currentTaskRun = currentTask ? snapshot?.runs.find(run => run.id === currentTask.runId) : undefined;
  const missingRunRefresh = useRef('');
  useEffect(() => {
    if (!currentTask || currentTaskRun) return;
    const key = `${agent.conversationId}:${currentTask.id}:${currentTask.runId ?? 'missing'}`;
    if (missingRunRefresh.current === key) return;
    missingRunRefresh.current = key;
    void agent.refresh().catch(() => {});
  }, [agent.conversationId, currentTask?.id, currentTask?.runId, currentTaskRun?.id]);
  const pending = snapshot?.proposals.filter(proposal => proposal.status === 'pending') ?? [];
  const replyRun = draft.replyToTaskId
    ? [...(snapshot?.runs ?? [])].reverse().find(run => run.taskId === draft.replyToTaskId)
    : undefined;
  const refinementRun = draft.refineProposalId
    ? snapshot?.runs.find(run => run.id === snapshot.proposals.find(item => item.id === draft.refineProposalId)?.runId)
    : undefined;
  const mode = replyRun?.interaction?.mode ?? refinementRun?.interaction?.mode ?? draft.mode ?? 'auto';
  const [preparingEdit, setPreparingEdit] = useState(false);
  const currentContext: AgentContext | undefined =
    props.currentDocumentId && props.documentContent
      ? {
          kind: props.saveStatus && props.saveStatus !== 'saved' ? 'draft' : 'document',
          documentId: props.currentDocumentId,
          title: props.documentTitle ?? '无标题',
          content: props.documentContent,
          ...(props.documentRevision ? { baseRevision: props.documentRevision } : {}),
        }
      : undefined;
  const contexts = composeAgentContexts(draft.contexts, currentContext, draft.excludedCurrentDocumentIds ?? [], false);
  const selectionDocumentIds = [
    ...new Set(
      contexts
        .filter(context => context.kind === 'selection')
        .map(context => context.documentId)
        .filter(Boolean),
    ),
  ];
  const editTarget =
    replyRun?.interaction?.documentId ??
    refinementRun?.interaction?.documentId ??
    draft.editTargetDocumentId ??
    (mode === 'auto'
      ? selectionDocumentIds.length > 1
        ? undefined
        : (selectionDocumentIds[0] ??
          contexts.find(context => context.documentId === props.currentDocumentId)?.documentId ??
          ([...new Set(contexts.map(context => context.documentId).filter(Boolean))].length === 1
            ? contexts.find(context => context.documentId)?.documentId
            : undefined))
      : mode === 'edit'
        ? (contexts.find(context => context.kind === 'selection')?.documentId ??
          (contexts.filter(context => context.documentId).length === 1
            ? contexts.find(context => context.documentId)?.documentId
            : undefined))
        : undefined);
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
  const canSend =
    !!draft.text.trim() &&
    !!models.length &&
    !agent.busy &&
    !preparingEdit &&
    !draft.selectionPreparing &&
    !(mode === 'edit' && draft.selectionError) &&
    !applying &&
    agent.uploads.length === 0 &&
    !unsupportedImage &&
    (mode !== 'edit' || !!editTarget || !!draft.refineProposalId || !!draft.replyToTaskId);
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
  }, [present, props.open, props.presentation]);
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
    if (props.presentation !== 'mobile-main' && props.open && present) input.current?.focus({ preventScroll: true });
  }, [present, props.open, props.presentation]);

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
      if (previous?.isConnected) previous.focus({ preventScroll: true });
      else input.current?.focus({ preventScroll: true });
    };
  }, [previewId]);
  useEffect(() => {
    setPreviewId(null);
    setPreviewFailed(false);
    reviewPositions.current.clear();
  }, [agent.conversationId]);
  useEffect(() => {
    if (!history) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    root.current?.querySelector<HTMLInputElement>('.agent-history input')?.focus({ preventScroll: true });
    return () => {
      if (previous?.isConnected && !previous.closest('[inert]')) previous.focus({ preventScroll: true });
      else input.current?.focus({ preventScroll: true });
    };
  }, [history]);
  function refineProposal(item: AgentProposal) {
    agent.updateDraft({
      refineProposalId: item.id,
      mode: snapshot?.runs.find(run => run.id === item.runId)?.interaction?.mode ?? 'edit',
      editTargetDocumentId: item.documentId,
    });
    if (previewId) setReviewChatOpen(true);
    requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
  }
  const editPreparationGeneration = useRef(0);
  async function prepareNewEdit(documentId: string, request: string, selection: boolean) {
    const text = draft.text.trim() ? `${draft.text}\n${request}` : request;
    if (selection) {
      agent.updateDraft({
        text,
        mode: 'ask',
        refineProposalId: undefined,
        replyToTaskId: undefined,
        editTargetDocumentId: undefined,
      });
      agent.setError('原选区的文章版本已变化，请重新选择要修改的文字；原要求已保留，不能扩大为整篇编辑。');
      void props.onOpenDocument?.(documentId);
    } else if (documentId === props.currentDocumentId && props.documentContent) {
      agent.updateDraft({
        text,
        mode: 'edit',
        editTargetDocumentId: documentId,
        refineProposalId: undefined,
        replyToTaskId: undefined,
        contexts: [
          {
            kind: 'document',
            documentId,
            title: props.documentTitle ?? '',
            content: props.documentContent,
            ...(props.documentRevision ? { baseRevision: props.documentRevision } : {}),
          },
          ...draft.contexts.filter(context => context.documentId !== documentId),
        ],
      });
    } else {
      // Commit the intended request before awaiting IO. Late reads never overwrite new typing or scope changes.
      agent.updateDraft({
        text,
        mode: 'edit',
        editTargetDocumentId: documentId,
        refineProposalId: undefined,
        replyToTaskId: undefined,
        contexts: draft.contexts.filter(context => context.documentId !== documentId),
      });
      const owner = agent.selectionVersion.current;
      const scope = agent.interactionVersion.current;
      const generation = ++editPreparationGeneration.current;
      setPreparingEdit(true);
      try {
        const page = await agent.documentApi.getDocument(documentId);
        if (
          owner !== agent.selectionVersion.current ||
          scope !== agent.interactionVersion.current ||
          generation !== editPreparationGeneration.current
        )
          return;
        agent.addContext({
          kind: 'document',
          documentId,
          title: page.title,
          content: page.content,
          baseRevision: page.revision,
        });
      } catch {
        if (scope === agent.interactionVersion.current)
          agent.setError('目标文章暂时无法读取，请打开原文章后重新发起修改，输入内容会保留。');
      } finally {
        if (generation === editPreparationGeneration.current) setPreparingEdit(false);
      }
    }
    setReviewChatOpen(true);
    requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
  }
  function regenerateProposal(item: AgentProposal) {
    const original = snapshot?.runs.find(run => run.id === item.runId)?.interaction;
    const ranges = readAgentPreview(item)?.metadata?.selectionRanges;
    return prepareNewEdit(
      item.documentId,
      `请重新读取文章并重新生成提案：${item.summary}`,
      !!original?.selectionRanges?.length || (Array.isArray(ranges) && ranges.length > 0),
    );
  }
  function restartEdit(
    task: NonNullable<typeof snapshot>['tasks'][number],
    run: NonNullable<typeof snapshot>['runs'][number],
  ) {
    if (!run.interaction?.documentId) return;
    return prepareNewEdit(
      run.interaction.documentId,
      `重新发起修改：${task.goal}`,
      !!run.interaction.selectionRanges?.length,
    );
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
    agent.addContext(context);
    agent.updateDraft({
      excludedCurrentDocumentIds: (draft.excludedCurrentDocumentIds ?? []).filter(id => id !== context.documentId),
    });
  }
  function removeContext(context: AgentContext) {
    agent.updateDraft({
      contexts: draft.contexts.filter(item => item !== context),
      ...(context.documentId === props.currentDocumentId
        ? {
            excludedCurrentDocumentIds: [
              ...new Set([...(draft.excludedCurrentDocumentIds ?? []), context.documentId!]),
            ],
          }
        : {}),
      ...(context.documentId === editTarget
        ? {
            mode: 'auto',
            editTargetDocumentId: undefined,
            refineProposalId: undefined,
            selectionPreparing: false,
            selectionError: '',
          }
        : {}),
    });
  }
  async function send() {
    if (!canSend) return;
    agent.setError('');
    const owner = agent.selectionVersion.current;
    const frozen = {
      ...draft,
      mode,
      contexts: draft.replyToTaskId ? [] : structuredClone(contexts),
      ...((mode === 'edit' || mode === 'auto') && editTarget && !draft.replyToTaskId
        ? { editTargetDocumentId: editTarget }
        : { editTargetDocumentId: undefined }),
    };
    if ((mode === 'edit' || mode === 'auto') && editTarget && !draft.refineProposalId && !draft.replyToTaskId) {
      if (mode === 'edit' && pending.length) {
        agent.setError('先继续调整、采用或拒绝已有建议，再发起新的内容修改。普通问题仍可直接发送。');
        return;
      }
      const selectionTargets = frozen.contexts.filter(
        context => context.documentId === editTarget && context.kind === 'selection',
      );
      if (mode === 'edit' && selectionTargets.length > 1) {
        agent.setError('请选择一份选区作为修改目标；移除其他选区材料后再发送，现有要求会保留。');
        return;
      }
      const target = selectionTargets[0] ?? frozen.contexts.find(context => context.documentId === editTarget);
      if (mode === 'edit' && (!target?.content || !target.baseRevision)) {
        agent.setError('请选择带版本的目标文章或重新选择文字。');
        return;
      }
      if (mode === 'edit' && target?.kind === 'selection' && !target.selectionRanges?.length) {
        agent.setError('这段选区暂时只能提问，请仅选择普通段落或标题中的文字。');
        return;
      }
      if (mode === 'auto' && (!target?.content || !target.baseRevision || selectionTargets.length > 1)) {
        frozen.mode = 'ask';
        frozen.editTargetDocumentId = undefined;
      } else if (target?.content && target.baseRevision && (mode === 'edit' || !pending.length)) {
        setPreparingEdit(true);
        try {
          if (editTarget === props.currentDocumentId && props.prepareAgentEdit)
            target.baseRevision = await props.prepareAgentEdit({
              content: target.content as NonNullable<typeof props.documentContent>,
              title: target.title ?? '无标题',
            });
          else if (editTarget === props.currentDocumentId && props.saveStatus && props.saveStatus !== 'saved')
            throw new Error('文章有未同步内容，请先保存后再发起修改，输入内容会保留。');
          else if (editTarget !== props.currentDocumentId && (await new DraftStore().get(editTarget!)))
            throw new Error('目标文章有本地草稿，请先打开并处理保存状态。');
        } catch (error) {
          if (mode === 'edit') {
            agent.setError(error instanceof Error ? error.message : '暂时无法准备修改，输入内容会保留。');
            return;
          }
          // Explicitly withhold editing after a failed checkpoint. Omitting the target
          // alone would let the server infer it again from a single attached article.
          frozen.mode = 'ask';
          frozen.editTargetDocumentId = undefined;
        } finally {
          setPreparingEdit(false);
        }
      }
    }
    if (owner !== agent.selectionVersion.current) {
      agent.setError('会话已切换，请返回原会话重新发送，输入内容已保留。');
      return;
    }
    await agent.send(frozen);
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
  useEffect(() => {
    if (!props.open || props.presentation !== 'mobile-main') return;
    const back = (event: Event) => {
      event.preventDefault();
      if (history) setHistory(false);
      else if (previewId) setPreviewId(null);
      else props.onClose();
    };
    window.addEventListener('dontskb:mobile-back-action', back);
    return () => window.removeEventListener('dontskb:mobile-back-action', back);
  }, [props.open, props.presentation, props.onClose, history, previewId]);
  function closeTop() {
    if (history) setHistory(false);
    else if (previewId) setPreviewId(null);
    else props.onClose();
  }

  return {
    props,
    agent,
    draft,
    snapshot,
    reviewChatOpen,
    setReviewChatOpen,
    previewTrigger,
    reviewPositions,
    messagePositions,
    history,
    setHistory,
    expanded,
    setExpanded,
    width,
    setWidth,
    previewId,
    setPreviewId,
    highlightToken,
    setHighlightToken,
    openAppliedProposal,
    previewFailed,
    setPreviewFailed,
    previewReady,
    setPreviewReady,
    applying,
    setApplying,
    unknownResult,
    setUnknownResult,
    viewportWidth,
    setViewportWidth,
    present,
    setPresent,
    closing,
    setClosing,
    overlay,
    widthLimit,
    minimumWidth,
    visibleWidth,
    root,
    input,
    trigger,
    focusCycle,
    composing,
    receiptRequest,
    lockedProposal,
    verifying,
    setVerifying,
    active,
    currentTask,
    currentTaskRun,
    pending,
    mode,
    contexts,
    editTarget,
    preparingEdit,
    send,
    removeContext,
    sendFeedback,
    proposal,
    preview,
    models,
    modelDescriptionId,
    selectedModel,
    unsupportedImage,
    canSend,
    refineProposal,
    regenerateProposal,
    restartEdit,
    attachArticle,
    terminalProposal,
    releaseApplication,
    approve,
    verifyReceipt,
    closeTop,
  };
}
export type AgentPanelController = ReturnType<typeof useAgentPanelController>;
