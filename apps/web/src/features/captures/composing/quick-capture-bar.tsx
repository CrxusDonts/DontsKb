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
  useMemo,
  useRef,
  useState,
} from 'react';
import { isImeComposing } from '../../../ui/ime';
import type { AssetApi } from '../../assets/asset-api';
import { authSession } from '../../auth/auth-client';
import type { AuthSession } from '../../auth/auth-session';
import type { CaptureWriterApi } from '../capture-api';
import { CaptureImage } from '../listing/capture-card';
import { type CaptureDraft, type CaptureStore, newCaptureDraft } from './capture-store';
import { extractInlineTags, mergeCaptureTags, normalizeTagInput } from './capture-tags';
import { useCaptureSubmission } from './use-capture-submission';

export interface QuickCaptureHandle {
  expand: () => Promise<void>;
}

function LocalFileThumb({ file }: { file: File }) {
  const url = useMemo(() => URL.createObjectURL(file), [file]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  return <img src={url} alt={file.name} className="size-full object-cover" />;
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
  const [draft, setDraft] = useState<CaptureDraft | null>(null);
  const active = useRef<CaptureDraft | null>(null);
  const [error, setError] = useState('');
  const [created, setCreated] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [tagPopoverOpen, setTagPopoverOpen] = useState(false);
  const [tagInput, setTagInput] = useState('');
  const dragDepth = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const saves = useRef<Promise<unknown>>(Promise.resolve());
  const uploads = useRef(new Map<string, AbortController>());
  const generation = useRef(0);
  const input = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const composing = useRef(false);
  const dirty = useRef(false);
  const sessionGuard = useRef(session.createSessionGuard());
  function display(value: CaptureDraft | null) {
    active.current = value;
    setDraft(value);
  }
  const lineage = useRef(new Map<string, { fromOperationId: string; saved: CaptureDraft }>());
  function persist(snapshot: CaptureDraft) {
    const currentGen = generation.current;
    const versions = lineage.current;
    const promise = saves.current
      .catch(() => undefined)
      .then(async () => {
        const prior = versions.get(snapshot.id);
        const ownPrior = prior?.fromOperationId === snapshot.clientOperationId ? prior.saved : undefined;
        const payload = ownPrior
          ? {
              ...snapshot,
              id: ownPrior.id,
              clientOperationId: ownPrior.clientOperationId,
              updatedAt: ownPrior.updatedAt,
              ...(ownPrior.savedFingerprint ? { savedFingerprint: ownPrior.savedFingerprint } : {}),
              ...(snapshot.submission
                ? { submission: { ...snapshot.submission, clientOperationId: ownPrior.clientOperationId } }
                : {}),
            }
          : snapshot;
        const saved = await store.save(payload);
        versions.set(snapshot.id, { fromOperationId: snapshot.clientOperationId, saved });
        versions.set(saved.id, { fromOperationId: saved.clientOperationId, saved });
        if (
          generation.current === currentGen &&
          active.current?.id === snapshot.id &&
          active.current.clientOperationId === snapshot.clientOperationId
        ) {
          display({
            ...active.current,
            id: saved.id,
            clientOperationId: saved.clientOperationId,
            updatedAt: saved.updatedAt,
            ...(saved.savedFingerprint ? { savedFingerprint: saved.savedFingerprint } : {}),
            ...(active.current.submission
              ? { submission: { ...active.current.submission, clientOperationId: saved.clientOperationId } }
              : {}),
          });
          if (saved.id !== payload.id)
            setError('另一标签页也修改了这份草稿。两份内容都已保留，当前内容已另存为新草稿。');
        }
        if (active.current?.rawText === snapshot.rawText) dirty.current = false;
        return saved;
      });
    saves.current = promise;
    onCheckpoint?.(promise);
    return promise;
  }
  function edit(patch: Partial<CaptureDraft>, immediate = false) {
    if (!active.current || !sessionGuard.current()) return;
    const next = { ...active.current, ...patch };
    dirty.current = true;
    display(next);
    setCreated(false);
    clearTimeout(timer.current);
    const save = () => {
      void persist(next).catch(() => setError('本机草稿保存失败，请保持窗口打开并重试。'));
    };
    if (immediate) save();
    else timer.current = setTimeout(save, 300);
  }
  const submission = useCaptureSubmission({
    store,
    api,
    session,
    enabled: !suspended,
    persist,
    onDraft: display,
    onError: setError,
  });
  useEffect(() => {
    const current = ++generation.current;
    sessionGuard.current = session.createSessionGuard();
    const unsubscribe = session.subscribe(event => {
      if (event !== 'signed-out') return;
      ++generation.current;
      clearTimeout(timer.current);
      for (const controller of uploads.current.values()) controller.abort();
      uploads.current.clear();
      const value = active.current;
      if (value) void persist(value).catch(() => undefined);
      display(null);
      setCreated(false);
      setError('登录账号已变更，草稿已保留在原账号下。请重新登录后继续。');
    });
    if (!suspended)
      void saves.current
        .catch(() => undefined)
        .then(() => store.latest())
        .then(value => {
          if (generation.current === current && sessionGuard.current()) {
            lineage.current = new Map();
            dirty.current = false;
            const restored = value
              ? { ...value, uploads: value.uploads.map(upload => ({ ...upload, status: 'failed' as const })) }
              : newCaptureDraft(store.owner);
            display(restored);
            setError('');
          }
        })
        .catch(reason => {
          if (generation.current === current) setError(reason instanceof Error ? reason.message : '草稿读取失败');
        });
    return () => {
      ++generation.current;
      unsubscribe();
      clearTimeout(timer.current);
      for (const controller of uploads.current.values()) controller.abort();
      uploads.current.clear();
      // Suspending for the composer happens only after expand has awaited its checkpoint.
      const value = active.current;
      if (!suspended && dirty.current && value && !value.submission) void persist(value).catch(() => undefined);
    };
  }, [store, session, suspended]);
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
  const tooLong = [...(draft?.rawText ?? '')].length > 20000;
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

  const inlineTags = useMemo(() => extractInlineTags(draft?.rawText ?? ''), [draft?.rawText]);
  const effectiveTags = useMemo(
    () => mergeCaptureTags(inlineTags, draft?.dismissedTags ?? [], draft?.tags ?? []),
    [inlineTags, draft?.dismissedTags, draft?.tags],
  );
  const effectiveTagSet = useMemo(() => new Set(effectiveTags.map(tag => tag.toLocaleLowerCase())), [effectiveTags]);
  const filteredSuggestions = useMemo(() => {
    const query = tagInput.trim().replace(/^#+/u, '').toLocaleLowerCase();
    return existingTags
      .filter(tag => !effectiveTagSet.has(tag.toLocaleLowerCase()))
      .filter(tag => !query || tag.toLocaleLowerCase().includes(query))
      .slice(0, 8);
  }, [existingTags, effectiveTagSet, tagInput]);

  async function uploadItem(id: string) {
    if (!assetApi) return;
    const item = active.current?.uploads.find(entry => entry.id === id);
    if (!item || uploads.current.has(id) || !sessionGuard.current()) return;
    const uploadGen = generation.current;
    const currentSession = sessionGuard.current;
    const isCurrentUpload = () => generation.current === uploadGen && currentSession();
    const controller = new AbortController();
    uploads.current.set(id, controller);
    setError('');
    edit(
      { uploads: active.current!.uploads.map(entry => (entry.id === id ? { ...entry, status: 'uploading' } : entry)) },
      true,
    );
    try {
      const asset = await assetApi.upload(item.file, controller.signal);
      if (!isCurrentUpload() || controller.signal.aborted || !active.current?.uploads.some(entry => entry.id === id))
        return;
      edit(
        {
          uploads: active.current.uploads.filter(entry => entry.id !== id),
          assetIds: [...active.current.assetIds, asset.id],
          completedUploads: [
            ...(active.current.completedUploads ?? []),
            { id: item.id, file: item.file, assetId: asset.id },
          ],
          assetRecoveryRequired: active.current.uploads.some(entry => entry.id !== id),
        },
        true,
      );
    } catch {
      if (!isCurrentUpload() || controller.signal.aborted || !active.current) return;
      edit(
        { uploads: active.current.uploads.map(entry => (entry.id === id ? { ...entry, status: 'failed' } : entry)) },
        true,
      );
      setError('图片上传失败，文字已保留。可点击重试或移除图片。');
    } finally {
      if (uploads.current.get(id) === controller) uploads.current.delete(id);
    }
  }

  function addImageFiles(files: File[]) {
    if (!assetApi || locked || !active.current) return;
    const images = files.filter(file => file.type.startsWith('image/'));
    if (!images.length) {
      if (files.length) setError('快速收集暂仅支持图片附件。');
      return;
    }
    const existingCount = active.current.uploads.length + active.current.assetIds.length;
    if (existingCount + images.length > 20) {
      setError('每张卡片最多添加 20 张图片。');
      return;
    }
    setError('');
    const added = images.map(file => ({
      id: crypto.randomUUID(),
      file,
      status: 'uploading' as const,
    }));
    edit({ uploads: [...active.current.uploads, ...added] }, true);
    for (const item of added) void uploadItem(item.id);
  }

  function removeUploadedAsset(assetId: string) {
    if (locked || !active.current) return;
    edit(
      {
        assetIds: active.current.assetIds.filter(id => id !== assetId),
        completedUploads: (active.current.completedUploads ?? []).filter(entry => entry.assetId !== assetId),
      },
      true,
    );
  }

  function removePendingUpload(id: string) {
    if (locked || !active.current) return;
    uploads.current.get(id)?.abort();
    uploads.current.delete(id);
    const remaining = active.current.uploads.filter(entry => entry.id !== id);
    edit(
      {
        uploads: remaining,
        assetRecoveryRequired: Boolean(remaining.length > 0 && active.current.assetRecoveryRequired),
      },
      true,
    );
  }

  function addManualTag(raw: string) {
    if (locked || !active.current) return;
    const normalized = normalizeTagInput(raw);
    if (!normalized) return;
    const lower = normalized.toLocaleLowerCase();
    if (effectiveTags.length >= 20 && !effectiveTagSet.has(lower)) {
      setError('每张卡片最多添加 20 个标签。');
      return;
    }
    const nextDismissed = (active.current.dismissedTags ?? []).filter(tag => tag.toLocaleLowerCase() !== lower);
    const manual = active.current.tags ?? [];
    const existsInManual = manual.some(tag => tag.toLocaleLowerCase() === lower);
    const existsInInline = inlineTags.some(tag => tag.toLocaleLowerCase() === lower);
    edit(
      {
        tags: existsInManual || existsInInline ? manual : [...manual, normalized],
        dismissedTags: nextDismissed,
      },
      true,
    );
    setTagInput('');
  }

  function removeTag(tag: string) {
    if (locked || !active.current) return;
    const lower = tag.toLocaleLowerCase();
    const isInline = inlineTags.some(entry => entry.toLocaleLowerCase() === lower);
    const nextManual = (active.current.tags ?? []).filter(entry => entry.toLocaleLowerCase() !== lower);
    const currentDismissed = active.current.dismissedTags ?? [];
    const nextDismissed =
      isInline && !currentDismissed.some(entry => entry.toLocaleLowerCase() === lower)
        ? [...currentDismissed, tag]
        : currentDismissed;
    edit({ tags: nextManual, dismissedTags: nextDismissed }, true);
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
    clearTimeout(timer.current);
    const result = retry ? await submission.retry() : await submission.submit(active.current);
    if (!sessionGuard.current()) return;
    if (result === 'created') {
      display(newCaptureDraft(store.owner));
      setCreated(true);
    }
  }
  async function expand() {
    if (locked || !active.current || !sessionGuard.current()) return;
    clearTimeout(timer.current);
    try {
      await persist(active.current);
      if (sessionGuard.current()) onExpand();
    } catch {
      setError('本机草稿保存失败，请保持窗口打开并重试。');
    }
  }
  useImperativeHandle(ref, () => ({ expand }));

  const completedByAssetId = useMemo(
    () => new Map((draft?.completedUploads ?? []).map(item => [item.assetId, item.file])),
    [draft?.completedUploads],
  );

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
            <Tooltip content="添加标签">
              <PopoverTrigger asChild>
                <IconButton size="sm" label="添加标签" icon={<Hash aria-hidden="true" />} disabled={locked} />
              </PopoverTrigger>
            </Tooltip>
            <PopoverContent align="start" className="w-60 p-2.5">
              <form
                className="flex items-center gap-1.5"
                onSubmit={event => {
                  event.preventDefault();
                  addManualTag(tagInput);
                }}
              >
                <Input
                  value={tagInput}
                  onChange={event => setTagInput(event.target.value)}
                  placeholder="输入标签名…"
                  aria-label="输入标签名"
                  className="h-8 text-xs"
                  onKeyDown={event => {
                    if (event.key === 'Enter' && isImeComposing(event)) event.preventDefault();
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
                      onClick={() => addManualTag(tag)}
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
