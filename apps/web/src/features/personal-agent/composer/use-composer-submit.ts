import { type Dispatch, type MutableRefObject, type RefObject, type SetStateAction, useRef } from 'react';
import { notify } from '../../../ui/notifications';
import type { CompactionAvailability } from '../conversation/conversation-compaction-popover';
import type { SendMessageResult } from '../runtime/operation-outcome';
import type { ApprovalMode } from './agent-approval-control';
import { type AgentDraft, readAgentDraft, type SendOptions } from './agent-draft-storage';
import type { ComposerCompactionControl } from './composer-toolbar';
import { MAX_COMPACT_INSTRUCTION_CODE_POINTS, parseAgentSlashCommand } from './slash-commands';
import { articleDraftPrompt } from './use-composer-starter';

export interface UseComposerSubmitOptions {
  draftRef: MutableRefObject<AgentDraft>;
  scopeRef: MutableRefObject<string>;
  composing: MutableRefObject<boolean>;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  setDraft: Dispatch<SetStateAction<AgentDraft>>;
  persist: (next: AgentDraft | ((prev: AgentDraft) => AgentDraft)) => boolean;
  setCaret: Dispatch<SetStateAction<number>>;
  setDismissedTrigger: Dispatch<SetStateAction<string | null>>;
  frozenInput: boolean;
  running: boolean;
  available: boolean;
  busy: boolean;
  concurrentSend: boolean;
  hasPendingUploads: boolean;
  hasArticleTargetSource: boolean;
  canSupplement: boolean;
  activeTask?: { id: string; goalRevision: number } | undefined;
  approvalMode?: ApprovalMode | undefined;
  selectionRevision?: number | undefined;
  compactionControl?: ComposerCompactionControl | undefined;
  compactionAvailability: CompactionAvailability;
  compactingLocal: boolean;
  setCompactingLocal: Dispatch<SetStateAction<boolean>>;
  setSending: Dispatch<SetStateAction<boolean>>;
  onSend: (
    operationId: string,
    goal: string,
    options?: SendOptions,
  ) => Promise<SendMessageResult | boolean | 'rejected'>;
  onStage?: ((operationId: string, goal: string, options?: SendOptions, draft?: AgentDraft) => boolean) | undefined;
  onSelectionTaskSubmitted?: ((operationId: string, documentId: string) => void) | undefined;
  onSubmitted?: (() => void) | undefined;
}

export function useComposerSubmit({
  draftRef,
  scopeRef,
  composing,
  inputRef,
  setDraft,
  persist,
  setCaret,
  setDismissedTrigger,
  frozenInput,
  running,
  available,
  busy,
  concurrentSend,
  hasPendingUploads,
  hasArticleTargetSource,
  canSupplement,
  activeTask,
  approvalMode,
  selectionRevision,
  compactionControl,
  compactionAvailability,
  setCompactingLocal,
  setSending,
  onSend,
  onStage,
  onSelectionTaskSubmitted,
  onSubmitted,
}: UseComposerSubmitOptions) {
  const sendingNow = useRef(0);
  const compactingRef = useRef(false);

  function handlePrefillCompact() {
    if (frozenInput) return;
    const currentText = draftRef.current.text;
    const trimmed = currentText.trim();
    const isEmptyOrCompact = trimmed.length === 0 || parseAgentSlashCommand(trimmed)?.kind === 'compact';
    if (!isEmptyOrCompact) {
      notify({
        topic: 'agent-compact-prefill-blocked',
        message: '输入框已有未发送草稿，清空后输入 /compact 即可压缩',
        tone: 'error',
      });
      return;
    }
    const nextText = trimmed.length === 0 || trimmed.toLowerCase() === '/compact' ? '/compact ' : currentText;
    if (nextText !== currentText) {
      persist(prev => ({ ...prev, text: nextText }));
    }
    setCaret(nextText.length);
    setDismissedTrigger(null);
    inputRef.current?.focus({ preventScroll: true });
    requestAnimationFrame(() => {
      inputRef.current?.focus({ preventScroll: true });
      inputRef.current?.setSelectionRange(nextText.length, nextText.length);
    });
  }

  async function send(supplement = false, refocusInput = false) {
    if (composing.current) return;
    const currentDraft = draftRef.current;
    const slashCommand = parseAgentSlashCommand(currentDraft.text);
    if (slashCommand?.kind === 'compact') {
      if (compactingRef.current || compactionControl?.compacting) return;
      if (slashCommand.tooLong) {
        notify({
          topic: 'agent-conversation-compaction',
          message: `保留重点最多 ${MAX_COMPACT_INSTRUCTION_CODE_POINTS} 字（当前 ${slashCommand.instructionCodePoints} / ${MAX_COMPACT_INSTRUCTION_CODE_POINTS}）`,
          tone: 'error',
        });
        return;
      }
      if (!compactionAvailability.canCompact || !compactionControl?.onCompact) {
        notify({
          topic: 'agent-conversation-compaction',
          message: compactionAvailability.disabledReason ?? '当前无法压缩上下文',
          tone: 'error',
        });
        return;
      }
      compactingRef.current = true;
      setCompactingLocal(true);
      const commandScope = scopeRef.current;
      try {
        const result = await compactionControl.onCompact(slashCommand.instruction);
        if (scopeRef.current === commandScope) {
          persist(prev => ({ ...prev, text: '' }));
          setCaret(0);
          if (refocusInput) inputRef.current?.focus({ preventScroll: true });
        }
        notify({
          topic: 'agent-conversation-compaction',
          message:
            result && typeof result.compactedTurns === 'number' && result.compactedTurns > 0
              ? `已压缩较早上下文（涵盖 ${result.compactedTurns} 轮）`
              : '已压缩较早上下文',
          tone: 'success',
        });
      } catch (error) {
        notify({
          topic: 'agent-conversation-compaction',
          message: error instanceof Error && error.message ? error.message : '压缩上下文失败，请稍后重试。',
          tone: 'error',
        });
      } finally {
        compactingRef.current = false;
        setCompactingLocal(false);
      }
      return;
    }
    if (supplement && !canSupplement) return;
    const expandedVisualPrompt = slashCommand?.kind === 'visual_prompt' ? slashCommand.expandedPrompt : null;
    const text = expandedVisualPrompt
      ? expandedVisualPrompt
      : currentDraft.text.trim()
        ? currentDraft.text
        : articleDraftPrompt(currentDraft.options?.documentDraft?.request.kind, approvalMode);
    if (
      (sendingNow.current > 0 && !concurrentSend) ||
      (busy && !concurrentSend) ||
      !available ||
      !text ||
      hasArticleTargetSource ||
      hasPendingUploads
    )
      return;
    const isReplacing = Boolean(currentDraft.options?.replaceTask);
    const options = currentDraft.operationId
      ? currentDraft.options
      : {
          ...currentDraft.options,
          action: isReplacing ? 'new_task' : running && !supplement ? 'new_task' : currentDraft.options?.action,
          steer:
            !isReplacing && supplement && activeTask
              ? { id: activeTask.id, goalRevision: activeTask.goalRevision }
              : undefined,
          expectedSelectionRevision: !isReplacing && supplement ? undefined : selectionRevision,
        };
    const frozen: AgentDraft = {
      ...currentDraft,
      text,
      options: options && Object.values(options).some(value => value !== undefined) ? options : undefined,
      operationId: currentDraft.operationId ?? crypto.randomUUID(),
    };
    if (!persist(frozen)) return;
    sendingNow.current += 1;
    setSending(true);
    if (frozen.selection && frozen.operationId) {
      onSelectionTaskSubmitted?.(frozen.operationId, frozen.selection.documentId);
    }
    const goal = frozen.selection
      ? `${frozen.selection.text
          .replace(/\r\n?/g, '\n')
          .split('\n')
          .map(line => `> ${line}`)
          .join('\n')}\n\n${frozen.text}`
      : frozen.text;
    try {
      if (onStage) {
        if (!onStage(frozen.operationId!, goal, frozen.options, frozen)) return;
        if (!persist({ text: '', inputAssets: [], selectedSkills: [], options: { contexts: [], captures: [] } }))
          return;
        onSubmitted?.();
        if (refocusInput) inputRef.current?.focus({ preventScroll: true });
        await onSend(frozen.operationId!, goal, frozen.options);
        return;
      }
      const sendScope = scopeRef.current;
      const outcome = frozen.options
        ? await onSend(frozen.operationId!, goal, frozen.options)
        : await onSend(frozen.operationId!, goal);
      if (scopeRef.current !== sendScope) return;
      const current = readAgentDraft(sendScope);
      if (JSON.stringify(current) !== JSON.stringify(frozen)) {
        draftRef.current = current;
        setDraft(current);
        return;
      }
      const isRejected =
        outcome === 'rejected' ||
        (typeof outcome === 'object' && outcome !== null && !outcome.ok && outcome.status === 'rejected');
      const isOk = outcome === true || (typeof outcome === 'object' && outcome !== null && outcome.ok);
      if (isRejected) {
        persist(prev => (prev.operationId === frozen.operationId ? { ...frozen, operationId: undefined } : prev));
      }
      if (isOk) {
        persist({ text: '', inputAssets: [], selectedSkills: [], options: { contexts: [], captures: [] } });
        onSubmitted?.();
      }
    } catch {
      /* Unknown result keeps the exact operation and frozen input for replay. */
    } finally {
      sendingNow.current -= 1;
      setSending(sendingNow.current > 0);
    }
  }

  return {
    send,
    handlePrefillCompact,
  };
}
