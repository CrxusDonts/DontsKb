import type { EditorDocument } from '@dontskb/editor';

export const BLOG_RENDERER_VERSION = 1;
export interface BlogResource {
  key: string;
  path: string;
  filename: string;
  mimeType: string;
  size: number;
}
export interface BlogHeading {
  anchor: string;
  title: string;
  level: number;
}
export interface BlogProjection {
  rendererVersion: number;
  html: string;
  text: string;
  headings: BlogHeading[];
  anchors: Record<string, string>;
  resources: BlogResource[];
  warnings: { blockId: string; message: string }[];
  readingMinutes: number;
}
export interface ProjectBlogInput {
  content: EditorDocument;
  contentSchemaVersion: number;
  appOrigin: string;
  resolveLink: (documentId: string, blockId: string | null) => string | null;
  resolveAsset: (assetId: string, purpose: 'image' | 'download') => BlogResource | null;
  downloadAssetIds?: readonly string[];
}
export interface BlogTag {
  name: string;
  slug: string;
}
export interface BlogPostMetadata {
  title: string;
  slug: string;
  summary: string;
  tags: BlogTag[];
  pinned: boolean;
  coverAssetId: string | null;
  downloadAssetIds: string[];
}
export interface BlogSite {
  name: string;
  tagline: string;
  role: string;
  introduction: string;
  aboutHtml: string;
  avatar: string | null;
  links: { label: string; url: string }[];
  rendererVersion: number;
}
export interface BlogPostSummary {
  id: string;
  slug: string;
  title: string;
  summary: string;
  tags: BlogTag[];
  pinned: boolean;
  cover: string | null;
  publishedAt: string;
  updatedAt: string;
  readingMinutes: number;
}
export interface BlogPost extends BlogPostSummary {
  html: string;
  headings: BlogHeading[];
  rendererVersion: number;
}
export interface BlogPage {
  items: BlogPostSummary[];
  page: number;
  total: number;
}
