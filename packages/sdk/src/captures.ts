import type { components, operations } from '@dontskb/api-client';
import type { SdkContext } from './context.js';

export type CaptureRequestOptions = { signal?: AbortSignal };
export type CreateCaptureInput = components['schemas']['CreateCaptureDto'];
export type UpdateCaptureInput = components['schemas']['UpdateCaptureDto'];
export type CaptureRevisionInput = components['schemas']['CaptureRevisionDto'];
export type CaptureReceipt = components['schemas']['CaptureReceiptDto'];
export type CaptureDetail = components['schemas']['CaptureDetailDto'];
export type CapturePage = components['schemas']['CapturePageDto'];
export type CaptureListQuery = NonNullable<operations['CaptureController_list']['parameters']['query']>;

export type CaptureDocumentPreviewInput = components['schemas']['PreviewCaptureDocumentDto'];
export type CaptureDocumentPreview = components['schemas']['CaptureDocumentPreviewDto'];
export type CaptureDocumentCommitInput = components['schemas']['CreateCaptureDocumentDto'];
export type CaptureDocumentReceipt = components['schemas']['CaptureDocumentReceiptDto'];
export function createCaptures(ctx: SdkContext) {
  return {
    linkDocument(id: string, documentIds: string[], options: CaptureRequestOptions = {}) {
      const body = { documentIds: [...documentIds] };
      return ctx.call(
        api => api.POST('/api/v1/captures/{id}/document-links', { params: { path: { id } }, body, ...options }),
        { ...options, retry: 'idempotent' },
      );
    },
    unlinkDocument(id: string, documentId: string, options: CaptureRequestOptions = {}) {
      return ctx.call(
        api =>
          api.DELETE('/api/v1/captures/{id}/document-links/{documentId}', {
            params: { path: { id, documentId } },
            ...options,
          }),
        { ...options, retry: 'idempotent' },
      );
    },
    previewDocument(id: string, body: CaptureDocumentPreviewInput, options: CaptureRequestOptions = {}) {
      return ctx.call(
        api => api.POST('/api/v1/captures/{id}/document-preview', { params: { path: { id } }, body, ...options }),
        { ...options, retry: 'never' },
      );
    },
    createDocument(id: string, body: CaptureDocumentCommitInput, options: CaptureRequestOptions = {}) {
      const request = structuredClone(body);
      return ctx.call(
        api =>
          api.POST('/api/v1/captures/{id}/create-document', { params: { path: { id } }, body: request, ...options }),
        { ...options, retry: 'idempotent' },
      );
    },
    create(body: CreateCaptureInput, options: CaptureRequestOptions = {}) {
      const request = structuredClone(body);
      return ctx.call(api => api.POST('/api/v1/captures', { body: request, ...options }), {
        ...options,
        retry: 'idempotent',
      });
    },
    list(query: CaptureListQuery = {}, options: CaptureRequestOptions = {}) {
      return ctx.call(
        api =>
          api.GET('/api/v1/captures', {
            params: { query },
            ...options,
          }),
        { ...options, retry: 'safe' },
      );
    },
    get(id: string, options: CaptureRequestOptions = {}) {
      return ctx.call(
        api =>
          api.GET('/api/v1/captures/{id}', {
            params: { path: { id } },
            ...options,
          }),
        { ...options, retry: 'safe' },
      );
    },
    update(id: string, body: UpdateCaptureInput, options: CaptureRequestOptions = {}) {
      return ctx.call(
        api =>
          api.PATCH('/api/v1/captures/{id}', {
            params: { path: { id } },
            body,
            ...options,
          }),
        { ...options, retry: 'never' },
      );
    },
    trash(id: string, body: CaptureRevisionInput, options: CaptureRequestOptions = {}) {
      return ctx.call(
        api =>
          api.POST('/api/v1/captures/{id}/trash', {
            params: { path: { id } },
            body,
            ...options,
          }),
        { ...options, retry: 'never' },
      );
    },
    restore(id: string, body: CaptureRevisionInput, options: CaptureRequestOptions = {}) {
      return ctx.call(
        api =>
          api.POST('/api/v1/captures/{id}/restore', {
            params: { path: { id } },
            body,
            ...options,
          }),
        { ...options, retry: 'never' },
      );
    },
  };
}
