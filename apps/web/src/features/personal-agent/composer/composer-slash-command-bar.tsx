import { isImeComposing } from '@dontskb/editor/browser/ime';
import { cn } from '@dontskb/ui/kit/cn';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { Minimize2, Sparkles } from 'lucide-react';
import type { KeyboardEvent, MutableRefObject, RefObject } from 'react';
import { notify } from '../../../ui/notifications';
import type { CompactionAvailability } from '../conversation/conversation-compaction-popover';
import type { AgentDraft, SendOptions } from './agent-draft-storage';
import { type Attachment, AttachmentPicker, type SearchAttachments } from './attachment-picker';
import type { QuickMenuItem, QuickMenuTrigger } from './quick-menu-model';
import { MAX_COMPACT_INSTRUCTION_CODE_POINTS, type ParsedAgentSlashCommand } from './slash-commands';

export function buildComposerContextActions({
  persist,
  frozenInput,
  full,
  onAfterAdd,
}: {
  persist: (next: AgentDraft | ((prev: AgentDraft) => AgentDraft)) => boolean;
  frozenInput: boolean;
  full: boolean;
  onAfterAdd: () => void;
}) {
  return {
    addAttachment(kind: 'page' | 'capture', item: Attachment) {
      if (frozenInput || full) return;
      const field = kind === 'page' ? 'contexts' : 'captures';
      persist(prev => {
        const items = prev.options?.[field] ?? [];
        const total = (prev.options?.contexts?.length ?? 0) + (prev.options?.captures?.length ?? 0);
        if (total >= 5 || items.some(value => value.id === item.id)) return prev;
        return { ...prev, options: { ...prev.options, [field]: [...items, item] } };
      });
      onAfterAdd();
    },
    removeSelectedSkill(id: string) {
      if (frozenInput) return;
      persist(prev => {
        const remaining = (prev.selectedSkills ?? []).filter(item => item.id !== id);
        const nextSkillIds = remaining.map(item => item.id);
        const nextOptions: SendOptions = { ...prev.options };
        if (nextSkillIds.length) nextOptions.skillIds = nextSkillIds;
        else delete nextOptions.skillIds;
        return { ...prev, selectedSkills: remaining, options: nextOptions };
      });
    },
    clearWorkflow: () => persist(prev => ({ ...prev, options: undefined })),
    clearOutputContext: () =>
      persist(prev => ({
        ...prev,
        options: { ...prev.options, outputContext: undefined, documentDraft: undefined },
      })),
    clearDocumentDraft: () => persist(prev => ({ ...prev, options: { ...prev.options, documentDraft: undefined } })),
    toggleRework: () =>
      persist(prev => ({
        ...prev,
        options: { ...prev.options, rework: !prev.options?.rework },
      })),
    clearTargetRef: () =>
      persist(prev => {
        const { targetRef: _r, targetRefMeta: _m, rework: _w, ...rest } = prev.options ?? {};
        return { ...prev, options: rest };
      }),
    removeAttachment: (item: Attachment, kind: 'page' | 'capture') =>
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
      }),
    clearSelection: () => persist(prev => ({ ...prev, selection: undefined })),
  };
}

export function handleComposerTextareaKeyDown({
  event,
  composing,
  quickTrigger,
  activeQuickItem,
  moveQuickActive,
  dismissTrigger,
  selectQuickItem,
}: {
  event: KeyboardEvent<HTMLTextAreaElement>;
  composing: boolean;
  quickTrigger: QuickMenuTrigger | null;
  activeQuickItem: QuickMenuItem | null;
  moveQuickActive: (delta: number) => void;
  dismissTrigger: (key: string) => void;
  selectQuickItem: (item: QuickMenuItem) => void;
}) {
  if (isImeComposing(event) || composing) {
    event.stopPropagation();
    return;
  }
  if (event.key === 'Enter' && (event.metaKey || event.ctrlKey || event.altKey)) {
    event.preventDefault();
    return;
  }
  if (!quickTrigger) return;
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    moveQuickActive(1);
    return;
  }
  if (event.key === 'ArrowUp') {
    event.preventDefault();
    moveQuickActive(-1);
    return;
  }
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    dismissTrigger(`${quickTrigger.mode}:${quickTrigger.start}`);
    return;
  }
  if (((event.key === 'Enter' && !event.shiftKey) || event.key === 'Tab') && activeQuickItem) {
    event.preventDefault();
    selectQuickItem(activeQuickItem);
  }
}

export function ComposerSlashCommandBar({
  parsedSlashCommand,
  compactingNow,
  compactionAvailability,
}: {
  parsedSlashCommand: ParsedAgentSlashCommand;
  compactingNow: boolean;
  compactionAvailability: CompactionAvailability;
}) {
  if (parsedSlashCommand.kind === 'visual_prompt') {
    return (
      <div
        data-slot="composer-slash-command-bar"
        data-command-id={parsedSlashCommand.id}
        role="status"
        className="mx-1 flex items-center justify-between gap-2 rounded-kb-ribbon bg-kb-well/65 px-2.5 py-1.5 text-xs text-kb-ink-2"
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <Sparkles aria-hidden="true" className="size-3.5 shrink-0 text-kb-amber" />
          <span className="truncate text-kb-ink">
            {parsedSlashCommand.argument
              ? `${parsedSlashCommand.modeLabel} · Enter 立即发送`
              : `${parsedSlashCommand.modeLabel} · 直接输入主题，或直接发送整理上一轮回答`}
          </span>
        </span>
      </div>
    );
  }

  return (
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
            保留重点最多 {MAX_COMPACT_INSTRUCTION_CODE_POINTS} 字（当前 {parsedSlashCommand.instructionCodePoints} /{' '}
            {MAX_COMPACT_INSTRUCTION_CODE_POINTS}）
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
  );
}

export function ComposerArticleTargetPicker({
  source,
  autoSend,
  onSearch,
  onLoadTargetDocument,
  draftRef,
  available,
  busy,
  sending,
  hasPendingUploads,
  bypassApproval,
  selectArticleDraft,
  queueArticleDraftAutoSend,
  onClearArticleTargetSource,
  inputRef,
}: {
  source: NonNullable<NonNullable<AgentDraft['options']>['outputContext']>;
  autoSend?: boolean | undefined;
  onSearch: SearchAttachments;
  onLoadTargetDocument: (id: string, signal: AbortSignal) => Promise<Attachment & { revision: number }>;
  draftRef: MutableRefObject<AgentDraft>;
  available: boolean;
  busy: boolean;
  sending: boolean;
  hasPendingUploads: boolean;
  bypassApproval: boolean;
  selectArticleDraft: (
    source: NonNullable<NonNullable<AgentDraft['options']>['outputContext']>,
    draft: NonNullable<NonNullable<AgentDraft['options']>['documentDraft']>,
  ) => boolean;
  queueArticleDraftAutoSend: () => void;
  onClearArticleTargetSource: () => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
}) {
  return (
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
        const inserted = selectArticleDraft(source, {
          request: { kind: 'insert', documentId: item.id, baseRevision: item.revision },
          title: targetTitle,
        });
        if (inserted && autoSend && !hadText && canAutoSubmitNow) {
          queueArticleDraftAutoSend();
          notify({
            topic: 'agent-article-write',
            message: bypassApproval ? `已开始自动写入《${targetTitle}》…` : `已开始整理写入《${targetTitle}》…`,
            tone: 'success',
          });
        } else if (inserted && autoSend) {
          inputRef.current?.focus({ preventScroll: true });
          notify({
            topic: 'agent-article-write',
            message: hadText
              ? `已附带《${source.title}》，确认补充要求后即可发送`
              : `已附带《${source.title}》，当前任务结束后可点击发送`,
            tone: 'success',
          });
        }
        onClearArticleTargetSource();
      }}
      onClose={onClearArticleTargetSource}
      onRestoreFocus={() => inputRef.current?.focus({ preventScroll: true })}
    />
  );
}
