import { createEmptyDocument } from '@dontskb/editor';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useDocumentEditingSession } from '../../../../src/features/documents/editing/use-document-editing-session';
import { DraftStore } from '../../../../src/features/documents/editing/draft-store';
import type { DocumentApi, DocumentSnapshot } from '../../../../src/features/documents/use-document';
import type { ConfirmedExternalWrite } from '../../../../src/features/documents/editing/use-document-editing-session';

afterEach(cleanup);
function setup() {
  const document: DocumentSnapshot = {
    id: 'doc',
    workspaceId: 'workspace',
    title: 'Before',
    revision: 1,
    contentSchemaVersion: 5,
    content: createEmptyDocument('block'),
    updatedAt: '',
  };
  const remote = { ...document, title: 'Approved', revision: 3 };
  const drafts = new DraftStore(`agent-session-${crypto.randomUUID()}`);
  const api: DocumentApi = {
    getDocument: vi.fn(),
    createDocument: vi.fn(),
    updateDocument: vi.fn(async () => ({ revision: 2 })),
    listDocumentTree: vi.fn(),
    moveDocument: vi.fn(),
    listBacklinks: vi.fn(),
  };
  const reload = vi.fn(async () => remote);
  const client = new QueryClient();
  const view = renderHook(
    ({ application }: { application: ConfirmedExternalWrite | null }) =>
      useDocumentEditingSession({
        document,
        api,
        drafts,
        saveDelayMs: 60_000,
        reload,
        versionApi: { list: vi.fn(), get: vi.fn(), checkpoint: vi.fn(), restore: vi.fn() },
        trashApi: { list: vi.fn(), trash: vi.fn(), restore: vi.fn() },
        externalWrite: application,
      }),
    {
      initialProps: { application: null } as { application: ConfirmedExternalWrite | null },
      wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    },
  );
  const application: ConfirmedExternalWrite = { operationId: 'proposal', status: 'pending' };
  return { ...view, drafts, reload, application, api };
}

it('freezes an exact editing snapshot and returns the revision acknowledged by saving it', async () => {
  const view = setup();
  await waitFor(() => expect(view.result.current.draftCheckState).toBe('ready'));
  act(() => view.result.current.rename('Unsaved current draft'));
  const frozen = { title: view.result.current.title, content: structuredClone(view.result.current.content) };
  let revision = 0;
  await act(async () => {
    revision = await view.result.current.prepareAgentEdit(frozen);
  });
  expect(revision).toBe(2);
  expect(view.result.current.saveState.status).toBe('saved');
  await expect(view.result.current.prepareAgentEdit({ ...frozen, title: 'old title' })).rejects.toThrow('文章已变化');
});

it('refuses an old frozen scope when text changes during save', async () => {
  const view = setup();
  await waitFor(() => expect(view.result.current.draftCheckState).toBe('ready'));
  let resolveSave!: (value: { revision: number }) => void;
  vi.mocked(view.api.updateDocument).mockImplementationOnce(
    () =>
      new Promise(resolve => {
        resolveSave = resolve;
      }),
  );
  act(() => view.result.current.rename('Frozen title'));
  const frozen = { title: view.result.current.title, content: structuredClone(view.result.current.content) };
  let pending!: Promise<number>;
  act(() => {
    pending = view.result.current.prepareAgentEdit(frozen);
  });
  const rejected = expect(pending).rejects.toThrow('同步期间文章已变化');
  await waitFor(() => expect(resolveSave).toBeDefined());
  act(() => view.result.current.rename('Newer local title'));
  await act(async () => {
    resolveSave({ revision: 2 });
    await rejected;
  });
  expect(view.result.current.title).toBe('Newer local title');
});
it('adopts a confirmed snapshot after saved manual edits without generating a conflict draft', async () => {
  const view = setup();
  await waitFor(() => expect(view.result.current.draftCheckState).toBe('ready'));
  act(() => view.result.current.rename('Saved manual title'));
  await act(async () => {
    await view.result.current.retrySave();
  });
  view.rerender({ application: view.application });
  await act(async () => {
    await view.result.current.beforeExternalWrite('doc');
  });
  view.rerender({ application: { ...view.application, status: 'applied' } });
  await waitFor(() => expect(view.result.current.title).toBe('Approved'));
  expect(view.result.current.saveState).toEqual({ status: 'saved', revision: 3 });
  expect(view.result.current.hasConflict).toBe(false);
  expect(await view.drafts.get('doc')).toBeUndefined();
});
it.each(['dirty', 'composition'] as const)(
  'preserves %s input that arrives after approval was prepared',
  async kind => {
    const view = setup();
    await waitFor(() => expect(view.result.current.draftCheckState).toBe('ready'));
    view.rerender({ application: view.application });
    await act(async () => {
      await view.result.current.beforeExternalWrite('doc');
    });
    act(() => {
      if (kind === 'composition') view.result.current.updateCompositionState(true);
      view.result.current.rename('Later local input');
    });
    view.rerender({ application: { ...view.application, status: 'applied' } });
    await waitFor(() => expect(view.result.current.hasConflict).toBe(true));
    expect(view.result.current.title).toBe('Later local input');
    await waitFor(async () => expect((await view.drafts.get('doc'))?.title).toBe('Later local input'));
  },
);
it('keeps approved content read-only after a reload failure and allows retry', async () => {
  const view = setup();
  await waitFor(() => expect(view.result.current.draftCheckState).toBe('ready'));
  view.reload.mockRejectedValueOnce(new Error('offline'));
  view.rerender({ application: { ...view.application, status: 'applied' } });
  await waitFor(() => expect(view.result.current.applicationReadError).toBe(true));
  expect(view.result.current.editingDisabled).toBe(true);
  act(() => view.result.current.retryExternalWrite());
  await waitFor(() => expect(view.result.current.title).toBe('Approved'));
  expect(view.result.current.editingDisabled).toBe(false);
});
it('blocks revision-changing actions while the confirmed operation remains unresolved', async () => {
  const view = setup();
  await waitFor(() => expect(view.result.current.draftCheckState).toBe('ready'));
  view.rerender({ application: view.application });
  await expect(view.result.current.restoreHistory('version')).rejects.toThrow('尚待核实');
  await expect(view.result.current.beforeTrash()).rejects.toThrow('尚待核实');
  await expect(view.result.current.trashDocument([])).rejects.toThrow('尚待核实');
});
