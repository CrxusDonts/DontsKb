import type { BlogSite, BlogTag } from '@dontskb/blog-content';
import type {
  AssetRecord,
  BlogPage,
  BlogPost,
  OperationRecord,
  PostRecord,
  PreviewRecord,
  PublicMedia,
  ResourceBinding,
  SiteRecord,
  SourceDocument,
  VersionRecord,
} from '../domain/blog';

export interface PublishingTransaction {
  site(): Promise<SiteRecord | null>;
  saveSite(site: SiteRecord): Promise<void>;
  source(id: string): Promise<SourceDocument | null>;
  post(id: string): Promise<PostRecord | null>;
  postForSource(id: string): Promise<PostRecord | null>;
  savePost(post: PostRecord): Promise<void>;
  asset(id: string): Promise<AssetRecord | null>;
  preview(id: string): Promise<PreviewRecord | null>;
  savePreview(preview: PreviewRecord): Promise<void>;
  version(ownerId: string, number: number): Promise<VersionRecord | null>;
  saveVersion(version: VersionRecord): Promise<void>;
  retain(owner: { previewId?: string; versionId?: string }, resources: ResourceBinding[]): Promise<void>;
  releasePreview(id: string): Promise<void>;
  operation(actorId: string, operationId: string): Promise<OperationRecord | null>;
  saveOperation(operation: OperationRecord): Promise<void>;
}
export interface ManagementQuery {
  cursor?: string | undefined;
  q?: string | undefined;
  status?: PostRecord['status'] | undefined;
  tag?: string | undefined;
  limit?: number | undefined;
}
export interface ManagementPage {
  items: PostRecord[];
  total: number;
  nextCursor: string | null;
}
export interface ManagementTag extends BlogTag {
  count: number;
  names: string[];
}
export interface ManagementTagPage {
  items: ManagementTag[];
  total: number;
  nextCursor: string | null;
}
export interface SitemapRange {
  lower: string | null;
  upper: string | null;
}
export interface SitemapEntry {
  slug: string;
  updatedAt: string;
}
export interface PublishingPort {
  transaction<T>(workspaceId: string, work: (tx: PublishingTransaction) => Promise<T>): Promise<T>;
  managementPosts(workspaceId: string, input?: ManagementQuery): Promise<ManagementPage>;
  managementTags(
    workspaceId: string,
    input?: { cursor?: string | undefined; q?: string | undefined },
  ): Promise<ManagementTagPage>;
  sitemapRanges(): Promise<SitemapRange[]>;
  sitemapEntries(range: SitemapRange): Promise<SitemapEntry[]>;
  publicSite(): Promise<BlogSite | null>;
  publicPosts(input: {
    page: number;
    query?: string;
    tag?: string;
    chronological?: boolean;
    limit?: number;
  }): Promise<BlogPage>;
  publicPost(slug: string): Promise<BlogPost | null>;
  publicTags(): Promise<(BlogTag & { count: number })[]>;
  publicMedia(ownerId: string, version: number, key: string): Promise<PublicMedia | null>;
  expirePreviews(now: Date): Promise<number>;
}
