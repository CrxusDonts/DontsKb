import { createBackendClient } from '@dontskb/api-client';
import { expect, it } from 'vitest';
import { createWorkspaceImportApi, ImportOutcomeUnknownError } from '../../../../src/features/imports/import-api';

const ok = (data: unknown, status = 200) => Response.json({ code: 'success', desc: '成功', data }, { status });
const planned = {
  digest: 'a'.repeat(64),
  documents: [
    { id: 'parent', path: 'notes', title: 'Notes', parentId: null, position: 0, tags: [] },
    { id: 'child', path: 'notes/child.md', title: 'Child', parentId: 'parent', position: 0, tags: [] },
  ],
  assetCount: 1,
  warnings: [{ path: 'notes/child.md', code: 'lossy', desc: '交换格式提醒' }],
};
function store() {
  let value: { operationId: string; digest: string } | null = null;
  return {
    load: () => value,
    save: (next: typeof value) => {
      value = next;
    },
  };
}
it('sends reviewed files/digest and one durable operation, resolving a lost confirmation by GET rather than importing twice', async () => {
  const requests: Request[] = [];
  const pending = store();
  const api = createWorkspaceImportApi(
    createBackendClient('https://kb.test', async input => {
      const request = input as Request;
      requests.push(request.clone());
      if (requests.length === 1) return ok(planned);
      if (requests.length === 2) throw new TypeError('lost receipt');
      return ok({
        operationId: pending.load()!.operationId,
        digest: planned.digest,
        state: 'completed',
        uploadedAssetIds: ['asset'],
        documents: [{ id: 'new-child', path: 'notes/child.md', title: 'Child' }],
        warnings: [],
        createdAt: '2026-11-07T00:00:00Z',
      });
    }),
    { pendingStore: pending },
  );
  const files = [new File(['# Child'], 'child.md')];
  const preview = await api.preview(files);
  expect(preview.documents[1]!.parentPath).toBe('notes');
  expect(preview.warnings[0]!.message).toBe('交换格式提醒');
  const receipt = await api.importWorkspace(files);
  expect(receipt.documents[0]!.id).toBe('new-child');
  const body = await requests[1]!.formData();
  expect(body.get('digest')).toBe(planned.digest);
  expect(body.getAll('files')).toHaveLength(1);
  expect(requests[2]!.method).toBe('GET');
  expect(pending.load()).toBeNull();
  expect(requests.filter(value => value.url.endsWith('/confirm'))).toHaveLength(1);
});
it('retains an unresolved operation across client recreation and never resends its files while uploading', async () => {
  const pending = store();
  const requests: Request[] = [];
  const client = createBackendClient('https://kb.test', async input => {
    const request = input as Request;
    requests.push(request.clone());
    if (request.url.endsWith('/preview')) return ok(planned);
    if (request.method === 'POST') throw new TypeError('network');
    return ok({ state: 'uploading', uploadedAssetIds: [], documents: [], warnings: [] });
  });
  const files = [new File(['note'], 'note.md')];
  const api = createWorkspaceImportApi(client, { pendingStore: pending });
  await api.preview(files);
  await expect(api.importWorkspace(files)).rejects.toBeInstanceOf(ImportOutcomeUnknownError);
  await expect(createWorkspaceImportApi(client, { pendingStore: pending }).recover!()).rejects.toBeInstanceOf(
    ImportOutcomeUnknownError,
  );
  expect(pending.load()).not.toBeNull();
  expect(requests.filter(request => request.url.endsWith('/confirm'))).toHaveLength(1);
});
it('surfaces a definitive rejected preview without inventing a commit or losing its server description', async () => {
  const api = createWorkspaceImportApi(
    createBackendClient('https://kb.test', async () =>
      Response.json({ code: 'invalid_input', desc: 'ZIP 中包含重复路径。', data: null }, { status: 400 }),
    ),
    { pendingStore: store() },
  );
  await expect(api.preview([new File(['zip'], 'notes.zip')])).rejects.toThrow('ZIP 中包含重复路径。');
});
