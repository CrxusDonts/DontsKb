import { backendData } from '@dontskb/api-client';
import { IconButton } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent, DialogTitle } from '@dontskb/ui/kit/dialog';
import { useRouter } from '@tanstack/react-router';
import { Zap as LightningIcon, X as XIcon } from 'lucide-react';
import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../../app/providers';
import { registerDesktopDeparture } from '../../../platform/desktop-lifecycle';
import { platformStorageName } from '../../../platform/storage-scope';
import { prefersReducedMotion, usePrefersReducedMotion } from '../../../ui/use-media-query';
import { type AssetApi, createAssetApi } from '../../assets/asset-api';
import { authSession } from '../../auth/auth-client';
import type { AuthSession } from '../../auth/auth-session';
import { type CaptureWriterApi, createCaptureWriterApi } from '../capture-api';
import { CaptureComposerBody, CaptureComposerLeaveDialog } from './capture-composer-form';
import { CaptureStore } from './capture-store';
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
  if (prefersReducedMotion() || !dialog?.animate) return undefined;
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
  const reducedMotion = usePrefersReducedMotion();
  if (props.open && !wasOpen.current)
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  wasOpen.current = props.open;

  useLayoutEffect(() => {
    if (!props.open || !dialog.current || reducedMotion) return;
    const animation = animateComposer(dialog.current, false);
    return () => {
      animation?.cancel();
    };
  }, [props.open, reducedMotion]);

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
        className="kb-reading-sheet w-[calc(100%-2rem)] max-w-[680px] rounded-kb-hero-panel border-0 p-6 [&>button:last-child]:hidden"
        onEscapeKeyDown={event => {
          event.preventDefault();
          close();
        }}
        onPointerDownOutside={event => {
          event.preventDefault();
          close();
        }}
      >
        <header className="flex items-center justify-between gap-4 border-b-[0.5px] border-kb-hairline pb-3.5">
          <div className="flex items-center gap-2 text-kb-ink">
            <LightningIcon size={17} className="text-kb-amber" aria-hidden="true" />
            <DialogTitle className="font-kb-ui text-[19px] font-semibold tracking-[-0.02em]">收集</DialogTitle>
          </div>
          <IconButton variant="glass" size="sm" label="关闭收集" icon={<XIcon aria-hidden="true" />} onClick={close} />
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
  const reducedMotion = usePrefersReducedMotion();
  const client = useBackendClient();
  const api = useMemo(() => override ?? createCaptureWriterApi(client), [client, override]);
  const assets = useMemo(() => assetOverride ?? createAssetApi(client), [client, assetOverride]);
  const input = useRef<HTMLTextAreaElement>(null);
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
    if (reducedMotion) animation.current?.cancel();
    return () => {
      animation.current?.cancel();
    };
  }, [open, store, reducedMotion]);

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
        if (!ownsClose() || !prefersReducedMotion()) return;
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
      <CaptureComposerLeaveDialog message={leaveConfirmation?.message} onResolve={resolveLeave} />
      <CaptureComposerBody
        draft={draft}
        status={status}
        locked={locked}
        error={error}
        finalMessage={finalMessage}
        pendingText={pendingText}
        appendCombinedTooLong={appendCombinedTooLong}
        urlPreview={urlPreview}
        more={more}
        onToggleMore={() => setMore(!more)}
        effectiveTags={effectiveTags}
        tagInput={tagInput}
        onTagInputChange={setTagInput}
        filteredSuggestions={filteredSuggestions}
        completedByAssetId={completedByAssetId}
        inputRef={input}
        onEdit={edit}
        onAddManualTag={raw => addManualTag(raw, false)}
        onRemoveTag={tag => removeTag(tag, false)}
        onAddImageFiles={files => addImageFiles(files, { filterImages: false, immediate: false })}
        onRemoveUploadedAsset={assetId => removeUploadedAsset(assetId, false)}
        onRetryUpload={uploadId => void uploadItem(uploadId, false)}
        onRemovePendingUpload={uploadId => removePendingUpload(uploadId, false)}
        onSubmit={textOnly => void submit(textOnly)}
        onContinueCollecting={() => {
          resetNewDraft();
          setStatus('idle');
          setFinalMessage('');
          setTagInput('');
          setMore(false);
        }}
      />
    </>
  );
}
