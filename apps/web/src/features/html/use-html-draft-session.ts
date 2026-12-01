import { createBlockId, type HtmlEmbedAttributes, parseHtmlEmbedAttributes } from '@dontskb/editor';
import { type ClipboardEvent, useEffect, useRef, useState } from 'react';
import type { AssetApi } from '../assets/asset-api';
import { authSession } from '../auth/auth-client';
import { restoreFocus, takeTrigger } from './html-dialog-focus';
import { type HtmlDraft, type HtmlDraftRepository, htmlDraftStore } from './html-draft-store';
import {
  decodeHtmlInput,
  encodedHtmlSource,
  MAX_HTML_SIZE_BYTES,
  suggestHtmlTitle,
  unwrapHtmlCode,
} from '@dontskb/editor/browser/html-input';

function message(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}
function newDraft(key: string, mode: HtmlDraftSessionOptions['mode']): HtmlDraft {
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
export interface HtmlDraftSessionOptions {
  draftKey: string;
  mode?: 'insert' | 'edit' | 'save';
  initial?: HtmlDraft;
  assetApi: AssetApi;
  store?: HtmlDraftRepository;
  onSubmit: (attrs: HtmlEmbedAttributes, draft: HtmlDraft) => Promise<void> | void;
  onClose: () => void;
  onPending?: (pending: boolean) => void;
}

export function useHtmlDraftSession({
  draftKey,
  mode = 'insert',
  initial,
  assetApi,
  store = htmlDraftStore,
  onSubmit,
  onClose,
  onPending,
}: HtmlDraftSessionOptions) {
  const sourceInput = useRef<HTMLTextAreaElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const dropTarget = useRef<HTMLDivElement>(null);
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
  const baseDisabled =
    loadState !== 'ready' || busy !== null || closing || reading || committed.current || initialChoice !== null;
  const disabled = baseDisabled || draft.creationPending === true;
  const handleSourcePaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    if (disabled) return;
    const pasted = event.clipboardData.getData('text/plain');
    // Auto-preview only a complete replacement paste, not incremental source edits.
    const field = event.currentTarget;
    if (!pasted.trim() || (field.value && (field.selectionStart !== 0 || field.selectionEnd !== field.value.length)))
      return;
    event.preventDefault();
    const source = unwrapHtmlCode(pasted);
    changeSource(source);
    if (!isTitleEdited()) update({ title: suggestHtmlTitle(source, latest.current.filename), titleEdited: false });
    if (!sourceProblem(source, encodedHtmlSource(source))) {
      setInputError(null);
      showPreview(source);
    }
  };
  return {
    draft,
    loadState,
    hasDraftConflict: initialChoice !== null,
    closed: closed || revoked,
    baseDisabled,
    disabled,
    valid,
    reading,
    closing,
    busy,
    error,
    inputError,
    sourceValid: !sourceProblem(draft.source, draft.bytes),
    preview,
    previewActive: !closing && !stopped.current,
    codeOpen,
    closeCode: () => setCodeOpen(false),
    sourceInput,
    titleInput,
    dropTarget,
    requestClose,
    chooseFile,
    changeSource,
    handleSourcePaste,
    showPreview,
    openCode,
    submit,
    update,
    resolveInitialChoice,
  };
}
