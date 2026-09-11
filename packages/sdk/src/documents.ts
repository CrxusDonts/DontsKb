import type { components, operations } from '@dontskb/api-client';
import type { SdkContext } from './context.js';

export type DocumentRequestOptions = { signal?: AbortSignal };
export type CreateDocumentInput = components['schemas']['CreateDocumentDto'];
export type MoveDocumentInput = components['schemas']['MoveDocumentDto'];
export type DocumentLifecycleInput = components['schemas']['DocumentLifecycleDto'];
export type DocumentBlocksQuery = NonNullable<operations['DocumentChangesController_blocks']['parameters']['query']>;
export type DocumentContentQuery = NonNullable<operations['DocumentContentController_read']['parameters']['query']>;
export type DocumentCompileInput = components['schemas']['DocumentContentCompileDto'];
export type DocumentVersionsQuery = NonNullable<operations['VersionController_list']['parameters']['query']>;
export type SearchQuery = operations['SearchController_search']['parameters']['query'];

export function createDocuments(ctx: SdkContext) {
  return {
    get(id: string, options: DocumentRequestOptions = {}) {
      return ctx.call(
        api =>
          api.GET('/api/v1/documents/{id}', {
            params: { path: { id } },
            ...options,
          }),
        { ...options, retry: 'safe' },
      );
    },
    tree(options: DocumentRequestOptions = {}) {
      return ctx.call(api => api.GET('/api/v1/documents/tree', options), { ...options, retry: 'safe' });
    },
    blocks(id: string, query: DocumentBlocksQuery = {}, options: DocumentRequestOptions = {}) {
      return ctx.call(
        api =>
          api.GET('/api/v1/documents/{id}/blocks', {
            params: { path: { id }, query },
            ...options,
          }),
        { ...options, retry: 'safe' },
      );
    },
    read(id: string, query: DocumentContentQuery = {}, options: DocumentRequestOptions = {}) {
      return ctx.call(
        api =>
          api.GET('/api/v1/documents/{id}/content', {
            params: { path: { id }, query },
            ...options,
          }),
        { ...options, retry: 'safe' },
      );
    },
    compile(id: string, body: DocumentCompileInput, options: DocumentRequestOptions = {}) {
      return ctx.call(
        api =>
          api.POST('/api/v1/documents/{id}/edits/compile', {
            params: { path: { id } },
            body,
            ...options,
          }),
        { ...options, retry: 'never' },
      );
    },
    create(body: CreateDocumentInput, options: DocumentRequestOptions = {}) {
      return ctx.call(api => api.POST('/api/v1/documents', { body, ...options }), { ...options, retry: 'never' });
    },
    move(id: string, body: MoveDocumentInput, options: DocumentRequestOptions = {}) {
      return ctx.call(
        api =>
          api.POST('/api/v1/documents/{id}/move', {
            params: { path: { id } },
            body,
            ...options,
          }),
        { ...options, retry: 'never' },
      );
    },
    trash(id: string, body: DocumentLifecycleInput, options: DocumentRequestOptions = {}) {
      return ctx.call(
        api =>
          api.POST('/api/v1/documents/{id}/trash', {
            params: { path: { id } },
            body,
            ...options,
          }),
        { ...options, retry: 'never' },
      );
    },
    restore(id: string, body: DocumentLifecycleInput, options: DocumentRequestOptions = {}) {
      return ctx.call(
        api =>
          api.POST('/api/v1/documents/{id}/restore', {
            params: { path: { id } },
            body,
            ...options,
          }),
        { ...options, retry: 'never' },
      );
    },
    listVersions(id: string, query: DocumentVersionsQuery = {}, options: DocumentRequestOptions = {}) {
      return ctx.call(
        api =>
          api.GET('/api/v1/documents/{id}/versions', {
            params: { path: { id }, query },
            ...options,
          }),
        { ...options, retry: 'safe' },
      );
    },
    getVersion(id: string, versionId: string, options: DocumentRequestOptions = {}) {
      return ctx.call(
        api =>
          api.GET('/api/v1/documents/{id}/versions/{versionId}', {
            params: { path: { id, versionId } },
            ...options,
          }),
        { ...options, retry: 'safe' },
      );
    },
  };
}

export function createSearch(ctx: SdkContext) {
  return {
    query(query: SearchQuery, options: DocumentRequestOptions = {}) {
      return ctx.call(api => api.GET('/api/v1/search', { params: { query }, ...options }), {
        ...options,
        retry: 'safe',
      });
    },
  };
}
