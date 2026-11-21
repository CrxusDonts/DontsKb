import { Button, IconButton } from '@dontskb/ui/kit/button';
import { Input } from '@dontskb/ui/kit/input';
import { Popover, PopoverContent, PopoverTrigger } from '@dontskb/ui/kit/popover';
import { Textarea } from '@dontskb/ui/kit/textarea';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { Check, Hash, LoaderCircle, Paperclip, Plus, RotateCw, SlidersHorizontal, X } from 'lucide-react';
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
import { isImeComposing } from '../../../ui/ime';
import type { AssetApi } from '../../assets/asset-api';
import { authSession } from '../../auth/auth-client';
import type { AuthSession } from '../../auth/auth-session';
import type { CaptureWriterApi } from '../capture-api';
import { CaptureImage } from '../listing/capture-card';
import type { CaptureStore } from './capture-store';
import { normalizeTagInput } from './capture-tags';
import { LocalFileThumb } from './local-file-thumb';
import { useCaptureDraftSession } from './use-capture-draft-session';
import { codepointLength, MAX_CAPTURE_RAW_TEXT, useCaptureSubmission } from './use-capture-submission';

export interface QuickCaptureHandle {
  expand: () => Promise<void>;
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
    onRestored: () => {
      setError('');
    },
    onRestoreError: message => {
      setError(message.replace(/，请重试打开。$/, ''));
    },
    onSignedOut: () => {
      setCreated(false);
      setTagInput('');
      setTagPopoverOpen(false);
      setError('登录账号已变更，草稿已保留在原账号下。请重新登录后继续。');
    },
    onDraftEdited: () => {
      setCreated(false);
    },
    onUploadStarted: () => {
      setError('');
    },
    onError: setError,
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
    onError: setError,
  });

  useLayoutEffect(() => {
    const node = input.current;
    if (!node) return;
    node.style.height = 'auto';
    node.style.height = `${Math.max(44, Math.min(node.scrollHeight || 44, 132))}px`;
  }, [draft?.rawText]);

  useEffect(() => {
    if (!created) return;
    input.current?.focus({ preventScroll: true });
    const timeout = setTimeout(() => setCreated(false), 2000);
    return () => clearTimeout(timeout);
  }, [created]);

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
    addImageFiles(files);
  }

  function handleDragEnter(event: DragEvent<HTMLDivElement>) {
    if (!assetApi || locked || !event.dataTransfer?.types?.includes('Files')) return;
    event.preventDefault();
    dragDepth.current++;
    setDragging(true);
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
      className={`@container rounded-[14px] border border-solid bg-kb-surface px-3.5 py-3 transition-[border-color,box-shadow,background-color] duration-(--kb-dur-overlay) focus-within:border-kb-primary/50 focus-within:ring-3 focus-within:ring-kb-ring motion-reduce:transition-none ${dragging ? 'border-kb-primary bg-kb-tint/40 ring-3 ring-kb-ring' : 'border-kb-line'}`}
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
            if (files.length) addImageFiles(files);
          }}
        />
      )}
      <Textarea
        ref={input}
        rows={2}
        aria-label="快速收集"
        placeholder={dragging ? '松开鼠标以添加图片…' : '记下一个想法、粘贴截图或链接，支持 #标签…'}
        className="min-h-[44px] max-h-[132px] w-full resize-none rounded-none border-0 bg-transparent p-0 text-[13px] leading-[22px] shadow-none focus-visible:ring-0"
        disabled={locked}
        value={draft?.rawText ?? ''}
        onPaste={handlePaste}
        onCompositionStart={() => {
          composing.current = true;
        }}
        onCompositionEnd={() => {
          composing.current = false;
        }}
        onChange={event => {
          edit({ rawText: event.target.value });
        }}
        onKeyDown={event => {
          if (event.key !== 'Enter' || event.shiftKey || composing.current || isImeComposing(event)) return;
          event.preventDefault();
          if (!locked) void submit();
        }}
      />

      {!!draft && (draft.assetIds.length > 0 || draft.uploads.length > 0) && (
        <div className="mt-2 flex flex-wrap items-center gap-2" aria-label="已附带图片">
          {draft.assetIds.map(assetId => {
            const localFile = completedByAssetId.get(assetId);
            return (
              <div
                key={assetId}
                className="group relative size-12 overflow-hidden rounded-[10px] border border-kb-line bg-kb-subtle"
              >
                {localFile ? <LocalFileThumb file={localFile} /> : <CaptureImage assetId={assetId} alt="已上传图片" />}
                {!locked && (
                  <button
                    type="button"
                    aria-label="移除图片"
                    onClick={() => removeUploadedAsset(assetId)}
                    className="absolute top-0.5 right-0.5 grid size-5 cursor-pointer appearance-none place-items-center rounded-full border-0 bg-kb-fg/75 p-0 text-kb-surface opacity-0 transition-opacity hover:bg-kb-fg group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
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
              className={`relative size-12 overflow-hidden rounded-[10px] border border-solid bg-kb-subtle ${item.status === 'failed' ? 'border-kb-danger' : 'border-kb-line'}`}
            >
              <LocalFileThumb file={item.file} />
              <div className="absolute inset-0 flex items-center justify-center bg-kb-fg/45 text-kb-surface">
                {item.status === 'uploading' ? (
                  <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-label="上传中" />
                ) : (
                  <button
                    type="button"
                    aria-label="重试上传"
                    disabled={locked}
                    onClick={() => void uploadItem(item.id)}
                    className="grid size-6 cursor-pointer appearance-none place-items-center rounded-full border-0 bg-kb-danger p-0 text-white"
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
                  className="absolute top-0.5 right-0.5 grid size-4 cursor-pointer appearance-none place-items-center rounded-full border-0 bg-kb-fg/80 p-0 text-kb-surface"
                >
                  <X className="size-2.5" aria-hidden />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {effectiveTags.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5" aria-label="待附加标签">
          {effectiveTags.map(tag => (
            <span
              key={tag}
              className="inline-flex items-center gap-1 rounded-full bg-kb-tint px-2 py-0.5 text-[11.5px] text-kb-tint-fg"
            >
              <span>#{tag}</span>
              {!locked && (
                <button
                  type="button"
                  aria-label={`移除标签：${tag}`}
                  onClick={() => removeTag(tag)}
                  className="grid size-4 cursor-pointer appearance-none place-items-center rounded-full border-0 bg-transparent p-0 text-inherit hover:bg-kb-primary/15"
                >
                  <X className="size-3" aria-hidden />
                </button>
              )}
            </span>
          ))}
        </div>
      )}

      <div className="mt-2 flex min-w-0 items-center gap-1.5">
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
                      className="h-6 rounded-full bg-kb-subtle px-2 text-[11.5px] font-normal"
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
        <Button
          variant="primary"
          size="sm"
          className="ml-auto min-w-[92px]"
          busy={submission.status === 'submitting'}
          disabled={retryPending ? disabled || suspended || !draft : !canSubmit}
          onClick={() => void submit(retryPending)}
        >
          {submission.status === 'submitting' && (
            <LoaderCircle aria-hidden className="animate-spin motion-reduce:animate-none" />
          )}
          {submission.status === 'submitting' ? '收集中…' : retryPending ? '重试' : '收集'}
        </Button>
      </div>
      {tooLong ? (
        <p role="alert" className="m-0 mt-1 text-xs text-kb-danger">
          正文最多 20000 字，请缩短后收集。
        </p>
      ) : null}
      {error && !retryPending ? (
        <p role="alert" className="m-0 mt-1 text-xs text-kb-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
