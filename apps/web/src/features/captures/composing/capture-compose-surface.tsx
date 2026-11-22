import { backendData } from '@dontskb/api-client';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../../app/providers';
import { queryKeys } from '../../../app/query-keys';
import { platformStorageName } from '../../../platform/storage-scope';
import { createAssetApi } from '../../assets/asset-api';
import { authSession } from '../../auth/auth-client';
import { createCaptureApi, createCaptureWriterApi } from '../capture-api';
import { CaptureComposer, type CaptureComposerProps } from './capture-composer';
import { CaptureStore } from './capture-store';
import { QuickCaptureBar, type QuickCaptureHandle } from './quick-capture-bar';

/** One account-owned draft shared by the inline input and the complete composer. */
export function CaptureComposerHost({
  quick = false,
  disabled = false,
  pendingText,
}: {
  quick?: boolean;
  disabled?: boolean;
  pendingText?: CaptureComposerProps['pendingText'];
}) {
  const [open, setOpen] = useState(false);
  const pending = useRef(new Set<Promise<unknown>>());
  const trackCheckpoint = (promise: Promise<unknown>) => {
    pending.current.add(promise);
    void promise.finally(() => pending.current.delete(promise)).catch(() => undefined);
  };
  const quickInput = useRef<QuickCaptureHandle>(null);
  const [store, setStore] = useState<CaptureStore | null>(null);
  const [error, setError] = useState('');
  const client = useBackendClient();
  const api = useMemo(() => createCaptureWriterApi(client), [client]);
  const assetApi = useMemo(() => createAssetApi(client), [client]);
  const readApi = useMemo(() => createCaptureApi(client), [client]);
  const tagSuggestions = useQuery({
    queryKey: queryKeys.captures.tags,
    queryFn: ({ signal }) => readApi.listTags!(signal),
    enabled: Boolean(store && (quick || open)),
    refetchOnWindowFocus: false,
    staleTime: 30_000,
  });
  const existingTags = Array.isArray(tagSuggestions.data) ? tagSuggestions.data.map(item => item.name) : undefined;

  useEffect(() => {
    const controller = new AbortController();
    const isCurrent = authSession.createSessionGuard();
    let owned: CaptureStore | null = null;
    const unsubscribe = authSession.subscribe(event => {
      if (event !== 'signed-out') return;
      controller.abort();
      setStore(null);
      setOpen(false);
    });
    void client
      .GET('/api/v1/auth/me', { signal: controller.signal })
      .then(result => {
        if (controller.signal.aborted || !isCurrent()) return;
        const user = backendData(result);
        if (!user?.id) throw new Error('无法确认草稿所属账号');
        owned = new CaptureStore(platformStorageName('dontskb-backend-capture-drafts-v1'), { userId: user.id });
        setStore(owned);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('无法确认草稿所属账号，请刷新后重试。');
      });
    return () => {
      controller.abort();
      unsubscribe();
      // Child cleanup may still checkpoint the last local edit.
      if (owned)
        void Promise.resolve()
          .then(() => Promise.allSettled([...pending.current]))
          .then(() => owned?.close());
    };
  }, [client]);

  useEffect(() => {
    const compose = () => {
      if (disabled) return;
      if (quickInput.current) void quickInput.current.expand();
      else setOpen(true);
    };
    window.addEventListener('dontskb:capture-compose', compose);
    return () => window.removeEventListener('dontskb:capture-compose', compose);
  }, [disabled]);

  useEffect(() => {
    if (!disabled && pendingText?.text) setOpen(true);
  }, [disabled, pendingText?.text]);

  return (
    <>
      {quick && store ? (
        <QuickCaptureBar
          onCheckpoint={trackCheckpoint}
          ref={quickInput}
          store={store}
          api={api}
          assetApi={assetApi}
          existingTags={existingTags}
          suspended={open}
          disabled={disabled}
          onExpand={() => setOpen(true)}
        />
      ) : null}
      {quick && !store && !error && (
        <div
          role="status"
          aria-label="正在准备收集框"
          className="flex h-[44px] items-center justify-between rounded-kb-card border border-solid border-kb-line bg-kb-surface px-3.5"
        >
          <div className="h-3.5 w-48 max-w-full rounded-kb-menu-item bg-kb-subtle kb-skeleton" />
          <div className="h-5 w-5 rounded-[5px] bg-kb-subtle kb-skeleton" />
        </div>
      )}
      {quick && error ? (
        <p role="alert" className="m-0 text-xs text-kb-danger">
          {error}
        </p>
      ) : null}
      {store ? (
        <CaptureComposer
          onCheckpoint={trackCheckpoint}
          open={open}
          store={store}
          api={api}
          assetApi={assetApi}
          existingTags={existingTags}
          pendingText={pendingText}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}
