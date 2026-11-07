import { createHash } from 'node:crypto';
import type { JavaClient, JavaSchemas } from '@dontskb/sdk/java';
import { normalizeBaseUrl } from './config.js';
import { contentEditComponents } from './java-content-schema.generated.js';

export type ContentPlan = JavaSchemas['ContentEditPlan'];
type Preview = JavaSchemas['ContentEditPreview'];
export interface JavaPreparedEdit {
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
const schemas: Record<string, unknown> = contentEditComponents.schemas;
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
function matches(value: unknown, definition: unknown, depth = 0): boolean {
  if (depth > 512 || !object(definition)) return false;
  if (typeof definition.$ref === 'string') return matches(value, schemas[definition.$ref.slice(21)], depth + 1);
  for (const kind of ['oneOf', 'anyOf'] as const) {
    if (Array.isArray(definition[kind])) {
      const count = definition[kind].filter(child => matches(value, child, depth + 1)).length;
      if (kind === 'oneOf' ? count !== 1 : count < 1) return false;
    }
  }
  if (Array.isArray(definition.allOf) && !definition.allOf.every(child => matches(value, child, depth + 1)))
    return false;
  if ('const' in definition && definition.const !== value) return false;
  if (Array.isArray(definition.enum) && !definition.enum.includes(value)) return false;
  if (definition.type) {
    const types = Array.isArray(definition.type) ? definition.type : [definition.type];
    if (
      !types.some(type =>
        type === 'null'
          ? value === null
          : type === 'array'
            ? Array.isArray(value)
            : type === 'object'
              ? object(value)
              : type === 'integer'
                ? Number.isSafeInteger(value)
                : typeof value === type,
      )
    )
      return false;
  }
  if (typeof value === 'string') {
    const length = [...value].length;
    if (typeof definition.minLength === 'number' && length < definition.minLength) return false;
    if (typeof definition.maxLength === 'number' && length > definition.maxLength) return false;
    if (typeof definition.pattern === 'string' && !new RegExp(definition.pattern).test(value)) return false;
    if (definition.format === 'uuid' && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value))
      return false;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return false;
    if (typeof definition.minimum === 'number' && value < definition.minimum) return false;
    if (typeof definition.maximum === 'number' && value > definition.maximum) return false;
  }
  if (Array.isArray(value)) {
    if (typeof definition.minItems === 'number' && value.length < definition.minItems) return false;
    if (typeof definition.maxItems === 'number' && value.length > definition.maxItems) return false;
    if (definition.items && !value.every(item => matches(item, definition.items, depth + 1))) return false;
  }
  if (object(value)) {
    if (
      Array.isArray(definition.required) &&
      !definition.required.every(key => typeof key === 'string' && Object.hasOwn(value, key))
    )
      return false;
    const properties = object(definition.properties) ? definition.properties : {};
    for (const [key, child] of Object.entries(value)) {
      if (Object.hasOwn(properties, key)) {
        if (!matches(child, properties[key], depth + 1)) return false;
      } else if (definition.additionalProperties === false) return false;
      else if (object(definition.additionalProperties) && !matches(child, definition.additionalProperties, depth + 1))
        return false;
    }
  }
  return true;
}
export function validatePlan(value: unknown): ContentPlan {
  if (Buffer.byteLength(JSON.stringify(value) ?? '', 'utf8') > 8 * 1024 * 1024) throw new Error('计划最多8MiB。');
  if (!matches(value, schemas.ContentEditPlan))
    throw new Error('计划不符合公开 ContentEditPlan schema；请运行 schema edits。');
  const plan = structuredClone(value) as ContentPlan;
  if (!plan.operations.length && plan.title === undefined) throw new Error('计划需要至少一个操作或标题变更。');
  return plan;
}
function previewFor(value: unknown, documentId: string, plan: ContentPlan): Preview {
  if (!matches(value, schemas.ContentEditPreview)) throw new Error('服务器预览不符合公开 schema。');
  const preview = value as Preview;
  if (
    preview.documentId !== documentId ||
    preview.baseRevision !== plan.baseRevision ||
    preview.operationId !== plan.operationId
  )
    throw new Error('预览与计划不一致。');
  return structuredClone(preview);
}
export function makePrepared(
  origin: string,
  userId: string,
  documentId: string,
  rawPlan: unknown,
  rawPreview: unknown,
): JavaPreparedEdit {
  const plan = validatePlan(rawPlan),
    preview = previewFor(rawPreview, documentId, plan);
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
export function loadPrepared(value: unknown): JavaPreparedEdit {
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
  const { checksum, ...payload } = value;
  if (sha(payload) !== checksum || normalizeBaseUrl(value.origin) !== value.origin)
    throw new Error('prepared 文件已修改或 origin 无效；请重新 prepare。');
  const prepared = makePrepared(value.origin, value.userId, value.documentId, value.plan, value.preview);
  if (prepared.digest !== value.digest || prepared.checksum !== checksum) throw new Error('prepared 摘要不匹配。');
  return structuredClone(prepared);
}
export async function verifyBinding(client: JavaClient, origin: string, prepared: JavaPreparedEdit): Promise<void> {
  if (normalizeBaseUrl(origin) !== prepared.origin) throw new Error('prepared 文件属于其他服务器。');
  if ((await client.auth.me()).id !== prepared.userId) throw new Error('prepared 文件属于其他账号。');
}
export function editSchema() {
  return {
    protocol: 'java-content-edits-v1',
    plan: { $ref: '#/components/schemas/ContentEditPlan' },
    commit: { $ref: '#/components/schemas/ContentEditCommitRequest' },
    components: contentEditComponents,
  };
}
export async function prepareMedia(
  client: JavaClient,
  documentId: string,
  blockId: string,
  ids: { assetId?: string; sourceAssetId?: string; previewAssetId?: string },
): Promise<ContentPlan> {
  const block = await client.content.block(documentId, blockId);
  const node = structuredClone(block.node);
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
