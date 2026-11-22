import { isImeComposing } from '../../ui/ime';
import { createBlockId, type HtmlEmbedAttributes, parseHtmlEmbedAttributes } from '@dontskb/editor';
import { Button } from '@dontskb/ui/kit/button';
import { Checkbox } from '@dontskb/ui/kit/checkbox';
import { Dialog, DialogContent } from '@dontskb/ui/kit/dialog';
import { Input } from '@dontskb/ui/kit/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@dontskb/ui/kit/tabs';
import { Textarea } from '@dontskb/ui/kit/textarea';
import { Code, FileCode, Upload, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { PagePicker } from '../../ui/page-picker';

import type { AssetApi } from '../assets/asset-api';
import { authSession } from '../auth/auth-client';
import { getHtmlDraftAccount } from './html-draft-account';
import { type HtmlDraft, type HtmlDraftRepository, htmlDraftStore } from './html-draft-store';
import {
  decodeHtmlInput,
  encodedHtmlSource,
  MAX_HTML_SIZE_BYTES,
  suggestHtmlTitle,
  unwrapHtmlCode,
} from './html-input';
import { HtmlPreview } from './html-preview';

const inputClassName =
  'w-full rounded-kb-control border border-kb-control bg-kb-paper px-3 py-2 text-kb-fg transition-colors hover:border-kb-line-strong focus-visible:border-kb-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-ring/35';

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
        if (target?.isConnected && !document.querySelector('[role=dialog][data-state=open]'))
          target.focus({ preventScroll: true });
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
    titleEdited: false,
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
  destinations?: readonly { id: string; title: string }[];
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
  const dialog = useRef<HTMLDivElement>(null);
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
    onClose.current();
    restoreFocus(trigger.current);
  };
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    trigger.current ??= takeTrigger();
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
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) close();
      }}
    >
      <DialogContent
        ref={dialog}
        className="html-dialog m-0 w-[calc(100%-2rem)] max-w-[1100px]! max-h-[calc(100dvh-2rem)] border-kb-line bg-kb-surface text-kb-fg shadow-kb-overlay max-md:w-screen max-md:h-dvh max-md:max-h-dvh max-md:rounded-none"
        aria-label="HTML 草稿"
        aria-describedby={undefined}
        onOpenAutoFocus={event => event.preventDefault()}
        onCloseAutoFocus={event => event.preventDefault()}
        onEscapeKeyDown={event => {
          if (isImeComposing(event)) event.preventDefault();
        }}
      >
        <div className="p-5">
          <p role={error ? 'alert' : 'status'}>{error ?? '正在确认草稿所属账号…'}</p>
          <Button variant="secondary" onClick={close}>
            取消
          </Button>
        </div>
      </DialogContent>
    </Dialog>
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
  destinations = [],
}: HtmlDialogProps) {
  const id = useId();
  const dialog = useRef<HTMLDivElement>(null);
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
  const isTitleEdited = () => latest.current.titleEdited ?? !!latest.current.title.trim();
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [initialChoice, setInitialChoice] = useState<{ stored: HtmlDraft; incoming: HtmlDraft } | null>(null);
  const [codeOpen, setCodeOpen] = useState(false);
  const dropTarget = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState<'persisting' | 'uploading' | 'saving' | null>(null);
  const busyRef = useRef(false);
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  const [closed, setClosed] = useState(false);
  const [revoked, setRevoked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inputError, setInputError] = useState<string | null>(null);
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
      (['title', 'caption', 'height', 'externalResources', 'parentId'] as const).some(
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
    alive.current = true;
    stopped.current = false;
    loaded.current = false;
    const lifecycle = ++generation.current;
    returnFocus.current ??= takeTrigger();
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
          if (alive.current && !stopped.current)
            (restored.source.trim() ? titleInput.current : dropTarget.current)?.focus({ preventScroll: true });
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
          titleEdited: isTitleEdited() && !!latest.current.title.trim(),
          title:
            isTitleEdited() && latest.current.title.trim()
              ? latest.current.title
              : suggestHtmlTitle(input.source, input.filename),
        },
        changed,
      );
      setCodeOpen(false);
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
  const showPreview = (source = latest.current.source) => {
    const bytes = encodedHtmlSource(source);
    if (sourceProblem(source, bytes) || !loaded.current || busyRef.current || latest.current.creationPending) return;
    if (!latest.current.title.trim())
      update({ title: suggestHtmlTitle(source, latest.current.filename), titleEdited: false });
    setPreview({
      source,
      sourceRevision: latest.current.sourceRevision,
      externalResources: latest.current.externalResources,
      instance: crypto.randomUUID(),
    });
    setCodeOpen(false);
    requestAnimationFrame(() => titleInput.current?.focus({ preventScroll: true }));
  };
  const openCode = () => {
    fileGeneration.current += 1;
    setInputError(sourceProblem(latest.current.source, latest.current.bytes));
    setCodeOpen(true);
    requestAnimationFrame(() => sourceInput.current?.focus({ preventScroll: true }));
  };
  const valid =
    loadState === 'ready' &&
    !initialChoice &&
    !inputError &&
    !sourceProblem(draft.source, draft.bytes) &&
    draft.title.length <= 200 &&
    draft.caption.length <= 2000 &&
    Number.isInteger(draft.height) &&
    draft.height >= 280 &&
    draft.height <= 960;
  const submit = async () => {
    if (!valid || busyRef.current || closingRef.current || stopped.current || committed.current || reading) return;
    let snapshot = latest.current;
    if (!snapshot.title.trim()) {
      update({ title: suggestHtmlTitle(snapshot.source, snapshot.filename), titleEdited: false });
      snapshot = latest.current;
    }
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
              // This session's immutable draft key retains the receipt even if the
              // dialog closed or logged out while prepare returned. CAS protects newer drafts.
              snapshot = { ...snapshot, pendingUpload: { sourceRevision: snapshot.sourceRevision, assetId } };
              latest.current = snapshot;
              if (active()) setDraft(snapshot);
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
  const heading = mode === 'edit' ? '编辑 HTML' : mode === 'save' ? '导入 HTML' : '插入 HTML';
  const submitLabel =
    busy === 'persisting'
      ? '正在暂存…'
      : busy === 'uploading'
        ? '正在上传…'
        : busy === 'saving'
          ? '正在保存…'
          : mode === 'save'
            ? '保存并打开'
            : mode === 'edit'
              ? '保存修改'
              : '插入文章';
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) void requestClose();
      }}
    >
      <DialogContent
        ref={dialog}
        size="xl"
        className="html-dialog m-0 w-[calc(100%-2rem)] max-w-[1100px]! max-h-[calc(100dvh-2rem)] border-kb-line dark:border-kb-line-strong bg-kb-surface text-kb-fg shadow-kb-overlay max-md:w-screen max-md:h-dvh max-md:max-h-dvh max-md:rounded-none flex flex-col gap-0 overflow-hidden p-0 [&>[data-slot=dialog-close]]:hidden"
        aria-labelledby={`${id}-title`}
        aria-describedby={undefined}
        onOpenAutoFocus={event => event.preventDefault()}
        onCloseAutoFocus={event => event.preventDefault()}
        onEscapeKeyDown={event => {
          if (isImeComposing(event)) event.preventDefault();
        }}
        onInteractOutside={event => event.preventDefault()}
        onDragOver={event => {
          if (event.dataTransfer.types.includes('Files')) event.preventDefault();
        }}
        onDrop={event => {
          event.preventDefault();
          if (!disabled) void chooseFile(event.dataTransfer.files[0]);
        }}
        onKeyDown={event => event.stopPropagation()}
      >
        <header className="html-dialog-header flex shrink-0 items-center justify-between gap-3 border-b border-kb-line bg-kb-sidebar/70 px-5 py-3.5 max-md:pt-[max(16px,env(safe-area-inset-top))]">
          <h2 id={`${id}-title`} className="m-0 text-lg font-semibold">
            {heading}
          </h2>
          <Button
            size="sm"
            variant="ghost"
            className="min-h-11 min-w-11"
            aria-label="关闭 HTML 窗口"
            disabled={closing}
            onClick={() => void requestClose()}
          >
            <X size={20} aria-hidden="true" />
          </Button>
        </header>
        {initialChoice ? (
          <div className="shrink-0 border-b border-kb-line px-5 py-3" role="status">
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
        {loadState === 'loading' ? (
          <p className="p-5 text-sm text-kb-fg-muted" role="status">
            正在读取 HTML 草稿…
          </p>
        ) : (
          <div className="html-import-body min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-5 max-md:px-4">
            <input
              ref={fileInput}
              type="file"
              accept=".html,.htm,text/html"
              aria-label="选择 HTML 文件"
              className="sr-only"
              tabIndex={-1}
              disabled={disabled}
              onChange={event => {
                void chooseFile(event.currentTarget.files?.[0]);
                event.currentTarget.value = '';
              }}
            />
            {!preview && !codeOpen ? (
              <div
                ref={dropTarget}
                tabIndex={0}
                className={`grid min-h-72 place-items-center rounded-kb-card border border-dashed p-8 text-center focus-visible:outline-2 focus-visible:outline-kb-primary ${dragging ? 'border-kb-primary bg-kb-tint' : 'border-kb-control bg-kb-sidebar'}`}
                onDragOver={event => {
                  if (!disabled && event.dataTransfer.types.includes('Files')) {
                    event.preventDefault();
                    setDragging(true);
                  }
                }}
                onDragLeave={event => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
                }}
                onDrop={event => {
                  event.preventDefault();
                  event.stopPropagation();
                  setDragging(false);
                  if (!disabled) void chooseFile(event.dataTransfer.files[0]);
                }}
              >
                <div className="grid justify-items-center gap-3">
                  <FileCode size={36} className="text-kb-primary" aria-hidden="true" />
                  <p className="m-0 text-base font-medium">把 HTML 文件拖到这里</p>
                  <p className="m-0 text-sm text-kb-fg-muted">保存 AI 生成的网页、图表或交互内容</p>
                  <div className="mt-2 flex flex-wrap justify-center gap-2">
                    <Button
                      variant="secondary"
                      className="min-h-11"
                      disabled={disabled}
                      onClick={() => fileInput.current?.click()}
                    >
                      <Upload size={17} aria-hidden="true" />
                      选择文件
                    </Button>
                    <Button className="min-h-11" disabled={disabled} onClick={openCode}>
                      粘贴代码
                    </Button>
                  </div>
                  <span className="text-xs text-kb-fg-faint">支持 .html / .htm，最大 5 MB</span>
                </div>
              </div>
            ) : null}
            <Tabs
              value={codeOpen ? 'source' : 'preview'}
              onValueChange={value => (value === 'source' ? openCode() : setCodeOpen(false))}
              className="mb-4 min-w-0"
            >
              {(codeOpen || preview) && (
                <TabsList aria-label="HTML 编辑视图">
                  <TabsTrigger value="source">源码</TabsTrigger>
                  <TabsTrigger value="preview" disabled={!preview}>
                    预览
                  </TabsTrigger>
                </TabsList>
              )}
              <div className={codeOpen || preview ? 'grid min-w-0 gap-5 md:grid-cols-2' : ''}>
                <TabsContent
                  value="source"
                  forceMount
                  asChild
                  className={codeOpen || preview ? 'data-[state=inactive]:block' : undefined}
                >
                  <section hidden={!codeOpen && !preview} aria-label="HTML 输入" className="min-w-0">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <label htmlFor={`${id}-source`} className="text-sm font-medium">
                        HTML 代码
                      </label>
                      <Button variant="ghost" disabled={disabled} onClick={() => fileInput.current?.click()}>
                        选择文件
                      </Button>
                    </div>
                    <Textarea
                      ref={sourceInput}
                      id={`${id}-source`}
                      className={`${inputClassName} min-h-56 resize-y font-mono text-xs max-md:text-base`}
                      value={draft.source}
                      disabled={disabled}
                      aria-invalid={!!inputError}
                      aria-describedby={inputError ? `${id}-input-error` : undefined}
                      spellCheck={false}
                      placeholder="粘贴完整 HTML 或一段 HTML 代码"
                      onChange={event => changeSource(event.currentTarget.value)}
                      onPaste={event => {
                        if (disabled) return;
                        const pasted = event.clipboardData.getData('text/plain');
                        // Auto-preview only a complete replacement paste, not incremental source edits.
                        const field = event.currentTarget;
                        if (
                          !pasted.trim() ||
                          (field.value && (field.selectionStart !== 0 || field.selectionEnd !== field.value.length))
                        )
                          return;
                        event.preventDefault();
                        const source = unwrapHtmlCode(pasted);
                        changeSource(source);
                        if (!isTitleEdited())
                          update({ title: suggestHtmlTitle(source, latest.current.filename), titleEdited: false });
                        if (!sourceProblem(source, encodedHtmlSource(source))) {
                          setInputError(null);
                          showPreview(source);
                        }
                      }}
                    />
                    {fence ? (
                      <Button disabled={disabled} className="mt-2" onClick={() => changeSource(fence[2]!)}>
                        移除代码围栏
                      </Button>
                    ) : null}
                    <div className="mt-3 flex justify-end gap-2">
                      {preview ? (
                        <Button disabled={disabled} onClick={() => setCodeOpen(false)}>
                          返回预览
                        </Button>
                      ) : null}
                      <Button
                        variant="secondary"
                        disabled={disabled || !!inputError || !!sourceProblem(draft.source, draft.bytes)}
                        onClick={() => showPreview()}
                      >
                        {preview ? '更新预览' : '查看效果'}
                      </Button>
                    </div>
                  </section>
                </TabsContent>
                {inputError ? (
                  <p id={`${id}-input-error`} role="alert" className="text-sm text-kb-danger">
                    {inputError}
                  </p>
                ) : null}
                {preview ? (
                  <TabsContent value="preview" forceMount asChild className="data-[state=inactive]:block">
                    <section aria-label="HTML 预览" className="min-w-0">
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <span className="min-w-0 break-all text-xs text-kb-fg-muted">
                          {draft.filename === 'content.html' ? '来自粘贴代码' : draft.filename}
                        </span>
                        <div className="flex gap-1">
                          <Button variant="ghost" disabled={disabled} onClick={openCode}>
                            <Code size={16} aria-hidden="true" />
                            编辑源码
                          </Button>
                          <Button variant="ghost" disabled={disabled} onClick={() => fileInput.current?.click()}>
                            更换文件
                          </Button>
                        </div>
                      </div>
                      {stale ? (
                        <p
                          role="status"
                          className="mb-2 flex items-center justify-between gap-2 text-xs text-kb-fg-muted"
                        >
                          内容有更新，当前显示上一次预览
                          <Button disabled={disabled || !!inputError} onClick={() => showPreview()}>
                            更新预览
                          </Button>
                        </p>
                      ) : null}
                      <HtmlPreview
                        key={preview.instance}
                        source={preview.source}
                        externalResources={preview.externalResources}
                        title={draft.title || 'HTML 预览'}
                        height={mode === 'save' ? 'clamp(280px, 52dvh, 640px)' : draft.height}
                        active={!closing && !stopped.current}
                        {...(excludedOrigins === undefined ? {} : { excludedOrigins })}
                      />
                    </section>
                  </TabsContent>
                ) : null}
                {!preview && codeOpen && (
                  <div className="hidden min-h-56 items-center justify-center rounded-kb-card border border-kb-line bg-kb-sidebar p-6 text-center text-kb-fg-muted md:flex">
                    点击“查看效果”生成预览
                  </div>
                )}
              </div>
            </Tabs>
            {draft.source.trim() ? (
              <div className="mt-4 grid gap-4">
                <label className="grid gap-1.5 text-sm" htmlFor={`${id}-name`}>
                  标题
                  <Input
                    ref={titleInput}
                    id={`${id}-name`}
                    value={draft.title}
                    maxLength={200}
                    placeholder={suggestHtmlTitle(draft.source, draft.filename)}
                    disabled={disabled}
                    onChange={event => {
                      update({ title: event.currentTarget.value, titleEdited: true });
                    }}
                  />
                </label>
                {mode === 'save' ? (
                  <label
                    className="flex min-w-0 flex-wrap items-center gap-2 text-sm text-kb-fg-muted"
                    htmlFor={`${id}-parent`}
                  >
                    保存到
                    <PagePicker
                      id={`${id}-parent`}
                      className={`${inputClassName} w-auto flex-1`}
                      aria-label="保存到"
                      value={draft.parentId ?? ''}
                      disabled={disabled}
                      onValueChange={value => update({ parentId: value || null })}
                    >
                      <option value="">个人工作区</option>
                      {draft.parentId && !destinations.some(item => item.id === draft.parentId) ? (
                        <option value={draft.parentId}>原保存位置</option>
                      ) : null}
                      {destinations.map(item => (
                        <option key={item.id} value={item.id}>
                          {item.title}
                        </option>
                      ))}
                    </PagePicker>
                  </label>
                ) : (
                  <p className="m-0 text-xs text-kb-fg-muted">
                    {mode === 'insert' ? '将插入正文当前的位置' : '修改当前 HTML 内容'}
                  </p>
                )}
                <details className="html-import-settings rounded-kb-card border border-kb-line bg-kb-sidebar/40 px-3 py-2">
                  <summary className="min-h-9 cursor-pointer content-center text-sm text-kb-fg-muted focus-visible:outline-2 focus-visible:outline-kb-primary">
                    更多设置
                  </summary>
                  <div className="grid gap-4 pt-3 pb-2">
                    <label className="grid gap-2 text-sm" htmlFor={`${id}-caption`}>
                      说明
                      <Textarea
                        id={`${id}-caption`}
                        className={`${inputClassName} min-h-20 resize-y`}
                        value={draft.caption}
                        maxLength={2000}
                        disabled={disabled}
                        onChange={event => update({ caption: event.currentTarget.value })}
                      />
                    </label>
                    <label className="flex min-h-11 items-start gap-3 text-sm">
                      <Checkbox
                        aria-label="加载外部资源"
                        checked={draft.externalResources}
                        disabled={disabled}
                        onCheckedChange={checked => update({ externalResources: checked === true })}
                      />
                      <span>
                        加载外部资源
                        <span className="mt-1 block text-xs leading-5 text-kb-fg-muted">
                          保留远程图片、字体和脚本效果；关闭后仅使用文件内资源。
                        </span>
                      </span>
                    </label>
                    {mode !== 'save' || draft.height < 280 || draft.height > 960 || !Number.isInteger(draft.height) ? (
                      <label className="grid gap-2 text-sm" htmlFor={`${id}-height`}>
                        显示高度（像素）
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
                    ) : null}
                    {draft.height < 280 || draft.height > 960 || !Number.isInteger(draft.height) ? (
                      <p role="alert" className="text-sm text-kb-danger">
                        显示高度需为 280–960 的整数。
                      </p>
                    ) : null}
                  </div>
                </details>
              </div>
            ) : null}
          </div>
        )}
        {draft.creationPending && !busy ? (
          <p role="status" className="m-0 border-t border-kb-line px-5 py-3 text-sm text-kb-fg-muted">
            此前保存结果尚未确认，请先重试确认；输入内容会保持不变。
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="m-0 shrink-0 border-t border-kb-line px-5 py-3 text-sm text-kb-danger">
            {error}
          </p>
        ) : null}
        <footer className="html-dialog-actions flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-kb-line px-5 py-4 max-md:pb-[max(16px,env(safe-area-inset-bottom))]">
          <span role="status" className="text-xs text-kb-fg-muted">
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
              aria-busy={busy !== null}
              onClick={() => void submit()}
            >
              {submitLabel}
            </Button>
          </div>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
