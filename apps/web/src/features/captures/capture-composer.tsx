import { backendData } from '@dontskb/api-client';
import {
  CaretDownIcon,
  CheckCircleIcon,
  LightningIcon,
  LinkIcon,
  PlusIcon,
  TrayIcon,
  XIcon,
} from '@phosphor-icons/react';
import { useRouter } from '@tanstack/react-router';
import { type RefObject, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { registerDesktopDeparture } from '../../platform/desktop-lifecycle';
import { getPlatform } from '../../platform/runtime';
import { platformStorageName } from '../../platform/storage-scope';
import { Button } from '../../ui/button';
import { confirmAction } from '../../ui/confirm-action';
import { DialogFrame } from '../../ui/dialog';
import { Input, inputClassName } from '../../ui/input';
import { Textarea } from '../../ui/textarea';
import { type AssetApi, createAssetApi } from '../assets/asset-api';
import { authSession } from '../auth/auth-client';
import type { AuthSession } from '../auth/auth-session';
import {
  CaptureAssetRejectedError,
  CaptureRejectedError,
  type CaptureWriterApi,
  createCaptureWriterApi,
  notifyCaptureCreated,
} from './capture-api';
import { type CaptureDraft, CaptureStore, newCaptureDraft } from './capture-store';
import './capture-composer.css';

export interface CaptureComposerProps {
  open: boolean;
  pendingText?: { text: string; onApplied: () => void } | undefined;
  onClose: () => void;
  store?: CaptureStore;
  session?: AuthSession;
  api?: CaptureWriterApi;
  assetApi?: AssetApi;
  confirmLeave?: (message: string) => Promise<boolean>;
}

function hasContent(draft: CaptureDraft | null) {
  return Boolean(
    draft &&
      (draft.rawText.trim() ||
        draft.note.trim() ||
        draft.userTitle.trim() ||
        draft.assetIds.length ||
        draft.uploads.length ||
        draft.unresolvedAssetIds?.length ||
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
  dialog: RefObject<HTMLDialogElement | null>;
  requestClose: RefObject<(() => Promise<void>) | null>;
};
function animateComposer(dialog: HTMLDialogElement | null, close: boolean) {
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
  const dialog = useRef<HTMLDialogElement>(null);
  const requestClose = useRef<(() => Promise<void>) | null>(null);
  const titleId = useId();
  useLayoutEffect(() => {
    if (!props.open || !dialog.current) return;
    const element = dialog.current;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    element.showModal?.();
    const animation = animateComposer(element, false);
    const preference = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const reduce = () => {
      if (preference?.matches) animation?.cancel();
    };
    preference?.addEventListener('change', reduce);
    return () => {
      animation?.cancel();
      preference?.removeEventListener('change', reduce);
      element.close?.();
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, [props.open]);
  function close() {
    if (requestClose.current) void requestClose.current();
    else {
      dialog.current?.close?.();
      props.onClose();
    }
  }
  // The modal and trigger focus belong to the whole interaction, including identity
  // loading/errors. Owned content may mount/unmount without replacing the dialog.
  return (
    <DialogFrame
      ref={dialog}
      className="capture-composer"
      aria-labelledby={titleId}
      onCancel={event => {
        event.preventDefault();
        close();
      }}
    >
      <header className="capture-composer-header">
        <div className="capture-composer-title">
          <LightningIcon size={18} aria-hidden="true" />
          <h2 className="m-0 text-2xl font-semibold" id={titleId}>
            收集
          </h2>
        </div>
        <Button type="button" variant="ghost" size="icon" aria-label="关闭收集" onClick={close}>
          <XIcon size={20} aria-hidden="true" />
        </Button>
      </header>
      {props.store ? (
        <OwnedCaptureComposer {...props} store={props.store} dialog={dialog} requestClose={requestClose} />
      ) : props.open ? (
        <AuthenticatedCaptureComposer {...props} dialog={dialog} requestClose={requestClose} />
      ) : null}
    </DialogFrame>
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
  confirmLeave = message => confirmAction(message, { confirmLabel: '保留草稿并关闭', cancelLabel: '继续收集' }),
}: CaptureComposerProps & ComposerSurface & { store: CaptureStore; disposeStore?: boolean }) {
  const router = useRouter({ warn: false });
  const client = useBackendClient();
  const assetClient = useBackendClient();
  const api = useMemo(() => override ?? createCaptureWriterApi(client), [client, override]);
  const assets = useMemo(() => assetOverride ?? createAssetApi(assetClient), [assetClient, assetOverride]);
  const input = useRef<HTMLTextAreaElement>(null);
  const active = useRef<CaptureDraft | null>(null);
  const [draft, setDraft] = useState<CaptureDraft | null>(null);
  const [more, setMore] = useState(false);
  const [status, setStatus] = useState<'idle' | 'saving' | 'unknown' | 'saved'>('idle');
  const [error, setError] = useState('');
  const [finalMessage, setFinalMessage] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const saves = useRef<Promise<unknown>>(Promise.resolve());
  const uploads = useRef(new Map<string, AbortController>());
  const busy = useRef<{ generation: number; token: string } | null>(null);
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
    return promise;
  }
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
          setMore(Boolean(restored.userTitle || restored.note || restored.uploads.length || restored.assetIds.length));
          setStatus(restored.submission ? 'unknown' : 'idle');
          if (restored.submission) setError('上次保存结果尚未确认，请重试保存。');
          else if (restored.assetRecoveryRequired || restored.unresolvedAssetIds?.length)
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
      dialog.current?.close?.();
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
          Boolean(active.current.unresolvedAssetIds?.length) || active.current.uploads.some(upload => upload.id !== id),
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
  function resolveLegacyAsset(assetId: string, replacement?: File) {
    const value = active.current;
    if (!value?.unresolvedAssetIds?.includes(assetId) || busy.current?.generation === generation.current) return;
    const unresolvedAssetIds = value.unresolvedAssetIds.filter(id => id !== assetId);
    const added = replacement
      ? { id: crypto.randomUUID(), file: replacement, status: 'uploading' as const }
      : undefined;
    const nextUploads = added ? [...value.uploads, added] : value.uploads;
    // Choosing a specific replacement (or removing this item) is the user's
    // explicit decision. Completing unrelated uploads never resolves this list.
    edit({
      unresolvedAssetIds,
      uploads: nextUploads,
      assetRecoveryRequired: unresolvedAssetIds.length > 0 || nextUploads.length > 0,
    });
    if (added) void upload(added.id);
  }
  async function submit(textOnly = false) {
    if (!sessionGuard.current() || busy.current?.generation === generation.current || !active.current) return;
    if (textOnly) {
      for (const controller of uploads.current.values()) controller.abort();
      uploads.current.clear();
      edit({ uploads: [], assetIds: [], completedUploads: [], unresolvedAssetIds: [], assetRecoveryRequired: false });
    }
    const value = active.current;
    if (
      value.assetRecoveryRequired ||
      value.unresolvedAssetIds?.length ||
      value.uploads.length ||
      (!value.rawText.trim() && !value.assetIds.length)
    )
      return;
    if ([...value.rawText].length > 20000 || [...value.note].length > 10000 || [...value.userTitle].length > 300) {
      setError('内容过长：正文最多 20000 字，备注 10000 字，标题 300 字。');
      return;
    }
    const operationGeneration = generation.current;
    const request = { generation: operationGeneration, token: crypto.randomUUID() };
    busy.current = request;
    const currentSession = sessionGuard.current;
    const isCurrentOperation = () => generation.current === operationGeneration && currentSession();
    const ownsRequest = () => busy.current === request && isCurrentOperation();
    setStatus('saving');
    setError('');
    setFinalMessage('');
    clearTimeout(timer.current);
    let submitted: CaptureDraft;
    const attempted: CaptureDraft = {
      ...value,
      submission: value.submission ?? {
        clientOperationId: value.clientOperationId,
        rawText: value.rawText,
        userTitle: value.userTitle,
        note: value.note,
        assetIds: value.assetIds,
        source: 'web',
      },
    };
    display(attempted);
    try {
      submitted = await persist(attempted);
      if (ownsRequest()) display(submitted);
    } catch {
      if (ownsRequest()) {
        display(value);
        setStatus('idle');
        setError('本机草稿保存失败，尚未发送。请重试保存。');
      }
      if (busy.current === request) busy.current = null;
      return;
    }
    try {
      if (!ownsRequest()) return;
      const receipt = await api.create(submitted.submission!);
      if (!ownsRequest()) return;
      // Receipt is authoritative. Cleanup failure must never re-send as a new operation.
      let cleared = false;
      try {
        cleared = await store.clearIfUnchanged(submitted.id, submitted.updatedAt, ownsRequest);
      } catch {
        /* retained exact request is safe to replay */
      }
      if (ownsRequest()) {
        display(null);
        setStatus('saved');
        setFinalMessage(cleared ? '已保存到收集箱。' : '已保存到收集箱，本机草稿暂未清理。');
      }
      void api.get(receipt.captureId).then(
        capture => {
          if (isCurrentOperation()) notifyCaptureCreated(capture);
        },
        () => {
          if (isCurrentOperation()) notifyCaptureCreated();
        },
      );
    } catch (reason) {
      if (ownsRequest()) {
        if (reason instanceof CaptureRejectedError) {
          const editable = await store
            .releaseRejected(submitted, ownsRequest, reason instanceof CaptureAssetRejectedError)
            .catch(() => undefined);
          if (!ownsRequest()) return;
          if (editable) {
            display(editable);
            setStatus('idle');
            setError(reason.message);
            setFinalMessage('保存未成功，请检查内容后重试。');
          } else {
            setStatus('unknown');
            setError('保存未成功，本机草稿暂未更新，请重试保存。');
            setFinalMessage('本机草稿暂未更新。');
          }
        } else {
          setStatus('unknown');
          setError('尚未确认保存结果。内容已留在本机，请重试保存以确认结果。');
          setFinalMessage('保存结果尚未确认。');
        }
      }
    } finally {
      if (busy.current === request) busy.current = null;
    }
  }
  if (!open) return null;
  const locked = status === 'saving' || status === 'unknown';
  return (
    <>
      {draft ? (
        <form
          onSubmit={event => {
            event.preventDefault();
            void submit();
          }}
        >
          <div className="capture-composer-context">
            <span>
              <TrayIcon size={16} aria-hidden="true" />
              归属：收集箱
            </span>
            <span>草稿保存在本机</span>
          </div>
          {pendingText ? (
            <aside className="mb-3 rounded-lg border border-subtle p-3">
              <p className="m-0 mb-2 max-h-24 overflow-auto whitespace-pre-wrap text-sm text-muted">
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
              className={`${inputClassName} min-h-44 resize-y text-base leading-7`}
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
              <div className="capture-composer-preview mt-3 flex items-center gap-2 rounded-lg bg-accent-soft px-3 py-3 text-sm leading-6 text-accent [overflow-wrap:anywhere]">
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
              <div className="capture-composer-more mt-4 grid gap-4 border-0 border-t border-solid border-subtle pt-4 [&>label]:grid [&>label]:gap-2 [&>label]:text-sm">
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
                    className={`${inputClassName} resize-y text-base leading-6`}
                    readOnly={locked}
                    rows={2}
                    value={draft.note}
                    onChange={event => edit({ note: event.target.value })}
                  />
                </label>
                <label className="capture-file grid gap-2 rounded-lg border border-dashed border-subtle p-3 text-sm text-muted">
                  <span className="flex items-center gap-2">
                    <PlusIcon size={16} aria-hidden="true" />
                    添加图片
                  </span>
                  <input
                    aria-label="添加图片"
                    disabled={locked}
                    className="w-full min-w-0 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-hover file:px-3 file:py-2 file:text-foreground"
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={event => {
                      const files = Array.from(event.target.files ?? []);
                      event.target.value = '';
                      if (
                        files.length +
                          draft.uploads.length +
                          draft.assetIds.length +
                          (draft.unresolvedAssetIds?.length ?? 0) >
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
          {draft.unresolvedAssetIds?.length ? (
            <section aria-label="待处理的失效附件">
              <p>以下旧附件没有本机原文件。请逐项选择图片替换或移除；添加、重传其他图片不会替换它们。</p>
              <ul className="capture-upload-list my-4 grid list-none gap-2 p-0 [&>li]:flex [&>li]:flex-wrap [&>li]:items-center [&>li]:gap-2 [&>li]:rounded-lg [&>li]:bg-hover [&>li]:p-3 [&>li]:text-sm [&>li>span:first-child]:flex-1 [&>li>span:first-child]:min-w-0 [&>li>span:first-child]:[overflow-wrap:anywhere]">
                {draft.unresolvedAssetIds.map((assetId, index) => (
                  <li key={assetId}>
                    <span>失效附件 {index + 1} · 需要原文件</span>
                    <Button
                      type="button"
                      disabled={locked}
                      aria-label={`移除失效附件 ${index + 1}`}
                      onClick={() => resolveLegacyAsset(assetId)}
                    >
                      移除
                    </Button>
                    <label className="capture-file grid gap-2 rounded-lg border border-dashed border-subtle p-3 text-sm text-muted">
                      选择图片替换
                      <input
                        className="w-full min-w-0 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-hover file:px-3 file:py-2 file:text-foreground"
                        type="file"
                        accept="image/*"
                        disabled={locked}
                        aria-label={`选择图片替换失效附件 ${index + 1}`}
                        onChange={event => {
                          const file = event.target.files?.[0];
                          event.target.value = '';
                          if (file) resolveLegacyAsset(assetId, file);
                        }}
                      />
                    </label>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {draft.uploads.length ? (
            <ul className="capture-upload-list my-4 grid list-none gap-2 p-0 [&>li]:flex [&>li]:flex-wrap [&>li]:items-center [&>li]:gap-2 [&>li]:rounded-lg [&>li]:bg-hover [&>li]:p-3 [&>li]:text-sm [&>li>span:first-child]:flex-1 [&>li>span:first-child]:min-w-0 [&>li>span:first-child]:[overflow-wrap:anywhere]">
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
            <p role="status" className="mb-0 mt-4 text-sm leading-6 text-muted">
              {draft.rawText.trim() ? '图片上传完成后即可保存，也可以仅保存文字和链接。' : '图片上传完成后即可保存。'}
            </p>
          ) : null}
          <footer className="capture-composer-footer">
            {draft.uploads.length || draft.assetRecoveryRequired || draft.unresolvedAssetIds?.length ? (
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
                Boolean(draft.unresolvedAssetIds?.length) ||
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
          <CheckCircleIcon size={36} aria-hidden="true" className="text-accent" />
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
          className="capture-composer-error mb-0 mt-4 rounded-lg border border-solid border-danger/30 bg-panel px-3 py-3 text-sm leading-6 text-danger"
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
