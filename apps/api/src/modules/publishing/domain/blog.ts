import type { BlogPage, BlogPost, BlogPostMetadata, BlogProjection, BlogSite } from '@dontskb/blog-content';
import type { EditorDocument } from '@dontskb/editor';
import { z } from 'zod';

export class PublishingError extends Error {
  constructor(
    readonly code:
      | 'NOT_FOUND'
      | 'CONFLICT'
      | 'INVALID_INPUT'
      | 'NOT_CONFIGURED'
      | 'CONTENT_UNSUPPORTED'
      | 'UNAVAILABLE',
    message: string,
  ) {
    super(message);
    this.name = 'PublishingError';
  }
}
const uuid = z.uuid();
const slug = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
export const metadataSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    slug,
    summary: z.string().max(1000),
    tags: z.array(z.object({ name: z.string().trim().min(1).max(50), slug }).strict()).max(20),
    pinned: z.boolean(),
    coverAssetId: uuid.nullable(),
    downloadAssetIds: z.array(uuid).max(100),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (new Set(value.tags.map(tag => tag.slug)).size !== value.tags.length)
      ctx.addIssue({ code: 'custom', message: '标签不能重复。' });
  });
const safeUrl = z.url().refine(value => {
  const url = new URL(value);
  return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password;
});
export const siteDraftSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    tagline: z.string().max(200),
    role: z.string().max(100),
    introduction: z.string().max(1000),
    about: z.custom<EditorDocument>(),
    avatarAssetId: uuid.nullable(),
    links: z.array(z.object({ label: z.string().trim().min(1).max(50), url: safeUrl }).strict()).max(10),
  })
  .strict();
export type SiteDraft = z.infer<typeof siteDraftSchema>;
export interface SiteRecord {
  id: string;
  workspaceId: string;
  revision: number;
  draft: SiteDraft;
  published: BlogSite | null;
  currentVersion: number;
}
export interface SourceDocument {
  id: string;
  title: string;
  content: EditorDocument;
  contentSchemaVersion: number;
  revision: number;
  status: 'active' | 'trashed';
}
export interface PostRecord {
  id: string;
  workspaceId: string;
  sourceDocumentId: string | null;
  revision: number;
  metadata: BlogPostMetadata;
  slug: string | null;
  status: 'unpublished' | 'published' | 'withdrawn';
  currentVersion: number;
  publishedAt: string | null;
  updatedAt: string | null;
}
export interface AssetRecord {
  id: string;
  filename: string;
  mimeType: string;
  size: number;
  status: string;
}
export interface ResourceBinding {
  assetId: string;
  key: string | null;
  role: 'image' | 'download' | 'cover' | 'avatar' | 'retained';
  filename: string;
  mimeType: string;
  size: number;
}
export interface LinkDependency {
  documentId: string;
  postId: string | null;
  revision: number | null;
}
export interface PreviewRecord {
  id: string;
  workspaceId: string;
  actorId: string;
  kind: 'post' | 'site';
  ownerId: string;
  baseRevision: number;
  source: SourceDocument | null;
  metadata: BlogPostMetadata | null;
  siteDraft: SiteDraft | null;
  site: BlogSite | null;
  projection: BlogProjection;
  resources: ResourceBinding[];
  links: LinkDependency[];
  version: number;
  expiresAt: string;
  committed: boolean;
}
export interface VersionRecord {
  id: string;
  workspaceId: string;
  ownerId: string;
  kind: 'post' | 'site';
  number: number;
  source: SourceDocument | null;
  metadata: BlogPostMetadata | null;
  site: BlogSite | null;
  projection: BlogProjection;
  cover: string | null;
  createdAt: string;
}
export interface PublicationReceipt {
  ownerId: string;
  revision: number;
  version: number;
  status: 'published' | 'withdrawn';
  url: string | null;
  publishedAt: string | null;
}
export interface OperationRecord {
  actorId: string;
  operationId: string;
  requestHash: string;
  receipt: PublicationReceipt;
}
export interface PublicMedia {
  assetId: string;
  workspaceId: string;
  filename: string;
  mimeType: string;
  size: number;
  download: boolean;
  avatar: boolean;
}
export type { BlogPage, BlogPost };

export function parsePublishingInput<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new PublishingError('INVALID_INPUT', '发布资料不符合要求。');
  return result.data;
}
