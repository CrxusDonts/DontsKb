// These fixtures exercise deferred Agent sources with the capability explicitly enabled.
vi.mock('../../../../src/app/capabilities', () => ({
  backendCapabilities: { agent: true },
  legacyAgentEnabled: true,
  personalAgentEnabled: () => false,
}));

import 'fake-indexeddb/auto';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import Dexie from 'dexie';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AgentDraftStore } from '../../../../src/features/agent/agent-draft-store';
import { AgentProvider, useAgentSessionStore } from '../../../../src/features/agent/agent-provider';
import { deferred } from '../../../support/deferred';

const api = vi.hoisted(() => ({ GET: vi.fn() }));
const auth = vi.hoisted(() => ({ generation: 0, listeners: new Set<(event: string) => void>() }));
const notice = vi.hoisted(() => ({ notify: vi.fn(), dismissNotification: vi.fn() }));
vi.mock('../../../../src/app/providers', () => ({ useApiClient: () => api, useBackendClient: () => api }));
vi.mock('../../../../src/ui/notifications', () => notice);
vi.mock('../../../../src/platform/runtime', () => ({
  getPlatform: () => ({ kind: 'mobile', apiOrigin: 'https://agent-test.example' }),
}));
vi.mock('../../../../src/features/assets/asset-api', () => ({ createAssetApi: () => ({ upload: vi.fn() }) }));
vi.mock('../../../../src/features/auth/auth-client', () => ({
  authSession: {
    createSessionGuard: () => {
      const generation = auth.generation;
      return () => generation === auth.generation;
    },
    subscribe: (listener: (event: string) => void) => {
      auth.listeners.add(listener);
      return () => auth.listeners.delete(listener);
    },
  },
}));
const owner = { apiOrigin: 'https://agent-test.example', userId: 'a', workspaceId: 'work' };
function mount() {
  return renderHook(useAgentSessionStore, { wrapper: AgentProvider });
}
async function saved() {
  const store = new AgentDraftStore(owner);
  const record = await store.get();
  store.close();
  return record;
}
function signOut() {
  auth.generation++;
  for (const listener of auth.listeners) listener('signed-out');
}
beforeEach(() => {
  api.GET.mockReset().mockResolvedValue({ data: { userId: owner.userId, workspaceId: owner.workspaceId } });
  notice.notify.mockReset();
  notice.dismissNotification.mockReset();
});
afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  auth.listeners.clear();
  await Dexie.delete('dontskb-agent-drafts');
});

it('recreates a provider and restores only unsent draft state and the selected conversation', async () => {
  const view = mount();
  await waitFor(() => expect(view.result.current.draftProtection).toBe('saved'));
  act(() => view.result.current.setConversationId('chat'));
  act(() =>
    view.result.current.updateDraft({
      text: '未发送',
      modelId: 'model',
      mode: 'ask',
      contexts: [{ kind: 'asset', assetId: 'uploaded', title: '附件' }],
    }),
  );
  await waitFor(async () => expect((await saved())?.state.drafts.chat?.text).toBe('未发送'));
  view.unmount();
  const reopened = mount();
  await waitFor(() => expect(reopened.result.current.draft.text).toBe('未发送'));
  expect(reopened.result.current.conversationId).toBe('chat');
  expect(reopened.result.current.draft).toMatchObject({
    modelId: 'model',
    mode: 'ask',
    contexts: [{ assetId: 'uploaded' }],
  });
  expect(reopened.result.current.sending).toBe(false);
  expect(reopened.result.current.sendFeedback).toBeNull();
});

it('late hydration keeps newer input and explicit conversation selection', async () => {
  const store = new AgentDraftStore(owner);
  await store.put(
    {
      conversationId: 'old',
      drafts: {
        new: { text: '旧输入', contexts: [], modelId: '' },
        old: { text: '旧会话', contexts: [], modelId: '' },
      },
    },
    null,
  );
  store.close();
  const identity = deferred<{ data: typeof owner }>();
  api.GET.mockReturnValueOnce(identity.promise);
  const view = mount();
  act(() => view.result.current.updateDraft({ text: '更晚输入' }));
  await act(async () => identity.resolve({ data: owner }));
  await waitFor(() => expect(view.result.current.draftProtection).toBe('saved'));
  expect(view.result.current.conversationId).toBeNull();
  expect(view.result.current.draft.text).toBe('更晚输入');
  await waitFor(async () => expect((await saved())?.state.drafts.new?.text).toBe('更晚输入'));
});

it('a receipt clears only the sent snapshot and preserves later edits', async () => {
  const view = mount();
  await waitFor(() => expect(view.result.current.draftProtection).toBe('saved'));
  act(() => view.result.current.updateDraft({ text: '已发送' }));
  const submitted = view.result.current.draft;
  act(() => view.result.current.updateDraft({ text: '较新输入', modelId: 'new-model' }));
  act(() => view.result.current.clearSubmitted(submitted));
  expect(view.result.current.draft.text).toBe('较新输入');
  await waitFor(async () => expect((await saved())?.state.drafts.new?.text).toBe('较新输入'));
  const next = view.result.current.draft;
  act(() => view.result.current.clearSubmitted(next));
  await waitFor(async () => expect((await saved())?.state.drafts.new?.text).toBe(''));
});

it('late identity from a signed-out account cannot populate or save another account', async () => {
  const first = deferred<{ data: typeof owner }>();
  api.GET.mockReturnValueOnce(first.promise);
  const view = mount();
  act(() => view.result.current.updateDraft({ text: '账号 A' }));
  act(signOut);
  api.GET.mockResolvedValue({ data: { userId: 'b', workspaceId: 'work' } });
  act(() => {
    for (const listener of auth.listeners) listener('signed-in');
  });
  await waitFor(() => expect(view.result.current.draftProtection).toBe('saved'));
  act(() => view.result.current.updateDraft({ text: '账号 B' }));
  await act(async () => first.resolve({ data: owner }));
  expect(view.result.current.draft.text).toBe('账号 B');
  expect(await saved()).toBeUndefined();
});

it('sign-out hides the previous input and a late send receipt cannot erase another account', async () => {
  const view = mount();
  await waitFor(() => expect(view.result.current.draftProtection).toBe('saved'));
  act(() => view.result.current.updateDraft({ text: '同样内容' }));
  const submitted = view.result.current.draft;
  await waitFor(async () => expect((await saved())?.state.drafts.new?.text).toBe('同样内容'));
  act(signOut);
  expect(view.result.current.draft.text).toBe('');
  api.GET.mockResolvedValue({ data: { userId: 'b', workspaceId: 'work' } });
  act(() => {
    for (const listener of auth.listeners) listener('signed-in');
  });
  await waitFor(() => expect(view.result.current.draftProtection).toBe('saved'));
  act(() => view.result.current.updateDraft({ text: '同样内容' }));
  act(() => view.result.current.clearSubmitted(submitted));
  expect(view.result.current.draft.text).toBe('同样内容');
});

it('reports storage failure explicitly while retaining in-memory input', async () => {
  vi.spyOn(AgentDraftStore.prototype, 'put').mockRejectedValue(new Error('unavailable'));
  const view = mount();
  await waitFor(() => expect(view.result.current.draftProtection).toBe('saved'));
  act(() => view.result.current.updateDraft({ text: '尚未保护' }));
  await waitFor(() => expect(view.result.current.draftProtection).toBe('error'));
  expect(view.result.current.draft.text).toBe('尚未保护');
  expect(notice.notify).toHaveBeenCalledWith(
    expect.objectContaining({
      tone: 'error',
      message: expect.stringMatching(/尚未.*本机/),
      onRetry: expect.any(Function),
    }),
  );
});

it('a queued local save finishes when the provider is unmounted', async () => {
  const original = AgentDraftStore.prototype.put;
  const gate = deferred<void>();
  vi.spyOn(AgentDraftStore.prototype, 'put').mockImplementation(async function (this: AgentDraftStore, ...args) {
    await gate.promise;
    return original.apply(this, args);
  });
  const view = mount();
  await waitFor(() => expect(view.result.current.draftProtection).toBe('saved'));
  act(() => view.result.current.updateDraft({ text: '离开页面前输入' }));
  view.unmount();
  gate.resolve();
  await waitFor(async () => expect((await saved())?.state.drafts.new?.text).toBe('离开页面前输入'));
});

it('restores an existing selection belonging to the next account after sign-out', async () => {
  const other = new AgentDraftStore({ ...owner, userId: 'b' });
  await other.put(
    { conversationId: 'b-chat', drafts: { 'b-chat': { text: 'B 草稿', modelId: '', contexts: [] } } },
    null,
  );
  other.close();
  const view = mount();
  await waitFor(() => expect(view.result.current.draftProtection).toBe('saved'));
  act(signOut);
  api.GET.mockResolvedValue({ data: { userId: 'b', workspaceId: 'work' } });
  act(() => {
    for (const listener of auth.listeners) listener('signed-in');
  });
  await waitFor(() => expect(view.result.current.conversationId).toBe('b-chat'));
  expect(view.result.current.draft.text).toBe('B 草稿');
});

it('refuses recovery and subsequent writes of future-version state without hiding the warning', async () => {
  const store = new AgentDraftStore(owner);
  await store.put({ conversationId: null, drafts: {} }, null);
  store.close();
  const db = new Dexie('dontskb-agent-drafts');
  db.version(1).stores({ sessions: 'scope' });
  const record = await db.table('sessions').toCollection().first();
  const future = { ...record, schemaVersion: 999, futureData: ['preserve'] };
  await db.table('sessions').put(future);
  const view = mount();
  await waitFor(() => expect(view.result.current.draftProtection).toBe('error'));
  act(() => view.result.current.updateDraft({ text: '本机暂未保存' }));
  expect(view.result.current.draftProtection).toBe('error');
  expect(notice.notify).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('版本 999') }));
  expect(await db.table('sessions').toCollection().first()).toEqual(future);
  db.close();
});
