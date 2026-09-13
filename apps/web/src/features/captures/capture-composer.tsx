import { useRouter } from '@tanstack/react-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApiClient } from '../../app/providers';
import { confirmAction } from '../../ui/confirm-action';
import { type AssetApi, createAssetApi } from '../assets/asset-api';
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
  onClose: () => void;
  store?: CaptureStore;
  api?: CaptureWriterApi;
  assetApi?: AssetApi;
  confirmLeave?: (message: string) => Promise<boolean>;
}
const defaultStore = new CaptureStore();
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
export function CaptureComposer({
  open,
  onClose,
  store = defaultStore,
  api: override,
  assetApi: assetOverride,
  confirmLeave = message => confirmAction(message, { confirmLabel: '保留草稿并关闭', cancelLabel: '继续收集' }),
}: CaptureComposerProps) {
  const router = useRouter({ warn: false });
  const client = useApiClient();
  const api = useMemo(() => override ?? createCaptureWriterApi(client), [client, override]);
  const assets = useMemo(() => assetOverride ?? createAssetApi(client), [client, assetOverride]);
  const dialog = useRef<HTMLDialogElement>(null);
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
  const closing = useRef(false);
  const animation = useRef<Animation | null>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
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
    if (!active.current) return;
    const next = { ...active.current, ...patch };
    display(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      void persist(next).catch(() => setError('本机草稿保存失败，请保持窗口打开并重试。'));
    }, 300);
  }
  function motion(close: boolean) {
    animation.current?.cancel();
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || !dialog.current?.animate) return undefined;
    const result = dialog.current.animate(
      close
        ? [
            { opacity: 1, transform: 'translateY(0)' },
            { opacity: 0, transform: 'translateY(12px)' },
          ]
        : [
            { opacity: 0, transform: 'translateY(12px)' },
            { opacity: 1, transform: 'translateY(0)' },
          ],
      { duration: close ? 140 : 180, easing: close ? 'ease-in' : 'ease-out' },
    );
    animation.current = result;
    return result;
  }
  useEffect(() => {
    if (!open) return;
    const current = ++generation.current;
    lineage.current = new Map();
    closing.current = false;
    display(null);
    setError('');
    setFinalMessage('');
    setStatus('idle');
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.current?.showModal?.();
    motion(false);
    void saves.current
      .catch(() => undefined)
      .then(() => store.latest())
      .then(
        value => {
          if (generation.current !== current) return;
          const restored = value
            ? { ...value, uploads: value.uploads.map(upload => ({ ...upload, status: 'failed' as const })) }
            : newCaptureDraft();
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
      clearTimeout(timer.current);
      animation.current?.cancel();
      preference?.removeEventListener('change', reduce);
      for (const controller of uploads.current.values()) controller.abort();
      uploads.current.clear();
      if (active.current && hasContent(active.current)) void persist(active.current).catch(() => undefined);
      active.current = null;
      setDraft(null);
      dialog.current?.close?.();
      previousFocus.current?.focus({ preventScroll: true });
    };
  }, [open, store]);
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
  async function close() {
    if (closing.current) return;
    closing.current = true;
    if (
      hasContent(active.current) &&
      !(await confirmLeave('内容尚未提交。关闭后保留本机草稿，未完成的图片需要重新上传。'))
    ) {
      closing.current = false;
      return;
    }
    clearTimeout(timer.current);
    try {
      if (active.current && hasContent(active.current)) await persist(active.current);
    } catch {
      setError('本机草稿保存失败，请保持窗口打开并重试。');
      closing.current = false;
      return;
    }
    const closeGeneration = generation.current;
    try {
      await motion(true)?.finished;
    } catch {
      if (closeGeneration !== generation.current || !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
        closing.current = false;
        return;
      }
    }
    dialog.current?.close?.();
    onClose();
    closing.current = false;
  }
  async function upload(id: string) {
    const item = active.current?.uploads.find(item => item.id === id);
    if (!item || uploads.current.has(id)) return;
    const controller = new AbortController();
    uploads.current.set(id, controller);
    setError('');
    setFinalMessage('');
    edit({ uploads: active.current!.uploads.map(item => (item.id === id ? { ...item, status: 'uploading' } : item)) });
    try {
      // createAssetApi resolves only after the server completes and validates the upload.
      const asset = await assets.upload(item.file, controller.signal);
      if (controller.signal.aborted || !active.current?.uploads.some(item => item.id === id)) return;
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
      if (controller.signal.aborted || !active.current) return;
      edit({ uploads: active.current.uploads.map(item => (item.id === id ? { ...item, status: 'failed' } : item)) });
      setError('图片上传失败，文字已保留。可以重试上传或仅保存文字和链接。');
      setFinalMessage('图片上传失败。');
    } finally {
      uploads.current.delete(id);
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
    if (busy.current?.generation === generation.current || !active.current) return;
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
    const ownsRequest = () => busy.current === request && generation.current === operationGeneration;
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
        capture => notifyCaptureCreated(capture),
        () => notifyCaptureCreated(),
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
    <dialog
      ref={dialog}
      className="capture-composer"
      aria-labelledby="capture-composer-title"
      onCancel={event => {
        event.preventDefault();
        void close();
      }}
    >
      <header>
        <h2 id="capture-composer-title">收集</h2>
        <button type="button" aria-label="关闭收集" onClick={() => void close()}>
          关闭
        </button>
      </header>
      {draft ? (
        <form
          onSubmit={event => {
            event.preventDefault();
            void submit();
          }}
        >
          <fieldset>
            <label htmlFor="capture-input" className="sr-only">
              收集内容
            </label>
            <textarea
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
              <div className="capture-composer-preview">{pureUrl(draft.rawText)} · 保存后补充链接预览</div>
            ) : null}
            <button type="button" disabled={locked} aria-expanded={more} onClick={() => setMore(!more)}>
              更多
            </button>
            {more ? (
              <div className="capture-composer-more">
                <label>
                  自定义标题
                  <input
                    readOnly={locked}
                    value={draft.userTitle}
                    onChange={event => edit({ userTitle: event.target.value })}
                  />
                </label>
                <label>
                  备注
                  <textarea
                    readOnly={locked}
                    rows={2}
                    value={draft.note}
                    onChange={event => edit({ note: event.target.value })}
                  />
                </label>
                <label className="capture-file">
                  添加图片
                  <input
                    aria-label="添加图片"
                    disabled={locked}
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
              <ul className="capture-upload-list">
                {draft.unresolvedAssetIds.map((assetId, index) => (
                  <li key={assetId}>
                    <span>失效附件 {index + 1} · 需要原文件</span>
                    <button
                      type="button"
                      disabled={locked}
                      aria-label={`移除失效附件 ${index + 1}`}
                      onClick={() => resolveLegacyAsset(assetId)}
                    >
                      移除
                    </button>
                    <label className="capture-file">
                      选择图片替换
                      <input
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
            <ul className="capture-upload-list">
              {draft.uploads.map(item => (
                <li key={item.id}>
                  <span>{item.file.name}</span>
                  <span>{item.status === 'uploading' ? '上传中…' : '上传失败'}</span>
                  {item.status === 'failed' ? (
                    <button type="button" disabled={locked} onClick={() => void upload(item.id)}>
                      重试上传
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
          <footer>
            {draft.uploads.length || draft.assetRecoveryRequired || draft.unresolvedAssetIds?.length ? (
              <button type="button" disabled={locked || !draft.rawText.trim()} onClick={() => void submit(true)}>
                仅保存文字和链接
              </button>
            ) : null}
            <button
              className="capture-composer-save"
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
            </button>
          </footer>
        </form>
      ) : status === 'saved' ? (
        <div className="capture-composer-success">
          <p>内容已放进收集箱</p>
          <button type="button" disabled>
            已保存
          </button>
          <button
            type="button"
            onClick={() => {
              display(newCaptureDraft());
              setStatus('idle');
              setFinalMessage('');
              setMore(false);
            }}
          >
            继续收集
          </button>
        </div>
      ) : !error ? (
        <p>正在恢复本机草稿…</p>
      ) : null}
      {error ? (
        <p id="capture-composer-error" className="capture-composer-error">
          {error}
        </p>
      ) : null}
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {finalMessage}
      </p>
    </dialog>
  );
}
