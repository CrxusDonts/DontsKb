import { describe, expect, it, vi } from 'vitest';
import { createChanges } from '../../src/changes';
import type { SdkContext } from '../../src/context';
import { SdkError } from '../../src/errors';

function fixture() {
  let identity = { userId: 'user', workspaceId: 'workspace' };
  const post = vi.fn().mockResolvedValue({ data: { revision: 2 }, response: new Response() });
  const call = vi.fn(async (operation, _options?: unknown) => (await operation({ POST: post })).data);
  const ctx = {
    baseUrl: 'https://kb.example/prefix/',
    timeoutMs: 2000,
    session: { identity: () => identity, storedIdentity: async () => identity, signal: new AbortController().signal },
    call,
  } as unknown as SdkContext;
  return {
    ctx,
    post,
    call,
    changeIdentity: () => {
      identity = { userId: 'other', workspaceId: 'workspace' };
    },
  };
}
const input = { documentId: '1a9959da-843e-4185-a5c6-7746c76078dc', baseRevision: 1, operations: [], title: 'Title' };
describe('prepared changes', () => {
  it('freezes a copied request and replays identical key and body, preserving optional summary', async () => {
    const { ctx, post } = fixture();
    const changes = createChanges(ctx);
    const mutable = structuredClone(input);
    const prepared = await changes.prepare(mutable);
    mutable.title = 'Changed';
    expect(Object.isFrozen(prepared.request.operations)).toBe(true);
    const result = await changes.commit(prepared);
    expect(result.summary).toBeUndefined();
    await changes.resume(JSON.parse(JSON.stringify(prepared)));
    expect(post.mock.calls[0]?.[1].body).toEqual(post.mock.calls[1]?.[1].body);
    expect(post.mock.calls[0]?.[1].body.title).toBe('Title');
  });
  it('rejects modified and extra fields before sending', async () => {
    const { ctx, call } = fixture();
    const changes = createChanges(ctx);
    const prepared = await changes.prepare(input);
    const modified = JSON.parse(JSON.stringify(prepared));
    modified.request.title = 'Tampered';
    await expect(changes.commit(modified)).rejects.toMatchObject({ kind: 'invalid_input' });
    expect(() => changes.restore({ ...prepared, token: 'forbidden' })).toThrow(SdkError);
    expect(call).not.toHaveBeenCalled();
  });
  it('rejects identity and base URL mismatches', async () => {
    const { ctx, changeIdentity, call } = fixture();
    const changes = createChanges(ctx);
    const prepared = await changes.prepare(input);
    changeIdentity();
    await expect(changes.commit(prepared)).rejects.toMatchObject({ kind: 'invalid_input' });
    expect(call).not.toHaveBeenCalled();
    const other = fixture();
    other.ctx.baseUrl = 'https://kb.example/other';
    expect(() => createChanges(other.ctx).restore(prepared)).toThrow(SdkError);
  });
  it('does not send when journal save fails', async () => {
    const { ctx, call } = fixture();
    const changes = createChanges(ctx, {
      save: async () => {
        throw Error('disk');
      },
      markSucceeded: vi.fn(),
    });
    await expect(changes.commit(await changes.prepare(input))).rejects.toMatchObject({
      kind: 'journal',
      code: 'JOURNAL_SAVE_FAILED',
    });
    expect(call).not.toHaveBeenCalled();
  });
  it('reports successful remote outcome when journal acknowledgement fails', async () => {
    const { ctx, call } = fixture();
    const changes = createChanges(ctx, {
      save: vi.fn(),
      markSucceeded: async () => {
        throw Error('disk');
      },
    });
    await expect(changes.commit(await changes.prepare(input))).rejects.toMatchObject({
      kind: 'journal',
      code: 'JOURNAL_MARK_SUCCEEDED_FAILED',
      outcome: 'succeeded',
      result: { revision: 2 },
    });
    expect(call).toHaveBeenCalledTimes(1);
  });
  it('checks identity again inside each transport attempt', async () => {
    const { ctx, call, post, changeIdentity } = fixture();
    const changes = createChanges(ctx);
    const prepared = await changes.prepare(input);
    call.mockImplementationOnce(async operation => {
      changeIdentity();
      return (await operation({ POST: post })).data;
    });
    await expect(changes.commit(prepared)).rejects.toMatchObject({ kind: 'invalid_input' });
    expect(post).not.toHaveBeenCalled();
  });
  it('previews without journal writes and keeps the same prepared request', async () => {
    const { ctx, post, call } = fixture();
    const save = vi.fn();
    const changes = createChanges(ctx, { save, markSucceeded: vi.fn() });
    const prepared = await changes.prepare(input);
    await changes.preview(prepared);
    expect(post.mock.calls[0]?.[0]).toBe('/api/v1/documents/{id}/changes/preview');
    expect(post.mock.calls[0]?.[1].body).toEqual(prepared.request);
    expect(call.mock.calls[0]?.[1]).toMatchObject({ retry: 'safe' });
    expect(save).not.toHaveBeenCalled();
  });
  it('propagates conflicts without updating revision or key', async () => {
    const { ctx, call } = fixture();
    call.mockRejectedValue(new SdkError('revision_conflict', 'Conflict'));
    const changes = createChanges(ctx);
    const prepared = await changes.prepare(input);
    await expect(changes.commit(prepared)).rejects.toMatchObject({ kind: 'revision_conflict' });
    expect(prepared.request.baseRevision).toBe(1);
    expect(call).toHaveBeenCalledTimes(1);
  });
});

it('bounds a stalled journal save and never sends after it finishes late', async () => {
  const { ctx, call } = fixture();
  ctx.timeoutMs = 15;
  let resolve!: () => void;
  const save = new Promise<void>(done => {
    resolve = done;
  });
  const changes = createChanges(ctx, { save: () => save, markSucceeded: vi.fn() });
  await expect(changes.commit(await changes.prepare(input))).rejects.toMatchObject({
    kind: 'journal',
    outcome: 'not_sent',
  });
  resolve();
  await Promise.resolve();
  expect(call).not.toHaveBeenCalled();
});
it('reports the successful outcome when acknowledgement hangs', async () => {
  const { ctx } = fixture();
  ctx.timeoutMs = 15;
  const changes = createChanges(ctx, { save: vi.fn(), markSucceeded: () => new Promise(() => {}) });
  await expect(changes.commit(await changes.prepare(input))).rejects.toMatchObject({
    kind: 'journal',
    outcome: 'succeeded',
    result: { revision: 2 },
  });
});
