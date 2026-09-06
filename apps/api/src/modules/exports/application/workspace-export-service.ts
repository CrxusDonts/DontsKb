import { createHash } from 'node:crypto';

import { extractAssetReferences, toMarkdown, type ConversionWarning, type EditorBlock } from '@dontskb/editor';
import type { ActorContext, DocumentId } from '@dontskb/shared';
import { strToU8, zipSync } from 'fflate';

import type { AssetService } from '../../assets/application/asset-service';
import { assetExportPath, documentExportPath, relativeAssetHref } from './export-paths';
import type { ExportDocument, ExportWarning, WorkspaceExport, WorkspaceExportReader } from './workspace-export-port';

export const MAX_EXPORT_UNCOMPRESSED_BYTES = 256 * 1024 * 1024;

export class ExportTooLargeError extends Error {
  constructor(readonly maximumBytes = MAX_EXPORT_UNCOMPRESSED_BYTES) {
    super(`Workspace export exceeds the ${maximumBytes} byte uncompressed limit.`);
  }
}

export class ExportAssetMissingError extends Error {
  constructor(readonly assetId: string) {
    super(`Referenced asset ${assetId} could not be read.`);
  }
}

export class ExportAssetIntegrityError extends Error {
  constructor(readonly assetId: string) {
    super(`Referenced asset ${assetId} does not match its stored size or SHA-256 metadata.`);
  }
}

export class ExportContentVersionError extends Error {
  constructor(readonly documentId: string, readonly version: number) {
    super(`Document ${documentId} uses unsupported content schema version ${version}.`);
  }
}

type ExportOptions = {
  now?: () => Date;
  maximumBytes?: number;
};

type ManifestAsset = {
  id: string;
  originalFilename: string;
  path: string;
  size: number;
  sha256: string;
};

type ManifestDocument = {
  id: DocumentId;
  title: string;
  parentId: DocumentId | null;
  sortOrder: string;
  status: 'active' | 'trashed';
  revision: number;
  contentSchemaVersion: number;
  tags: readonly string[];
  path: string;
  warnings: readonly ConversionWarning[];
};

function escapeMarkdownText(value: string): string {
  return value
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\\/g, '\\\\')
    .replace(/([\[\]*_`])/g, '\\$1')
    .trim();
}

function readmeFor(documents: readonly ManifestDocument[], warnings: readonly ExportWarning[]): string {
  const lines = [
    '# DontsKb Markdown 导出',
    '',
    '此归档包含服务器已保存的当前文档内容及其引用的附件。',
    '本地草稿、未完成上传、凭据、搜索索引和文档历史不在导出范围内。',
    '',
    '## 文档',
    '',
  ];
  const byId = new Map(documents.map(document => [document.id, document]));
  if (documents.length === 0) lines.push('_没有已保存的文档。_');
  for (const document of documents) {
    let depth = 0;
    let parentId = document.parentId;
    const visited = new Set<DocumentId>([document.id]);
    while (parentId !== null && byId.has(parentId) && !visited.has(parentId)) {
      visited.add(parentId);
      depth += 1;
      parentId = byId.get(parentId)!.parentId;
    }
    const parent = document.parentId === null ? '根页面' : `父页面 ${document.parentId}`;
    lines.push(`${'  '.repeat(depth)}- [${escapeMarkdownText(document.title)}](${document.path}) — ${document.status}；${parent}；修订 ${document.revision}`);
  }
  lines.push('', '## 转换告警', '');
  if (warnings.length === 0) lines.push('_无。_');
  for (const warning of warnings) {
    lines.push(`- ${warning.documentId}: ${warning.code} at ${escapeMarkdownText(warning.path)} — ${escapeMarkdownText(warning.message)}`);
  }
  return `${lines.join('\n')}\n`;
}

function orderDocuments(snapshot: readonly ExportDocument[]): ExportDocument[] {
  const byId = new Map(snapshot.map(document => [document.id, document]));
  const children = new Map<DocumentId | null, ExportDocument[]>();
  for (const document of snapshot) {
    const parentId = document.parentId !== null && byId.has(document.parentId) ? document.parentId : null;
    const siblings = children.get(parentId) ?? [];
    siblings.push(document);
    children.set(parentId, siblings);
  }
  const compare = (left: ExportDocument, right: ExportDocument) =>
    left.sortOrder === right.sortOrder ? left.id.localeCompare(right.id) : left.sortOrder < right.sortOrder ? -1 : 1;
  for (const siblings of children.values()) siblings.sort(compare);
  const ordered: ExportDocument[] = [];
  const visited = new Set<DocumentId>();
  const visit = (document: ExportDocument): void => {
    if (visited.has(document.id)) return;
    visited.add(document.id);
    ordered.push(document);
    for (const child of children.get(document.id) ?? []) visit(child);
  };
  for (const root of children.get(null) ?? []) visit(root);
  for (const document of [...snapshot].sort(compare)) visit(document);
  return ordered;
}

function portableLinkWarnings(node: EditorBlock, documentPaths: ReadonlyMap<DocumentId, string>, path = 'document'): ConversionWarning[] {
  const warnings: ConversionWarning[] = [];
  if (node.type === 'internalLink') {
    const targetDocumentId = String(node.attrs?.targetDocumentId) as DocumentId;
    if (!documentPaths.has(targetDocumentId)) {
      warnings.push({
        code: 'LOSSY_FORMAT',
        path,
        message: `Internal link target ${targetDocumentId} is not included; its label is preserved.`,
      });
    }
    if (node.attrs?.targetBlockId !== null) {
      warnings.push({
        code: 'LOSSY_FORMAT',
        path,
        message: 'Block address is omitted because Markdown cannot preserve application block identity; the document link is preserved.',
      });
    }
  }
  for (const [index, child] of (node.content ?? []).entries()) {
    warnings.push(...portableLinkWarnings(child, documentPaths, `${path}.content[${index}]`));
  }
  return warnings;
}

export class WorkspaceExportService {
  private readonly now: () => Date;
  private readonly maximumBytes: number;

  constructor(
    private readonly reader: WorkspaceExportReader,
    private readonly assets: Pick<AssetService, 'download'>,
    options: ExportOptions = {},
  ) {
    this.now = options.now ?? (() => new Date());
    this.maximumBytes = options.maximumBytes ?? MAX_EXPORT_UNCOMPRESSED_BYTES;
  }

  async create(actor: ActorContext): Promise<WorkspaceExport> {
    const createdAt = this.now();
    const documents = orderDocuments(await this.reader.readSnapshot(actor.workspaceId));
    const entries: Record<string, Uint8Array> = {};
    let retainedBytes = 0;
    const retain = (path: string, bytes: Uint8Array): void => {
      if (bytes.byteLength > this.maximumBytes - retainedBytes) {
        throw new ExportTooLargeError(this.maximumBytes);
      }
      entries[path] = bytes;
      retainedBytes += bytes.byteLength;
    };

    const referencedAssetIds = [...new Set(documents.flatMap(document =>
      extractAssetReferences(document.content).map(reference => reference.assetId),
    ))].sort();
    const assetPaths = new Map<string, string>();
    const manifestAssets: ManifestAsset[] = [];
    for (const assetId of referencedAssetIds) {
      let download: Awaited<ReturnType<AssetService['download']>>;
      try {
        download = await this.assets.download(actor, assetId);
      } catch {
        throw new ExportAssetMissingError(assetId);
      }
      const actualHash = createHash('sha256').update(download.bytes).digest('hex');
      if (download.asset.size !== download.bytes.byteLength || download.asset.sha256 !== actualHash) {
        throw new ExportAssetIntegrityError(assetId);
      }
      const path = assetExportPath(assetId, download.asset.filename);
      retain(path, download.bytes);
      assetPaths.set(assetId, path);
      manifestAssets.push({
        id: assetId,
        originalFilename: download.asset.filename,
        path,
        size: download.asset.size,
        sha256: download.asset.sha256,
      });
    }

    const documentPaths = new Map(documents.map(document => [document.id, documentExportPath(document.id)]));
    const allWarnings: ExportWarning[] = [];
    const manifestDocuments: ManifestDocument[] = [];
    for (const document of documents) {
      const converted = toMarkdown(document.content, {
        assetHref: assetId => {
          const path = assetPaths.get(assetId);
          return path === undefined ? `/missing-asset/${assetId}` : relativeAssetHref(path);
        },
        documentHref: targetId => {
          const path = documentPaths.get(targetId as DocumentId);
          return path === undefined ? `/missing-document/${targetId}` : `./${targetId}.md`;
        },
      });
      const documentWarnings = [...converted.warnings, ...portableLinkWarnings(document.content, documentPaths)];
      const warnings = documentWarnings.map(warning => ({ ...warning, documentId: document.id }));
      allWarnings.push(...warnings);
      const markdown = `# ${escapeMarkdownText(document.title)}\n\n${converted.markdown}${converted.markdown.endsWith('\n') ? '' : '\n'}`;
      const path = documentExportPath(document.id);
      retain(path, strToU8(markdown));
      manifestDocuments.push({
        id: document.id,
        title: document.title,
        parentId: document.parentId,
        sortOrder: document.sortOrder,
        status: document.status,
        revision: document.revision,
        contentSchemaVersion: document.contentSchemaVersion,
        tags: document.tags,
        path,
        warnings: documentWarnings,
      });
    }

    retain('README.md', strToU8(readmeFor(manifestDocuments, allWarnings)));
    retain('manifest.json', strToU8(`${JSON.stringify({
      formatVersion: 1,
      createdAt: createdAt.toISOString(),
      documents: manifestDocuments,
      assets: manifestAssets,
      warnings: allWarnings,
    }, null, 2)}\n`));

    return {
      filename: `dontskb-export-${createdAt.toISOString().slice(0, 10)}.zip`,
      bytes: zipSync(entries, { level: 0 }),
    };
  }
}
