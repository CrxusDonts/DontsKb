import { createHash } from 'node:crypto';

import { extractAssetReferences, toMarkdown, type ConversionWarning, type EditorBlock } from '@dontskb/editor';
import { orderDocumentSiblings, type ActorContext, type DocumentId } from '@dontskb/shared';
import { strToU8, zipSync } from 'fflate';

import type { AssetService } from '../../assets/application/asset-service';
import { assetExportPath, documentExportPath, relativeAssetHref } from './export-paths';
import type {
  ExportDocument,
  ExportSelection,
  ExportWarning,
  WorkspaceExport,
  WorkspaceExportReader,
} from './workspace-export-port';

export const MAX_EXPORT_UNCOMPRESSED_BYTES = 20 * 1024 * 1024;
export const MAX_EXPORT_MARKDOWN_BYTES = 8 * 1024 * 1024;
export const MAX_EXPORT_DOCUMENTS = 100;
export const MAX_EXPORT_ASSETS = 100;
export const MAX_EXPORT_ARCHIVE_ENTRIES = 300;

export class ExportTooLargeError extends Error {
  constructor(
    readonly maximumBytes = MAX_EXPORT_UNCOMPRESSED_BYTES,
    detail = `导出归档超过 ${maximumBytes} 字节上限。`,
  ) {
    super(detail);
  }
}

export class ExportSelectionUnavailableError extends Error {
  constructor() {
    super('One or more selected documents are unavailable.');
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
  constructor(
    readonly documentId: string,
    readonly version: number,
  ) {
    super(`Document ${documentId} uses unsupported content schema version ${version}.`);
  }
}

type ExportOptions = {
  appOrigin: string;
  now?: () => Date;
  maximumBytes?: number;
  maximumMarkdownBytes?: number;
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
  manualSortOrder: boolean;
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
    lines.push(
      `${'  '.repeat(depth)}- [${escapeMarkdownText(document.title)}](${document.path}) — ${document.status}；${parent}；修订 ${document.revision}`,
    );
  }
  lines.push('', '## 转换告警', '');
  if (warnings.length === 0) lines.push('_无。_');
  for (const warning of warnings) {
    lines.push(
      `- ${warning.documentId}: ${warning.code} at ${escapeMarkdownText(warning.path)} — ${escapeMarkdownText(warning.message)}`,
    );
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
  for (const [parentId, siblings] of children) {
    children.set(parentId, orderDocumentSiblings(siblings));
  }
  const ordered: ExportDocument[] = [];
  const visited = new Set<DocumentId>();
  const visit = (document: ExportDocument): void => {
    if (visited.has(document.id)) return;
    visited.add(document.id);
    ordered.push(document);
    for (const child of children.get(document.id) ?? []) visit(child);
  };
  for (const root of children.get(null) ?? []) visit(root);
  for (const document of orderDocumentSiblings(snapshot)) visit(document);
  return ordered;
}

function normalizeHierarchy(snapshot: readonly ExportDocument[]): {
  documents: ExportDocument[];
  warnings: ReadonlyMap<DocumentId, readonly ConversionWarning[]>;
} {
  const byId = new Map(snapshot.map(document => [document.id, document]));
  const parents = new Map<DocumentId, DocumentId | null>();
  const warnings = new Map<DocumentId, ConversionWarning[]>();
  const warn = (documentId: DocumentId, message: string): void => {
    const documentWarnings = warnings.get(documentId) ?? [];
    documentWarnings.push({ code: 'LOSSY_FORMAT', path: 'document.parentId', message });
    warnings.set(documentId, documentWarnings);
  };

  for (const document of snapshot) {
    if (document.parentId === null) {
      parents.set(document.id, null);
    } else if (!byId.has(document.parentId)) {
      parents.set(document.id, null);
      warn(
        document.id,
        `Parent ${document.parentId} is outside the export selection; the document is exported as a root.`,
      );
    } else if (document.parentId === document.id) {
      parents.set(document.id, null);
      warn(document.id, 'Self-parent hierarchy was removed from the export.');
    } else {
      parents.set(document.id, document.parentId);
    }
  }

  for (const startId of [...byId.keys()].sort()) {
    const path: DocumentId[] = [];
    const positions = new Map<DocumentId, number>();
    let current: DocumentId | null = startId;
    while (current !== null) {
      const cycleStart = positions.get(current);
      if (cycleStart !== undefined) {
        const breakId = [...path.slice(cycleStart)].sort()[0]!;
        parents.set(breakId, null);
        warn(breakId, 'Cyclic hierarchy was removed from the export.');
        break;
      }
      positions.set(current, path.length);
      path.push(current);
      current = parents.get(current) ?? null;
    }
  }

  return {
    documents: snapshot.map(document => ({ ...document, parentId: parents.get(document.id) ?? null })),
    warnings,
  };
}

function portableLinkWarnings(
  node: EditorBlock,
  documentPaths: ReadonlyMap<DocumentId, string>,
  path = 'document',
): ConversionWarning[] {
  const warnings: ConversionWarning[] = [];
  if (node.type === 'internalLink') {
    const targetDocumentId = String(node.attrs?.targetDocumentId) as DocumentId;
    const targetIncluded = documentPaths.has(targetDocumentId);
    if (!targetIncluded) {
      warnings.push({
        code: 'LOSSY_FORMAT',
        path,
        message: `Internal link target ${targetDocumentId} is not included; the link points to the original site.`,
      });
    }
    if (targetIncluded && node.attrs?.targetBlockId !== null) {
      warnings.push({
        code: 'LOSSY_FORMAT',
        path,
        message:
          'Block address is omitted because Markdown cannot preserve application block identity; the document link is preserved.',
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
  private readonly maximumMarkdownBytes: number;
  private readonly appOrigin: string;

  constructor(
    private readonly reader: WorkspaceExportReader,
    private readonly assets: Pick<AssetService, 'download'>,
    options: ExportOptions,
  ) {
    this.now = options.now ?? (() => new Date());
    this.maximumBytes = options.maximumBytes ?? MAX_EXPORT_UNCOMPRESSED_BYTES;
    this.maximumMarkdownBytes = options.maximumMarkdownBytes ?? MAX_EXPORT_MARKDOWN_BYTES;
    this.appOrigin = options.appOrigin;
  }

  async create(actor: ActorContext, selection: ExportSelection): Promise<WorkspaceExport> {
    const createdAt = this.now();
    const hierarchy = normalizeHierarchy(await this.reader.readSnapshot(actor.workspaceId, selection));
    if (hierarchy.documents.length > MAX_EXPORT_DOCUMENTS) {
      throw new ExportTooLargeError(this.maximumBytes, `导出页面超过 ${MAX_EXPORT_DOCUMENTS} 个上限。`);
    }
    const documents = orderDocuments(hierarchy.documents);
    const entries: Record<string, Uint8Array> = {};
    let retainedBytes = 0;
    const retain = (path: string, bytes: Uint8Array): void => {
      if (bytes.byteLength > this.maximumBytes - retainedBytes) {
        throw new ExportTooLargeError(this.maximumBytes, `导出内容超过 ${this.maximumBytes} 字节上限。`);
      }
      entries[path] = bytes;
      retainedBytes += bytes.byteLength;
    };

    const referencedAssetIds = [
      ...new Set(
        documents.flatMap(document => extractAssetReferences(document.content).map(reference => reference.assetId)),
      ),
    ].sort();
    if (referencedAssetIds.length > MAX_EXPORT_ASSETS) {
      throw new ExportTooLargeError(this.maximumBytes, `导出附件超过 ${MAX_EXPORT_ASSETS} 个上限。`);
    }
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
        documentHref: (targetId, targetBlockId) => {
          const path = documentPaths.get(targetId as DocumentId);
          if (path !== undefined) return `./${targetId}.md`;
          const target = new URL(`/documents/${targetId}`, this.appOrigin);
          if (targetBlockId !== null) target.searchParams.set('block', targetBlockId);
          return target.href;
        },
      });
      const documentWarnings = [
        ...converted.warnings,
        ...portableLinkWarnings(document.content, documentPaths),
        ...(hierarchy.warnings.get(document.id) ?? []),
      ];
      const warnings = documentWarnings.map(warning => ({ ...warning, documentId: document.id }));
      allWarnings.push(...warnings);
      const markdown = `# ${escapeMarkdownText(document.title)}\n\n${converted.markdown}${converted.markdown.endsWith('\n') ? '' : '\n'}`;
      const path = documentExportPath(document.id);
      const markdownBytes = strToU8(markdown);
      if (markdownBytes.byteLength > this.maximumMarkdownBytes) {
        throw new ExportTooLargeError(
          this.maximumBytes,
          `单个 Markdown 文件超过 ${this.maximumMarkdownBytes} 字节上限。`,
        );
      }
      retain(path, markdownBytes);
      manifestDocuments.push({
        id: document.id,
        title: document.title,
        parentId: document.parentId,
        sortOrder: document.sortOrder,
        manualSortOrder: document.manualSortOrder,
        status: document.status,
        revision: document.revision,
        contentSchemaVersion: document.contentSchemaVersion,
        tags: document.tags,
        path,
        warnings: documentWarnings,
      });
    }

    retain('README.md', strToU8(readmeFor(manifestDocuments, allWarnings)));
    retain(
      'manifest.json',
      strToU8(
        `${JSON.stringify(
          {
            formatVersion: 1,
            createdAt: createdAt.toISOString(),
            documents: manifestDocuments,
            assets: manifestAssets,
            warnings: allWarnings,
          },
          null,
          2,
        )}\n`,
      ),
    );

    if (Object.keys(entries).length > MAX_EXPORT_ARCHIVE_ENTRIES) {
      throw new ExportTooLargeError(this.maximumBytes, `ZIP 条目超过 ${MAX_EXPORT_ARCHIVE_ENTRIES} 个上限。`);
    }
    const bytes = zipSync(entries, { level: 0, mtime: createdAt });
    if (bytes.byteLength > this.maximumBytes) {
      throw new ExportTooLargeError(this.maximumBytes, `导出 ZIP 超过 ${this.maximumBytes} 字节上限。`);
    }
    return {
      filename: `dontskb-export-${createdAt.toISOString().slice(0, 10)}.zip`,
      bytes,
    };
  }
}
