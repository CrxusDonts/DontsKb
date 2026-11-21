import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { CaptureCreateResult, CaptureWriterApi } from '../../../../src/features/captures/capture-api';
import { CaptureRejectedError } from '../../../../src/features/captures/capture-api';
import { CaptureStore, newCaptureDraft } from '../../../../src/features/captures/composing/capture-store';
import { useCaptureSubmission } from '../../../../src/features/captures/composing/use-capture-submission';
import { captureDetailFixture } from './capture-fixture';

const stores: CaptureStore[] = [];
afterEach(() => {
  for (const store of stores.splice(0)) store.close();
});

function setup() {
  const store = new CaptureStore(`submission-${crypto.randomUUID()}`, { userId: 'submission-test' });
  stores.push(store);
  const draft = { ...newCaptureDraft(store.owner), rawText: '保留这个想法' };
  const detail = captureDetailFixture();
  const api = {
    create: vi.fn<CaptureWriterApi['create']>(
      async (): Promise<CaptureCreateResult> => ({
        id: detail.id,
        revision: 1,
        capture: detail,
      }),
    ),
    get: vi.fn<CaptureWriterApi['get']>(async () => detail),
  };
  const hook = renderHook(() => useCaptureSubmission({ store, api }));
  return { ...hook, store, draft, api, detail };
}

it('checkpoints the frozen request before create and clears only the acknowledged draft', async () => {
  const view = setup();
  const order: string[] = [];
  const save = view.store.save.bind(view.store);
  vi.spyOn(view.store, 'save').mockImplementation(async draft => {
    order.push('save');
    return save(draft);
  });
  const clear = view.store.clearIfUnchanged.bind(view.store);
  vi.spyOn(view.store, 'clearIfUnchanged').mockImplementation(async (...args) => {
    order.push('clear');
    return clear(...args);
  });
  view.api.create.mockImplementation(async body => {
    order.push('create');
    expect((await view.store.latest())?.submission).toEqual(body);
    return { id: 'capture-1', revision: 1, capture: view.detail };
  });
  await act(async () => expect(await view.result.current.submit(view.draft)).toBe('created'));
  expect(order).toEqual(['save', 'create', 'clear']);
  expect(await view.store.latest()).toBeUndefined();
});

it('retries the identical frozen body after an unknown result', async () => {
  const view = setup();
  view.api.create.mockRejectedValueOnce(new Error('offline'));
  await act(async () => expect(await view.result.current.submit(view.draft)).toBe('unknown'));
  expect(view.result.current.status).toBe('unknown');
  await act(async () => expect(await view.result.current.retry()).toBe('created'));
  expect(view.api.create.mock.calls[1]?.[0]).toEqual(view.api.create.mock.calls[0]?.[0]);
});

it('releases a rejected request with a new operation identity', async () => {
  const view = setup();
  view.api.create.mockRejectedValueOnce(new CaptureRejectedError('拒绝'));
  await act(async () => expect(await view.result.current.submit(view.draft)).toBe('rejected'));
  const editable = (await view.store.latest())!;
  expect(editable.clientOperationId).not.toBe(view.draft.clientOperationId);
  expect(editable.submission).toBeUndefined();
  await act(async () => {
    await view.result.current.submit(editable);
  });
  await waitFor(() => expect(view.api.create).toHaveBeenCalledTimes(2));
});
