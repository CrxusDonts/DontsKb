import { Button, IconButton } from '@dontskb/ui/kit/button';
import { Input } from '@dontskb/ui/kit/input';
import { Kbd } from '@dontskb/ui/kit/kbd';
import { Popover, PopoverContent, PopoverTrigger } from '@dontskb/ui/kit/popover';
import { Textarea } from '@dontskb/ui/kit/textarea';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { Check, Hash, Link2, LoaderCircle, Paperclip, Plus, RotateCw, SlidersHorizontal, X } from 'lucide-react';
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
import { isImeComposing } from '@dontskb/editor/browser/ime';
import type { AssetApi } from '../../assets/asset-api';
import { authSession } from '../../auth/auth-client';
import type { AuthSession } from '../../auth/auth-session';
import type { CaptureWriterApi } from '../capture-api';
import { CaptureImage } from '../listing/capture-card';
import type { CaptureStore } from './capture-store';
import { normalizeTagInput } from './capture-tags';
import { LocalFileThumb } from './local-file-thumb';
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
  const tagComposing = useRef(false);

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
      className={`@container rounded-[20px] border-0 bg-kb-surface transition-[box-shadow,background-color] duration-(--kb-dur-overlay) motion-reduce:transition-none ${
        dragging
          ? 'bg-kb-accent-soft/25 px-5 py-4 shadow-kb-composer ring-[3px] ring-kb-accent/35'
          : isExpanded
            ? 'px-5 py-4 shadow-kb-composer focus-within:ring-[3px] focus-within:ring-kb-ring'
            : 'min-h-[50px] px-4.5 shadow-kb-composer hover:shadow-kb-overlay focus-within:ring-[3px] focus-within:ring-kb-ring'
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

      <div className={isExpanded ? 'block' : 'flex h-[50px] items-center gap-2.5'}>
        {!isExpanded && <Plus size={15} className="shrink-0 text-kb-fg-muted" aria-hidden />}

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
              ? 'min-h-[72px] max-h-[160px] w-full resize-none rounded-none border-0 bg-transparent p-0 text-[14px] leading-[1.65] shadow-none focus-visible:bg-transparent focus-visible:ring-0'
              : 'h-[24px] min-h-[24px] max-h-[24px] flex-1 resize-none overflow-hidden rounded-none border-0 bg-transparent p-0 text-[13.5px] leading-[24px] shadow-none focus-visible:bg-transparent focus-visible:ring-0'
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
          <Kbd className="shrink-0" aria-hidden="true">
            N
          </Kbd>
        )}
      </div>

      {isExpanded && (
        <>
          {urlPreview && (
            <div className="mt-2.5 flex items-center gap-2 rounded-kb-control bg-kb-subtle/80 px-3 py-1.5 text-[12px] text-kb-fg-muted [overflow-wrap:anywhere]">
              <Link2 size={14} className="shrink-0 text-kb-accent" aria-hidden />
              <span className="truncate">{urlPreview} · 将保存原始网址与材料，并自动提取网页正文快照</span>
            </div>
          )}

          {!!draft && (draft.assetIds.length > 0 || draft.uploads.length > 0) && (
            <div className="mt-2.5 flex flex-wrap items-center gap-2" aria-label="已附带图片">
              {draft.assetIds.map(assetId => {
                const localFile = completedByAssetId.get(assetId);
                return (
                  <div
                    key={assetId}
                    className="group relative size-12 overflow-hidden rounded-kb-control border-0 bg-kb-subtle shadow-kb-card"
                  >
                    {localFile ? (
                      <LocalFileThumb file={localFile} />
                    ) : (
                      <CaptureImage assetId={assetId} alt="已上传图片" />
                    )}
                    {!locked && (
                      <button
                        type="button"
                        aria-label="移除图片"
                        onClick={() => removeUploadedAsset(assetId)}
                        className="absolute top-0.5 right-0.5 grid size-5 cursor-pointer appearance-none place-items-center rounded-kb-menu-item border-0 bg-kb-float-bg/85 p-0 text-kb-float-fg opacity-0 transition-opacity hover:bg-kb-float-bg group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
                      >
                        <X className="size-3" aria-hidden />
                      </button>
                    )}
                  </div>
                );
              })}
              {draft.uploads.map(item => (
                <div
                  key={item.id}
                  className={`relative size-12 overflow-hidden rounded-kb-control border border-solid bg-kb-subtle ${item.status === 'failed' ? 'border-kb-danger' : 'border-kb-line'}`}
                >
                  <LocalFileThumb file={item.file} />
                  <div className="absolute inset-0 flex items-center justify-center bg-kb-float-bg/50 text-kb-float-fg">
                    {item.status === 'uploading' ? (
                      <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-label="上传中" />
                    ) : (
                      <button
                        type="button"
                        aria-label="重试上传"
                        disabled={locked}
                        onClick={() => void uploadItem(item.id)}
                        className="grid size-6 cursor-pointer appearance-none place-items-center rounded-kb-menu-item border-0 bg-kb-danger p-0 text-kb-on-primary"
                      >
                        <RotateCw className="size-3.5" aria-hidden />
                      </button>
                    )}
                  </div>
                  {!locked && (
                    <button
                      type="button"
                      aria-label="取消上传"
                      onClick={() => removePendingUpload(item.id)}
                      className="absolute top-0.5 right-0.5 grid size-4 cursor-pointer appearance-none place-items-center rounded-kb-menu-item border-0 bg-kb-float-bg/90 p-0 text-kb-float-fg"
                    >
                      <X className="size-2.5" aria-hidden />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {effectiveTags.length > 0 && (
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5" aria-label="待附加标签">
              {effectiveTags.map(tag => (
                <span
                  key={tag}
                  className="inline-flex h-6 items-center gap-1 rounded-full border-0 bg-kb-subtle px-2.5 text-[11.5px] text-kb-fg-muted"
                >
                  <span>#{tag}</span>
                  {!locked && (
                    <button
                      type="button"
                      aria-label={`移除标签：${tag}`}
                      onClick={() => removeTag(tag)}
                      className="grid size-4 cursor-pointer appearance-none place-items-center rounded-full border-0 bg-transparent p-0 text-kb-fg-faint hover:bg-kb-hover hover:text-kb-fg"
                    >
                      <X className="size-3" aria-hidden />
                    </button>
                  )}
                </span>
              ))}
            </div>
          )}

          <div className="mt-3 flex min-w-0 items-center gap-1.5 border-t border-kb-line/70 pt-2.5">
            <TooltipProvider>
              <Tooltip content={assetApi ? '添加图片（也支持粘贴或拖拽）' : '添加图片或文件'}>
                <IconButton
                  size="sm"
                  label="添加图片或文件"
                  icon={<Paperclip aria-hidden="true" />}
                  disabled={locked}
                  onClick={event => {
                    if (assetApi && fileInput.current) {
                      fileInput.current.click();
                      return;
                    }
                    event.currentTarget.focus({ preventScroll: true });
                    void expand();
                  }}
                />
              </Tooltip>
              <Popover open={tagPopoverOpen} onOpenChange={setTagPopoverOpen}>
                <Tooltip content="添加标签" disabled={tagPopoverOpen}>
                  <span className="inline-flex">
                    <PopoverTrigger asChild>
                      <IconButton size="sm" label="添加标签" icon={<Hash aria-hidden="true" />} disabled={locked} />
                    </PopoverTrigger>
                  </span>
                </Tooltip>
                <PopoverContent align="start" className="w-60 p-2.5">
                  <form
                    className="flex items-center gap-1.5"
                    onSubmit={event => {
                      event.preventDefault();
                      handleAddManualTag(tagInput);
                    }}
                  >
                    <Input
                      value={tagInput}
                      onCompositionStart={() => {
                        tagComposing.current = true;
                      }}
                      onCompositionEnd={() => {
                        tagComposing.current = false;
                      }}
                      onChange={event => setTagInput(event.target.value)}
                      placeholder="输入标签名…"
                      aria-label="输入标签名"
                      className="h-8 text-xs"
                      onKeyDown={event => {
                        if (event.key === 'Enter' && (tagComposing.current || isImeComposing(event)))
                          event.preventDefault();
                      }}
                    />
                    <Button size="sm" type="submit" disabled={!normalizeTagInput(tagInput)}>
                      <Plus className="size-3.5" aria-hidden />
                    </Button>
                  </form>
                  {filteredSuggestions.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {filteredSuggestions.map(tag => (
                        <Button
                          key={tag}
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-6 rounded-full border-0 bg-kb-subtle px-2.5 text-[11.5px] font-normal text-kb-fg-muted hover:bg-kb-tint hover:text-kb-fg"
                          onClick={() => handleAddManualTag(tag)}
                        >
                          #{tag}
                        </Button>
                      ))}
                    </div>
                  )}
                </PopoverContent>
              </Popover>
              {assetApi && (
                <Tooltip content="添加标题或追记">
                  <IconButton
                    size="sm"
                    label="添加标题或追记"
                    icon={<SlidersHorizontal aria-hidden="true" />}
                    disabled={locked}
                    onClick={event => {
                      event.currentTarget.focus({ preventScroll: true });
                      void expand();
                    }}
                  />
                </Tooltip>
              )}
            </TooltipProvider>

            {created ? (
              <span role="status" className="inline-flex items-center gap-1 text-xs text-kb-success">
                <Check aria-hidden className="size-3.5" />
                已收集
              </span>
            ) : retryPending ? (
              <span role="status" className="text-xs text-kb-warning">
                保存结果待确认
              </span>
            ) : (
              <span className="hidden text-[11px] text-kb-fg-faint @[460px]:inline">
                {assetApi ? '粘贴截图 · Enter 收集 · Shift+Enter 换行' : 'Enter 收集 · Shift+Enter 换行'}
              </span>
            )}

            <div className="ml-auto flex items-center gap-1.5">
              {!hasDraftAttachmentsOrStatus && !retryPending && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={event => {
                    event.stopPropagation();
                    setExpanded(false);
                    setCreated(false);
                    setTagPopoverOpen(false);
                  }}
                >
                  收起
                </Button>
              )}
              <Button
                variant="primary"
                size="sm"
                className="min-w-[88px] rounded-kb-control bg-kb-primary text-kb-on-primary hover:bg-kb-primary-hover"
                busy={submission.status === 'submitting'}
                disabled={retryPending ? disabled || suspended || !draft : !canSubmit}
                onClick={() => void submit(retryPending)}
              >
                {submission.status === 'submitting' && (
                  <LoaderCircle aria-hidden className="animate-spin motion-reduce:animate-none" />
                )}
                {submission.status === 'submitting' ? '保存中…' : retryPending ? '重试' : '保存收集'}
              </Button>
            </div>
          </div>

          {tooLong ? (
            <p role="alert" className="m-0 mt-1.5 text-xs text-kb-danger">
              正文最多 20000 字，请缩短后收集。
            </p>
          ) : null}
          {error && !retryPending ? (
            <p role="alert" className="m-0 mt-1.5 text-xs text-kb-danger">
              {error}
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}
