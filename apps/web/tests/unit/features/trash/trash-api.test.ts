import { createBackendClient } from '@dontskb/api-client';
import { expect, it } from 'vitest';
import { createTrashApi } from '../../../../src/features/trash/trash-api';

it('uses truthful server page totals and CAS lifecycle routes', async () => {
  const requests: Request[] = [];
  const page = { items: [], total: 151, page: 3, pageSize: 50 };
  const api = createTrashApi(
    createBackendClient('https://kb.test', async input => {
      const request = input as Request;
      requests.push(request.clone());
      return Response.json({ code: 'success', desc: '成功', data: request.method === 'GET' ? page : { revision: 8 } });
    }),
  );
  expect(await api.list(undefined, { page: 3, pageSize: 50 })).toEqual(page);
  await api.trash('doc-1', 6);
  await api.restore('doc-1', 7);
  expect(requests.map(request => request.url)).toEqual([
    'https://kb.test/api/v1/trash?page=3&pageSize=50',
    'https://kb.test/api/v1/documents/doc-1/trash',
    'https://kb.test/api/v1/trash/doc-1/restore',
  ]);
  expect(await requests[1]!.json()).toEqual({ baseRevision: 6 });
  expect(await requests[2]!.json()).toEqual({ baseRevision: 7 });
});
