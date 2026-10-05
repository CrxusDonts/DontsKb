import { createBlockId, parseHtmlEmbedAttributes, type HtmlEmbedAttributes } from '@dontskb/editor';
import { XIcon } from '@phosphor-icons/react';
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '../../ui/button';
import { Input, inputClassName } from '../../ui/input';
import { SegmentedControl } from '../../ui/segmented-control';
import type { AssetApi } from '../assets/asset-api';
import { authSession } from '../auth/auth-client';
import { getHtmlDraftAccount } from './html-draft-account';
import { type HtmlDraft, type HtmlDraftRepository, htmlDraftStore } from './html-draft-store';
import { decodeHtmlInput, encodedHtmlSource, MAX_HTML_SIZE_BYTES } from './html-input';
import { HtmlPreview } from './html-preview';

let htmlDialogTrigger: HTMLElement | null = null;
/** Called by insertion entry points before opening; Safari pointer clicks may not focus buttons. */
export function rememberHtmlDialogTrigger(element: HTMLElement): void {
  htmlDialogTrigger = element.closest('details')?.querySelector<HTMLElement>('summary') ?? element;
}
function takeTrigger(): HTMLElement | null {
  const target = htmlDialogTrigger;
  htmlDialogTrigger = null;
  return target?.isConnected ? target : document.activeElement instanceof HTMLElement ? document.activeElement : null;
}
function restoreFocus(target: HTMLElement | null): void {
  window.setTimeout(
    () =>
      window.requestAnimationFrame(() => {
        if (target?.isConnected && !document.querySelector('dialog[open]')) target.focus({ preventScroll: true });
      }),
    0,
  );
}
function message(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}
function newDraft(key: string, mode: HtmlDialogProps['mode']): HtmlDraft {
  return {
    key,
    version: 1,
    revision: crypto.randomUUID(),
    sourceRevision: crypto.randomUUID(),
    source: '',
    bytes: new Uint8Array(),
    filename: 'content.html',
    title: '',
    caption: '',
    height: 420,
    externalResources: true,
    updatedAt: Date.now(),
    ...(mode === 'save' ? { creationId: crypto.randomUUID() } : {}),
  };
}
function sourceProblem(source: string, bytes: Uint8Array): string | null {
  if (!source.trim()) return '请输入 HTML 代码或选择 HTML 文件。';
  if (source.includes('\0')) return 'HTML 包含无效字符，请检查代码。';
  return bytes.byteLength > MAX_HTML_SIZE_BYTES ? 'HTML 超过 5 MB，请缩小文件或代码。' : null;
}
function equalBytes(left: Uint8Array, right: Uint8Array): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}
export interface HtmlDialogProps {
  draftKey: string;
  mode?: 'insert' | 'edit' | 'save';
  initial?: HtmlDraft;
  assetApi: AssetApi;
  store?: HtmlDraftRepository;
  onSubmit: (attrs: HtmlEmbedAttributes, draft: HtmlDraft) => Promise<void> | void;
  onClose: () => void;
  onPending?: (pending: boolean) => void;
  excludedOrigins?: readonly string[];
}

export function HtmlDialog(props: HtmlDialogProps) {
  // A new target is a new lifecycle. Old uploads and reads cannot mutate this session.
  return props.store ? (
    <HtmlDialogSession key={props.draftKey} {...props} />
  ) : (
    <HtmlAccountDialog key={props.draftKey} {...props} />
  );
}

function HtmlAccountDialog(props: HtmlDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const stopped = useRef(false);
  const [closed, setClosed] = useState(false);
  const onClose = useRef(props.onClose);
  onClose.current = props.onClose;
  const [accountKey, setAccountKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const close = () => {
    stopped.current = true;
    setClosed(true);
    dialog.current?.close();
    onClose.current();
    restoreFocus(trigger.current);
  };
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    trigger.current ??= takeTrigger();
    dialog.current?.showModal();
    const unsubscribe = authSession.subscribe(event => {
      if (event !== 'signed-out') return;
      active = false;
      controller.abort();
      close();
    });
    void getHtmlDraftAccount(controller.signal)
      .then(userId => {
        if (!active || stopped.current) return;
        if (trigger.current) rememberHtmlDialogTrigger(trigger.current);
        setAccountKey(`html-account:${encodeURIComponent(userId)}:${props.draftKey}`);
      })
      .catch(caught => {
        if (active && !stopped.current) setError(message(caught, '无法确认草稿所属账号，请稍后重试。'));
      });
    return () => {
      active = false;
      controller.abort();
      unsubscribe();
      restoreFocus(trigger.current);
    };
  }, [props.draftKey]);
  if (closed) return null;
  if (accountKey) return <HtmlDialogSession key={accountKey} {...props} draftKey={accountKey} />;
  return createPortal(
    <dialog
      ref={dialog}
      className="html-dialog"
      aria-label="HTML 草稿"
      onCancel={event => {
        event.preventDefault();
        close();
      }}
    >
      <div className="p-5">
        <p role={error ? 'alert' : 'status'}>{error ?? '正在确认草稿所属账号…'}</p>
        <Button variant="secondary" onClick={close}>
          取消
        </Button>
      </div>
    </dialog>,
    document.body,
  );
}

function HtmlDialogSession({
  draftKey,
  mode = 'insert',
  initial,
  assetApi,
  store = htmlDraftStore,
  onSubmit,
  onClose,
  onPending,
  excludedOrigins,
}: HtmlDialogProps) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const sourceInput = useRef<HTMLTextAreaElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const alive = useRef(false);
  const stopped = useRef(false);
  const loaded = useRef(false);
  const generation = useRef(0);
  const fileGeneration = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const writes = useRef<Promise<void>>(Promise.resolve());
  const storedRevision = useRef<string | null>(null);
  const pending = useRef(false);
  const committed = useRef(false);
  const callbacks = useRef({ onSubmit, onClose, onPending });
  callbacks.current = { onSubmit, onClose, onPending };
  const [draft, setDraft] = useState(() => newDraft(draftKey, mode));
  const latest = useRef(draft);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [initialChoice, setInitialChoice] = useState<{ stored: HtmlDraft; incoming: HtmlDraft } | null>(null);
  const [inputType, setInputType] = useState<'code' | 'file'>('code');
  const [mobilePanel, setMobilePanel] = useState<'input' | 'preview'>('input');
  const [mobile, setMobile] = useState(() => window.matchMedia?.('(max-width: 767px)').matches ?? false);
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState<'persisting' | 'uploading' | 'saving' | null>(null);
  const busyRef = useRef(false);
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  const [closed, setClosed] = useState(false);
  const [revoked, setRevoked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inputError, setInputError] = useState<string | null>(null);
  const [titleError, setTitleError] = useState(false);
  const [preview, setPreview] = useState<{
    source: string;
    sourceRevision: string;
    externalResources: boolean;
    instance: string;
  } | null>(null);

  const notifyPending = (next: boolean) => {
    if (pending.current === next) return;
    pending.current = next;
    callbacks.current.onPending?.(next);
  };
  const put = (value: HtmlDraft) => {
    const write = writes.current.then(async () => {
      await store.put(value, storedRevision.current);
      storedRevision.current = value.revision;
    });
    writes.current = write.catch(() => {});
    return write;
  };
  const update = (patch: Partial<HtmlDraft>, sourceChanged = false) => {
    if (!loaded.current || stopped.current || busyRef.current || closingRef.current || latest.current.creationPending)
      return;
    const value: HtmlDraft = {
      ...latest.current,
      ...patch,
      revision: crypto.randomUUID(),
      updatedAt: Date.now(),
      ...(sourceChanged ? { sourceRevision: crypto.randomUUID() } : {}),
    };
    if (sourceChanged) {
      delete value.prepared;
      delete value.pendingUpload;
    }
    const changesContent =
      sourceChanged ||
      (['title', 'caption', 'height', 'externalResources'] as const).some(
        field => Object.hasOwn(patch, field) && patch[field] !== latest.current[field],
      );
    if (changesContent) {
      if (mode === 'save') value.creationId = crypto.randomUUID();
      else delete value.creationId;
    }
    latest.current = value;
    setDraft(value);
    setError(null);
    void put(value).catch(caught => {
      if (alive.current && !stopped.current) setError(message(caught, 'HTML 草稿暂存失败，请重试后再离开。'));
    });
  };
  const cancelOperations = () => {
    generation.current += 1;
    fileGeneration.current += 1;
    controller.current?.abort();
    controller.current = null;
    busyRef.current = false;
    notifyPending(false);
  };
  const finishClose = () => {
    stopped.current = true;
    cancelOperations();
    setClosed(true);
    dialog.current?.close();
    callbacks.current.onClose();
    restoreFocus(returnFocus.current);
  };
  const requestClose = async () => {
    if (closingRef.current || stopped.current) return;
    closingRef.current = true;
    setClosing(true);
    cancelOperations();
    setBusy(null);
    setReading(false);
    try {
      if (loaded.current) {
        if (committed.current) await store.delete(draftKey, latest.current.revision);
        else await put(latest.current);
      }
      if (alive.current) finishClose();
    } catch (caught) {
      if (alive.current) setError(message(caught, 'HTML 草稿暂存失败，请重试后再离开。'));
    } finally {
      closingRef.current = false;
      if (alive.current && !stopped.current) setClosing(false);
    }
  };

  useEffect(() => {
    const query = window.matchMedia?.('(max-width: 767px)');
    if (!query) return;
    const change = () => setMobile(query.matches);
    query.addEventListener('change', change);
    return () => query.removeEventListener('change', change);
  }, []);

  useEffect(() => {
    alive.current = true;
    stopped.current = false;
    loaded.current = false;
    const lifecycle = ++generation.current;
    returnFocus.current ??= takeTrigger();
    dialog.current?.showModal();
    void store
      .get(draftKey)
      .then(async stored => {
        if (!alive.current || stopped.current || lifecycle !== generation.current) return;
        storedRevision.current = stored?.revision ?? null;
        if (stored && stored.version !== 1) throw new Error('HTML 草稿使用了较新版本，请升级后重试；原内容已保留。');
        const incoming = initial ? { ...initial, key: draftKey } : undefined;
        const choice =
          mode === 'insert' && stored && incoming && !equalBytes(stored.bytes, incoming.bytes)
            ? { stored, incoming }
            : null;
        const restored = stored ?? incoming ?? latest.current;
        if (restored.version !== 1) throw new Error('HTML 草稿使用了较新版本，请升级后重试；原内容已保留。');
        if (mode === 'insert' && incoming && !stored) {
          await put(restored);
          if (!alive.current || stopped.current || lifecycle !== generation.current) return;
        }
        setInitialChoice(choice);
        loaded.current = !choice;
        latest.current = restored;
        setDraft(restored);
        setLoadState('ready');
        if (restored.source.trim())
          setPreview({
            source: restored.source,
            sourceRevision: restored.sourceRevision,
            externalResources: restored.externalResources,
            instance: crypto.randomUUID(),
          });
        window.requestAnimationFrame(() => {
          if (alive.current && !stopped.current) sourceInput.current?.focus({ preventScroll: true });
        });
      })
      .catch(caught => {
        if (alive.current && !stopped.current && lifecycle === generation.current) {
          setLoadState('failed');
          setError(message(caught, '无法读取 HTML 草稿；原内容未修改，请重试。'));
        }
      });
    const unsubscribe = authSession.subscribe(event => {
      if (event !== 'signed-out') return;
      stopped.current = true;
      cancelOperations();
      setRevoked(true);
      const preserve = loaded.current ? put(latest.current) : Promise.resolve();
      void preserve
        .catch(() => {})
        .finally(() => {
          if (alive.current) callbacks.current.onClose();
        });
    });
    return () => {
      alive.current = false;
      stopped.current = true;
      cancelOperations();
      unsubscribe();
      // Every edit was queued already; keep pending writes running for this draft
      // key, without allowing their completion to revive a destroyed session.
      dialog.current?.close();
      queueMicrotask(() => {
        if (!alive.current) restoreFocus(returnFocus.current);
      });
    };
    // Identity, repository and initial input are fixed for this keyed session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey, store]);

  const chooseFile = async (file: File | undefined) => {
    if (!file || busyRef.current || !loaded.current || latest.current.creationPending) return;
    const selection = ++fileGeneration.current;
    setReading(true);
    setInputError(null);
    setError(null);
    try {
      if (file.size > MAX_HTML_SIZE_BYTES) throw new Error('HTML 超过 5 MB，请缩小文件或代码。');
      const bytes = new Uint8Array(await file.arrayBuffer());
      const input = decodeHtmlInput(bytes, file.name);
      if (!alive.current || stopped.current || selection !== fileGeneration.current) return;
      const changed = !equalBytes(latest.current.bytes, bytes);
      update(
        {
          source: input.source,
          bytes,
          filename: input.filename,
          title: latest.current.title.trim() ? latest.current.title : input.title,
        },
        changed,
      );
      setPreview({
        source: input.source,
        sourceRevision: latest.current.sourceRevision,
        externalResources: latest.current.externalResources,
        instance: crypto.randomUUID(),
      });
    } catch (caught) {
      if (alive.current && !stopped.current && selection === fileGeneration.current)
        setInputError(message(caught, '无法读取 HTML 文件，请重试。'));
    } finally {
      if (alive.current && selection === fileGeneration.current) setReading(false);
    }
  };
  const changeSource = (source: string) => {
    const changed = source !== latest.current.source;
    const bytes = changed ? encodedHtmlSource(source) : latest.current.bytes;
    setInputError(sourceProblem(source, bytes));
    update({ source, bytes }, changed);
  };
  const refreshPreview = () => {
    if (sourceProblem(draft.source, draft.bytes) || inputError) return;
    setPreview({
      source: draft.source,
      sourceRevision: draft.sourceRevision,
      externalResources: draft.externalResources,
      instance: crypto.randomUUID(),
    });
  };
  const valid =
    loadState === 'ready' &&
    !initialChoice &&
    !inputError &&
    !sourceProblem(draft.source, draft.bytes) &&
    !!draft.title.trim() &&
    draft.title.length <= 200 &&
    draft.caption.length <= 2000 &&
    Number.isInteger(draft.height) &&
    draft.height >= 280 &&
    draft.height <= 960;
  const submit = async () => {
    if (!valid || busyRef.current || closingRef.current || stopped.current || committed.current || reading) return;
    let snapshot = latest.current;
    if (mode === 'save' && !snapshot.creationId) {
      snapshot = { ...snapshot, creationId: crypto.randomUUID() };
      latest.current = snapshot;
      setDraft(snapshot);
    }
    const operation = ++generation.current;
    const abort = new AbortController();
    controller.current = abort;
    const active = () => alive.current && !stopped.current && operation === generation.current && !abort.signal.aborted;
    busyRef.current = true;
    notifyPending(true);
    setBusy('persisting');
    setError(null);
    try {
      await put(snapshot);
      if (!active()) return;
      let asset = snapshot.prepared?.sourceRevision === snapshot.sourceRevision ? snapshot.prepared.asset : undefined;
      if (!asset) {
        setBusy('uploading');
        asset = await assetApi.upload(
          new File([new Uint8Array(snapshot.bytes)], snapshot.filename, { type: 'text/html' }),
          abort.signal,
          {
            ...(snapshot.pendingUpload?.sourceRevision === snapshot.sourceRevision
              ? { resumeAssetId: snapshot.pendingUpload.assetId }
              : {}),
            onUploadStarted: async assetId => {
              if (!active()) throw new DOMException('HTML upload canceled', 'AbortError');
              snapshot = { ...snapshot, pendingUpload: { sourceRevision: snapshot.sourceRevision, assetId } };
              latest.current = snapshot;
              setDraft(snapshot);
              await put(snapshot);
              if (!active()) throw new DOMException('HTML upload canceled', 'AbortError');
            },
          },
        );
        if (!active()) return;
      }
      const attrs = parseHtmlEmbedAttributes({
        blockId: createBlockId(),
        assetId: asset.id,
        filename: asset.filename,
        mimeType: asset.mimeType,
        size: asset.size,
        title: snapshot.title.trim(),
        caption: snapshot.caption.trim() ? snapshot.caption : null,
        height: snapshot.height,
        externalResources: snapshot.externalResources,
      });
      const prepared = {
        ...snapshot,
        prepared: { sourceRevision: snapshot.sourceRevision, asset },
        ...(mode === 'save' ? { creationPending: true } : {}),
      };
      delete prepared.pendingUpload;
      latest.current = prepared;
      setDraft(prepared);
      await put(prepared);
      if (!active()) return;
      setBusy('saving');
      await callbacks.current.onSubmit(attrs, prepared);
      if (!active()) return;
      committed.current = true;
      await store.delete(draftKey, prepared.revision);
      if (active()) finishClose();
    } catch (caught) {
      let failure = caught;
      if (
        active() &&
        mode === 'save' &&
        typeof caught === 'object' &&
        caught !== null &&
        'definitive' in caught &&
        caught.definitive === true
      ) {
        const rejected = { ...latest.current, creationId: crypto.randomUUID() };
        delete rejected.creationPending;
        try {
          await put(rejected);
          if (!active()) return;
          latest.current = rejected;
          setDraft(rejected);
        } catch (persistError) {
          failure = persistError;
        }
      }
      if (active())
        setError(
          message(
            failure,
            committed.current ? '内容已提交，但草稿清理失败，请重试关闭窗口。' : 'HTML 保存失败，请重试。',
          ),
        );
    } finally {
      if (operation === generation.current) {
        controller.current = null;
        busyRef.current = false;
        notifyPending(false);
        if (alive.current && !stopped.current) setBusy(null);
      }
    }
  };
  const resolveInitialChoice = async (useIncoming: boolean) => {
    if (!initialChoice || busyRef.current || stopped.current || closingRef.current) return;
    const selected = useIncoming ? initialChoice.incoming : initialChoice.stored;
    busyRef.current = true;
    setBusy('persisting');
    try {
      if (useIncoming) await put(selected);
      if (!alive.current || stopped.current || closingRef.current) return;
      latest.current = selected;
      setDraft(selected);
      loaded.current = true;
      setInitialChoice(null);
      setError(null);
      setPreview(
        selected.source.trim()
          ? {
              source: selected.source,
              sourceRevision: selected.sourceRevision,
              externalResources: selected.externalResources,
              instance: crypto.randomUUID(),
            }
          : null,
      );
    } catch (caught) {
      if (alive.current && !stopped.current) setError(message(caught, '草稿替换失败，原草稿已保留。'));
    } finally {
      busyRef.current = false;
      if (alive.current && !stopped.current) setBusy(null);
    }
  };
  if (closed || revoked) return null;
  const baseDisabled =
    loadState !== 'ready' || busy !== null || closing || reading || committed.current || initialChoice !== null;
  const disabled = baseDisabled || draft.creationPending === true;
  const stale =
    preview &&
    (preview.sourceRevision !== draft.sourceRevision || preview.externalResources !== draft.externalResources);
  const fence = /^\s*(`{3,}|~{3,})(?:html)?[^\S\n]*\n([\s\S]*?)\n\1\s*$/i.exec(draft.source);
  const heading = mode === 'edit' ? '编辑 HTML' : mode === 'save' ? '保存 HTML' : '插入 HTML';
  const submitLabel =
    busy === 'persisting'
      ? '正在暂存…'
      : busy === 'uploading'
        ? '正在上传…'
        : busy === 'saving'
          ? '正在保存…'
          : mode === 'save'
            ? '保存为页面'
            : mode === 'edit'
              ? '保存修改'
              : '插入文章';
  return createPortal(
    <dialog
      ref={dialog}
      className="html-dialog fixed inset-0 m-auto box-border w-[min(1120px,calc(100vw-32px))] max-h-[calc(100dvh-32px)] overflow-hidden rounded-2xl border border-solid border-subtle bg-raised p-0 text-foreground shadow-[var(--shadow-overlay)] open:flex open:flex-col max-md:h-dvh max-md:max-h-none max-md:w-screen max-md:rounded-none"
      aria-labelledby={`${id}-title`}
      data-mobile-panel={mobilePanel}
      onCancel={event => {
        event.preventDefault();
        void requestClose();
      }}
      onKeyDown={event => event.stopPropagation()}
    >
      <header className="html-dialog-header flex shrink-0 items-center justify-between gap-3 border-b border-subtle px-5 py-4 max-md:pt-[max(16px,env(safe-area-inset-top))]">
        <h2 id={`${id}-title`} className="m-0 text-lg font-semibold">
          {heading}
        </h2>
        <Button
          size="icon"
          variant="ghost"
          className="min-h-11 min-w-11"
          aria-label="关闭 HTML 窗口"
          disabled={closing}
          onClick={() => void requestClose()}
        >
          <XIcon size={20} aria-hidden="true" />
        </Button>
      </header>
      {initialChoice ? (
        <div className="shrink-0 border-b border-subtle px-5 py-3" role="status">
          <p className="m-0 mb-2 text-sm">发现未完成草稿</p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              disabled={busy !== null || closing}
              onClick={() => void resolveInitialChoice(false)}
            >
              继续草稿
            </Button>
            <Button
              variant="secondary"
              disabled={busy !== null || closing}
              onClick={() => void resolveInitialChoice(true)}
            >
              使用拖入文件（替换当前草稿）
            </Button>
          </div>
        </div>
      ) : null}
      {mobile ? (
        <div className="shrink-0 px-4 pb-2">
          <SegmentedControl
            label="HTML 工作区域"
            value={mobilePanel}
            onChange={setMobilePanel}
            className="w-full"
            items={[
              { value: 'input', label: '输入', className: 'min-h-11' },
              { value: 'preview', label: '预览', className: 'min-h-11' },
            ]}
          />
        </div>
      ) : null}
      {loadState === 'loading' ? (
        <p className="p-5 text-sm text-muted" role="status">
          正在读取 HTML 草稿…
        </p>
      ) : (
        <div className="html-dialog-body grid min-h-0 flex-1 grid-cols-[42%_58%] overflow-hidden max-md:grid-cols-1">
          <section
            className="html-dialog-input-pane min-w-0 overflow-y-auto p-5"
            hidden={mobile && mobilePanel !== 'input'}
            aria-label="HTML 输入"
          >
            <SegmentedControl
              label="HTML 输入方式"
              value={inputType}
              disabled={disabled}
              onChange={next => {
                setInputType(next);
                if (next === 'code') {
                  fileGeneration.current += 1;
                  setInputError(sourceProblem(draft.source, draft.bytes));
                }
              }}
              className="mb-4 w-full"
              items={[
                { value: 'file', label: '上传文件', className: 'min-h-11' },
                { value: 'code', label: '粘贴代码', className: 'min-h-11' },
              ]}
            />
            {inputType === 'file' ? (
              <label className="mb-4 grid gap-2 rounded-xl border border-dashed border-strong bg-panel p-4 text-sm">
                <span>HTML 文件</span>
                <Input
                  ref={fileInput}
                  type="file"
                  accept=".html,.htm,text/html"
                  aria-label="选择 HTML 文件"
                  disabled={disabled}
                  aria-invalid={!!inputError}
                  aria-describedby={inputError ? `${id}-input-error` : undefined}
                  onChange={event => void chooseFile(event.currentTarget.files?.[0])}
                />
                <span className="text-xs text-muted">UTF-8 编码，最大 5 MB</span>
                {draft.source ? (
                  <span className="break-all text-xs text-muted">
                    {draft.filename} · {draft.bytes.byteLength} 字节
                  </span>
                ) : null}
              </label>
            ) : (
              <label className="mb-4 grid gap-2 text-sm font-medium" htmlFor={`${id}-source`}>
                HTML 代码
                <textarea
                  ref={sourceInput}
                  id={`${id}-source`}
                  className={`${inputClassName} min-h-52 resize-y font-mono text-xs max-md:text-base`}
                  value={draft.source}
                  disabled={disabled}
                  aria-invalid={!!inputError}
                  aria-describedby={inputError ? `${id}-input-error` : undefined}
                  spellCheck={false}
                  onChange={event => changeSource(event.currentTarget.value)}
                />
              </label>
            )}
            {inputError ? (
              <p id={`${id}-input-error`} role="alert" className="text-sm text-danger">
                {inputError}
              </p>
            ) : null}
            {fence && inputType === 'code' ? (
              <Button className="mb-4 min-h-11" disabled={disabled} onClick={() => changeSource(fence[2]!)}>
                移除代码围栏
              </Button>
            ) : null}
            <label className="mb-4 grid gap-2 text-sm font-medium" htmlFor={`${id}-name`}>
              标题 · 必填
              <Input
                ref={titleInput}
                id={`${id}-name`}
                value={draft.title}
                maxLength={200}
                disabled={disabled}
                aria-invalid={titleError && !draft.title.trim()}
                onBlur={() => setTitleError(true)}
                onChange={event => update({ title: event.currentTarget.value })}
              />
            </label>
            {titleError && !draft.title.trim() ? (
              <p role="alert" className="text-sm text-danger">
                请填写 HTML 标题。
              </p>
            ) : null}
            <label className="mb-4 grid gap-2 text-sm font-medium" htmlFor={`${id}-caption`}>
              说明
              <textarea
                id={`${id}-caption`}
                className={`${inputClassName} min-h-24 resize-y`}
                value={draft.caption}
                maxLength={2000}
                disabled={disabled}
                onChange={event => update({ caption: event.currentTarget.value })}
              />
            </label>
            <label className="mb-4 flex min-h-11 items-start gap-3 text-sm">
              <input
                type="checkbox"
                className="mt-1 size-4 accent-accent"
                checked={draft.externalResources}
                disabled={disabled}
                onChange={event => update({ externalResources: event.currentTarget.checked })}
              />
              <span>
                加载外部资源
                <span className="mt-1 block text-xs leading-5 text-muted">
                  尽量保留图片、字体和脚本效果；远程资源仍依赖原网站。关闭后仅使用文件内资源。
                </span>
              </span>
            </label>
            <label className="grid gap-2 text-sm font-medium" htmlFor={`${id}-height`}>
              画布高度（像素）
              <Input
                id={`${id}-height`}
                type="number"
                min={280}
                max={960}
                step={1}
                value={Number.isNaN(draft.height) ? '' : draft.height}
                disabled={disabled}
                onChange={event => update({ height: event.currentTarget.valueAsNumber })}
              />
            </label>
            {draft.height < 280 || draft.height > 960 || !Number.isInteger(draft.height) ? (
              <p role="alert" className="text-sm text-danger">
                画布高度需为 280–960 的整数。
              </p>
            ) : null}
          </section>
          <section
            className="html-dialog-preview-pane min-w-0 overflow-y-auto border-l border-subtle bg-panel p-5 max-md:border-l-0"
            hidden={mobile && mobilePanel !== 'preview'}
            aria-label="HTML 预览"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="m-0 text-sm font-medium">预览</h3>
              <Button
                className="min-h-11"
                disabled={disabled || !!inputError || !!sourceProblem(draft.source, draft.bytes)}
                onClick={refreshPreview}
              >
                刷新预览
              </Button>
            </div>
            {stale ? (
              <p role="status" className="mb-3 text-xs text-muted">
                当前预览尚未更新
              </p>
            ) : null}
            {preview ? (
              <HtmlPreview
                key={preview.instance}
                source={preview.source}
                externalResources={preview.externalResources}
                title={draft.title || 'HTML 预览'}
                height={draft.height}
                active={!closing && !stopped.current && (!mobile || mobilePanel === 'preview')}
                {...(excludedOrigins === undefined ? {} : { excludedOrigins })}
              />
            ) : (
              <div className="grid min-h-64 place-items-center rounded-xl border border-subtle bg-raised p-5 text-center text-sm leading-6 text-muted">
                选择 HTML 文件或输入代码，然后刷新预览。
              </div>
            )}
            <p className="mt-3 text-xs leading-5 text-muted">预览不会保存内容；刷新或重新打开会重置临时交互状态。</p>
          </section>
        </div>
      )}
      {draft.creationPending && !busy ? (
        <p role="status" className="m-0 border-t border-subtle px-5 py-3 text-sm text-muted">
          此前保存结果尚未确认，请先重试确认；输入内容会保持不变。
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="m-0 shrink-0 border-t border-subtle px-5 py-3 text-sm text-danger">
          {error}
        </p>
      ) : null}
      <footer className="html-dialog-actions flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-subtle px-5 py-4 max-md:pb-[max(16px,env(safe-area-inset-bottom))]">
        <span role="status" className="text-xs text-muted">
          {reading
            ? '正在读取文件…'
            : closing
              ? '正在保留草稿…'
              : busy === 'persisting'
                ? '正在暂存 HTML 草稿…'
                : busy === 'uploading'
                  ? '正在上传 HTML 文件…'
                  : busy === 'saving'
                    ? '正在保存 HTML…'
                    : '关闭后可恢复草稿'}
        </span>
        <div className="flex gap-2">
          <Button className="min-h-11" disabled={closing} onClick={() => void requestClose()}>
            取消
          </Button>
          <Button
            className="min-h-11"
            variant="primary"
            disabled={!valid || baseDisabled}
            busy={busy !== null}
            onClick={() => void submit()}
          >
            {submitLabel}
          </Button>
        </div>
      </footer>
    </dialog>,
    document.body,
  );
}
