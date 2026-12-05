import { isImeComposing } from '@dontskb/editor/browser/ime';
import { Kbd } from '@dontskb/ui/kit/kbd';
import { Textarea } from '@dontskb/ui/kit/textarea';
import { Plus } from 'lucide-react';
import {
  type ClipboardEvent,
  type DragEvent,
  type Ref,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { AssetApi } from '../../assets/asset-api';
import { authSession } from '../../auth/auth-client';
import type { AuthSession } from '../../auth/auth-session';
import type { CaptureWriterApi } from '../capture-api';
import type { CaptureStore } from './capture-store';
import { QuickCaptureBarExpandedTray } from './quick-capture-bar-footer';
import { useCaptureDraftSession } from './use-capture-draft-session';
import {
  codepointLength,
  MAX_CAPTURE_RAW_TEXT,
  pureHttpHostname,
  useCaptureSubmission,
} from './use-capture-submission';

export interface QuickCaptureHandle {
  expand: () => Promise<void>;
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export function QuickCaptureBar({
  ref,
  store,
  api,
  assetApi,
  existingTags = [],
  onExpand,
  onCheckpoint,
  suspended = false,
  disabled = false,
  session = authSession,
}: {
  ref?: Ref<QuickCaptureHandle>;
  store: CaptureStore;
  api: CaptureWriterApi;
  assetApi?: AssetApi | undefined;
  existingTags?: readonly string[] | undefined;
  onExpand: () => void;
  onCheckpoint?: (pending: Promise<unknown>) => void;
  suspended?: boolean;
  disabled?: boolean;
  session?: AuthSession;
}) {
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [tagPopoverOpen, setTagPopoverOpen] = useState(false);
  const [tagInput, setTagInput] = useState('');
  const dragDepth = useRef(0);
  const input = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const composing = useRef(false);

  const sessionState = useCaptureDraftSession({
    store,
    session,
    enabled: !suspended,
    assetApi,
    existingTags,
    resetOnDisable: false,
    persistOnSignOut: 'always',
    onCheckpoint,
    onRestored: restored => {
      setError('');
      if (
        restored.rawText.trim() ||
        restored.assetIds.length > 0 ||
        restored.uploads.length > 0 ||
        (restored.tags?.length ?? 0) > 0 ||
        restored.submission ||
        restored.assetRecoveryRequired
      ) {
        setExpanded(true);
      }
    },
    onRestoreError: message => {
      setError(message.replace(/，请重试打开。$/, ''));
      setExpanded(true);
    },
    onSignedOut: () => {
      setCreated(false);
      setTagInput('');
      setTagPopoverOpen(false);
      setExpanded(false);
      setError('登录账号已变更，草稿已保留在原账号下。请重新登录后继续。');
    },
    onDraftEdited: () => {
      setCreated(false);
    },
    onUploadStarted: () => {
      setError('');
      setExpanded(true);
    },
    onError: message => {
      setError(message);
      if (message) setExpanded(true);
    },
  });

  const {
    draft,
    active,
    sessionGuard,
    display,
    persist,
    edit,
    clearSaveTimer,
    resetNewDraft,
    uploadItem,
    addImageFiles,
    removeUploadedAsset,
    removePendingUpload,
    effectiveTags,
    getTagSuggestions,
    addManualTag,
    removeTag,
    completedByAssetId,
  } = sessionState;

  const submission = useCaptureSubmission({
    store,
    api,
    session,
    enabled: !suspended,
    persist: snapshot => persist(snapshot),
    onDraft: display,
    onError: message => {
      setError(message);
      if (message) setExpanded(true);
    },
  });

  const hasDraftAttachmentsOrStatus = Boolean(
    draft &&
      (draft.rawText.length > 0 ||
        draft.assetIds.length > 0 ||
        draft.uploads.length > 0 ||
        effectiveTags.length > 0 ||
        draft.submission ||
        draft.assetRecoveryRequired),
  );
  const isExpanded = expanded || dragging || created || Boolean(error) || hasDraftAttachmentsOrStatus;

  useLayoutEffect(() => {
    const node = input.current;
    if (!node) return;
    if (!isExpanded) {
      node.style.height = '24px';
      return;
    }
    node.style.height = 'auto';
    node.style.height = `${Math.max(72, Math.min(node.scrollHeight || 72, 160))}px`;
  }, [draft?.rawText, isExpanded]);

  useEffect(() => {
    if (!created) return;
    input.current?.focus({ preventScroll: true });
    const timeout = setTimeout(() => setCreated(false), 2000);
    return () => clearTimeout(timeout);
  }, [created]);

  // N 快捷键平滑展开并聚焦快速收集栏
  useEffect(() => {
    if (disabled || suspended) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (isImeComposing(event) || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      if (event.key !== 'n' && event.key !== 'N') return;
      if (isTypingTarget(event.target)) return;
      if (document.querySelector('[role="dialog"], dialog[open], [role="menu"], [data-slot="popover-content"]')) return;
      event.preventDefault();
      setExpanded(true);
      requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [disabled, suspended]);

  const locked =
    disabled ||
    suspended ||
    !draft ||
    submission.status === 'submitting' ||
    submission.status === 'unknown' ||
    Boolean(draft?.submission);
  const tooLong = codepointLength(draft?.rawText ?? '') > MAX_CAPTURE_RAW_TEXT;
  const retryPending =
    submission.status === 'unknown' || Boolean(draft?.submission && submission.status !== 'submitting');
  const canSubmit = Boolean(
    !locked &&
      !tooLong &&
      draft &&
      !draft.assetRecoveryRequired &&
      !draft.uploads.length &&
      (draft.rawText.trim() || draft.assetIds.length),
  );

  const filteredSuggestions = getTagSuggestions(tagInput);
  const urlPreview = draft ? pureHttpHostname(draft.rawText) : null;

  function openInline() {
    if (disabled || suspended) return;
    setExpanded(true);
    requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
  }

  function handleAddManualTag(raw: string) {
    if (locked) return;
    if (addManualTag(raw, true)) {
      setTagInput('');
    }
  }

  function handlePaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    if (!assetApi || locked) return;
    const files: File[] = [];
    for (const item of Array.from(event.clipboardData?.items ?? [])) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) files.push(file);
      }
    }
    if (!files.length) return;
    const hasPlainText = Boolean(event.clipboardData?.getData('text/plain')?.trim());
    if (!hasPlainText) event.preventDefault();
    setExpanded(true);
    addImageFiles(files);
  }

  function handleDragEnter(event: DragEvent<HTMLDivElement>) {
    if (!assetApi || locked || !event.dataTransfer?.types?.includes('Files')) return;
    event.preventDefault();
    dragDepth.current++;
    setDragging(true);
    setExpanded(true);
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    if (!assetApi || locked || !event.dataTransfer?.types?.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    if (!dragDepth.current) return;
    event.preventDefault();
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragging(false);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    dragDepth.current = 0;
    setDragging(false);
    if (!assetApi || locked || !event.dataTransfer?.files?.length) return;
    event.preventDefault();
    setExpanded(true);
    addImageFiles(Array.from(event.dataTransfer.files));
  }

  async function submit(retry = false) {
    if (disabled || suspended || !sessionGuard.current() || !active.current || tooLong) return;
    clearSaveTimer();
    const result = retry ? await submission.retry() : await submission.submit(active.current);
    if (!sessionGuard.current()) return;
    if (result === 'created') {
      resetNewDraft();
      setTagInput('');
      setTagPopoverOpen(false);
      setCreated(true);
    }
  }

  async function expand() {
    if (disabled || suspended || !sessionGuard.current()) return;
    if (!active.current) {
      onExpand();
      return;
    }
    if (submission.status === 'submitting' || submission.status === 'unknown' || Boolean(active.current.submission)) {
      return;
    }
    clearSaveTimer();
    try {
      await persist(active.current);
      if (sessionGuard.current()) onExpand();
    } catch {
      setError('本机草稿保存失败，请保持窗口打开并重试。');
    }
  }

  useImperativeHandle(ref, () => ({ expand }));

  return (
    <div
      data-quick-capture
      data-expanded={isExpanded ? 'true' : 'false'}
      className={`kb-glass-panel @container rounded-kb-panel text-kb-ink transition-[box-shadow,background-color] duration-(--kb-dur-overlay) motion-reduce:transition-none ${
        dragging
          ? 'bg-kb-accent-soft/35 px-5 py-4 ring-2 ring-kb-amber/45'
          : isExpanded
            ? 'px-5 py-4 focus-within:ring-2 focus-within:ring-kb-ring'
            : 'min-h-[54px] px-5 hover:bg-kb-surface/85 focus-within:ring-2 focus-within:ring-kb-ring'
      }`}
      onClick={() => {
        if (!isExpanded && !locked) openInline();
      }}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {assetApi && (
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          aria-label="选择图片附件"
          disabled={locked}
          onChange={event => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = '';
            if (files.length) {
              setExpanded(true);
              addImageFiles(files);
            }
          }}
        />
      )}

      <div className={isExpanded ? 'block' : 'flex h-[54px] items-center gap-2.5'}>
        {!isExpanded && <Plus size={16} className="shrink-0 text-kb-ink-2" aria-hidden />}

        <Textarea
          ref={input}
          rows={isExpanded ? 3 : 1}
          aria-label="快速收集"
          placeholder={
            dragging
              ? '松开鼠标以添加图片…'
              : isExpanded
                ? '写下一段想法、书摘，或直接粘贴网页链接，支持 #标签…'
                : '记下想法、粘贴链接或拖入截图…'
          }
          className={
            isExpanded
              ? 'min-h-[72px] max-h-[160px] w-full resize-none rounded-none border-0 bg-transparent p-0 text-[14px] max-md:text-base leading-[1.65] shadow-none focus-visible:bg-transparent focus-visible:ring-0'
              : 'h-[24px] min-h-[24px] max-h-[24px] flex-1 resize-none overflow-hidden rounded-none border-0 bg-transparent p-0 text-[13.5px] max-md:text-base leading-[24px] shadow-none focus-visible:bg-transparent focus-visible:ring-0'
          }
          disabled={locked}
          value={draft?.rawText ?? ''}
          onFocus={() => {
            if (!isExpanded && !locked) setExpanded(true);
          }}
          onPaste={handlePaste}
          onCompositionStart={() => {
            composing.current = true;
          }}
          onCompositionEnd={() => {
            composing.current = false;
          }}
          onChange={event => {
            if (!isExpanded) setExpanded(true);
            edit({ rawText: event.target.value });
          }}
          onKeyDown={event => {
            if (
              event.key === 'Escape' &&
              !composing.current &&
              !isImeComposing(event) &&
              !hasDraftAttachmentsOrStatus
            ) {
              event.preventDefault();
              event.stopPropagation();
              setExpanded(false);
              setCreated(false);
              setTagPopoverOpen(false);
              event.currentTarget.blur();
              return;
            }
            if (event.key !== 'Enter' || event.shiftKey || composing.current || isImeComposing(event)) return;
            event.preventDefault();
            if (!locked) void submit();
          }}
        />

        {!isExpanded && (
          <Kbd className="hidden shrink-0 md:inline-flex" aria-hidden="true">
            N
          </Kbd>
        )}
      </div>

      {isExpanded && (
        <QuickCaptureBarExpandedTray
          draft={draft}
          urlPreview={urlPreview}
          locked={locked}
          hasAssetApi={Boolean(assetApi)}
          fileInput={fileInput}
          completedByAssetId={completedByAssetId}
          effectiveTags={effectiveTags}
          tagPopoverOpen={tagPopoverOpen}
          onTagPopoverOpenChange={setTagPopoverOpen}
          tagInput={tagInput}
          onTagInputChange={setTagInput}
          filteredSuggestions={filteredSuggestions}
          created={created}
          retryPending={retryPending}
          submitting={submission.status === 'submitting'}
          canSubmit={canSubmit}
          submitDisabledForRetry={disabled || suspended || !draft}
          hasDraftAttachmentsOrStatus={hasDraftAttachmentsOrStatus}
          tooLong={tooLong}
          error={error}
          onRemoveUploadedAsset={removeUploadedAsset}
          onRetryUpload={uploadId => void uploadItem(uploadId)}
          onRemovePendingUpload={removePendingUpload}
          onAddManualTag={handleAddManualTag}
          onRemoveTag={removeTag}
          onExpand={() => void expand()}
          onCollapse={() => {
            setExpanded(false);
            setCreated(false);
            setTagPopoverOpen(false);
          }}
          onSubmit={retry => void submit(retry)}
        />
      )}
    </div>
  );
}
