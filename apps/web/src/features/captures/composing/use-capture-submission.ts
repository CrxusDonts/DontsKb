import { useEffect, useRef, useState } from 'react';
import { authSession } from '../../auth/auth-client';
import type { AuthSession } from '../../auth/auth-session';
import {
  CaptureAssetRejectedError,
  type CaptureCreateRequest,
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
  // 收集表单持有各自的串行编辑队列与生命周期保护。
  persist?: (draft: CaptureDraft) => Promise<CaptureDraft>;
  onDraft?: (draft: CaptureDraft | null) => void;
  onStatus?: (status: 'idle' | 'saving' | 'unknown' | 'saved') => void;
  onError?: (message: string) => void;
  onMessage?: (message: string) => void;
}

export const MAX_CAPTURE_RAW_TEXT = 20_000;
export const MAX_CAPTURE_ENTRY = 10_000;
export const MAX_CAPTURE_TITLE = 300;
export const MAX_CAPTURE_TAGS = 20;
export const MAX_CAPTURE_ASSETS = 20;

export function codepointLength(value: string): number {
  return [...value].length;
}

export function pureHttpUrl(rawText: string): string | undefined {
  const trimmed = rawText.trim();
  if (!trimmed || /\s/u.test(trimmed)) return undefined;
  try {
    const parsed = new URL(trimmed);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && !parsed.username && !parsed.password
      ? trimmed
      : undefined;
  } catch {
    return undefined;
  }
}

export function pureHttpHostname(rawText: string): string | null {
  const url = pureHttpUrl(rawText);
  if (!url) return null;
  try {
    return new URL(url).hostname || null;
  } catch {
    return null;
  }
}

export function validateCaptureDraftLengths(value: Pick<CaptureDraft, 'rawText' | 'entry' | 'title'>): string | null {
  if (
    codepointLength(value.rawText) > MAX_CAPTURE_RAW_TEXT ||
    codepointLength(value.entry) > MAX_CAPTURE_ENTRY ||
    codepointLength(value.title) > MAX_CAPTURE_TITLE
  ) {
    return '内容过长：正文最多 20000 字，追记 10000 字，标题 300 字。';
  }
  return null;
}

export function buildCreateRequest(value: CaptureDraft): CaptureCreateRequest {
  const effectiveTags = mergeCaptureTags(extractInlineTags(value.rawText), value.dismissedTags ?? [], value.tags ?? []);
  const title = value.title.trim();
  const entry = value.entry.trim();
  const sourceUrl = pureHttpUrl(value.rawText);
  return {
    clientOperationId: value.clientOperationId,
    rawText: value.rawText,
    ...(sourceUrl ? { sourceUrl } : {}),
    ...(title ? { title } : {}),
    ...(entry ? { entry } : {}),
    assetIds: value.assetIds,
    ...(effectiveTags.length ? { tags: effectiveTags } : {}),
  };
}

/** 根据后端创建的确认回执确认本次草稿。 */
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
    if (value.assetRecoveryRequired || value.uploads.length || (!value.rawText.trim() && !value.assetIds.length)) {
      return 'rejected';
    }
    const lengthError = validateCaptureDraftLengths(value);
    if (lengthError) {
      report(lengthError);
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

    const attempted: CaptureDraft = {
      ...value,
      submission: value.submission ?? buildCreateRequest(value),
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
      const result = await api.create(submitted.submission!);
      if (!ownsRequest()) return 'unknown';
      let cleared = false;
      try {
        cleared = await store.clearIfUnchanged(submitted.id, submitted.updatedAt, ownsRequest);
      } catch {
        /* 清理草稿失败时仍保留冻结请求以便安全重放。 */
      }
      if (ownsRequest()) {
        retained.current = null;
        observer.onDraft?.(null);
        setStatus('idle');
        observer.onStatus?.('saved');
        observer.onMessage?.(cleared ? '已保存到收集箱。' : '已保存到收集箱，本机草稿暂未清理。');
      }
      if (isCurrentOperation()) {
        if (result.capture) {
          notifyCaptureCreated(result.capture);
        } else {
          void api.get(result.id).then(
            capture => {
              if (isCurrentOperation()) notifyCaptureCreated(capture);
            },
            () => {
              if (isCurrentOperation()) notifyCaptureCreated();
            },
          );
        }
      }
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
