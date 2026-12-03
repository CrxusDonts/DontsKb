import { Spinner } from '@dontskb/ui/kit/spinner';
import { backendData } from '@dontskb/api-client';
import { Button, IconButton } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@dontskb/ui/kit/dialog';
import { Input } from '@dontskb/ui/kit/input';
import { Textarea } from '@dontskb/ui/kit/textarea';
import { useRouter } from '@tanstack/react-router';
import {
  ChevronDown as CaretDownIcon,
  CircleCheck as CheckCircleIcon,
  Zap as LightningIcon,
  Link as LinkIcon,
  Paperclip as PlusIcon,
  Inbox as TrayIcon,
  X as XIcon,
} from 'lucide-react';
import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../../app/providers';
import { registerDesktopDeparture } from '../../../platform/desktop-lifecycle';
import { platformStorageName } from '../../../platform/storage-scope';
import { isImeComposing } from '@dontskb/editor/browser/ime';
import { type AssetApi, createAssetApi } from '../../assets/asset-api';
import { authSession } from '../../auth/auth-client';
import type { AuthSession } from '../../auth/auth-session';
import { type CaptureWriterApi, createCaptureWriterApi } from '../capture-api';
import { CaptureImage } from '../listing/capture-card';
import { CaptureStore } from './capture-store';
import { LocalFileThumb } from './local-file-thumb';
import { hasCaptureDraftContent, useCaptureDraftSession } from './use-capture-draft-session';
import {
  codepointLength,
  MAX_CAPTURE_RAW_TEXT,
  pureHttpHostname,
  useCaptureSubmission,
  validateCaptureDraftLengths,
} from './use-capture-submission';

export interface CaptureComposerProps {
  open: boolean;
  pendingText?: { text: string; onApplied: () => void } | undefined;
  onClose: () => void;
  store?: CaptureStore;
  session?: AuthSession;
  api?: CaptureWriterApi;
  assetApi?: AssetApi;
  existingTags?: readonly string[] | undefined;
  confirmLeave?: (message: string) => Promise<boolean>;
  onCheckpoint?: (pending: Promise<unknown>) => void;
}

type ComposerSurface = {
  dialog: RefObject<HTMLDivElement | null>;
  requestClose: RefObject<(() => Promise<void>) | null>;
};

function animateComposer(dialog: HTMLDivElement | null, close: boolean) {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || !dialog?.animate) return undefined;
  return dialog.animate(
    close
      ? [
          { opacity: 1, transform: 'translateY(0)' },
          { opacity: 0, transform: 'translateY(12px)' },
        ]
      : [
          { opacity: 0, transform: 'translateY(12px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ],
    { duration: close ? 140 : 200, easing: close ? 'ease-in' : 'ease-out' },
  );
}

export function CaptureComposer(props: CaptureComposerProps) {
  const dialog = useRef<HTMLDivElement>(null);
  const requestClose = useRef<(() => Promise<void>) | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  if (props.open && !wasOpen.current)
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  wasOpen.current = props.open;

  useLayoutEffect(() => {
    if (!props.open || !dialog.current) return;
    const element = dialog.current;
    const animation = animateComposer(element, false);
    const preference = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const reduce = () => {
      if (preference?.matches) animation?.cancel();
    };
    preference?.addEventListener('change', reduce);
    return () => {
      animation?.cancel();
      preference?.removeEventListener('change', reduce);
    };
  }, [props.open]);

  function close() {
    if (requestClose.current) void requestClose.current();
    else props.onClose();
  }

  return (
    <Dialog
      open={props.open}
      onOpenChange={next => {
        if (!next) close();
      }}
    >
      <DialogContent
        ref={dialog}
        data-motion="custom"
        aria-describedby={undefined}
        onCloseAutoFocus={event => {
          event.preventDefault();
          const target = opener.current;
          requestAnimationFrame(() => {
            if (target?.isConnected) target.focus({ preventScroll: true });
          });
        }}
        className="w-[calc(100%-2rem)] max-w-[680px] rounded-[20px] border-0 bg-kb-surface shadow-kb-composer [&>button:last-child]:hidden"
        onEscapeKeyDown={event => {
          event.preventDefault();
          close();
        }}
        onPointerDownOutside={event => {
          event.preventDefault();
          close();
        }}
      >
        <header className="flex items-center justify-between gap-4 border-b border-kb-line/70 pb-3">
          <div className="flex items-center gap-2 text-kb-fg">
            <LightningIcon size={17} className="text-kb-accent" aria-hidden="true" />
            <DialogTitle className="font-kb-serif text-[19px]">收集</DialogTitle>
          </div>
          <IconButton size="sm" label="关闭收集" icon={<XIcon aria-hidden="true" />} onClick={close} />
        </header>
        {props.store ? (
          <OwnedCaptureComposer {...props} store={props.store} dialog={dialog} requestClose={requestClose} />
        ) : props.open ? (
          <AuthenticatedCaptureComposer {...props} dialog={dialog} requestClose={requestClose} />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function AuthenticatedCaptureComposer(props: CaptureComposerProps & ComposerSurface) {
  const client = useBackendClient();
  const session = props.session ?? authSession;
  const [store, setStore] = useState<CaptureStore | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!props.open) return;
    const controller = new AbortController();
    const isCurrent = session.createSessionGuard();
    setStore(null);
    setError('');
    const unsubscribe = session.subscribe(event => {
      if (event === 'signed-out') {
        controller.abort();
        setStore(null);
        setError('登录账号已变更，请重新登录后继续。');
      }
    });
    void client
      .GET('/api/v1/auth/me', { signal: controller.signal })
      .then(result => {
        const data = backendData(result);
        if (controller.signal.aborted || !isCurrent()) return;
        if (!data?.id) throw new Error('无法确认草稿所属账号，请重试。');
        const ownedStore = new CaptureStore(platformStorageName('dontskb-backend-capture-drafts-v1'), {
          userId: data.id,
        });
        setStore(ownedStore);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('无法确认草稿所属账号，请关闭后重试。');
      });
    return () => {
      controller.abort();
      unsubscribe();
    };
  }, [client, props.open, session]);

  useEffect(() => {
    const dialog = props.dialog.current;
    if (!store && dialog && !dialog.contains(document.activeElement))
      dialog.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
  }, [store, error, props.dialog]);

  if (!props.open) return null;
  if (store) return <OwnedCaptureComposer {...props} store={store} disposeStore />;
  return (
    <p role="status" className="text-sm text-kb-fg-muted">
      {error || '正在确认登录账号…'}
    </p>
  );
}

function OwnedCaptureComposer({
  open,
  pendingText,
  onClose,
  store,
  session = authSession,
  disposeStore = false,
  dialog,
  requestClose,
  api: override,
  assetApi: assetOverride,
  existingTags = [],
  onCheckpoint,
  confirmLeave: confirmLeaveOverride,
}: CaptureComposerProps & ComposerSurface & { store: CaptureStore; disposeStore?: boolean }) {
  const [leaveConfirmation, setLeaveConfirmation] = useState<{
    message: string;
    resolve: (confirmed: boolean) => void;
  } | null>(null);
  const pendingLeave = useRef(leaveConfirmation);
  pendingLeave.current = leaveConfirmation;
  const confirmLeave =
    confirmLeaveOverride ??
    ((message: string) => new Promise<boolean>(resolve => setLeaveConfirmation({ message, resolve })));
  function resolveLeave(confirmed: boolean) {
    const pending = pendingLeave.current;
    pendingLeave.current = null;
    setLeaveConfirmation(null);
    pending?.resolve(confirmed);
  }
  useEffect(
    () => () => {
      pendingLeave.current?.resolve(false);
      pendingLeave.current = null;
    },
    [open, store],
  );

  const router = useRouter({ warn: false });
  const client = useBackendClient();
  const api = useMemo(() => override ?? createCaptureWriterApi(client), [client, override]);
  const assets = useMemo(() => assetOverride ?? createAssetApi(client), [client, assetOverride]);
  const input = useRef<HTMLTextAreaElement>(null);
  const tagComposing = useRef(false);
  const [more, setMore] = useState(false);
  const [tagInput, setTagInput] = useState('');
  const [status, setStatus] = useState<'idle' | 'saving' | 'unknown' | 'saved'>('idle');
  const [error, setError] = useState('');
  const [finalMessage, setFinalMessage] = useState('');
  const closing = useRef(false);
  const animation = useRef<Animation | null>(null);

  const sessionState = useCaptureDraftSession({
    store,
    session,
    enabled: open,
    assetApi: assets,
    existingTags,
    resetOnDisable: true,
    persistOnSignOut: 'hasContent',
    immediateSaveOnMobile: true,
    disposeStoreOnUnmount: disposeStore,
    uploadFailureMessage: '图片上传失败，文字已保留。可以重试上传或仅保存文字和链接。',
    onCheckpoint,
    onRestored: restored => {
      setMore(
        Boolean(
          restored.title ||
            restored.entry ||
            restored.tags?.length ||
            restored.uploads.length ||
            restored.assetIds.length,
        ),
      );
      setStatus(restored.submission ? 'unknown' : 'idle');
      setTagInput('');
      setFinalMessage('');
      if (restored.submission) setError('上次保存结果尚未确认，请重试保存。');
      else if (restored.assetRecoveryRequired)
        setError('附件已失效，可重新上传；旧草稿若没有图片文件，请重新选择图片，或仅保存文字和链接。');
      else setError('');
    },
    onRestoreError: message => {
      setError(message);
    },
    onSignedOut: () => {
      setStatus('idle');
      setTagInput('');
      setError('登录账号已变更，草稿已保留在原账号下。请重新登录后继续。');
    },
    onUploadStarted: () => {
      setError('');
      setFinalMessage('');
    },
    onUploadFailure: setFinalMessage,
    onError: setError,
  });

  const {
    draft,
    active,
    generation,
    sessionGuard,
    display,
    persist,
    edit,
    clearSaveTimer,
    abortAllUploads,
    flushBeforeLeave,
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
    enabled: open,
    persist: snapshot => persist(snapshot),
    onDraft: display,
    onStatus: setStatus,
    onError: setError,
    onMessage: setFinalMessage,
  });

  function motion(closeDialog: boolean) {
    animation.current?.cancel();
    const result = animateComposer(dialog.current, closeDialog);
    animation.current = result ?? null;
    return result;
  }

  useLayoutEffect(() => {
    requestClose.current = open ? close : null;
    return () => {
      requestClose.current = null;
    };
  });

  useEffect(() => {
    if (!open) return;
    closing.current = false;
    const preference = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const reduce = () => {
      if (preference?.matches) animation.current?.cancel();
    };
    preference?.addEventListener('change', reduce);
    return () => {
      animation.current?.cancel();
      preference?.removeEventListener('change', reduce);
    };
  }, [open, store]);

  useEffect(() => {
    if (draft && open) input.current?.focus({ preventScroll: true });
  }, [Boolean(draft), open]);

  useEffect(() => {
    if (!open) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (hasCaptureDraftContent(active.current)) event.preventDefault();
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [open]);

  const navigationGuard = useRef(async () => false);
  navigationGuard.current = async () => {
    if (!hasCaptureDraftContent(active.current)) return false;
    if (!(await confirmLeave('内容尚未提交。离开后保留本机草稿，未完成的图片需要重新上传。'))) return true;
    try {
      await flushBeforeLeave();
      return false;
    } catch {
      setError('本机草稿保存失败，请保持窗口打开并重试。');
      return true;
    }
  };

  useEffect(() => {
    if (!open || !router) return;
    return router.history.block({ blockerFn: () => navigationGuard.current(), enableBeforeUnload: false });
  }, [open, router]);

  useEffect(() => {
    if (!open) return;
    return registerDesktopDeparture(async () => !(await navigationGuard.current()));
  }, [open]);

  async function close() {
    if (closing.current) return;
    const closeGeneration = generation.current;
    const ownsClose = () => generation.current === closeGeneration;
    closing.current = true;
    try {
      if (hasCaptureDraftContent(active.current)) {
        const confirmed = await confirmLeave('内容尚未提交。关闭后保留本机草稿，未完成的图片需要重新上传。');
        if (!ownsClose() || !confirmed) return;
      }
      if (!ownsClose()) return;
      try {
        await flushBeforeLeave();
      } catch {
        if (ownsClose()) setError('本机草稿保存失败，请保持窗口打开并重试。');
        return;
      }
      if (!ownsClose()) return;
      try {
        await motion(true)?.finished;
      } catch {
        if (!ownsClose() || !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
      }
      if (!ownsClose()) return;
      onClose();
    } finally {
      if (ownsClose()) closing.current = false;
    }
  }

  async function submit(textOnly = false) {
    if (!sessionGuard.current() || status === 'saving' || !active.current) return;
    if (textOnly) {
      abortAllUploads();
      edit({ uploads: [], assetIds: [], completedUploads: [], assetRecoveryRequired: false });
    }
    const value = active.current;
    if (value.assetRecoveryRequired || value.uploads.length || (!value.rawText.trim() && !value.assetIds.length))
      return;
    const lengthError = validateCaptureDraftLengths(value);
    if (lengthError) {
      setError(lengthError);
      return;
    }
    clearSaveTimer();
    const result = await submission.submit(value);
    if (result === 'created' && sessionGuard.current()) {
      setTagInput('');
    }
  }

  if (!open) return null;
  const locked = status === 'saving' || status === 'unknown';
  const filteredSuggestions = getTagSuggestions(tagInput);
  const urlPreview = draft ? pureHttpHostname(draft.rawText) : null;
  const appendCombinedTooLong =
    Boolean(draft && pendingText) &&
    codepointLength([draft!.rawText, pendingText!.text].filter(Boolean).join('\n\n')) > MAX_CAPTURE_RAW_TEXT;

  return (
    <>
      <Dialog
        open={Boolean(leaveConfirmation)}
        onOpenChange={next => {
          if (!next) resolveLeave(false);
        }}
      >
        <DialogContent size="sm">
          <DialogTitle>有修改尚未保存</DialogTitle>
          <DialogDescription>{leaveConfirmation?.message}</DialogDescription>
          <DialogFooter>
            <Button variant="ghost" onClick={() => resolveLeave(false)}>
              继续收集
            </Button>
            <Button variant="primary" onClick={() => resolveLeave(true)}>
              保留草稿并关闭
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {draft ? (
        <form
          onKeyDown={event => {
            if (event.key === 'Enter' && isImeComposing(event)) event.preventDefault();
          }}
          onSubmit={event => {
            event.preventDefault();
            void submit();
          }}
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-kb-fg-muted [&>span]:inline-flex [&>span]:items-center [&>span]:gap-2">
            <span>
              <TrayIcon size={15} aria-hidden="true" />
              快速收集 · 想法、链接、摘录与图片
            </span>
            <span>草稿保存在本机</span>
          </div>
          {pendingText ? (
            <aside className="mb-3 rounded-[14px] border-0 bg-kb-subtle/75 p-3.5">
              <p className="m-0 mb-2 max-h-24 overflow-auto whitespace-pre-wrap text-sm text-kb-fg-muted">
                {pendingText.text}
              </p>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={locked || appendCombinedTooLong}
                onClick={() => {
                  edit({ rawText: [draft.rawText, pendingText.text].filter(Boolean).join('\n\n') });
                  pendingText.onApplied();
                  input.current?.focus();
                }}
              >
                追加到收集内容
              </Button>
            </aside>
          ) : null}
          <fieldset className="m-0 min-w-0 border-0 p-0">
            <label htmlFor="capture-input" className="sr-only">
              收集内容
            </label>
            <Textarea
              className="min-h-40 resize-y rounded-[14px] border-0 bg-kb-paper/80 px-4 py-3 text-[15px] leading-7 shadow-none focus-visible:bg-kb-surface focus-visible:ring-[3px] focus-visible:ring-kb-ring"
              id="capture-input"
              ref={input}
              readOnly={locked}
              aria-describedby={error ? 'capture-composer-error' : undefined}
              value={draft.rawText}
              onChange={event => edit({ rawText: event.target.value })}
              placeholder="粘贴链接、留下摘录，或写下一个念头…"
              rows={5}
            />
            {urlPreview ? (
              <div className="capture-composer-preview mt-3 flex items-center gap-2 rounded-kb-card border-0 bg-kb-subtle/80 px-3 py-2.5 text-sm leading-6 text-kb-fg-muted [overflow-wrap:anywhere]">
                <LinkIcon size={16} className="shrink-0 text-kb-accent" aria-hidden="true" />
                <span>{urlPreview} · 将保存原始网址与材料，并自动提取网页正文快照</span>
              </div>
            ) : null}
            <Button
              className="mt-3"
              variant="ghost"
              size="sm"
              type="button"
              disabled={locked}
              aria-expanded={more}
              onClick={() => setMore(!more)}
            >
              标题、追记与图片
              <CaretDownIcon size={14} className={more ? 'rotate-180' : ''} aria-hidden="true" />
            </Button>
            {more ? (
              <div className="capture-composer-more mt-3.5 grid gap-4 border-0 border-t border-solid border-kb-line pt-4 [&>label]:grid [&>label]:gap-1.5 [&>label]:text-[13px] [&>label]:text-kb-fg-muted">
                <label>
                  自定义标题
                  <Input
                    className="text-base sm:text-sm"
                    readOnly={locked}
                    value={draft.title}
                    onChange={event => edit({ title: event.target.value })}
                  />
                </label>
                <label>
                  首条追记
                  <Textarea
                    className="resize-y text-base leading-6 sm:text-sm"
                    readOnly={locked}
                    rows={2}
                    value={draft.entry}
                    onChange={event => edit({ entry: event.target.value })}
                  />
                </label>
                <div className="grid gap-2 text-[13px] text-kb-fg-muted">
                  <span>标签</span>
                  {effectiveTags.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {effectiveTags.map(tag => (
                        <span
                          key={tag}
                          className="inline-flex h-6 items-center gap-1 rounded-full border-0 bg-kb-subtle px-2.5 text-xs text-kb-fg-muted"
                        >
                          <span>#{tag}</span>
                          {!locked && (
                            <button
                              type="button"
                              aria-label={`移除标签：${tag}`}
                              onClick={() => removeTag(tag, false)}
                              className="grid size-4 cursor-pointer appearance-none place-items-center rounded-full border-0 bg-transparent p-0 text-kb-fg-faint hover:bg-kb-hover hover:text-kb-fg"
                            >
                              <XIcon size={11} aria-hidden="true" />
                            </button>
                          )}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="flex items-center gap-2">
                    <Input
                      className="text-base sm:text-sm"
                      readOnly={locked}
                      value={tagInput}
                      placeholder="输入标签后按回车添加…"
                      aria-label="添加卡片标签"
                      onCompositionStart={() => {
                        tagComposing.current = true;
                      }}
                      onCompositionEnd={() => {
                        tagComposing.current = false;
                      }}
                      onChange={event => setTagInput(event.target.value)}
                      onKeyDown={event => {
                        if (event.key !== 'Enter' || tagComposing.current || isImeComposing(event)) return;
                        event.preventDefault();
                        if (addManualTag(tagInput, false)) setTagInput('');
                      }}
                    />
                  </div>
                  {filteredSuggestions.length > 0 && (
                    <div className="flex flex-wrap gap-1" aria-label="已有标签建议">
                      {filteredSuggestions.map(tag => (
                        <Button
                          key={tag}
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={locked}
                          className="h-6 rounded-full border-0 bg-kb-subtle px-2.5 text-[11.5px] font-normal text-kb-fg-muted hover:bg-kb-tint hover:text-kb-fg"
                          onClick={() => {
                            if (addManualTag(tag, false)) setTagInput('');
                          }}
                        >
                          #{tag}
                        </Button>
                      ))}
                    </div>
                  )}
                </div>
                <label className="capture-file grid gap-2 rounded-[14px] border border-dashed border-kb-line-strong/80 bg-kb-subtle/50 p-3.5 text-sm text-kb-fg-muted">
                  <span className="flex items-center gap-2 text-[13px] font-medium text-kb-fg">
                    <PlusIcon size={15} aria-hidden="true" />
                    添加图片
                  </span>
                  <input
                    aria-label="添加图片"
                    disabled={locked}
                    className="w-full min-w-0 text-[13px] file:mr-3 file:cursor-pointer file:rounded-kb-control file:border-0 file:bg-kb-surface file:px-3 file:py-1.5 file:text-[12.5px] file:font-medium file:text-kb-fg file:shadow-kb-card hover:file:bg-kb-subtle"
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={event => {
                      const files = Array.from(event.target.files ?? []);
                      event.target.value = '';
                      if (files.length) addImageFiles(files, { filterImages: false, immediate: false });
                    }}
                  />
                </label>
              </div>
            ) : null}
          </fieldset>
          {draft.assetIds.length ? (
            <div className="mt-4 grid gap-2">
              <p className="m-0 text-sm text-kb-fg-muted">已上传 {draft.assetIds.length} 张图片</p>
              <div className="flex flex-wrap gap-2" aria-label="已上传图片列表">
                {draft.assetIds.map(assetId => {
                  const localFile = completedByAssetId.get(assetId);
                  return (
                    <div
                      key={assetId}
                      className="group relative size-14 overflow-hidden rounded-kb-control border-0 bg-kb-subtle shadow-kb-card"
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
                          onClick={() => removeUploadedAsset(assetId, false)}
                          className="absolute top-0.5 right-0.5 grid size-5 cursor-pointer appearance-none place-items-center rounded-kb-menu-item border-0 bg-kb-float-bg/85 p-0 text-kb-float-fg opacity-85 transition-opacity hover:opacity-100"
                        >
                          <XIcon size={11} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}
          {draft.uploads.length ? (
            <ul className="capture-upload-list my-4 grid list-none gap-2 p-0 [&>li]:flex [&>li]:flex-wrap [&>li]:items-center [&>li]:gap-2 [&>li]:rounded-[14px] [&>li]:border-0 [&>li]:bg-kb-subtle/60 [&>li]:p-3 [&>li]:text-sm [&>li>span:first-of-type]:flex-1 [&>li>span:first-of-type]:min-w-0 [&>li>span:first-of-type]:[overflow-wrap:anywhere]">
              {draft.uploads.map(item => (
                <li key={item.id}>
                  <div className="size-10 shrink-0 overflow-hidden rounded-kb-menu-item border-0 bg-kb-surface shadow-kb-card">
                    <LocalFileThumb file={item.file} />
                  </div>
                  <span>{item.file.name}</span>
                  <span className="text-kb-fg-muted">
                    {item.status === 'uploading' && <Spinner className="me-1.5 align-middle" />}
                    {item.status === 'uploading' ? '上传中…' : '上传失败'}
                  </span>
                  {item.status === 'failed' ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={locked}
                      onClick={() => void uploadItem(item.id, false)}
                    >
                      重试上传
                    </Button>
                  ) : null}
                  {!locked && (
                    <IconButton
                      size="sm"
                      label="取消上传"
                      onClick={() => removePendingUpload(item.id, false)}
                      icon={<XIcon size={14} aria-hidden="true" />}
                    />
                  )}
                </li>
              ))}
            </ul>
          ) : null}
          {draft.uploads.some(item => item.status === 'uploading') ? (
            <p role="status" className="mb-0 mt-4 text-sm leading-6 text-kb-fg-muted">
              {draft.rawText.trim() ? '图片上传完成后即可保存，也可以仅保存文字和链接。' : '图片上传完成后即可保存。'}
            </p>
          ) : null}
          <footer className="mt-5 flex flex-wrap justify-end gap-2.5 border-t border-kb-line/70 pt-4">
            {draft.uploads.length || draft.assetRecoveryRequired ? (
              <Button
                type="button"
                variant="secondary"
                disabled={locked || !draft.rawText.trim()}
                onClick={() => void submit(true)}
              >
                仅保存文字和链接
              </Button>
            ) : null}
            <Button
              busy={status === 'saving'}
              aria-label={status === 'saving' ? '保存中…' : undefined}
              className="capture-composer-save min-w-24"
              variant="primary"
              type="submit"
              disabled={
                status === 'saving' ||
                Boolean(draft.assetRecoveryRequired) ||
                draft.uploads.length > 0 ||
                (!draft.rawText.trim() && !draft.assetIds.length)
              }
            >
              {status === 'unknown' ? '重试保存' : '保存'}
            </Button>
          </footer>
        </form>
      ) : status === 'saved' ? (
        <div className="capture-composer-success flex flex-wrap items-center gap-3 py-8 [&>p]:w-full [&>p]:text-lg [&>p]:font-medium">
          <CheckCircleIcon size={36} aria-hidden="true" className="text-kb-primary" />
          <p className="my-2 font-kb-serif">内容已放进收集箱</p>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              resetNewDraft();
              setStatus('idle');
              setFinalMessage('');
              setTagInput('');
              setMore(false);
            }}
          >
            继续收集
          </Button>
        </div>
      ) : !error ? (
        <p className="text-sm text-kb-fg-muted" role="status">
          <Spinner className="me-1.5 align-middle" />
          正在恢复本机草稿…
        </p>
      ) : null}
      {error ? (
        <p
          id="capture-composer-error"
          className="capture-composer-error mb-0 mt-4 rounded-kb-card border border-solid border-kb-danger/30 bg-kb-danger-tint px-3 py-2.5 text-sm leading-6 text-kb-danger"
          role="alert"
        >
          {error}
        </p>
      ) : null}
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {finalMessage}
      </p>
    </>
  );
}
