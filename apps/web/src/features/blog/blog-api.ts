import type { components, paths, createApiClient } from '@dontskb/api-client';
export type BlogMetadata = components['schemas']['BlogMetadataDto'];
export type BlogPreview = components['schemas']['BlogPreviewDto'];
export type BlogPostRecord = components['schemas']['BlogPostRecordDto'];
export type BlogSiteDraft = components['schemas']['BlogSiteDraftDto'];
export class BlogApiError extends Error {
  constructor(
    readonly status: number,
    detail: string,
  ) {
    super(detail);
  }
}
type Client = ReturnType<typeof createApiClient>;
function result<T>({ data, error, response }: { data?: T; error?: unknown; response: Response }): T {
  if (data !== undefined) return data;
  const detail =
    error && typeof error === 'object' && 'detail' in error && typeof error.detail === 'string'
      ? error.detail
      : '博客服务暂时不可用，请重试。';
  throw new BlogApiError(response.status, detail);
}
export function createBlogApi(api: Client) {
  return {
    source: async (id: string) => result(await api.GET('/api/v1/blog/sources/{id}', { params: { path: { id } } })),
    posts: async (query: NonNullable<paths['/api/v1/blog/posts']['get']['parameters']['query']> = {}) =>
      result(await api.GET('/api/v1/blog/posts', { params: { query } })),
    tags: async (query: { q?: string; cursor?: string } = {}) =>
      result(await api.GET('/api/v1/blog/tags', { params: { query } })),
    site: async () => result(await api.GET('/api/v1/blog/site')),
    saveSite: async (baseRevision: number, draft: BlogSiteDraft) =>
      result(await api.PUT('/api/v1/blog/site', { body: { baseRevision, draft } })),
    savePost: async (sourceDocumentId: string, baseRevision: number, metadata: BlogMetadata) =>
      result(await api.POST('/api/v1/blog/posts/drafts', { body: { sourceDocumentId, baseRevision, metadata } })),
    changeTags: async (body: components['schemas']['BlogTagChangeDto']) =>
      result(await api.POST('/api/v1/blog/tags/changes', { body })),
    prepare: async (postId: string, baseRevision: number, sourceRevision: number) =>
      result(await api.POST('/api/v1/blog/previews', { body: { postId, baseRevision, sourceRevision } })),
    prepareSite: async (baseRevision: number) =>
      result(await api.POST('/api/v1/blog/site/previews', { body: { baseRevision } })),
    publish: async (body: { previewId: string; operationId: string }) =>
      result(await api.POST('/api/v1/blog/publications', { body })),
    withdraw: async (id: string, body: { baseRevision: number; operationId: string }) =>
      result(await api.POST('/api/v1/blog/posts/{id}/withdrawals', { params: { path: { id } }, body })),
  };
}
