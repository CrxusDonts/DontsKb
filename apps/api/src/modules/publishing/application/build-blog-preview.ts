import { randomUUID } from 'node:crypto';
import { BlogContentError, type BlogProjection, type BlogResource, projectBlogContent } from '@dontskb/blog-content';
import { type EditorBlock, extractAssetReferences, extractInternalDocumentLinks } from '@dontskb/editor';
import type { ActorContext } from '@dontskb/shared';
import {
  type LinkDependency,
  type PostRecord,
  type PreviewRecord,
  PublishingError,
  type ResourceBinding,
  type SiteRecord,
} from '../domain/blog';
import type { PublishingTransaction } from './publishing-port';

async function resourceBindings(tx: PublishingTransaction, ids: string[]): Promise<ResourceBinding[]> {
  const resources: ResourceBinding[] = [];
  for (const id of new Set(ids)) {
    const asset = await tx.asset(id);
    if (!asset || asset.status !== 'active') throw new PublishingError('CONFLICT', '引用资源缺失或已不可用。');
    resources.push({
      assetId: id,
      key: null,
      role: 'retained',
      filename: asset.filename,
      mimeType: asset.mimeType,
      size: asset.size,
    });
  }
  return resources;
}
function publishResource(
  resources: ResourceBinding[],
  id: string,
  role: ResourceBinding['role'],
  ownerId: string,
  version: number,
): BlogResource | null {
  let binding = resources.find(resource => resource.assetId === id && resource.role === role);
  if (!binding) {
    const original = resources.find(resource => resource.assetId === id);
    if (!original) return null;
    binding = { ...original, key: randomUUID(), role };
    resources.push(binding);
  }
  if (!binding) return null;
  binding.key ??= randomUUID();
  if (binding.role === 'retained') binding.role = role;
  return {
    key: binding.key,
    path: `/media/${ownerId}/${version}/${binding.key}`,
    filename: binding.filename,
    mimeType: binding.mimeType,
    size: binding.size,
  };
}
function convert(operation: () => BlogProjection): BlogProjection {
  try {
    return operation();
  } catch (error) {
    if (error instanceof BlogContentError)
      throw new PublishingError(
        'CONTENT_UNSUPPORTED',
        `${error.message}${error.blockId ? `（区块 ${error.blockId}）` : ''}`,
      );
    throw error;
  }
}
function validateMetadata(node: EditorBlock, resources: ResourceBinding[]): void {
  if (['assetImage', 'attachment', 'htmlEmbed'].includes(node.type)) {
    const attrs = node.attrs ?? {};
    const asset = resources.find(resource => resource.assetId === attrs.assetId);
    if (!asset || asset.filename !== attrs.filename || asset.mimeType !== attrs.mimeType || asset.size !== attrs.size)
      throw new PublishingError('CONFLICT', '正文资源信息不一致，请修复后重新预览。');
  }
  for (const child of node.content ?? []) validateMetadata(child, resources);
}
export async function buildPostPreview(
  tx: PublishingTransaction,
  actor: ActorContext,
  post: PostRecord,
  sourceRevision: number,
  appOrigin: string,
): Promise<PreviewRecord> {
  const source = post.sourceDocumentId ? await tx.source(post.sourceDocumentId) : null;
  if (!source || source.status !== 'active' || source.revision !== sourceRevision)
    throw new PublishingError('CONFLICT', '来源文章尚未保存或已变化，请重新预览。');
  const sourceIds = extractAssetReferences(source.content).map(resource => resource.assetId);
  const attachmentIds: string[] = [];
  function attachments(node: EditorBlock) {
    if (node.type === 'attachment' && typeof node.attrs?.assetId === 'string') attachmentIds.push(node.attrs.assetId);
    for (const child of node.content ?? []) attachments(child);
  }
  attachments(source.content);
  if (post.metadata.downloadAssetIds.some(id => !attachmentIds.includes(id)))
    throw new PublishingError('INVALID_INPUT', '下载资源必须属于当前文章。');
  const resources = await resourceBindings(tx, [
    ...sourceIds,
    ...(post.metadata.coverAssetId ? [post.metadata.coverAssetId] : []),
  ]);
  validateMetadata(source.content, resources);
  const version = post.currentVersion + 1;
  const links: LinkDependency[] = [];
  const targets = new Map<string, { slug: string; anchors: Record<string, string> }>();
  for (const id of new Set(
    extractInternalDocumentLinks(source.content, { appOrigin }).map(link => link.targetDocumentId),
  )) {
    if (id === source.id) continue;
    const target = await tx.postForSource(id);
    const visible = target?.status === 'published' ? target : null;
    links.push({ documentId: id, postId: visible?.id ?? null, revision: visible?.revision ?? null });
    if (visible?.slug) {
      const snapshot = await tx.version(visible.id, visible.currentVersion);
      if (snapshot) targets.set(id, { slug: visible.slug, anchors: snapshot.projection.anchors });
    }
  }
  const resolveAsset = (id: string, purpose: 'image' | 'download') =>
    publishResource(resources, id, purpose, post.id, version);
  const resolveLink = (id: string, block: string | null, ownAnchors: Record<string, string> = {}) => {
    const target = id === source.id ? { slug: post.metadata.slug, anchors: ownAnchors } : targets.get(id);
    if (!target) return null;
    return `/blog/${target.slug}${block && target.anchors[block] ? `#${target.anchors[block]}` : ''}`;
  };
  const options = {
    content: source.content,
    contentSchemaVersion: source.contentSchemaVersion,
    appOrigin,
    resolveAsset,
    downloadAssetIds: post.metadata.downloadAssetIds,
  };
  const initial = convert(() => projectBlogContent({ ...options, resolveLink: (id, block) => resolveLink(id, block) }));
  const projection = convert(() =>
    projectBlogContent({ ...options, resolveLink: (id, block) => resolveLink(id, block, initial.anchors) }),
  );
  if (post.metadata.coverAssetId) {
    const cover = publishResource(resources, post.metadata.coverAssetId, 'cover', post.id, version);
    if (!cover || !/^image\/(png|jpeg|gif|webp|avif)$/.test(cover.mimeType))
      throw new PublishingError('INVALID_INPUT', '封面必须是可展示的图片。');
  }
  return {
    id: randomUUID(),
    workspaceId: actor.workspaceId,
    actorId: actor.userId,
    kind: 'post',
    ownerId: post.id,
    baseRevision: post.revision,
    source,
    metadata: structuredClone(post.metadata),
    siteDraft: null,
    site: null,
    projection,
    resources,
    links,
    version,
    expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    committed: false,
  };
}
export async function buildSitePreview(
  tx: PublishingTransaction,
  actor: ActorContext,
  site: SiteRecord,
  appOrigin: string,
): Promise<PreviewRecord> {
  const version = site.currentVersion + 1;
  const resources = await resourceBindings(tx, site.draft.avatarAssetId ? [site.draft.avatarAssetId] : []);
  const allowed = new Set([
    'doc',
    'paragraph',
    'text',
    'heading',
    'hardBreak',
    'bulletList',
    'orderedList',
    'listItem',
  ]);
  function check(node: EditorBlock) {
    if (!allowed.has(node.type)) throw new PublishingError('INVALID_INPUT', '关于页只支持段落、标题、列表和链接。');
    for (const child of node.content ?? []) check(child);
  }
  check(site.draft.about);
  const projection = convert(() =>
    projectBlogContent({
      content: site.draft.about,
      contentSchemaVersion: 8,
      appOrigin,
      resolveLink: () => null,
      resolveAsset: () => null,
    }),
  );
  const avatar = site.draft.avatarAssetId
    ? publishResource(resources, site.draft.avatarAssetId, 'avatar', site.id, version)
    : null;
  if (avatar && !/^image\/(png|jpeg|gif|webp|avif)$/.test(avatar.mimeType))
    throw new PublishingError('INVALID_INPUT', '头像必须是可展示的图片。');
  const { name, tagline, role, introduction, links } = site.draft;
  return {
    id: randomUUID(),
    workspaceId: actor.workspaceId,
    actorId: actor.userId,
    kind: 'site',
    ownerId: site.id,
    baseRevision: site.revision,
    source: null,
    metadata: null,
    siteDraft: structuredClone(site.draft),
    site: {
      name,
      tagline,
      role,
      introduction,
      links,
      aboutHtml: projection.html,
      avatar: avatar?.path ?? null,
      rendererVersion: projection.rendererVersion,
    },
    projection,
    resources,
    links: [],
    version,
    expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    committed: false,
  };
}
