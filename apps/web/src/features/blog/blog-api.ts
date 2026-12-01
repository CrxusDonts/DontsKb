import { BackendApiError, type BackendComponents, backendData, createBackendClient } from '@dontskb/api-client';
import { type EditorDocument, parseEditorDocument } from '@dontskb/editor';
import { getPlatform } from '../../platform/runtime';
import { nativeContent } from '../documents/document-contract';

type Schemas = BackendComponents['schemas'];
export type BlogMetadata = Omit<Schemas['PublishingMetadata'], 'coverAssetId'> & { coverAssetId: string | null };
export type BlogSiteDraft = Omit<Schemas['PublishingSiteConfig'], 'about' | 'avatarAssetId'> & {
  about: EditorDocument;
  avatarAssetId: string | null;
};
export type BlogPostRecord = Omit<Schemas['PublishingPostRecord'], 'metadata' | 'publishedAt'> & {
  metadata: BlogMetadata;
  slug: string | null;
  status: 'unpublished' | 'published' | 'withdrawn';
  publishedAt: string | null;
};
export type BlogPreview = Schemas['PublishingPreview'] & {
  id: string;
  warnings: { message: string }[];
  resources: Schemas['PublishingMediaBinding'][];
  previousHtml?: string | null;
};
export type BlogTagChange = {
  slug: string;
  replacement: { name: string; slug: string } | null;
  posts: { id: string; baseRevision: number }[];
};
export type BlogTagPage = {
  items: { name: string; slug: string; count: number; names: string[] }[];
  total: number;
  nextCursor: string | null;
};
export class BlogApiError extends Error {
  constructor(
    readonly status: number,
    detail: string,
  ) {
    super(detail);
  }
}
const warningMessages: Record<Schemas['PublishingProjection']['warnings'][number], string> = {
  private_link_as_text: '私有知识库链接将作为普通文字公开。',
  resource_not_public: '部分私有资源不会进入公开版本。',
  html_download_only: 'HTML 仅作为下载文件提供，不在公开页面执行。',
  html_external_resources_blocked: '部分 HTML 作品引用了外部资源。请将所需脚本、样式或图片嵌入作品后再发布。',
};
function metadata(value: Schemas['PublishingMetadata']): BlogMetadata {
  return { ...value, coverAssetId: value.coverAssetId ?? null };
}
function postRecord(value: Schemas['PublishingPostRecord']): BlogPostRecord {
  return {
    ...value,
    metadata: metadata(value.metadata),
    slug: value.fixedSlug ?? null,
    publishedAt: value.publishedAt ?? null,
    status: value.currentVersionId ? 'published' : value.fixedSlug ? 'withdrawn' : 'unpublished',
  };
}
function preview(value: Schemas['PublishingPreview']): BlogPreview {
  return {
    ...value,
    id: value.preview.id,
    resources: value.preview.resources,
    warnings: value.preview.projection.warnings.map(code => ({ message: warningMessages[code] })),
  };
}
function siteDraft(value: Schemas['PublishingSiteConfig']): BlogSiteDraft {
  if (value.about.schemaVersion !== 4) throw new Error('此 About 正文版本尚未接入编辑器，请保留原文。');
  return { ...value, about: parseEditorDocument(value.about.editor), avatarAssetId: value.avatarAssetId ?? null };
}
function pageNumber(cursor: string | undefined): number {
  if (cursor === undefined) return 1;
  if (!/^[1-9][0-9]*$/.test(cursor) || !Number.isSafeInteger(Number(cursor)))
    throw new Error('列表页码无效，请刷新后重试。');
  return Number(cursor);
}
export function createBlogApi(api: ReturnType<typeof createBackendClient>, options: { publicOrigin?: string } = {}) {
  const read = async <T>(request: Promise<{ data?: T; error?: unknown; response: Response }>) => {
    try {
      return backendData(await request);
    } catch (error) {
      if (error instanceof BackendApiError) throw new BlogApiError(error.status, error.desc);
      throw error;
    }
  };
  let resolvedOrigin: Promise<string> | null = null;
  const publicOrigin = (): Promise<string> => {
    if (options.publicOrigin) return Promise.resolve(options.publicOrigin);
    if (getPlatform().kind === 'web' && (location.protocol === 'http:' || location.protocol === 'https:'))
      return Promise.resolve(location.origin);
    resolvedOrigin ??= read(api.GET('/api/v1/application'))
      .then(config => {
        const url = new URL(config.webOrigin);
        if (
          !['http:', 'https:'].includes(url.protocol) ||
          url.username ||
          url.password ||
          url.pathname !== '/' ||
          url.search ||
          url.hash
        )
          throw new Error('服务器公开网页地址无效，请检查部署配置。');
        return url.origin;
      })
      .catch(error => {
        resolvedOrigin = null;
        throw error;
      });
    return resolvedOrigin;
  };
  return {
    suggestMetadata(body: Schemas['PublishingMetadataSuggestionInput'], signal: AbortSignal) {
      return read(api.POST('/api/v1/publishing/metadata-suggestions', { body, signal }));
    },
    async source(id: string) {
      const [source, site] = await Promise.all([
        read(api.GET('/api/v1/publishing/sources/{id}', { params: { path: { id } } })),
        read(api.GET('/api/v1/publishing/site')),
      ]);
      return {
        ...source,
        post: source.post ? postRecord(source.post) : null,
        publishedSourceRevision: source.publishedSourceRevision ?? null,
        siteKey: site?.draft.siteKey ?? null,
        origin: await publicOrigin(),
      };
    },
    async overview(signal: AbortSignal) {
      const countPosts = async (status: 'published' | 'unpublished') => {
        const page = await read(
          api.GET('/api/v1/publishing/posts', {
            params: { query: { status, page: 1, pageSize: 1 } },
            signal,
          }),
        );
        return page.total;
      };
      const countTags = read(
        api.GET('/api/v1/publishing/tags', {
          params: { query: { page: 1, pageSize: 1 } },
          signal,
        }),
      ).then(page => page.total);
      const [published, drafts, tags] = await Promise.all([
        countPosts('published'),
        countPosts('unpublished'),
        countTags,
      ]);
      return { published, drafts, tags };
    },
    async posts(
      query: { q?: string; status?: BlogPostRecord['status']; tag?: string; cursor?: string; limit?: number } = {},
      signal?: AbortSignal,
    ) {
      const { cursor, limit = 20, ...filters } = query;
      const page = await read(
        api.GET('/api/v1/publishing/posts', {
          ...(signal ? { signal } : {}),
          params: { query: { ...filters, page: pageNumber(cursor), pageSize: limit } },
        }),
      );
      return {
        items: page.items.map(postRecord),
        total: page.total,
        nextCursor: page.page * page.pageSize < page.total ? String(page.page + 1) : null,
      };
    },
    async tags(query: { q?: string; cursor?: string } = {}, signal?: AbortSignal): Promise<BlogTagPage> {
      const page = await read(
        api.GET('/api/v1/publishing/tags', {
          ...(signal ? { signal } : {}),
          params: {
            query: { ...(query.q === undefined ? {} : { q: query.q }), page: pageNumber(query.cursor), pageSize: 50 },
          },
        }),
      );
      return {
        items: page.items,
        total: page.total,
        nextCursor: page.page * page.pageSize < page.total ? String(page.page + 1) : null,
      };
    },
    async changeTags(body: BlogTagChange): Promise<BlogPostRecord[]> {
      return (await read(api.POST('/api/v1/publishing/tags/changes', { body }))).map(postRecord);
    },
    async site() {
      const site = await read(api.GET('/api/v1/publishing/site'));
      return { site: site === null ? null : { ...site, draft: siteDraft(site.draft) }, origin: await publicOrigin() };
    },
    async saveSite(baseRevision: number, draft: BlogSiteDraft) {
      const site = await read(
        api.PUT('/api/v1/publishing/site', {
          body: { baseRevision, draft: { ...draft, about: nativeContent(draft.about) } },
        }),
      );
      return { ...site, draft: siteDraft(site.draft) };
    },
    async savePost(sourceDocumentId: string, baseRevision: number, value: BlogMetadata) {
      return postRecord(
        await read(
          api.POST('/api/v1/publishing/posts/drafts', { body: { sourceDocumentId, baseRevision, metadata: value } }),
        ),
      );
    },
    async prepare(postId: string, baseRevision: number, sourceRevision: number) {
      return preview(
        await read(api.POST('/api/v1/publishing/previews', { body: { postId, baseRevision, sourceRevision } })),
      );
    },
    async prepareSite(baseRevision: number) {
      return preview(await read(api.POST('/api/v1/publishing/site/previews', { body: { baseRevision } })));
    },
    async publish(body: { previewId: string; operationId: string }) {
      const receipt = await read(api.POST('/api/v1/publishing/publications', { body }));
      return { ...receipt, url: receipt.url ? new URL(receipt.url, await publicOrigin()).href : null };
    },
    async withdraw(id: string, body: { baseRevision: number; operationId: string }) {
      const receipt = await read(
        api.POST('/api/v1/publishing/posts/{id}/withdrawals', { params: { path: { id } }, body }),
      );
      return { ...receipt, url: receipt.url ? new URL(receipt.url, await publicOrigin()).href : null };
    },
  };
}
