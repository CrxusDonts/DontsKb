import { createHash } from 'node:crypto';
import type { Client, ApiSchemas } from '@dontskb/sdk';
import { previewFor, validatePlan } from './edit-schema.js';
import { normalizeBaseUrl } from './errors.js';

type ContentPlan = ApiSchemas['ContentEditPlan'];
type Preview = ApiSchemas['ContentEditPreview'];
interface PreparedEdit {
  protocol: 'java-content-edits-v1';
  version: 1;
  origin: string;
  userId: string;
  documentId: string;
  plan: ContentPlan;
  digest: string;
  preview: Preview;
  checksum: string;
}
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const sha = (value: unknown) => createHash('sha256').update(canonical(value)).digest('hex');
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (object(value))
    return `{${Object.keys(value)
      .sort()
      .map(key => `${JSON.stringify(key)}:${canonical(value[key])}`)
      .join(',')}}`;
  return JSON.stringify(value);
}
export function makePrepared(
  origin: string,
  userId: string,
  documentId: string,
  plan: ContentPlan,
  rawPreview: unknown,
): PreparedEdit {
  const preview = previewFor(rawPreview, documentId, plan);
  const value = {
    protocol: 'java-content-edits-v1' as const,
    version: 1 as const,
    origin: normalizeBaseUrl(origin),
    userId,
    documentId,
    plan,
    digest: preview.digest,
    preview,
  };
  return { ...value, checksum: sha(value) };
}
export function loadPrepared(value: unknown): PreparedEdit {
  const keys = ['protocol', 'version', 'origin', 'userId', 'documentId', 'plan', 'digest', 'preview', 'checksum'];
  if (
    !object(value) ||
    Object.keys(value).length !== keys.length ||
    !keys.every(key => Object.hasOwn(value, key)) ||
    value.protocol !== 'java-content-edits-v1' ||
    value.version !== 1 ||
    typeof value.origin !== 'string' ||
    typeof value.userId !== 'string' ||
    !value.userId ||
    typeof value.documentId !== 'string' ||
    !value.documentId ||
    typeof value.digest !== 'string' ||
    !/^[a-f0-9]{64}$/.test(value.digest) ||
    typeof value.checksum !== 'string' ||
    !/^[a-f0-9]{64}$/.test(value.checksum)
  )
    throw new Error('无效 prepared 文件。');
  const plan = validatePlan(value.plan);
  const prepared = makePrepared(value.origin, value.userId, value.documentId, plan, value.preview);
  if (prepared.origin !== value.origin || prepared.digest !== value.digest || prepared.checksum !== value.checksum)
    throw new Error('prepared 文件与原预览不一致，请重新 prepare。');
  return prepared;
}
export async function verifyBinding(client: Client, origin: string, prepared: PreparedEdit): Promise<void> {
  if (normalizeBaseUrl(origin) !== prepared.origin) throw new Error('prepared 文件属于其他服务器。');
  if ((await client.auth.me()).id !== prepared.userId) throw new Error('prepared 文件属于其他账号。');
}
export async function prepareMedia(
  client: Client,
  documentId: string,
  blockId: string,
  ids: { assetId?: string; sourceAssetId?: string; previewAssetId?: string },
): Promise<ContentPlan> {
  const block = await client.content.block(documentId, blockId);
  const node = block.node;
  let attributes: Record<string, unknown>;
  if (node.type === 'diagram') {
    if (ids.assetId || !ids.sourceAssetId || !ids.previewAssetId)
      throw new Error('图表需要 --source-asset-id 与 --preview-asset-id。');
    const source = await client.assets.metadata(ids.sourceAssetId),
      preview = await client.assets.metadata(ids.previewAssetId);
    if (preview.contentType !== 'image/png') throw new Error('图表预览必须是 PNG 资源。');
    attributes = { sourceAssetId: source.id, previewAssetId: preview.id };
  } else {
    if (
      !['assetImage', 'attachment', 'htmlEmbed'].includes(node.type) ||
      !ids.assetId ||
      ids.sourceAssetId ||
      ids.previewAssetId
    )
      throw new Error('目标应为图片、附件或 HTML 块，并提供一个 --asset-id。');
    const asset = await client.assets.metadata(ids.assetId);
    if (node.type === 'assetImage' && !asset.contentType.startsWith('image/')) throw new Error('图片块需要图片资源。');
    if (node.type === 'htmlEmbed' && asset.contentType !== 'text/html') throw new Error('HTML 块需要 text/html 资源。');
    attributes = { assetId: asset.id, filename: asset.fileName, mimeType: asset.contentType, size: asset.size };
  }
  // set_attributes merges this exact resource patch, preserving identity and presentation attrs.
  return validatePlan({
    operationId: crypto.randomUUID(),
    baseRevision: block.revision,
    operations: [{ type: 'set_attributes', blockId, attributes }],
  });
}
