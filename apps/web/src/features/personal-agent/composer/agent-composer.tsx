import { useEffect, useRef, useState } from 'react';
import { matchesMediaQuery } from '../../../ui/use-media-query';
import type { AssetApi } from '../../assets/asset-api';
import { resolveCompactionAvailability } from '../conversation/conversation-compaction-popover';
import { PromptInput } from '../cuelark/prompt-input';
import type { SendMessageResult } from '../runtime/operation-outcome';
import type { AgentSkillsApi } from '../skills/agent-skills-api';
import { MAX_SELECTED_SKILLS } from '../skills/skill-frontmatter';
import type { ApprovalMode } from './agent-approval-control';
import type { AgentDraft, ReplaceTaskTarget, SendOptions } from './agent-draft-storage';
import type { AgentModelChoice } from './agent-model-control';
import { type Attachment, AttachmentPicker, type SearchAttachments } from './attachment-picker';
import { ComposerContextArea, ComposerStatusNotices } from './composer-context-chips';
import { ComposerQuickMenu } from './composer-quick-menu';
import {
  buildComposerContextActions,
  ComposerArticleTargetPicker,
  ComposerSlashCommandBar,
  handleComposerTextareaKeyDown,
} from './composer-slash-command-bar';
import { type ComposerCompactionControl, ComposerToolbar } from './composer-toolbar';
import { ComposerDropOverlay } from './file-upload-bar';
import { parseAgentSlashCommand } from './slash-commands';
import { useComposerAttachments } from './use-composer-attachments';
import { useComposerDraft } from './use-composer-draft';
import { useComposerQuickMenuController } from './use-composer-quick-menu-controller';
import { type ReplaceEditRequest, useComposerReplaceEdit } from './use-composer-replace-edit';
import { type ComposerStarter, useComposerStarter } from './use-composer-starter';
import { useComposerSubmit } from './use-composer-submit';

export type { ReplaceTaskTarget, SendOptions } from './agent-draft-storage';
export { DONTSKB_DOCUMENT_DRAG_MIME } from './use-composer-attachments';
export type { ReplaceEditRequest } from './use-composer-replace-edit';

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
  startWithDocument = false,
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
  replaceEditRequest,
  onReplaceEditConsumed,
  canStillReplaceTask,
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
  onSend: (
    operationId: string,
    goal: string,
    options?: SendOptions,
  ) => Promise<SendMessageResult | boolean | 'rejected'>;
  onStage?: (operationId: string, goal: string, options?: SendOptions, draft?: AgentDraft) => boolean;
  concurrentSend?: boolean;
  activeTask?: { id: string; goalRevision: number } | undefined;
  onSearch?: SearchAttachments | undefined;
  onSearchCaptures?: SearchAttachments | undefined;
  onLoadTargetDocument?: ((id: string, signal: AbortSignal) => Promise<Attachment & { revision: number }>) | undefined;
  currentDocument?: (Attachment & { revision: number }) | undefined;
  currentCapture?: (Attachment & { revision: number }) | undefined;
  startWithDocument?: boolean;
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
  replaceEditRequest?: ReplaceEditRequest | undefined;
  onReplaceEditConsumed?: (() => void) | undefined;
  canStillReplaceTask?: ((target: ReplaceTaskTarget) => boolean) | undefined;
}) {
  const [sending, setSending] = useState(false);
  const [compactingLocal, setCompactingLocal] = useState(false);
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
    initialDocument:
      startWithDocument &&
      !initialCaptures?.length &&
      !starter?.workflow &&
      !starter?.articleAction &&
      !starter?.targetRef
        ? currentDocument
        : undefined,
    onPersist: () => draftCallbacksRef.current.onPersist(),
    onScopeReset: restoredText => draftCallbacksRef.current.onScopeReset(restoredText),
    onNewScopeTransition: (previousScope, nextScope, nextText) =>
      draftCallbacksRef.current.onNewScopeTransition(previousScope, nextScope, nextText),
  });

  const contexts = draft.options?.contexts ?? [];
  const captures = draft.options?.captures ?? [];
  const inputAssets = draft.inputAssets ?? [];
  const selectedSkills = draft.selectedSkills ?? [];
  const full = contexts.length + captures.length >= 5;
  const executionInputs = draft.options?.executionInputs;
  const workflow = draft.options?.workflow;

  const compactingNow = Boolean(compactionControl?.compacting || compactingLocal);
  const compactionAvailability = resolveCompactionAvailability(
    compactionControl ? { ...compactionControl, compacting: compactingNow } : undefined,
  );
  const parsedSlashCommand = parseAgentSlashCommand(draft.text);
  const isCompactCommand = parsedSlashCommand?.kind === 'compact';

  const frozenInput = !!draft.operationId || (!onStage && sending);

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

  const { replaceTask, cancelReplaceTask, clearReplaceBackup } = useComposerReplaceEdit({
    scope,
    scopeRef,
    draft,
    draftRef,
    persist,
    frozenInput,
    storageError,
    inputRef: input,
    setCaret,
    setDismissedTrigger,
    replaceEditRequest,
    onReplaceEditConsumed,
    canStillReplaceTask,
  });

  const filesFull = inputAssets.length + pendingUploads.length >= maxInputAssets;
  const targetRef = draft.options?.targetRef;
  const targetRefMeta = draft.options?.targetRefMeta;
  const outputContext = draft.options?.outputContext;
  const documentDraft = draft.options?.documentDraft;
  const isRework = Boolean(draft.options?.rework);
  const canSupplement =
    !!activeTask &&
    !replaceTask &&
    !isCompactCommand &&
    !frozenInput &&
    !isComposingState &&
    !!draft.text.trim() &&
    !workflow &&
    !draft.selection &&
    !hasPendingUploads &&
    contexts.length + captures.length + inputAssets.length + selectedSkills.length === 0 &&
    (!executionInputs || (!!executionInputs.readOnly && !executionInputs.inputAssetIds?.length)) &&
    !targetRef &&
    !outputContext &&
    !documentDraft &&
    !isRework;

  const { send, handlePrefillCompact } = useComposerSubmit({
    draftRef,
    scopeRef,
    composing,
    inputRef: input,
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
    hasArticleTargetSource: Boolean(articleTargetSource),
    canSupplement,
    activeTask,
    approvalMode: approvalControl?.mode,
    selectionRevision,
    compactionControl,
    compactionAvailability,
    compactingLocal,
    setCompactingLocal,
    setSending,
    onSend,
    onStage,
    onSelectionTaskSubmitted,
    onSubmitted: clearReplaceBackup,
  });

  draftCallbacksRef.current = {
    onPersist: clearAutoSendStarter,
    onScopeReset: restoredText => {
      clearReplaceBackup();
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

  const contextActions = buildComposerContextActions({
    persist,
    frozenInput,
    full,
    onAfterAdd: () => {
      setPicker(null);
      input.current?.focus({ preventScroll: true });
    },
  });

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

  const sendLabel = draft.operationId ? '核实并重试' : replaceTask ? '发送' : running ? '排队为新任务' : '发送';
  const hasSendTarget = !!draft.text.trim() || !!articlePrompt;
  const compactTooLong = parsedSlashCommand?.kind === 'compact' && parsedSlashCommand.tooLong;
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
          'onKeyDown': event =>
            handleComposerTextareaKeyDown({
              event,
              composing: composing.current,
              quickTrigger,
              activeQuickItem: quickMenu.activeItem,
              moveQuickActive: quickMenu.moveActive,
              dismissTrigger: setDismissedTrigger,
              selectQuickItem: selectQuickMenuItem,
            }),
        }}
        toolbar={
          <ComposerToolbar
            readOnly={!!executionInputs?.readOnly}
            onToggleReadOnly={
              !executionInputs?.readOnly &&
              (workflow || documentDraft || isRework || executionInputs?.deliveries?.length)
                ? undefined
                : () =>
                    persist(prev => {
                      const next = { ...prev.options?.executionInputs };
                      if (next.readOnly) delete next.readOnly;
                      else next.readOnly = true;
                      return {
                        ...prev,
                        options: { ...prev.options, executionInputs: Object.keys(next).length ? next : undefined },
                      };
                    })
            }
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
          <ComposerSlashCommandBar
            parsedSlashCommand={parsedSlashCommand}
            compactingNow={compactingNow}
            compactionAvailability={compactionAvailability}
          />
        )}
        <ComposerContextArea
          replaceTask={replaceTask}
          onCancelReplaceTask={cancelReplaceTask}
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
          onQuickAttach={contextActions.addAttachment}
          onClearWorkflow={contextActions.clearWorkflow}
          onClearOutputContext={contextActions.clearOutputContext}
          onOpenArticleTargetPicker={source => setArticleTargetSource({ source, autoSend: false })}
          onClearDocumentDraft={contextActions.clearDocumentDraft}
          onToggleRework={contextActions.toggleRework}
          onClearTargetRef={contextActions.clearTargetRef}
          onRemoveAttachment={contextActions.removeAttachment}
          onClearSelection={contextActions.clearSelection}
          onRemoveSkill={contextActions.removeSelectedSkill}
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
          onAdd={item => contextActions.addAttachment(picker, item)}
          onClose={() => setPicker(null)}
          onRestoreFocus={() => input.current?.focus({ preventScroll: true })}
        />
      )}
      {articleTargetSource && onSearch && onLoadTargetDocument && (
        <ComposerArticleTargetPicker
          source={articleTargetSource.source}
          autoSend={articleTargetSource.autoSend}
          onSearch={onSearch}
          onLoadTargetDocument={onLoadTargetDocument}
          draftRef={draftRef}
          available={available}
          busy={busy}
          sending={sending}
          hasPendingUploads={hasPendingUploads}
          bypassApproval={bypassApproval}
          selectArticleDraft={selectArticleDraft}
          queueArticleDraftAutoSend={queueArticleDraftAutoSend}
          onClearArticleTargetSource={() => setArticleTargetSource(undefined)}
          inputRef={input}
        />
      )}
    </div>
  );
}
