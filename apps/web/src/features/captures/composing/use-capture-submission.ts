import { useEffect, useRef, useState } from 'react';
import { authSession } from '../../auth/auth-client';
import type { AuthSession } from '../../auth/auth-session';
import {
  CaptureAssetRejectedError,
  CaptureRejectedError,
  type CaptureWriterApi,
  notifyCaptureCreated,
} from '../capture-api';
import type { CaptureDraft, CaptureStore } from './capture-store';
import { extractInlineTags, mergeCaptureTags } from './capture-tags';

type Status = 'idle' | 'submitting' | 'unknown' | 'rejected';
type Result = 'created' | 'rejected' | 'unknown';
interface SubmissionOptions {
  store: CaptureStore | null;
  api: CaptureWriterApi;
  session?: AuthSession;
  enabled?: boolean;
  // Composer keeps its serialized edit checkpoints and interaction lifecycle.
  persist?: (draft: CaptureDraft) => Promise<CaptureDraft>;
  onDraft?: (draft: CaptureDraft | null) => void;
  onStatus?: (status: 'idle' | 'saving' | 'unknown' | 'saved') => void;
  onError?: (message: string) => void;
  onMessage?: (message: string) => void;
}

/** The receipt, rather than a subsequent enrichment read, acknowledges this exact draft. */
export function useCaptureSubmission(options: SubmissionOptions) {
  const { store, api, session = authSession, enabled = true } = options;
  const callbacks = useRef(options);
  callbacks.current = options;
  const generation = useRef(0);
  const sessionGuard = useRef(session.createSessionGuard());
  const busy = useRef<object | null>(null);
  const retained = useRef<CaptureDraft | null>(null);
  const [status, setStatus] = useState<Status>('idle');
  const [error, setError] = useState<string>();
  useEffect(() => {
    ++generation.current;
    sessionGuard.current = session.createSessionGuard();
    busy.current = null;
    retained.current = null;
    setStatus('idle');
    setError(undefined);
    const unsubscribe = session.subscribe(event => {
      if (event !== 'signed-out') return;
      ++generation.current;
      busy.current = null;
      retained.current = null;
      setStatus('idle');
      setError(undefined);
    });
    return () => {
      ++generation.current;
      unsubscribe();
    };
  }, [store, session, enabled]);
  function report(message: string) {
    setError(message || undefined);
    callbacks.current.onError?.(message);
  }
  async function submit(value: CaptureDraft): Promise<Result> {
    if (!store || !enabled || !sessionGuard.current() || busy.current) return 'rejected';
    if (
      value.assetRecoveryRequired ||
      value.uploads.length ||
      (!value.rawText.trim() && !value.assetIds.length)
    )
      return 'rejected';
    if ([...value.rawText].length > 20000 || [...value.note].length > 10000 || [...value.userTitle].length > 300) {
      report('内容过长：正文最多 20000 字，备注 10000 字，标题 300 字。');
      return 'rejected';
    }
    const operationGeneration = generation.current;
    const request = {};
    busy.current = request;
    const currentSession = sessionGuard.current;
    const isCurrentOperation = () => generation.current === operationGeneration && currentSession();
    const ownsRequest = () => busy.current === request && isCurrentOperation();
    const observer = callbacks.current;
    setStatus('submitting');
    observer.onStatus?.('saving');
    report('');
    observer.onMessage?.('');
    const effectiveTags = mergeCaptureTags(
      extractInlineTags(value.rawText),
      value.dismissedTags ?? [],
      value.tags ?? [],
    );
    const attempted: CaptureDraft = {
      ...value,
      submission: value.submission ?? {
        clientOperationId: value.clientOperationId,
        rawText: value.rawText,
        userTitle: value.userTitle,
        note: value.note,
        assetIds: value.assetIds,
        ...(effectiveTags.length ? { tags: effectiveTags } : {}),
        source: 'web',
      },
    };
    observer.onDraft?.(attempted);
    let submitted: CaptureDraft;
    try {
      submitted = await (observer.persist ? observer.persist(attempted) : store.save(attempted));
      if (ownsRequest()) {
        retained.current = submitted;
        observer.onDraft?.(submitted);
      }
    } catch {
      if (ownsRequest()) {
        observer.onDraft?.(value);
        setStatus('rejected');
        observer.onStatus?.('idle');
        report('本机草稿保存失败，尚未发送。请重试保存。');
      }
      if (busy.current === request) busy.current = null;
      return 'rejected';
    }
    try {
      if (!ownsRequest()) return 'unknown';
      const receipt = await api.create(submitted.submission!);
      if (!ownsRequest()) return 'unknown';
      let cleared = false;
      try {
        cleared = await store.clearIfUnchanged(submitted.id, submitted.updatedAt, ownsRequest);
      } catch {
        /* The frozen request remains safe to replay after cleanup failure. */
      }
      if (ownsRequest()) {
        retained.current = null;
        observer.onDraft?.(null);
        setStatus('idle');
        observer.onStatus?.('saved');
        observer.onMessage?.(cleared ? '已保存到收集箱。' : '已保存到收集箱，本机草稿暂未清理。');
      }
      void api.get(receipt.captureId).then(
        capture => {
          if (isCurrentOperation()) notifyCaptureCreated(capture);
        },
        () => {
          if (isCurrentOperation()) notifyCaptureCreated();
        },
      );
      return 'created';
    } catch (reason) {
      if (ownsRequest()) {
        if (reason instanceof CaptureRejectedError) {
          const editable = await store
            .releaseRejected(submitted, ownsRequest, reason instanceof CaptureAssetRejectedError)
            .catch(() => undefined);
          if (!ownsRequest()) return 'unknown';
          if (editable) {
            retained.current = null;
            observer.onDraft?.(editable);
            setStatus('rejected');
            observer.onStatus?.('idle');
            report(reason.message);
            observer.onMessage?.('保存未成功，请检查内容后重试。');
            return 'rejected';
          }
          report('保存未成功，本机草稿暂未更新，请重试保存。');
          observer.onMessage?.('本机草稿暂未更新。');
        } else {
          report('尚未确认保存结果。内容已留在本机，请重试保存以确认结果。');
          observer.onMessage?.('保存结果尚未确认。');
        }
        setStatus('unknown');
        observer.onStatus?.('unknown');
      }
      return 'unknown';
    } finally {
      if (busy.current === request) busy.current = null;
    }
  }
  async function retry(): Promise<Result> {
    const draft = retained.current ?? (await store?.latest());
    return draft?.submission ? submit(draft) : 'rejected';
  }
  return { submit, retry, status, error };
}
