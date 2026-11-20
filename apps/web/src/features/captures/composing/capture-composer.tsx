import { isImeComposing } from '../../../ui/ime';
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
import { getPlatform } from '../../../platform/runtime';
import { platformStorageName } from '../../../platform/storage-scope';
import { type AssetApi, createAssetApi } from '../../assets/asset-api';
import { authSession } from '../../auth/auth-client';
import type { AuthSession } from '../../auth/auth-session';
import { type CaptureWriterApi, createCaptureWriterApi } from '../capture-api';
import { type CaptureDraft, CaptureStore, newCaptureDraft } from './capture-store';
import { extractInlineTags, mergeCaptureTags, normalizeTagInput } from './capture-tags';
import { useCaptureSubmission } from './use-capture-submission';

export interface CaptureComposerProps {
  open: boolean;
  pendingText?: { text: string; onApplied: () => void } | undefined;
  onClose: () => void;
  store?: CaptureStore;
  session?: AuthSession;
  api?: CaptureWriterApi;
  assetApi?: AssetApi;
  confirmLeave?: (message: string) => Promise<boolean>;
  onCheckpoint?: (pending: Promise<unknown>) => void;
}

function hasContent(draft: CaptureDraft | null) {
  return Boolean(
    draft &&
      (draft.rawText.trim() ||
        draft.note.trim() ||
        draft.userTitle.trim() ||
        draft.assetIds.length ||
        draft.uploads.length ||
        draft.submission),
  );
}
function pureUrl(value: string) {
  try {
    const trimmed = value.trim();
    if (/\s/u.test(trimmed)) return null;
    const url = new URL(trimmed);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.hostname : null;
  } catch {
    return null;
  }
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
    const previousFocus = opener.current;
    const animation = animateComposer(element, false);
    const preference = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const reduce = () => {
      if (preference?.matches) animation?.cancel();
    };
    preference?.addEventListener('change', reduce);
    return () => {
      animation?.cancel();
      preference?.removeEventListener('change', reduce);
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, [props.open]);
  function close() {
    if (requestClose.current) void requestClose.current();
    else {
      props.onClose();
    }
  }
  // The modal and trigger focus belong to the whole interaction, including identity
  // loading/errors. Owned content may mount/unmount without replacing the dialog.
  return (
    <Dialog
      open={props.open}
      onOpenChange={next => {
        if (!next) close();
      }}
    >
      <DialogContent
        ref={dialog}
        aria-describedby={undefined}
        onCloseAutoFocus={event => {
          event.preventDefault();
          const target = opener.current;
          requestAnimationFrame(() => {
            if (target?.isConnected) target.focus({ preventScroll: true });
          });
        }}
        className="w-[calc(100%-2rem)] max-w-[680px] [&>button:last-child]:hidden"
        onEscapeKeyDown={event => {
          event.preventDefault();
          close();
        }}
        onPointerDownOutside={event => {
          event.preventDefault();
          close();
        }}
      >
        <header className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-kb-primary">
            <LightningIcon size={18} aria-hidden="true" />
            <DialogTitle className="text-[18px]">收集</DialogTitle>
          </div>
          <IconButton label="关闭收集" icon={<XIcon aria-hidden="true" />} onClick={close} />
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
  return <p role="status">{error || '正在确认登录账号…'}</p>;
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
  const assetClient = useBackendClient();
  const api = useMemo(() => override ?? createCaptureWriterApi(client), [client, override]);
  const assets = useMemo(() => assetOverride ?? createAssetApi(assetClient), [assetClient, assetOverride]);
  const input = useRef<HTMLTextAreaElement>(null);
  const active = useRef<CaptureDraft | null>(null);
  const [draft, setDraft] = useState<CaptureDraft | null>(null);
  const [more, setMore] = useState(false);
  const [tagInput, setTagInput] = useState('');
  const [status, setStatus] = useState<'idle' | 'saving' | 'unknown' | 'saved'>('idle');
  const [error, setError] = useState('');
  const [finalMessage, setFinalMessage] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const saves = useRef<Promise<unknown>>(Promise.resolve());
  const uploads = useRef(new Map<string, AbortController>());
  const lineage = useRef(new Map<string, { fromOperationId: string; saved: CaptureDraft }>());
  const generation = useRef(0);
  const sessionGuard = useRef<() => boolean>(() => true);
  const closing = useRef(false);
  const animation = useRef<Animation | null>(null);
  function display(next: CaptureDraft | null) {
    active.current = next;
    setDraft(next);
  }
  function persist(snapshot: CaptureDraft) {
    const session = generation.current;
    const versions = lineage.current;
    const promise = saves.current
      .catch(() => undefined)
      .then(async () => {
        const prior = versions.get(snapshot.id);
        const ownPrior = prior?.fromOperationId === snapshot.clientOperationId ? prior.saved : undefined;
        const input = ownPrior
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
        const saved = await store.save(input);
        versions.set(snapshot.id, { fromOperationId: snapshot.clientOperationId, saved });
        versions.set(saved.id, { fromOperationId: saved.clientOperationId, saved });
        if (
          generation.current === session &&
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
          if (saved.id !== input.id) setError('另一标签页也修改了这份草稿。两份内容都已保留，当前内容已另存为新草稿。');
        }
        return saved;
      });
    saves.current = promise;
    onCheckpoint?.(promise);
    return promise;
  }
  const submission = useCaptureSubmission({
    store,
    api,
    session,
    enabled: open,
    persist,
    onDraft: display,
    onStatus: setStatus,
    onError: setError,
    onMessage: setFinalMessage,
  });
  function edit(patch: Partial<CaptureDraft>) {
    if (!active.current || !sessionGuard.current()) return;
    const next = { ...active.current, ...patch };
    display(next);
    clearTimeout(timer.current);
    const save = () => {
      void persist(next).catch(() => setError('本机草稿保存失败，请保持窗口打开并重试。'));
    };
    // Mobile can be terminated immediately after going into the background.
    if (getPlatform().kind === 'mobile') save();
    else timer.current = setTimeout(save, 300);
  }
  function motion(close: boolean) {
    animation.current?.cancel();
    const result = animateComposer(dialog.current, close);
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
    const current = ++generation.current;
    const currentSession = session.createSessionGuard();
    sessionGuard.current = currentSession;
    const unsubscribe = session.subscribe(event => {
      if (event !== 'signed-out') return;
      ++generation.current;
      clearTimeout(timer.current);
      for (const controller of uploads.current.values()) controller.abort();
      uploads.current.clear();
      if (active.current && hasContent(active.current)) void persist(active.current).catch(() => undefined);
      display(null);
      setStatus('idle');
      setError('登录账号已变更，草稿已保留在原账号下。请重新登录后继续。');
    });
    lineage.current = new Map();
    closing.current = false;
    display(null);
    setError('');
    setFinalMessage('');
    setStatus('idle');
    void saves.current
      .catch(() => undefined)
      .then(() => store.latest())
      .then(
        value => {
          if (generation.current !== current || !currentSession()) return;
          const restored = value
            ? { ...value, uploads: value.uploads.map(upload => ({ ...upload, status: 'failed' as const })) }
            : newCaptureDraft(store.owner);
          display(restored);
          setMore(
            Boolean(
              restored.userTitle ||
                restored.note ||
                restored.tags?.length ||
                restored.uploads.length ||
                restored.assetIds.length,
            ),
          );
          setStatus(restored.submission ? 'unknown' : 'idle');
          if (restored.submission) setError('上次保存结果尚未确认，请重试保存。');
          else if (restored.assetRecoveryRequired)
            setError('附件已失效，可重新上传；旧草稿若没有图片文件，请重新选择图片，或仅保存文字和链接。');
        },
        reason => {
          if (generation.current === current)
            setError(reason instanceof Error ? reason.message : '草稿读取失败，请重试打开。');
        },
      );
    const preference = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const reduce = () => {
      if (preference?.matches) animation.current?.cancel();
    };
    preference?.addEventListener('change', reduce);
    return () => {
      ++generation.current;
      unsubscribe();
      clearTimeout(timer.current);
      animation.current?.cancel();
      preference?.removeEventListener('change', reduce);
      for (const controller of uploads.current.values()) controller.abort();
      uploads.current.clear();
      if (active.current && hasContent(active.current)) void persist(active.current).catch(() => undefined);
      active.current = null;
      setDraft(null);
      if (disposeStore) {
        const disposedGeneration = generation.current;
        void saves.current
          .catch(() => undefined)
          .then(() => {
            if (generation.current === disposedGeneration) store.close();
          });
      }
    };
  }, [open, store, session, disposeStore]);
  useEffect(() => {
    if (draft && open) input.current?.focus({ preventScroll: true });
  }, [Boolean(draft), open]);
  useEffect(() => {
    if (!open) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (hasContent(active.current)) {
        event.preventDefault();
      }
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [open]);
  const navigationGuard = useRef(async () => false);
  navigationGuard.current = async () => {
    if (!hasContent(active.current)) return false;
    if (!(await confirmLeave('内容尚未提交。离开后保留本机草稿，未完成的图片需要重新上传。'))) return true;
    clearTimeout(timer.current);
    try {
      if (active.current) await persist(active.current);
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
      if (hasContent(active.current)) {
        const confirmed = await confirmLeave('内容尚未提交。关闭后保留本机草稿，未完成的图片需要重新上传。');
        if (!ownsClose() || !confirmed) return;
      }
      if (!ownsClose()) return;
      clearTimeout(timer.current);
      try {
        if (active.current && hasContent(active.current)) await persist(active.current);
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
      // A late callback must never unlock or close a newer interaction.
      if (ownsClose()) closing.current = false;
    }
  }
  async function upload(id: string) {
    const item = active.current?.uploads.find(item => item.id === id);
    if (!item || uploads.current.has(id) || !sessionGuard.current()) return;
    const uploadGeneration = generation.current;
    const currentSession = sessionGuard.current;
    const isCurrentUpload = () => generation.current === uploadGeneration && currentSession();
    const controller = new AbortController();
    uploads.current.set(id, controller);
    setError('');
    setFinalMessage('');
    edit({ uploads: active.current!.uploads.map(item => (item.id === id ? { ...item, status: 'uploading' } : item)) });
    try {
      // createAssetApi resolves only after the server completes and validates the upload.
      const asset = await assets.upload(item.file, controller.signal);
      if (!isCurrentUpload() || controller.signal.aborted || !active.current?.uploads.some(item => item.id === id))
        return;
      edit({
        uploads: active.current.uploads.filter(item => item.id !== id),
        assetIds: [...active.current.assetIds, asset.id],
        completedUploads: [
          ...(active.current.completedUploads ?? []),
          { id: item.id, file: item.file, assetId: asset.id },
        ],
        assetRecoveryRequired:
          active.current.uploads.some(upload => upload.id !== id),
      });
    } catch {
      if (!isCurrentUpload() || controller.signal.aborted || !active.current) return;
      edit({ uploads: active.current.uploads.map(item => (item.id === id ? { ...item, status: 'failed' } : item)) });
      setError('图片上传失败，文字已保留。可以重试上传或仅保存文字和链接。');
      setFinalMessage('图片上传失败。');
    } finally {
      if (uploads.current.get(id) === controller) uploads.current.delete(id);
    }
  }
  async function submit(textOnly = false) {
    if (!sessionGuard.current() || status === 'saving' || !active.current) return;
    if (textOnly) {
      for (const controller of uploads.current.values()) controller.abort();
      uploads.current.clear();
      edit({ uploads: [], assetIds: [], completedUploads: [], assetRecoveryRequired: false });
    }
    const value = active.current;
    if (
      value.assetRecoveryRequired ||
      value.uploads.length ||
      (!value.rawText.trim() && !value.assetIds.length)
    )
      return;
    if ([...value.rawText].length > 20000 || [...value.note].length > 10000 || [...value.userTitle].length > 300) {
      setError('内容过长：正文最多 20000 字，备注 10000 字，标题 300 字。');
      return;
    }
    clearTimeout(timer.current);
    await submission.submit(value);
  }

  if (!open) return null;
  const locked = status === 'saving' || status === 'unknown';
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
            <Button onClick={() => resolveLeave(false)}>继续收集</Button>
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
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-xs text-kb-fg-muted [&>span]:inline-flex [&>span]:items-center [&>span]:gap-2">
            <span>
              <TrayIcon size={16} aria-hidden="true" />
              归属：收集箱
            </span>
            <span>草稿保存在本机</span>
          </div>
          {pendingText ? (
            <aside className="mb-3 rounded-lg border border-kb-line p-3">
              <p className="m-0 mb-2 max-h-24 overflow-auto whitespace-pre-wrap text-sm text-kb-fg-muted">
                {pendingText.text}
              </p>
              <Button
                type="button"
                disabled={locked || draft.rawText.length + pendingText.text.length + 2 > 20000}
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
              className={'min-h-44 resize-y text-base leading-7'}
              id="capture-input"
              ref={input}
              readOnly={locked}
              aria-describedby={error ? 'capture-composer-error' : undefined}
              value={draft.rawText}
              onChange={event => edit({ rawText: event.target.value })}
              placeholder="粘贴链接、留下摘录，或写下一个念头…"
              rows={5}
            />
            {pureUrl(draft.rawText) ? (
              <div className="capture-composer-preview mt-3 flex items-center gap-2 rounded-lg bg-kb-tint px-3 py-3 text-sm leading-6 text-kb-primary [overflow-wrap:anywhere]">
                <LinkIcon size={18} className="shrink-0" aria-hidden="true" />
                <span>{pureUrl(draft.rawText)} · 保留原始网址和材料，稍后可整理成页面</span>
              </div>
            ) : null}
            <Button
              className="mt-3"
              variant="ghost"
              type="button"
              disabled={locked}
              aria-expanded={more}
              onClick={() => setMore(!more)}
            >
              标题、备注与图片
              <CaretDownIcon size={14} className={more ? 'rotate-180' : ''} aria-hidden="true" />
            </Button>
            {more ? (
              <div className="capture-composer-more mt-4 grid gap-4 border-0 border-t border-solid border-kb-line pt-4 [&>label]:grid [&>label]:gap-2 [&>label]:text-sm">
                <label>
                  自定义标题
                  <Input
                    className="text-base sm:text-sm"
                    readOnly={locked}
                    value={draft.userTitle}
                    onChange={event => edit({ userTitle: event.target.value })}
                  />
                </label>
                <label>
                  备注
                  <Textarea
                    className={'resize-y text-base leading-6'}
                    readOnly={locked}
                    rows={2}
                    value={draft.note}
                    onChange={event => edit({ note: event.target.value })}
                  />
                </label>
                <div className="grid gap-2 text-sm">
                  <span>标签</span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {mergeCaptureTags(
                      extractInlineTags(draft.rawText),
                      draft.dismissedTags ?? [],
                      draft.tags ?? [],
                    ).map(tag => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1 rounded-full bg-kb-tint px-2.5 py-0.5 text-xs text-kb-tint-fg"
                      >
                        <span>#{tag}</span>
                        {!locked && (
                          <button
                            type="button"
                            aria-label={`移除标签：${tag}`}
                            onClick={() => {
                              const lower = tag.toLocaleLowerCase();
                              const inline = extractInlineTags(draft.rawText);
                              const isInline = inline.some(entry => entry.toLocaleLowerCase() === lower);
                              const nextManual = (draft.tags ?? []).filter(entry => entry.toLocaleLowerCase() !== lower);
                              const dismissed = draft.dismissedTags ?? [];
                              const nextDismissed =
                                isInline && !dismissed.some(entry => entry.toLocaleLowerCase() === lower)
                                  ? [...dismissed, tag]
                                  : dismissed;
                              edit({ tags: nextManual, dismissedTags: nextDismissed });
                            }}
                            className="grid size-4 place-items-center rounded-full hover:bg-kb-primary/15"
                          >
                            <XIcon size={11} aria-hidden="true" />
                          </button>
                        )}
                      </span>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <Input
                      className="text-base sm:text-sm"
                      readOnly={locked}
                      value={tagInput}
                      placeholder="输入标签后按回车添加…"
                      aria-label="添加卡片标签"
                      onChange={event => setTagInput(event.target.value)}
                      onKeyDown={event => {
                        if (event.key !== 'Enter' || isImeComposing(event)) return;
                        event.preventDefault();
                        const normalized = normalizeTagInput(tagInput);
                        if (!normalized) return;
                        const lower = normalized.toLocaleLowerCase();
                        const current = mergeCaptureTags(
                          extractInlineTags(draft.rawText),
                          draft.dismissedTags ?? [],
                          draft.tags ?? [],
                        );
                        if (current.length >= 20 && !current.some(item => item.toLocaleLowerCase() === lower)) {
                          setError('每张卡片最多添加 20 个标签。');
                          return;
                        }
                        const nextDismissed = (draft.dismissedTags ?? []).filter(
                          item => item.toLocaleLowerCase() !== lower,
                        );
                        const manual = draft.tags ?? [];
                        const exists = manual.some(item => item.toLocaleLowerCase() === lower);
                        edit({
                          tags: exists ? manual : [...manual, normalized],
                          dismissedTags: nextDismissed,
                        });
                        setTagInput('');
                      }}
                    />
                  </div>
                </div>
                <label className="capture-file grid gap-2 rounded-lg border border-dashed border-kb-line p-3 text-sm text-kb-fg-muted">
                  <span className="flex items-center gap-2">
                    <PlusIcon size={16} aria-hidden="true" />
                    添加图片
                  </span>
                  <input
                    aria-label="添加图片"
                    disabled={locked}
                    className="w-full min-w-0 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-kb-subtle file:px-3 file:py-2 file:text-kb-fg"
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={event => {
                      const files = Array.from(event.target.files ?? []);
                      event.target.value = '';
                      if (
                        files.length +
                          draft.uploads.length +
                          draft.assetIds.length >
                        20
                      ) {
                        setError('每张卡片最多添加 20 张图片。');
                        return;
                      }
                      const added = files.map(file => ({
                        id: crypto.randomUUID(),
                        file,
                        status: 'uploading' as const,
                      }));
                      edit({ uploads: [...active.current!.uploads, ...added] });
                      for (const item of added) void upload(item.id);
                    }}
                  />
                </label>
              </div>
            ) : null}
          </fieldset>
          {draft.assetIds.length ? <p>已上传 {draft.assetIds.length} 张图片</p> : null}
          {draft.uploads.length ? (
            <ul className="capture-upload-list my-4 grid list-none gap-2 p-0 [&>li]:flex [&>li]:flex-wrap [&>li]:items-center [&>li]:gap-2 [&>li]:rounded-lg [&>li]:bg-kb-subtle [&>li]:p-3 [&>li]:text-sm [&>li>span:first-child]:flex-1 [&>li>span:first-child]:min-w-0 [&>li>span:first-child]:[overflow-wrap:anywhere]">
              {draft.uploads.map(item => (
                <li key={item.id}>
                  <span>{item.file.name}</span>
                  <span>{item.status === 'uploading' ? '上传中…' : '上传失败'}</span>
                  {item.status === 'failed' ? (
                    <Button type="button" disabled={locked} onClick={() => void upload(item.id)}>
                      重试上传
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
          {draft.uploads.some(item => item.status === 'uploading') ? (
            <p role="status" className="mb-0 mt-4 text-sm leading-6 text-kb-fg-muted">
              {draft.rawText.trim() ? '图片上传完成后即可保存，也可以仅保存文字和链接。' : '图片上传完成后即可保存。'}
            </p>
          ) : null}
          <footer className="mt-6 flex flex-wrap justify-end gap-3 border-t border-kb-line pt-4">
            {draft.uploads.length || draft.assetRecoveryRequired ? (
              <Button type="button" disabled={locked || !draft.rawText.trim()} onClick={() => void submit(true)}>
                仅保存文字和链接
              </Button>
            ) : null}
            <Button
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
              {status === 'saving' ? '保存中…' : status === 'unknown' ? '重试保存' : '保存'}
            </Button>
          </footer>
        </form>
      ) : status === 'saved' ? (
        <div className="capture-composer-success flex flex-wrap items-center gap-3 py-8 [&>p]:w-full [&>p]:text-lg [&>p]:font-medium">
          <CheckCircleIcon size={36} aria-hidden="true" className="text-kb-primary" />
          <p className="my-2">内容已放进收集箱</p>
          <Button
            type="button"
            onClick={() => {
              display(newCaptureDraft(store.owner));
              setStatus('idle');
              setFinalMessage('');
              setMore(false);
            }}
          >
            继续收集
          </Button>
        </div>
      ) : !error ? (
        <p>正在恢复本机草稿…</p>
      ) : null}
      {error ? (
        <p
          id="capture-composer-error"
          className="capture-composer-error mb-0 mt-4 rounded-lg border border-solid border-kb-danger/30 bg-kb-surface px-3 py-3 text-sm leading-6 text-kb-danger"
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
