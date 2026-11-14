import { createBackendClient } from '@dontskb/api-client';
import { expect, it, vi } from 'vitest';
import {
  createCaptureDocumentApi,
  DocumentCreateUnknown,
  type DocumentPreview,
  DocumentPreviewConflict,
} from '../../../../src/features/captures/workflow/capture-document-api';

const preview = {
  captureId: 'id',
  captureRevision: 1,
  title: 'title',
  markdown: 'text',
  parentId: null,
  sourceUrl: null,
  digest: 'a'.repeat(64),
  clientOperationId: 'op',
} satisfies DocumentPreview;
it.each([new TypeError('network'), new DOMException('aborted', 'AbortError'), new Error('transport')])(
  'preserves uncertain creation after transport failure',
  async error => {
    const api = createCaptureDocumentApi(
      createBackendClient(
        'https://kb.test',
        vi.fn(async () => {
          throw error;
        }),
      ),
    );
    await expect(api.create('id', preview)).rejects.toBeInstanceOf(DocumentCreateUnknown);
  },
);
it('distinguishes authoritative revision conflict from uncertain server failure', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json({}, { status: 409 }))
    .mockResolvedValueOnce(Response.json({}, { status: 503 }));
  const api = createCaptureDocumentApi(createBackendClient('https://kb.test', fetcher));
  await expect(api.create('id', preview)).rejects.toBeInstanceOf(DocumentPreviewConflict);
  await expect(api.create('id', preview)).rejects.toBeInstanceOf(DocumentCreateUnknown);
});
