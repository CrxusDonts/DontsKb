import { type SetStateAction, useCallback, useEffect, useRef, useState } from 'react';
import type { useApiClient } from '../../app/providers';
import { getPlatform } from '../../platform/runtime';
import { dismissNotification, notify } from '../../ui/notifications';
import { authSession } from '../auth/auth-client';
import { type AgentDraftState, AgentDraftStore } from './agent-draft-store';
import type { AgentDraft } from './agent-provider';

type Protection = 'memory' | 'restoring' | 'saving' | 'saved' | 'error';
interface PersistenceSession {
  store: AgentDraftStore;
  revision: string | null;
  queue: Promise<void>;
  current: () => boolean;
  canPersist: () => boolean;
}
const emptyState = (): AgentDraftState => ({ conversationId: null, drafts: {} });
const topic = 'agent-local-draft';

/** Mutations update refs synchronously, so an asynchronous read cannot overwrite newer user work. */
export function useDurableAgentDrafts(api: ReturnType<typeof useApiClient>) {
  const mobile = getPlatform().kind === 'mobile';
  const [state, publish] = useState<AgentDraftState>(emptyState);
  const stateRef = useRef(state);
  const [draftProtection, setProtection] = useState<Protection>(mobile ? 'restoring' : 'memory');
  const touched = useRef(new Set<string>());
  const selected = useRef(false);
  const session = useRef<PersistenceSession | null>(null);
  const flushRef = useRef<(value: AgentDraftState) => void>(() => {});
  const epoch = useRef(0);

  const flush = useCallback((value: AgentDraftState) => {
    const active = session.current;
    if (!active || !active.current()) return;
    setProtection('saving');
    active.queue = active.queue.then(async () => {
      if (!active.canPersist()) return;
      try {
        const saved = await active.store.put(value, active.revision);
        active.revision = saved.revision;
        if (!active.current() || value !== stateRef.current) return;
        setProtection('saved');
        dismissNotification(topic);
      } catch (error) {
        if (!active.current()) return;
        setProtection('error');
        notify({
          topic,
          tone: 'error',
          message: `Agent 输入尚未保存到本机，退出应用可能丢失。${error instanceof Error && /草稿/.test(error.message) ? error.message : '请检查设备存储后重试。'}`,
          onRetry: () => flushRef.current(stateRef.current),
        });
      }
    });
  }, []);
  flushRef.current = flush;
  const setDrafts = useCallback(
    (update: SetStateAction<Record<string, AgentDraft>>) => {
      const before = stateRef.current;
      const drafts = typeof update === 'function' ? update(before.drafts) : update;
      if (before.drafts === drafts) return;
      if (mobile) {
        // Typing or attaching context is also an operation in the visible conversation.
        selected.current = true;
        for (const key of new Set([...Object.keys(before.drafts), ...Object.keys(drafts)]))
          if (before.drafts[key] !== drafts[key]) touched.current.add(key);
      }
      const next = { ...before, drafts };
      stateRef.current = next;
      publish(next);
      if (mobile) flush(next);
    },
    [flush, mobile],
  );
  const selectConversation = useCallback(
    (conversationId: string | null) => {
      selected.current = true;
      const next = { ...stateRef.current, conversationId };
      stateRef.current = next;
      publish(next);
      if (mobile) flush(next);
    },
    [flush, mobile],
  );

  useEffect(() => {
    if (!mobile) return;
    let disposed = false;
    let loading = false;
    let controller: AbortController | undefined;
    const reset = () => {
      epoch.current++;
      controller?.abort();
      loading = false;
      const previous = session.current;
      session.current = null;
      if (previous) void previous.queue.finally(() => previous.store.close());
      touched.current.clear();
      selected.current = false;
      const next = emptyState();
      stateRef.current = next;
      publish(next);
      setProtection('restoring');
      dismissNotification(topic);
    };
    const restore = async () => {
      if (disposed || loading || session.current) return;
      loading = true;
      setProtection('restoring');
      const generation = epoch.current;
      const authCurrent = authSession.createSessionGuard();
      const current = () => !disposed && generation === epoch.current && authCurrent();
      controller = new AbortController();
      let store: AgentDraftStore | undefined;
      try {
        const { data, error } = await api.GET('/api/v1/auth/me', { signal: controller.signal });
        if (!current()) return;
        if (error || !data?.userId || !data.workspaceId) throw new Error('无法确认草稿所属账号，请联网后重试。');
        store = new AgentDraftStore({
          apiOrigin: getPlatform().apiOrigin,
          userId: data.userId,
          workspaceId: data.workspaceId,
        });
        const record = await store.get();
        if (!current()) return;
        const drafts = { ...(record?.state.drafts ?? {}) };
        for (const key of touched.current) {
          const draft = stateRef.current.drafts[key];
          if (draft) drafts[key] = draft;
          else delete drafts[key];
        }
        const next = {
          conversationId: selected.current ? stateRef.current.conversationId : (record?.state.conversationId ?? null),
          drafts,
        };
        const hasChanges = selected.current || touched.current.size > 0;
        stateRef.current = next;
        publish(next);
        session.current = {
          store,
          revision: record?.revision ?? null,
          queue: Promise.resolve(),
          current,
          canPersist: () => generation === epoch.current && authCurrent(),
        };
        store = undefined;
        setProtection('saved');
        dismissNotification(topic);
        if (hasChanges) flush(next);
      } catch (error) {
        if (!current()) return;
        setProtection('error');
        notify({
          topic,
          tone: 'error',
          message: `Agent 本机草稿尚未恢复，当前输入尚未保存到本机。${error instanceof Error && /草稿/.test(error.message) ? error.message : '请检查网络和设备存储后重试。'}`,
          onRetry: () => restore(),
        });
      } finally {
        store?.close();
        if (generation === epoch.current) loading = false;
      }
    };
    const unsubscribe = authSession.subscribe(event => {
      if (event === 'signed-out') reset();
      else void restore();
    });
    void restore();
    return () => {
      disposed = true;
      controller?.abort();
      unsubscribe();
      const active = session.current;
      session.current = null;
      // A queued operation from this mounted owner must finish/stop before closing its handle.
      if (active) void active.queue.finally(() => active.store.close());
    };
  }, [api, flush, mobile]);

  return { ...state, setDrafts, selectConversation, draftProtection, mobile };
}
