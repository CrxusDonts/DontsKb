import { isImeComposing } from '@dontskb/editor/browser/ime';
import { cn } from '@dontskb/ui/kit/cn';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { Minimize2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { notify } from '../../../ui/notifications';
import { matchesMediaQuery } from '../../../ui/use-media-query';
import type { AssetApi } from '../../assets/asset-api';
import { resolveCompactionAvailability } from '../conversation/conversation-compaction-popover';
import { PromptInput } from '../cuelark/prompt-input';
import type { AgentSkillsApi } from '../skills/agent-skills-api';
import { MAX_SELECTED_SKILLS } from '../skills/skill-frontmatter';
import type { ApprovalMode } from './agent-approval-control';
import { type AgentDraft, readAgentDraft, type SendOptions } from './agent-draft-storage';
import type { AgentModelChoice } from './agent-model-control';
import { type Attachment, AttachmentPicker, type SearchAttachments } from './attachment-picker';
import { ComposerContextArea, ComposerStatusNotices } from './composer-context-chips';
import { ComposerQuickMenu } from './composer-quick-menu';
import { type ComposerCompactionControl, ComposerToolbar } from './composer-toolbar';
import { ComposerDropOverlay } from './file-upload-bar';
import { MAX_COMPACT_INSTRUCTION_CODE_POINTS, parseAgentSlashCommand } from './slash-commands';
import { useComposerAttachments } from './use-composer-attachments';
import { useComposerDraft } from './use-composer-draft';
import { useComposerQuickMenuController } from './use-composer-quick-menu-controller';
import { articleDraftPrompt, type ComposerStarter, useComposerStarter } from './use-composer-starter';

export type { SendOptions } from './agent-draft-storage';
export { DONTSKB_DOCUMENT_DRAG_MIME } from './use-composer-attachments';

export function AgentComposer({
  scope,
  focusEntry,
  draftSyncSeq,
  running,
  available,
  busy,
  onSend,
  onStage,
  concurrentSend = false,
  activeTask,
  onSearch,
  onSearchCaptures,
  onLoadTargetDocument,
  currentDocument,
  currentCapture,
  initialCaptures,
  modelName,
  modelChoice,
  approvalControl,
  compactionControl,
  selectionRevision,
  onStop,
  stopLabel = '停止',
  starter,
  onStarterConsumed,
  onSelectionTaskSubmitted,
  skillsApi,
  skillsScope = scope,
  assetApi,
  maxInputAssets = 5,
  maxFileBytes = 6 * 1024 * 1024,
}: {
  focusEntry?: 'home' | 'new' | undefined;
  draftSyncSeq?: number | undefined;
  skillsApi?: AgentSkillsApi | undefined;
  skillsScope?: string | undefined;
  assetApi?: AssetApi | undefined;
  maxInputAssets?: number | undefined;
  maxFileBytes?: number | undefined;
  scope: string;
  running: boolean;
  available: boolean;
  busy: boolean;
  onSend: (operationId: string, goal: string, options?: SendOptions) => Promise<boolean | 'rejected'>;
  onStage?: (operationId: string, goal: string, options?: SendOptions, draft?: AgentDraft) => boolean;
  concurrentSend?: boolean;
  activeTask?: { id: string; goalRevision: number } | undefined;
  onSearch?: SearchAttachments | undefined;
  onSearchCaptures?: SearchAttachments | undefined;
  onLoadTargetDocument?: ((id: string, signal: AbortSignal) => Promise<Attachment & { revision: number }>) | undefined;
  currentDocument?: (Attachment & { revision: number }) | undefined;
  currentCapture?: (Attachment & { revision: number }) | undefined;
  initialCaptures?: Attachment[] | undefined;
  modelName?: string | undefined;
  selectionRevision?: number | undefined;
  modelChoice?: AgentModelChoice | undefined;
  approvalControl?:
    | {
        mode: ApprovalMode;
        onChange: (next: ApprovalMode) => void | Promise<unknown>;
        busy?: boolean | undefined;
        error?: string | null | undefined;
      }
    | undefined;
  compactionControl?: ComposerCompactionControl | undefined;
  onStop?: (() => void) | undefined;
  stopLabel?: string | undefined;
  onSelectionTaskSubmitted?: ((operationId: string, documentId: string) => void) | undefined;
  starter?: ComposerStarter | undefined;
  onStarterConsumed?: (() => void) | undefined;
}) {
  const [sending, setSending] = useState(false);
  const sendingNow = useRef(0);
  const [compactingLocal, setCompactingLocal] = useState(false);
  const compactingRef = useRef(false);
  const composing = useRef(false);
  const [isComposingState, setIsComposingState] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (focusEntry && matchesMediaQuery('(hover: hover) and (pointer: fine)')) {
      input.current?.focus({ preventScroll: true });
    }
  }, [focusEntry]);

  const [picker, setPicker] = useState<'page' | 'capture' | null>(null);
  const draftCallbacksRef = useRef({
    onPersist: () => {},
    onScopeReset: (_restoredText: string) => {},
    onNewScopeTransition: (_previousScope: string, _nextScope: string, _nextText?: string) => {},
  });
  const { draft, setDraft, draftRef, scopeRef, storageError, persist } = useComposerDraft({
    scope,
    draftSyncSeq,
    onPersist: () => draftCallbacksRef.current.onPersist(),
    onScopeReset: restoredText => draftCallbacksRef.current.onScopeReset(restoredText),
    onNewScopeTransition: (previousScope, nextScope, nextText) =>
      draftCallbacksRef.current.onNewScopeTransition(previousScope, nextScope, nextText),
  });

  const frozenInput = !!draft.operationId || (!onStage && sending);
  const contexts = draft.options?.contexts ?? [];
  const captures = draft.options?.captures ?? [];
  const inputAssets = draft.inputAssets ?? [];
  const selectedSkills = draft.selectedSkills ?? [];
  const full = contexts.length + captures.length >= 5;
  const executionInputs = draft.options?.executionInputs;
  const workflow = draft.options?.workflow;

  const {
    attachmentError,
    setAttachmentError,
    dragMode,
    fileInput,
    pendingUploads,
    canUpload,
    resetAttachments,
    removeUploadedFile,
    startFileUploads,
    retryPendingUpload,
    removePendingUpload,
    handleDragEnter,
    handleDragOver,
    handleDragLeave,
    handlePaste,
    handleDrop,
  } = useComposerAttachments({
    assetApi,
    draftRef,
    persist,
    focusInput: () => input.current?.focus({ preventScroll: true }),
    contexts,
    full,
    frozenInput,
    blocked: frozenInput || !!workflow,
    maxInputAssets,
    maxFileBytes,
  });

  const hasPendingUploads = pendingUploads.length > 0;
  const {
    adjustmentTooLong,
    setAdjustmentTooLong,
    selectionError,
    articleTargetSource,
    setArticleTargetSource,
    articlePrompt,
    bypassApproval,
    selectArticleDraft,
    clearAutoSendStarter,
    resetStarterState,
    migrateInitialCapturesScope,
    queueArticleDraftAutoSend,
  } = useComposerStarter({
    scope,
    draft,
    draftRef,
    persist,
    frozenInput,
    full,
    storageError,
    available,
    busy,
    sending,
    hasPendingUploads,
    approvalMode: approvalControl?.mode,
    selectionRevision,
    currentDocument,
    currentCapture,
    initialCaptures,
    starter,
    onStarterConsumed,
    onSearch,
    onLoadTargetDocument,
    inputRef: input,
  });

  const compactingNow = Boolean(compactionControl?.compacting || compactingLocal);
  const compactionAvailability = resolveCompactionAvailability(
    compactionControl ? { ...compactionControl, compacting: compactingNow } : undefined,
  );
  const parsedSlashCommand = parseAgentSlashCommand(draft.text);
  const isCompactCommand = parsedSlashCommand?.kind === 'compact';

  const { quickMenuId, setCaret, setDismissedTrigger, quickTrigger, quickMenu, selectQuickMenuItem } =
    useComposerQuickMenuController({
      draft,
      frozenInput,
      isComposingState,
      full,
      skillsApi,
      skillsScope,
      hasSystemCommands: true,
      commandAvailability: {
        compactDisabled: !compactionAvailability.canCompact,
        compactDisabledReason: compactionAvailability.disabledReason,
      },
      onSearch,
      onSearchCaptures,
      persist,
      setAttachmentError,
      inputRef: input,
    });

  draftCallbacksRef.current = {
    onPersist: clearAutoSendStarter,
    onScopeReset: restoredText => {
      resetStarterState();
      setDismissedTrigger(null);
      setPicker(null);
      resetAttachments();
      setCaret(restoredText.length);
    },
    onNewScopeTransition: (previousScope, nextScope, nextText) => {
      migrateInitialCapturesScope(previousScope, nextScope);
      if (nextText !== undefined) {
        setCaret(current => Math.min(current, nextText.length));
      }
    },
  };

  const filesFull = inputAssets.length + pendingUploads.length >= maxInputAssets;
  const targetRef = draft.options?.targetRef;
  const targetRefMeta = draft.options?.targetRefMeta;
  const outputContext = draft.options?.outputContext;
  const documentDraft = draft.options?.documentDraft;
  const isRework = Boolean(draft.options?.rework);
  const canSupplement =
    !!activeTask &&
    !isCompactCommand &&
    !frozenInput &&
    !isComposingState &&
    !!draft.text.trim() &&
    !workflow &&
    !draft.selection &&
    !hasPendingUploads &&
    contexts.length + captures.length + inputAssets.length + selectedSkills.length === 0 &&
    !executionInputs &&
    !targetRef &&
    !outputContext &&
    !documentDraft &&
    !isRework;

  function removeSelectedSkill(id: string) {
    if (frozenInput) return;
    persist(prev => {
      const remaining = (prev.selectedSkills ?? []).filter(item => item.id !== id);
      const nextSkillIds = remaining.map(item => item.id);
      const nextOptions: SendOptions = { ...prev.options };
      if (nextSkillIds.length) nextOptions.skillIds = nextSkillIds;
      else delete nextOptions.skillIds;
      return {
        ...prev,
        selectedSkills: remaining,
        options: nextOptions,
      };
    });
  }

  // 现代浏览器由 Textarea 的 field-sizing: content 原生自适应高度，仅在不支持时回退到 JS 测量。
  useEffect(() => {
    if (!input.current) return;
    if (typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('field-sizing', 'content')) {
      input.current.style.height = '';
      return;
    }
    input.current.style.height = 'auto';
    input.current.style.height = `${Math.min(input.current.scrollHeight, 184)}px`;
  }, [draft.text]);

  function add(kind: 'page' | 'capture', item: Attachment) {
    if (frozenInput || full) return;
    const field = kind === 'page' ? 'contexts' : 'captures';
    persist(prev => {
      const items = prev.options?.[field] ?? [];
      const total = (prev.options?.contexts?.length ?? 0) + (prev.options?.captures?.length ?? 0);
      if (total >= 5 || items.some(value => value.id === item.id)) return prev;
      return { ...prev, options: { ...prev.options, [field]: [...items, item] } };
    });
    setPicker(null);
    input.current?.focus({ preventScroll: true });
  }

  function handlePrefillCompact() {
    if (frozenInput) return;
    const currentText = draftRef.current.text;
    const trimmed = currentText.trim();
    const isEmptyOrCompact = trimmed.length === 0 || parseAgentSlashCommand(trimmed) !== null;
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
    input.current?.focus({ preventScroll: true });
    requestAnimationFrame(() => {
      input.current?.focus({ preventScroll: true });
      input.current?.setSelectionRange(nextText.length, nextText.length);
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
          if (refocusInput) input.current?.focus({ preventScroll: true });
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
    const text = currentDraft.text.trim()
      ? currentDraft.text
      : articleDraftPrompt(currentDraft.options?.documentDraft?.request.kind, approvalControl?.mode);
    if (
      (sendingNow.current > 0 && !concurrentSend) ||
      (busy && !concurrentSend) ||
      !available ||
      !text ||
      articleTargetSource ||
      hasPendingUploads
    )
      return;
    const options = currentDraft.operationId
      ? currentDraft.options
      : {
          ...currentDraft.options,
          action: running && !supplement ? 'new_task' : currentDraft.options?.action,
          steer: supplement && activeTask ? { id: activeTask.id, goalRevision: activeTask.goalRevision } : undefined,
          expectedSelectionRevision: supplement ? undefined : selectionRevision,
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
        if (refocusInput) input.current?.focus({ preventScroll: true });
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
      if (outcome === 'rejected') {
        persist(prev => (prev.operationId === frozen.operationId ? { ...frozen, operationId: undefined } : prev));
      }
      if (outcome === true) {
        persist({ text: '', inputAssets: [], selectedSkills: [], options: { contexts: [], captures: [] } });
      }
    } catch {
      /* Unknown result keeps the exact operation and frozen input for replay. */
    } finally {
      sendingNow.current -= 1;
      setSending(sendingNow.current > 0);
    }
  }

  const sendLabel = draft.operationId ? '核实并重试' : running ? '排队为新任务' : '发送';
  const hasSendTarget = !!draft.text.trim() || !!articlePrompt;
  const compactTooLong = Boolean(parsedSlashCommand?.tooLong);
  const sendDisabled = isCompactCommand
    ? compactTooLong || compactingNow || frozenInput || storageError
    : (sending && !concurrentSend) ||
      (busy && !concurrentSend) ||
      !available ||
      !hasSendTarget ||
      storageError ||
      !!articleTargetSource ||
      hasPendingUploads;

  return (
    <div className="@container shrink-0 px-3 pb-3 pt-1 @min-[420px]:px-4">
      <PromptInput
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        data-over={dragMode ? true : undefined}
        onSubmit={refocus => void send(false, refocus)}
        busy={running}
        stopLabel={stopLabel}
        onStop={onStop}
        stopDisabled={busy}
        showSend={!running || hasSendTarget}
        canSend={!sendDisabled}
        sendLabel={sendLabel}
        textarea={{
          'ref': input,
          'aria-label': '给 Agent 发送消息',
          'aria-expanded': quickTrigger ? true : undefined,
          'aria-controls': quickTrigger ? quickMenuId : undefined,
          'rows': 1,
          'maxLength': 18000,
          'value': draft.text,
          'readOnly': frozenInput,
          'placeholder':
            articlePrompt ||
            (workflow?.type === 'replace_article_diagram'
              ? '描述你想怎样修改这张图…'
              : running
                ? '输入新的任务…'
                : '输入消息…（@ 引用，/ 命令与技能）'),
          'onPaste': handlePaste,
          'onChange': event => {
            const nextValue = event.target.value;
            const nextCaret = event.target.selectionStart ?? nextValue.length;
            setCaret(nextCaret);
            persist(prev => ({ ...prev, text: nextValue }));
            setAdjustmentTooLong(false);
          },
          'onSelect': event => {
            setCaret(event.currentTarget.selectionStart ?? event.currentTarget.value.length);
          },
          'onClick': event => {
            setCaret(event.currentTarget.selectionStart ?? event.currentTarget.value.length);
          },
          'onCompositionStart': () => {
            composing.current = true;
            setIsComposingState(true);
          },
          'onCompositionEnd': event => {
            composing.current = false;
            setIsComposingState(false);
            setCaret(event.currentTarget.selectionStart ?? event.currentTarget.value.length);
          },
          'onKeyDown': event => {
            if (isImeComposing(event) || composing.current) {
              event.stopPropagation();
              return;
            }
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey || event.altKey)) {
              event.preventDefault();
              return;
            }
            if (quickTrigger) {
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                quickMenu.moveActive(1);
                return;
              }
              if (event.key === 'ArrowUp') {
                event.preventDefault();
                quickMenu.moveActive(-1);
                return;
              }
              if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                setDismissedTrigger(`${quickTrigger.mode}:${quickTrigger.start}`);
                return;
              }
              if (((event.key === 'Enter' && !event.shiftKey) || event.key === 'Tab') && quickMenu.activeItem) {
                event.preventDefault();
                selectQuickMenuItem(quickMenu.activeItem);
                return;
              }
            }
          },
        }}
        toolbar={
          <ComposerToolbar
            frozenInput={frozenInput}
            hasWorkflow={!!workflow}
            filesFull={filesFull}
            canUpload={canUpload}
            maxInputAssets={maxInputAssets}
            full={full}
            canSearchPages={!!onSearch}
            canSearchCaptures={!!onSearchCaptures}
            pickerOpen={!!picker}
            canSupplement={canSupplement}
            sendDisabled={sendDisabled}
            running={running}
            hasSendTarget={hasSendTarget}
            approvalControl={approvalControl}
            modelChoice={modelChoice}
            modelName={modelName}
            compactionControl={compactionControl}
            compactingLocal={compactingLocal}
            onPrefillCompact={handlePrefillCompact}
            onSelectLocalFiles={() => fileInput.current?.click()}
            onOpenPicker={kind => setPicker(kind)}
            onSupplement={() => void send(true)}
          />
        }
      >
        <input
          ref={fileInput}
          type="file"
          multiple
          aria-label="选择本地文件"
          className="hidden"
          onChange={event => {
            if (event.target.files?.length) startFileUploads(event.target.files);
            event.target.value = '';
          }}
        />
        <ComposerDropOverlay visible={dragMode !== null} mode={dragMode ?? 'file'} />
        {quickTrigger && (
          <ComposerQuickMenu
            id={quickMenuId}
            mode={quickTrigger.mode}
            query={quickTrigger.query}
            items={quickMenu.items}
            loading={quickMenu.loading}
            error={quickMenu.error}
            hasSkillsCapability={Boolean(skillsApi)}
            activeIndex={quickMenu.activeIndex}
            contextLimitReached={full}
            skillLimitReached={selectedSkills.length >= MAX_SELECTED_SKILLS}
            onHoverIndex={quickMenu.setActiveIndex}
            onSelect={selectQuickMenuItem}
          />
        )}
        {parsedSlashCommand && (
          <div
            data-slot="composer-slash-command-bar"
            role={parsedSlashCommand.tooLong ? 'alert' : 'status'}
            className={cn(
              'mx-1 flex items-center justify-between gap-2 rounded-kb-ribbon px-2.5 py-1.5 text-xs',
              parsedSlashCommand.tooLong ? 'bg-kb-danger-tint text-kb-danger' : 'bg-kb-well/65 text-kb-ink-2',
            )}
          >
            <span className="flex min-w-0 items-center gap-1.5">
              {compactingNow ? (
                <>
                  <Spinner className="size-3 shrink-0" />
                  <span className="truncate">正在压缩较早上下文…</span>
                </>
              ) : parsedSlashCommand.tooLong ? (
                <span className="truncate font-medium">
                  保留重点最多 {MAX_COMPACT_INSTRUCTION_CODE_POINTS} 字（当前 {parsedSlashCommand.instructionCodePoints}{' '}
                  / {MAX_COMPACT_INSTRUCTION_CODE_POINTS}）
                </span>
              ) : !compactionAvailability.canCompact ? (
                <>
                  <Minimize2 aria-hidden="true" className="size-3.5 shrink-0 text-kb-ink-3" />
                  <span className="truncate">{compactionAvailability.disabledReason ?? '当前无法压缩上下文'}</span>
                </>
              ) : (
                <>
                  <Minimize2 aria-hidden="true" className="size-3.5 shrink-0 text-kb-amber" />
                  <span className="truncate text-kb-ink">压缩上下文 · Enter 立即执行</span>
                </>
              )}
            </span>
            {!compactingNow && !parsedSlashCommand.tooLong && parsedSlashCommand.instructionCodePoints > 0 && (
              <span className="kb-tabular shrink-0 font-mono text-[11px] text-kb-ink-2">
                {parsedSlashCommand.instructionCodePoints} / {MAX_COMPACT_INSTRUCTION_CODE_POINTS}
              </span>
            )}
          </div>
        )}
        <ComposerContextArea
          workflow={workflow}
          currentDocument={currentDocument}
          currentCapture={currentCapture}
          contexts={contexts}
          captures={captures}
          inputAssets={inputAssets}
          pendingUploads={pendingUploads}
          selectedSkills={selectedSkills}
          outputContext={outputContext}
          documentDraft={documentDraft}
          targetRef={targetRef}
          targetRefMeta={targetRefMeta}
          isRework={isRework}
          selection={draft.selection}
          frozenInput={frozenInput}
          full={full}
          canSelectArticleTarget={!!(onSearch && onLoadTargetDocument)}
          onQuickAttach={add}
          onClearWorkflow={() => persist(prev => ({ ...prev, options: undefined }))}
          onClearOutputContext={() =>
            persist(prev => ({
              ...prev,
              options: { ...prev.options, outputContext: undefined, documentDraft: undefined },
            }))
          }
          onOpenArticleTargetPicker={source => setArticleTargetSource({ source, autoSend: false })}
          onClearDocumentDraft={() =>
            persist(prev => ({ ...prev, options: { ...prev.options, documentDraft: undefined } }))
          }
          onToggleRework={() =>
            persist(prev => ({
              ...prev,
              options: { ...prev.options, rework: !prev.options?.rework },
            }))
          }
          onClearTargetRef={() =>
            persist(prev => {
              const { targetRef: _r, targetRefMeta: _m, rework: _w, ...rest } = prev.options ?? {};
              return { ...prev, options: rest };
            })
          }
          onRemoveAttachment={(item, kind) =>
            persist(prev => {
              const field = kind === 'page' ? 'contexts' : 'captures';
              const prevItems = prev.options?.[field] ?? [];
              return {
                ...prev,
                selection: kind === 'page' && prev.selection?.documentId === item.id ? undefined : prev.selection,
                options: {
                  ...prev.options,
                  [field]: prevItems.filter(value => value.id !== item.id),
                },
              };
            })
          }
          onClearSelection={() => persist(prev => ({ ...prev, selection: undefined }))}
          onRemoveSkill={removeSelectedSkill}
          onRemoveUploadedFile={removeUploadedFile}
          onRetryPendingUpload={retryPendingUpload}
          onRemovePendingUpload={removePendingUpload}
        />
      </PromptInput>
      <ComposerStatusNotices
        attachmentError={attachmentError}
        adjustmentTooLong={adjustmentTooLong}
        selectionError={selectionError}
        hasWorkflowStarter={!!starter?.workflow}
        storageError={storageError}
        onRetrySaveDraft={() => persist(prev => prev)}
      />
      {picker && (
        <AttachmentPicker
          key={picker}
          kind={picker}
          search={(picker === 'page' ? onSearch : onSearchCaptures)!}
          onAdd={item => add(picker, item)}
          onClose={() => setPicker(null)}
          onRestoreFocus={() => input.current?.focus({ preventScroll: true })}
        />
      )}
      {articleTargetSource && onSearch && onLoadTargetDocument && (
        <AttachmentPicker
          kind="article-target"
          search={onSearch}
          loadSelection={async (id, signal) => {
            const target = await onLoadTargetDocument(id, signal);
            if (target.id !== id || !Number.isSafeInteger(target.revision) || target.revision < 1) {
              throw new Error('目标文章修订无效。');
            }
            return target;
          }}
          onAdd={item => {
            if (item.revision === undefined) return;
            const hadText = Boolean(draftRef.current.text.trim());
            const canAutoSubmitNow = available && !busy && !sending && !hasPendingUploads;
            const targetTitle = item.title || '未命名文章';
            const inserted = selectArticleDraft(articleTargetSource.source, {
              request: { kind: 'insert', documentId: item.id, baseRevision: item.revision },
              title: targetTitle,
            });
            if (inserted && articleTargetSource.autoSend && !hadText && canAutoSubmitNow) {
              queueArticleDraftAutoSend();
              notify({
                topic: 'agent-article-write',
                message: bypassApproval ? `已开始自动写入《${targetTitle}》…` : `已开始整理写入《${targetTitle}》…`,
                tone: 'success',
              });
            } else if (inserted && articleTargetSource.autoSend) {
              input.current?.focus({ preventScroll: true });
              notify({
                topic: 'agent-article-write',
                message: hadText
                  ? `已附带《${articleTargetSource.source.title}》，确认补充要求后即可发送`
                  : `已附带《${articleTargetSource.source.title}》，当前任务结束后可点击发送`,
                tone: 'success',
              });
            }
            setArticleTargetSource(undefined);
          }}
          onClose={() => setArticleTargetSource(undefined)}
          onRestoreFocus={() => input.current?.focus({ preventScroll: true })}
        />
      )}
    </div>
  );
}
