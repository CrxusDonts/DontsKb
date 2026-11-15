import { Button, IconButton } from '@dontskb/ui/kit/button';
import { Textarea } from '@dontskb/ui/kit/textarea';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { Check, LoaderCircle, Paperclip } from 'lucide-react';
import { type Ref, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { isImeComposing } from '../../../ui/ime';
import { authSession } from '../../auth/auth-client';
import type { AuthSession } from '../../auth/auth-session';
import type { CaptureWriterApi } from '../capture-api';
import { type CaptureDraft, type CaptureStore, newCaptureDraft } from './capture-store';
import { useCaptureSubmission } from './use-capture-submission';

export interface QuickCaptureHandle {
  expand: () => Promise<void>;
}

export function QuickCaptureBar({
  ref,
  store,
  api,
  onExpand,
  onCheckpoint,
  suspended = false,
  disabled = false,
  session = authSession,
}: {
  ref?: Ref<QuickCaptureHandle>;
  store: CaptureStore;
  api: CaptureWriterApi;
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
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const saves = useRef<Promise<unknown>>(Promise.resolve());
  const generation = useRef(0);
  const input = useRef<HTMLTextAreaElement>(null);
  const composing = useRef(false);
  const dirty = useRef(false);
  const sessionGuard = useRef(session.createSessionGuard());
  function display(value: CaptureDraft | null) {
    active.current = value;
    setDraft(value);
  }
  const lineage = useRef(new Map<string, { fromOperationId: string; saved: CaptureDraft }>());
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
        if (active.current?.rawText === snapshot.rawText) dirty.current = false;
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
            display(value ?? newCaptureDraft(store.owner));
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
  return (
    <div className="@container mx-[18px] mt-3.5 mb-1.5 rounded-[14px] border border-kb-line bg-kb-surface px-3.5 py-3 transition-[border-color,box-shadow] duration-(--kb-dur-overlay) focus-within:border-kb-primary/50 focus-within:ring-3 focus-within:ring-kb-ring motion-reduce:transition-none">
      <Textarea
        ref={input}
        rows={2}
        aria-label="快速收集"
        placeholder="记下一个想法，或粘贴链接…"
        className="min-h-[44px] max-h-[132px] w-full resize-none rounded-none border-0 bg-transparent p-0 text-[13px] leading-[22px] shadow-none focus-visible:ring-0"
        disabled={locked}
        value={draft?.rawText ?? ''}
        onCompositionStart={() => {
          composing.current = true;
        }}
        onCompositionEnd={() => {
          composing.current = false;
        }}
        onChange={event => {
          if (!active.current || !sessionGuard.current()) return;
          const next = { ...active.current, rawText: event.target.value };
          dirty.current = true;
          display(next);
          setCreated(false);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => {
            void persist(next).catch(() => setError('本机草稿保存失败，请保持窗口打开并重试。'));
          }, 300);
        }}
        onKeyDown={event => {
          if (event.key !== 'Enter' || event.shiftKey || composing.current || isImeComposing(event)) return;
          event.preventDefault();
          if (!locked) void submit();
        }}
      />
      <div className="mt-2 flex min-w-0 items-center gap-2">
        <TooltipProvider>
          <Tooltip content="添加图片或文件">
            <IconButton
              size="sm"
              label="添加图片或文件"
              icon={<Paperclip aria-hidden="true" />}
              disabled={locked}
              onClick={event => {
                event.currentTarget.focus({ preventScroll: true });
                void expand();
              }}
            />
          </Tooltip>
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
          <span className="hidden text-[11px] text-kb-fg-faint @[420px]:inline">Enter 收集 · Shift+Enter 换行</span>
        )}
        {!!draft && (draft.assetIds.length > 0 || draft.uploads.length > 0) && (
          <span className="text-xs text-kb-fg-muted">{draft.assetIds.length + draft.uploads.length} 个附件</span>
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
