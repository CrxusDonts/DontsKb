import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import {
  type CaptureWorkflowApi,
  CaptureWorkflowConflict,
} from '../../../../src/features/captures/workflow/capture-workflow-api';
import { useCaptureBatch } from '../../../../src/features/captures/workflow/use-capture-batch';
import { captureFixture } from './capture-fixture';

const departure = vi.hoisted(() => ({
  route: undefined as undefined | (() => Promise<boolean>),
  logout: undefined as undefined | (() => Promise<boolean>),
  desktop: undefined as undefined | (() => Promise<boolean>),
}));
vi.mock('@tanstack/react-router', () => ({
  useRouter: () => ({
    history: {
      block: ({ blockerFn }: { blockerFn: () => Promise<boolean> }) => {
        departure.route = blockerFn;
        return () => {};
      },
    },
  }),
}));
vi.mock('../../../../src/features/auth/logout-button', () => ({
  useLogoutDeparture: () => (guard: () => Promise<boolean>) => {
    departure.logout = guard;
    return () => {};
  },
}));
vi.mock('../../../../src/platform/desktop-lifecycle', () => ({
  registerDesktopDeparture: (guard: () => Promise<boolean>) => {
    departure.desktop = guard;
    return () => {};
  },
}));
const first = captureFixture();
const second = { ...first, id: 'second', revision: 7 };
function setup(overrides: Partial<CaptureWorkflowApi> = {}) {
  const api: CaptureWorkflowApi = {
    pages: async () => [],
    batch: vi.fn(async input => ({ clientOperationId: input.clientOperationId, items: [] })),
    preview: vi.fn(async input => ({ ...input, digest: 'digest', markdown: '只读原文' })),
    confirm: vi.fn(async preview => ({
      clientOperationId: preview.clientOperationId,
      items: [],
      documentId: 'doc',
      webPath: '/documents/doc',
    })),
    ...overrides,
  };
  const onComplete = vi.fn();
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const hook = renderHook(() => useCaptureBatch({ api, selected: [second, first], onComplete }), {
    wrapper: ({ children }) => <QueryClientProvider client={cache}>{children}</QueryClientProvider>,
  });
  return { ...hook, api, onComplete };
}
it('previews selected revisions in order, freezes unknown confirmation and retries the same preview', async () => {
  const confirm = vi
    .fn()
    .mockRejectedValueOnce(new Error('lost response'))
    .mockResolvedValueOnce({ items: [], documentId: 'doc', webPath: '/documents/doc' });
  const { result, api } = setup({ confirm });
  act(() => result.current.setMode('merge'));
  await act(() => result.current.prepare());
  expect(api.preview).toHaveBeenCalledWith(
    expect.objectContaining({
      items: [
        { id: 'second', baseRevision: 7 },
        { id: first.id, baseRevision: first.revision },
      ],
    }),
  );
  const preview = result.current.preview;
  await act(() => result.current.confirm());
  expect(result.current.confirmUnknown).toBe(true);
  expect(result.current.frozen).toBe(true);
  await act(async () => {
    expect(await departure.route!()).toBe(true);
    expect(await departure.logout!()).toBe(false);
    expect(await departure.desktop!()).toBe(false);
  });
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  await act(() => result.current.confirm());
  expect(confirm.mock.calls).toEqual([[preview], [preview]]);
  expect(api.preview).toHaveBeenCalledOnce();
  expect(result.current.frozen).toBe(false);
});
it('retries archive with exactly the same operation and blocks refreshing while frozen', async () => {
  const batch = vi.fn().mockRejectedValueOnce(new Error('lost')).mockResolvedValueOnce({ items: [] });
  const { result, onComplete } = setup({ batch });
  await act(() => result.current.batch('archive'));
  const frozen = result.current.command;
  await act(() => result.current.refresh());
  expect(result.current.command).toBe(frozen);
  await act(() => result.current.batch('archive'));
  expect(batch.mock.calls[0]).toEqual(batch.mock.calls[1]);
  expect(onComplete).toHaveBeenCalledWith('batch');
});
it('clears conflicting preview and requires refresh and reselection', async () => {
  const { result, onComplete } = setup({
    confirm: vi.fn(async () => {
      throw new CaptureWorkflowConflict('changed');
    }),
  });
  act(() => result.current.setMode('merge'));
  await act(() => result.current.prepare());
  await act(() => result.current.confirm());
  expect(result.current.preview).toBeNull();
  expect(result.current.needsRefresh).toBe(true);
  expect(result.current.frozen).toBe(false);
  await act(() => result.current.refresh());
  expect(result.current.needsRefresh).toBe(false);
  expect(onComplete).toHaveBeenCalledWith('refresh');
});
it('uses append preview for the selected target and preserves its ordered revisions', async () => {
  const appendPreview = vi.fn(async input => ({
    ...input,
    title: '目标原文',
    parentId: null,
    digest: 'append',
    mode: 'append' as const,
  }));
  const { result } = setup({ appendPreview });
  act(() => {
    result.current.setMode('append');
    result.current.setDocumentId('target');
  });
  await act(() => result.current.prepare());
  expect(appendPreview).toHaveBeenCalledWith(
    expect.objectContaining({
      targetDocumentId: 'target',
      items: [
        { id: second.id, baseRevision: 7 },
        { id: first.id, baseRevision: first.revision },
      ],
    }),
  );
});

it('keeps conflict recovery available after closing review until an explicit refresh', async () => {
  const { result } = setup({
    confirm: vi.fn(async () => {
      throw new CaptureWorkflowConflict('需要刷新');
    }),
  });
  act(() => result.current.setMode('merge'));
  await act(() => result.current.prepare());
  await act(() => result.current.confirm());
  act(() => result.current.resetReview());
  expect(result.current.needsRefresh).toBe(true);
  expect(result.current.error).toBe('需要刷新');
  await act(() => result.current.refresh());
  expect(result.current.needsRefresh).toBe(false);
  expect(result.current.error).toBeNull();
});
