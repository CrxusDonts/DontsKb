import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, expect, it } from 'vitest';
import { AgentDraftStore } from '../../../../src/features/agent/agent-draft-store';

const databases: string[] = [];
const owner = { apiOrigin: 'https://kb.example', userId: 'a', workspaceId: 'work' };
const state = {
  conversationId: 'conversation',
  drafts: {
    conversation: {
      text: '未发送',
      modelId: 'model',
      mode: 'ask' as const,
      contexts: [{ kind: 'asset' as const, assetId: 'asset', title: '文件' }],
    },
  },
};
function databaseName() {
  const name = `agent-drafts-test-${crypto.randomUUID()}`;
  databases.push(name);
  return name;
}
afterEach(async () => {
  await Promise.all(databases.splice(0).map(name => Dexie.delete(name)));
});

it('restores text, model, mode, uploaded context and selection from a reopened database', async () => {
  const name = databaseName();
  const store = new AgentDraftStore(owner, name);
  await store.put(state, null);
  store.close();
  const reopened = new AgentDraftStore(owner, name);
  expect((await reopened.get())?.state).toEqual(state);
  reopened.close();
});

it.each([{ userId: 'b' }, { workspaceId: 'other' }, { apiOrigin: 'https://other.example' }])(
  'isolates identity %o',
  async change => {
    const name = databaseName();
    const first = new AgentDraftStore(owner, name);
    await first.put(state, null);
    const other = new AgentDraftStore({ ...owner, ...change }, name);
    expect(await other.get()).toBeUndefined();
    first.close();
    other.close();
  },
);

it('rejects a stale writer without clearing a newer draft', async () => {
  const store = new AgentDraftStore(owner, databaseName());
  const first = await store.put(state, null);
  const next = { ...state, drafts: { conversation: { ...state.drafts.conversation, text: '较新输入' } } };
  await store.put(next, first.revision);
  await expect(store.put({ conversationId: null, drafts: {} }, first.revision)).rejects.toThrow(/较新/);
  expect((await store.get())?.state).toEqual(next);
  store.close();
});

it('keeps a future version verbatim on reads and attempted writes', async () => {
  const name = databaseName();
  const store = new AgentDraftStore(owner, name);
  await store.put(state, null);
  store.close();
  const db = new Dexie(name);
  db.version(1).stores({ sessions: 'scope' });
  const original = await db.table('sessions').toCollection().first();
  const future = { ...original, schemaVersion: 999, unknownFutureField: { important: true } };
  await db.table('sessions').put(future);
  const reopened = new AgentDraftStore(owner, name);
  await expect(reopened.get()).rejects.toThrow(/版本 999/);
  await expect(reopened.put(state, original.revision)).rejects.toThrow(/版本 999/);
  expect(await db.table('sessions').toCollection().first()).toEqual(future);
  db.close();
  reopened.close();
});

it('restores an interrupted selection as blocked instead of pretending preparation completed', async () => {
  const store = new AgentDraftStore(owner, databaseName());
  await store.put(
    {
      conversationId: null,
      drafts: {
        new: {
          text: '润色选区',
          modelId: '',
          mode: 'edit',
          contexts: [],
          selectionPreparing: true,
          selectionOperationId: 'operation',
        },
      },
    },
    null,
  );
  expect((await store.get())?.state.drafts.new).toMatchObject({
    selectionPreparing: false,
    selectionError: expect.stringContaining('重新选择'),
  });
  expect((await store.get())?.state.drafts.new).not.toHaveProperty('selectionOperationId');
  store.close();
});
