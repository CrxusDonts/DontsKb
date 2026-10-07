import type { BlogPost, BlogPostSummary, BlogSite } from '@dontskb/blog-content';
import type { EditorDocument } from '@dontskb/editor';
import { ApiProperty } from '@nestjs/swagger';
import type { PreviewRecord } from '../../domain/blog';

export class BlogTagDto {
  @ApiProperty({ type: String }) declare name: string;
  @ApiProperty({ type: String }) declare slug: string;
}
export class BlogTagCountDto extends BlogTagDto {
  @ApiProperty({ type: Number }) declare count: number;
}
export class BlogHeadingDto {
  @ApiProperty({ type: String }) declare anchor: string;
  @ApiProperty({ type: String }) declare title: string;
  @ApiProperty({ type: Number }) declare level: number;
}
export class BlogLinkDto {
  @ApiProperty({ type: String }) declare label: string;
  @ApiProperty({ type: String }) declare url: string;
}
export class BlogSiteDto {
  @ApiProperty({ type: String }) declare name: string;
  @ApiProperty({ type: String }) declare tagline: string;
  @ApiProperty({ type: String }) declare role: string;
  @ApiProperty({ type: String }) declare introduction: string;
  @ApiProperty({ type: String }) declare aboutHtml: string;
  @ApiProperty({ type: String, nullable: true }) declare avatar: string | null;
  @ApiProperty({ type: [BlogLinkDto] }) declare links: BlogLinkDto[];
  @ApiProperty({ type: Number }) declare rendererVersion: number;
}
export class BlogPostSummaryDto {
  @ApiProperty({ type: String }) declare id: string;
  @ApiProperty({ type: String }) declare slug: string;
  @ApiProperty({ type: String }) declare title: string;
  @ApiProperty({ type: String }) declare summary: string;
  @ApiProperty({ type: [BlogTagDto] }) declare tags: BlogTagDto[];
  @ApiProperty({ type: Boolean }) declare pinned: boolean;
  @ApiProperty({ type: String, nullable: true }) declare cover: string | null;
  @ApiProperty({ type: String }) declare publishedAt: string;
  @ApiProperty({ type: String }) declare updatedAt: string;
  @ApiProperty({ type: Number }) declare readingMinutes: number;
}
export class BlogPostDto extends BlogPostSummaryDto {
  @ApiProperty({ type: String }) declare html: string;
  @ApiProperty({ type: [BlogHeadingDto] }) declare headings: BlogHeadingDto[];
  @ApiProperty({ type: Number }) declare rendererVersion: number;
}
export class BlogPageDto {
  @ApiProperty({ type: [BlogPostSummaryDto] }) declare items: BlogPostSummaryDto[];
  @ApiProperty({ type: Number }) declare page: number;
  @ApiProperty({ type: Number }) declare total: number;
}
export class BlogMetadataDto {
  @ApiProperty({ maxLength: 200, type: String }) declare title: string;
  @ApiProperty({ maxLength: 100, pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$', type: String }) declare slug: string;
  @ApiProperty({ maxLength: 1000, type: String }) declare summary: string;
  @ApiProperty({ type: [BlogTagDto], maxItems: 20 }) declare tags: BlogTagDto[];
  @ApiProperty({ type: Boolean }) declare pinned: boolean;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) declare coverAssetId: string | null;
  @ApiProperty({ type: [String], maxItems: 100 }) declare downloadAssetIds: string[];
}
export class BlogPostDraftDto {
  @ApiProperty({ format: 'uuid', type: String }) declare sourceDocumentId: string;
  @ApiProperty({ minimum: 0, type: Number }) declare baseRevision: number;
  @ApiProperty({ type: BlogMetadataDto }) declare metadata: BlogMetadataDto;
}
export class BlogTagPostRevisionDto {
  @ApiProperty({ format: 'uuid', type: String }) declare id: string;
  @ApiProperty({ minimum: 1, type: 'integer' }) declare baseRevision: number;
}
export class BlogTagChangeDto {
  @ApiProperty({ maxLength: 100, pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$', type: String }) declare slug: string;
  @ApiProperty({ type: BlogTagDto, nullable: true }) declare replacement: BlogTagDto | null;
  @ApiProperty({ type: [BlogTagPostRevisionDto], minItems: 1, maxItems: 1000 }) declare posts: BlogTagPostRevisionDto[];
}
export class BlogPostRecordDto {
  @ApiProperty({ type: String }) declare id: string;
  @ApiProperty({ type: String, nullable: true }) declare sourceDocumentId: string | null;
  @ApiProperty({ type: Number }) declare revision: number;
  @ApiProperty({ type: BlogMetadataDto }) declare metadata: BlogMetadataDto;
  @ApiProperty({ type: String, nullable: true }) declare slug: string | null;
  @ApiProperty({ type: String, enum: ['unpublished', 'published', 'withdrawn'] }) declare status:
    | 'unpublished'
    | 'published'
    | 'withdrawn';
  @ApiProperty({ type: Number }) declare currentVersion: number;
  @ApiProperty({ type: String, nullable: true }) declare publishedAt: string | null;
  @ApiProperty({ type: String, nullable: true }) declare updatedAt: string | null;
}
export class BlogManagementPageDto {
  @ApiProperty({ type: [BlogPostRecordDto] }) declare items: BlogPostRecordDto[];
  @ApiProperty({ type: Number }) declare total: number;
  @ApiProperty({ type: String, nullable: true }) declare nextCursor: string | null;
}
export class BlogManagementTagDto extends BlogTagCountDto {
  @ApiProperty({ type: [String] }) declare names: string[];
}
export class BlogManagementTagPageDto {
  @ApiProperty({ type: [BlogManagementTagDto] }) declare items: BlogManagementTagDto[];
  @ApiProperty({ type: Number }) declare total: number;
  @ApiProperty({ type: String, nullable: true }) declare nextCursor: string | null;
}
export class BlogSitemapRangeDto {
  @ApiProperty({ type: String, nullable: true }) declare lower: string | null;
  @ApiProperty({ type: String, nullable: true }) declare upper: string | null;
}
export class BlogSitemapEntryDto {
  @ApiProperty({ type: String }) declare slug: string;
  @ApiProperty({ type: String }) declare updatedAt: string;
}
export class BlogSourceDto {
  @ApiProperty({ type: BlogPostRecordDto, nullable: true }) declare post: BlogPostRecordDto | null;
  @ApiProperty({ type: Number }) declare sourceRevision: number;
  @ApiProperty({ enum: ['active', 'trashed'], type: String }) declare sourceStatus: string;
  @ApiProperty({ type: String }) declare sourceTitle: string;
  @ApiProperty({ type: Number, nullable: true }) declare publishedSourceRevision: number | null;
  @ApiProperty({ type: String, nullable: true }) declare origin: string | null;
}
export class BlogSiteDraftDto {
  @ApiProperty({ type: String }) declare name: string;
  @ApiProperty({ type: String }) declare tagline: string;
  @ApiProperty({ type: String }) declare role: string;
  @ApiProperty({ type: String }) declare introduction: string;
  @ApiProperty({ type: 'object', additionalProperties: true }) declare about: EditorDocument;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) declare avatarAssetId: string | null;
  @ApiProperty({ type: [BlogLinkDto] }) declare links: BlogLinkDto[];
}
export class BlogSaveSiteDto {
  @ApiProperty({ minimum: 0, type: Number }) declare baseRevision: number;
  @ApiProperty({ type: BlogSiteDraftDto }) declare draft: BlogSiteDraftDto;
}
export class BlogSiteRecordDto {
  @ApiProperty({ type: String }) declare id: string;
  @ApiProperty({ type: Number }) declare revision: number;
  @ApiProperty({ type: BlogSiteDraftDto }) declare draft: BlogSiteDraftDto;
  @ApiProperty({ type: BlogSiteDto, nullable: true }) declare published: BlogSiteDto | null;
  @ApiProperty({ type: Number }) declare currentVersion: number;
}
export class BlogSiteConfigDto {
  @ApiProperty({ type: BlogSiteRecordDto, nullable: true }) declare site: BlogSiteRecordDto | null;
  @ApiProperty({ type: String, nullable: true }) declare origin: string | null;
}
export class BlogRevisionDto {
  @ApiProperty({ minimum: 1, type: Number }) declare baseRevision: number;
}
export class BlogPrepareDto extends BlogRevisionDto {
  @ApiProperty({ format: 'uuid', type: String }) declare postId: string;
  @ApiProperty({ minimum: 1, type: Number }) declare sourceRevision: number;
}
export class BlogPublicationDto {
  @ApiProperty({ format: 'uuid', type: String }) declare previewId: string;
  @ApiProperty({ format: 'uuid', type: String }) declare operationId: string;
}
export class BlogWithdrawalDto extends BlogRevisionDto {
  @ApiProperty({ format: 'uuid', type: String }) declare operationId: string;
}
export class BlogReceiptDto {
  @ApiProperty({ type: String }) declare ownerId: string;
  @ApiProperty({ type: Number }) declare revision: number;
  @ApiProperty({ type: Number }) declare version: number;
  @ApiProperty({ enum: ['published', 'withdrawn'], type: String }) declare status: string;
  @ApiProperty({ type: String, nullable: true }) declare url: string | null;
  @ApiProperty({ type: String, nullable: true }) declare publishedAt: string | null;
}
export class BlogWarningDto {
  @ApiProperty({ type: String }) declare blockId: string;
  @ApiProperty({ type: String }) declare message: string;
}
export class BlogPreviewResourceDto {
  @ApiProperty({ type: String }) declare assetId: string;
  @ApiProperty({ type: String, nullable: true }) declare key: string | null;
  @ApiProperty({ type: String }) declare role: string;
  @ApiProperty({ type: String }) declare filename: string;
  @ApiProperty({ type: String }) declare mimeType: string;
  @ApiProperty({ type: Number }) declare size: number;
}
export class BlogPreviewDto {
  @ApiProperty({ type: String }) declare id: string;
  @ApiProperty({ type: String }) declare ownerId: string;
  @ApiProperty({ enum: ['post', 'site'], type: String }) declare kind: string;
  @ApiProperty({ type: Number }) declare baseRevision: number;
  @ApiProperty({ type: Number, nullable: true }) declare sourceRevision: number | null;
  @ApiProperty({ type: Number }) declare version: number;
  @ApiProperty({ type: String }) declare expiresAt: string;
  @ApiProperty({ type: BlogPostDto, nullable: true }) declare article: BlogPostDto | null;
  @ApiProperty({ type: BlogSiteDto, nullable: true }) declare site: BlogSiteDto | null;
  @ApiProperty({ type: String, nullable: true }) declare previousHtml: string | null;
  @ApiProperty({ type: [BlogWarningDto] }) declare warnings: BlogWarningDto[];
  @ApiProperty({ type: [BlogPreviewResourceDto] }) declare resources: BlogPreviewResourceDto[];
}
export function toPublicSummary(value: BlogPostSummary): BlogPostSummaryDto {
  return {
    id: value.id,
    slug: value.slug,
    title: value.title,
    summary: value.summary,
    tags: value.tags.map(tag => ({ name: tag.name, slug: tag.slug })),
    pinned: value.pinned,
    cover: value.cover,
    publishedAt: value.publishedAt,
    updatedAt: value.updatedAt,
    readingMinutes: value.readingMinutes,
  };
}
export function toPublicPost(value: BlogPost): BlogPostDto {
  return {
    ...toPublicSummary(value),
    html: value.html,
    headings: value.headings.map(heading => ({ anchor: heading.anchor, title: heading.title, level: heading.level })),
    rendererVersion: value.rendererVersion,
  };
}
export function toPublicSite(value: BlogSite): BlogSiteDto {
  return {
    name: value.name,
    tagline: value.tagline,
    role: value.role,
    introduction: value.introduction,
    aboutHtml: value.aboutHtml,
    avatar: value.avatar,
    links: value.links.map(link => ({ label: link.label, url: link.url })),
    rendererVersion: value.rendererVersion,
  };
}
export function toPreviewDto(value: PreviewRecord, previousHtml: string | null): BlogPreviewDto {
  const cover = value.resources.find(
    resource => resource.assetId === value.metadata?.coverAssetId && resource.role === 'cover' && resource.key,
  );
  return {
    id: value.id,
    ownerId: value.ownerId,
    kind: value.kind,
    baseRevision: value.baseRevision,
    sourceRevision: value.source?.revision ?? null,
    version: value.version,
    expiresAt: value.expiresAt,
    article: value.metadata
      ? {
          id: value.ownerId,
          slug: value.metadata.slug,
          title: value.metadata.title,
          summary: value.metadata.summary,
          tags: value.metadata.tags,
          pinned: value.metadata.pinned,
          cover: cover ? `/media/${value.ownerId}/${value.version}/${cover.key}` : null,
          publishedAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          readingMinutes: value.projection.readingMinutes,
          html: value.projection.html,
          headings: value.projection.headings,
          rendererVersion: value.projection.rendererVersion,
        }
      : null,
    site: value.site,
    previousHtml,
    warnings: value.projection.warnings,
    resources: value.resources.map(resource => ({ ...resource })),
  };
}
