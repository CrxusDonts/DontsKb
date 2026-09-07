import { randomUUID } from 'node:crypto';
import { posix } from 'node:path';

import {
  extractAssetReferences,
  extractInternalDocumentLinks,
  extractSearchBlocks,
  fromMarkdown,
  type ConversionWarning,
  type EditorDocument,
} from '@dontskb/editor';
import type { ActorContext, DocumentId } from '@dontskb/shared';
import { generateKeyBetween, generateNKeysBetween } from 'fractional-indexing';

import type { AssetService } from '../../assets/application/asset-service';
import type { AssetMetadata } from '../../assets/domain/asset';
import type { DocumentWrite, DocumentWritePort } from '../../knowledge/application/document-write-port';
import { maxDocumentTags, normalizeTagName } from '../../knowledge/application/tag-service';
import { Document, type DocumentSnapshot } from '../../knowledge/domain/document';
import type { DocumentRepository } from '../../knowledge/domain/document-repository';
import { compareDocumentTreeOrder, normalizeSiblingOrder } from '../../knowledge/domain/document-tree';
import {
  ImportArchiveInvalidError,
  parseWorkspaceImport,
  type ImportSourceFile,
  type ImportWarning,
  type ParsedImportAsset,
  type ParsedImportDocument,
  type ParsedWorkspaceImport,
} from './workspace-import-parser';

export class ImportCommitFailedError extends Error {
  override readonly name = 'ImportCommitFailedError';

  constructor(readonly possibleUnattachedAssetIds: readonly string[], cause: unknown) {
    super(possibleUnattachedAssetIds.length === 0
      ? '导入事务失败，尚未创建页面。请勿自动重试，先核实工作区。'
      : `导入事务失败，已有 ${possibleUnattachedAssetIds.length} 个附件可能未被页面引用。请勿自动重试，先核实工作区。`,
    { cause });
  }
}

export class ImportAssetUploadFailedError extends Error {
  override readonly name = 'ImportAssetUploadFailedError';

  constructor(readonly possibleUnattachedAssetIds: readonly string[], cause: unknown) {
    super(possibleUnattachedAssetIds.length === 0
      ? '附件写入失败，尚未创建页面。请勿自动重试，先核实工作区。'
      : `附件写入失败，已有 ${possibleUnattachedAssetIds.length} 个附件可能未被页面引用。请勿自动重试，先核实工作区。`,
    { cause });
  }
}

type ImportOptions = { createId?: () => DocumentId; now?: () => Date };
type CompiledDocument = ParsedImportDocument & { id: DocumentId; content: EditorDocument };

export type ImportPreview = {
  documents: Array<{ path: string; title: string; parentPath: string | null; tags: readonly string[] }>;
  assetCount: number;
  warnings: ImportWarning[];
};

export type ImportCommitResult = {
  documents: Array<{ id: DocumentId; title: string; path: string }>;
  warnings: ImportWarning[];
};

function currentTreePaths(current: readonly DocumentSnapshot[]): Set<string> {
  const byId = new Map(current.map(document => [document.id, document]));
  const cache = new Map<DocumentId, string>();
  const visiting = new Set<DocumentId>();
  const pathFor = (document: DocumentSnapshot): string => {
    const cached = cache.get(document.id);
    if (cached) return cached;
    if (visiting.has(document.id)) return document.title;
    visiting.add(document.id);
    const parent = document.parentId === null ? undefined : byId.get(document.parentId);
    const path = parent === undefined ? document.title : `${pathFor(parent)}/${document.title}`;
    visiting.delete(document.id);
    cache.set(document.id, path);
    return path;
  };
  return new Set(current.map(pathFor));
}

function duplicateWarnings(parsed: ParsedWorkspaceImport, current: readonly DocumentSnapshot[]): ImportWarning[] {
  const warnings: ImportWarning[] = [];
  const existing = currentTreePaths(current);
  const seen = new Set<string>();
  for (const document of parsed.documents) {
    if (existing.has(document.displayPath)) warnings.push({ path: document.path, message: '工作区已存在同层级同名页面；导入时仍会创建新页面。' });
    if (seen.has(document.displayPath)) warnings.push({ path: document.path, message: '导入内容包含同层级同名页面；每个页面都会使用新 ID 创建。' });
    seen.add(document.displayPath);
  }
  return warnings;
}

function externalHref(href: string): boolean {
  return /^[A-Za-z][A-Za-z\d+.-]*:/.test(href) || href.startsWith('//');
}

function localReference(sourcePath: string, href: string): { path: string; fragment: string | null } | null {
  if (externalHref(href)) return null;
  const hash = href.indexOf('#');
  const query = href.indexOf('?');
  const cut = Math.min(...[hash, query].filter(index => index >= 0), href.length);
  let pathname: string;
  try { pathname = decodeURIComponent(href.slice(0, cut)).normalize('NFC'); }
  catch { throw new ImportArchiveInvalidError(`Markdown 引用包含无效编码：${sourcePath} → ${href}。`); }
  if (pathname.includes('\\') || pathname.startsWith('/') || /^[A-Za-z]:/.test(pathname) || pathname.includes('\0')) {
    throw new ImportArchiveInvalidError(`Markdown 包含不安全的本地引用：${sourcePath} → ${href}。`);
  }
  const resolved = pathname
    ? posix.normalize(posix.join(posix.dirname(sourcePath), pathname))
    : sourcePath;
  if (resolved === '..' || resolved.startsWith('../')) throw new ImportArchiveInvalidError(`Markdown 本地引用越出归档：${sourcePath} → ${href}。`);
  return { path: resolved, fragment: hash < 0 ? null : href.slice(hash + 1) || null };
}

function validateDocumentMetadata(documents: readonly ParsedImportDocument[]): void {
  for (const document of documents) {
    if (!document.title.trim() || document.title.length > 500) throw new ImportArchiveInvalidError(`页面标题无效：${document.sourcePath}。`);
    let tags: Set<string>;
    try { tags = new Set(document.tags.map(tag => normalizeTagName(tag).normalizedName)); }
    catch { throw new ImportArchiveInvalidError(`页面包含无效标签：${document.path}。`); }
    if (tags.size > maxDocumentTags) throw new ImportArchiveInvalidError(`页面标签超过 ${maxDocumentTags} 个上限：${document.path}。`);
  }
}

function orderDocuments(documents: readonly ParsedImportDocument[]): ParsedImportDocument[] {
  const indexed = documents.map((document, index) => ({ document, index }));
  const keys = new Set(indexed.map(item => item.document.sourceKey));
  const children = new Map<string | null, typeof indexed>();
  for (const item of indexed) {
    if (item.document.parentSourceKey !== null && !keys.has(item.document.parentSourceKey)) {
      throw new ImportArchiveInvalidError(`导入页面 ${item.document.path} 的父页面缺失。`);
    }
    const siblings = children.get(item.document.parentSourceKey) ?? [];
    siblings.push(item);
    children.set(item.document.parentSourceKey, siblings);
  }
  for (const siblings of children.values()) {
    siblings.sort((left, right) => {
      if (left.document.sortOrder !== undefined && right.document.sortOrder !== undefined
        && left.document.sortOrder !== right.document.sortOrder) {
        return left.document.sortOrder < right.document.sortOrder ? -1 : 1;
      }
      return left.index - right.index;
    });
  }
  const ordered: ParsedImportDocument[] = [];
  const visited = new Set<string>();
  const visit = (parent: string | null): void => {
    for (const item of children.get(parent) ?? []) {
      if (visited.has(item.document.sourceKey)) throw new ImportArchiveInvalidError('导入页面层级存在循环。');
      visited.add(item.document.sourceKey);
      ordered.push(item.document);
      visit(item.document.sourceKey);
    }
  };
  visit(null);
  if (ordered.length !== documents.length) throw new ImportArchiveInvalidError('导入页面层级存在循环或不可达页面。');
  return ordered;
}

function prepareExistingRepair(document: Document, expectedRevision: number): DocumentWrite {
  const content = document.snapshot().content;
  return {
    document,
    expectedRevision,
    links: extractInternalDocumentLinks(content),
    assetReferences: extractAssetReferences(content),
    searchBlocks: extractSearchBlocks(content),
  };
}

function normalizedRoots(current: readonly DocumentSnapshot[], now: Date): { roots: DocumentSnapshot[]; writes: DocumentWrite[] } {
  const originals = current.filter(document => document.parentId === null).sort(compareDocumentTreeOrder);
  let roots = normalizeSiblingOrder(originals);
  try {
    generateKeyBetween(roots.at(-1)?.sortOrder ?? null, null);
  } catch {
    const keys = generateNKeysBetween(null, null, roots.length);
    roots = roots.map((root, index) => ({ ...root, sortOrder: keys[index]! }));
  }
  const originalKeys = new Map(originals.map(document => [document.id, document.sortOrder]));
  const writes = roots.flatMap(snapshot => {
    if (originalKeys.get(snapshot.id) === snapshot.sortOrder) return [];
    const document = Document.hydrate(snapshot);
    document.move({ parentId: null, sortOrder: snapshot.sortOrder, baseRevision: snapshot.revision, now });
    return [prepareExistingRepair(document, snapshot.revision)];
  });
  return { roots, writes };
}

function warningFor(document: ParsedImportDocument, warning: ConversionWarning): ImportWarning {
  return { path: document.path, message: `${warning.message} (${warning.path})` };
}

function unusedAssetWarnings(parsed: ParsedWorkspaceImport, referenced: ReadonlySet<string>): ImportWarning[] {
  return parsed.assets.flatMap(asset => referenced.has(asset.sourcePath)
    ? []
    : [{ path: asset.sourcePath, message: '归档资源未被任何导入页面引用，已跳过。' }]);
}

export class WorkspaceImportService {
  private readonly createId: () => DocumentId;
  private readonly now: () => Date;

  constructor(
    private readonly documents: Pick<DocumentRepository, 'listActive'>,
    private readonly writer: DocumentWritePort,
    private readonly assets: Pick<AssetService, 'upload'>,
    options: ImportOptions = {},
  ) {
    this.createId = options.createId ?? (() => randomUUID() as DocumentId);
    this.now = options.now ?? (() => new Date());
  }

  async preview(actor: ActorContext, files: readonly ImportSourceFile[]): Promise<ImportPreview> {
    const parsed = parseWorkspaceImport(files);
    validateDocumentMetadata(parsed.documents);
    const ids = new Map(parsed.documents.map(document => [document.sourceKey, randomUUID() as DocumentId]));
    const placeholderAssets = new Map<string, AssetMetadata>(parsed.assets.map(asset => [asset.sourcePath, {
      id: randomUUID(), filename: asset.filename, mimeType: asset.mimeType, size: asset.bytes.byteLength,
      sha256: '', createdAt: this.now(),
    } satisfies AssetMetadata]));
    const compiled = this.compile(parsed, ids, placeholderAssets);
    const current = (await this.documents.listActive(actor.workspaceId)).map(document => document.snapshot());
    return {
      documents: parsed.documents.map(({ path, title, parentPath, tags }) => ({ path, title, parentPath, tags })),
      assetCount: compiled.referencedAssetPaths.size,
      warnings: [...parsed.warnings, ...compiled.warnings, ...unusedAssetWarnings(parsed, compiled.referencedAssetPaths), ...duplicateWarnings(parsed, current)],
    };
  }

  async commit(actor: ActorContext, files: readonly ImportSourceFile[]): Promise<ImportCommitResult> {
    const parsed = parseWorkspaceImport(files);
    validateDocumentMetadata(parsed.documents);
    const ordered = orderDocuments(parsed.documents);
    const ids = new Map(ordered.map(document => [document.sourceKey, this.createId()]));
    const placeholderAssets = new Map<string, AssetMetadata>(parsed.assets.map(asset => [asset.sourcePath, {
      id: randomUUID(), filename: asset.filename, mimeType: asset.mimeType, size: asset.bytes.byteLength,
      sha256: '', createdAt: this.now(),
    } satisfies AssetMetadata]));
    // Resolve every Markdown reference and validate every asset before making an external storage write.
    const preflight = this.compile(parsed, ids, placeholderAssets);

    const uploaded = new Map<string, AssetMetadata>();
    try {
      for (const asset of parsed.assets.filter(asset => preflight.referencedAssetPaths.has(asset.sourcePath))) {
        const metadata = await this.assets.upload(actor, { filename: asset.filename, mimeType: asset.mimeType, bytes: asset.bytes });
        uploaded.set(asset.sourcePath, metadata);
      }
    } catch (error) {
      throw new ImportAssetUploadFailedError([...uploaded.values()].map(asset => asset.id), error);
    }
    const resolvedAssets = new Map(placeholderAssets);
    for (const [path, asset] of uploaded) resolvedAssets.set(path, asset);
    const compiled = this.compile(parsed, ids, resolvedAssets);
    let resultWarnings = [...parsed.warnings, ...compiled.warnings, ...unusedAssetWarnings(parsed, compiled.referencedAssetPaths)];
    const byKey = new Map(compiled.documents.map(document => [document.sourceKey, document]));
    const createdByKey = new Map<string, Document>();
    const created: Array<{ id: DocumentId; title: string; path: string }> = [];
    try {
      await this.writer.mutateTree(actor.workspaceId, current => {
        resultWarnings = [...resultWarnings, ...duplicateWarnings(parsed, current)];
        const repairedRoots = normalizedRoots(current, this.now());
        const lastSortByParent = new Map<DocumentId | null, string>([[null, repairedRoots.roots.at(-1)?.sortOrder ?? '']]);
        const writes: DocumentWrite[] = [...repairedRoots.writes];
        for (const source of ordered) {
          const compiledDocument = byKey.get(source.sourceKey)!;
          const parentId = source.parentSourceKey === null ? null : createdByKey.get(source.parentSourceKey)?.snapshot().id;
          if (source.parentSourceKey !== null && parentId === undefined) throw new ImportArchiveInvalidError(`导入页面的父页面缺失：${source.path}。`);
          const previousSortOrder = lastSortByParent.get(parentId ?? null);
          const sortOrder = generateKeyBetween(previousSortOrder || null, null);
          lastSortByParent.set(parentId ?? null, sortOrder);
          const document = Document.create({
            id: compiledDocument.id,
            workspaceId: actor.workspaceId,
            title: source.title.trim(),
            content: compiledDocument.content,
            parentId: parentId ?? null,
            sortOrder,
            now: this.now(),
          });
          createdByKey.set(source.sourceKey, document);
          created.push({ id: document.snapshot().id, title: document.snapshot().title, path: source.path });
          writes.push({
            document,
            expectedRevision: null,
            links: extractInternalDocumentLinks(compiledDocument.content),
            assetReferences: extractAssetReferences(compiledDocument.content),
            searchBlocks: extractSearchBlocks(compiledDocument.content),
            tags: source.tags,
            history: { actorId: actor.userId, source: 'web', reason: 'initial', now: this.now() },
          });
        }
        return { document: createdByKey.get(ordered[0]!.sourceKey)!.snapshot(), writes };
      });
    } catch (error) {
      throw new ImportCommitFailedError([...uploaded.values()].map(asset => asset.id), error);
    }
    return { documents: created, warnings: resultWarnings };
  }

  private compile(
    parsed: ParsedWorkspaceImport,
    ids: ReadonlyMap<string, DocumentId>,
    assets: ReadonlyMap<string, AssetMetadata>,
  ): { documents: CompiledDocument[]; warnings: ImportWarning[]; referencedAssetPaths: Set<string> } {
    const documentBySourcePath = new Map(parsed.documents.map(document => [document.sourcePath, document]));
    const warnings: ImportWarning[] = [];
    const assetPathById = new Map([...assets].map(([path, asset]) => [asset.id, path]));
    const referencedAssetPaths = new Set<string>();
    const documents = parsed.documents.map(document => {
      let result: ReturnType<typeof fromMarkdown>;
      try {
        result = fromMarkdown(document.markdown, {
          documentReference: (href, label) => {
            const local = localReference(document.sourcePath, href);
            if (local === null) return null;
            const target = documentBySourcePath.get(local.path);
            if (target === undefined) {
              if (/\.md$/i.test(local.path) || local.path.endsWith('/')) {
                throw new ImportArchiveInvalidError(`Markdown 引用了缺失页面：${document.sourcePath} → ${local.path}。`);
              }
              return null;
            }
            if (local.fragment !== null) warnings.push({ path: document.path, message: `块定位 #${local.fragment} 无法保留，已链接到目标页面。` });
            return { targetDocumentId: ids.get(target.sourceKey)!, targetBlockId: null, label: label || target.title };
          },
          assetReference: (href, kind, label) => {
            const local = localReference(document.sourcePath, href);
            if (local === null) return null;
            const asset = assets.get(local.path);
            if (asset === undefined) throw new ImportArchiveInvalidError(`Markdown 引用了缺失资源：${document.sourcePath} → ${local.path}。`);
            return {
              assetId: asset.id,
              filename: asset.filename,
              mimeType: asset.mimeType,
              size: asset.size,
              alt: kind === 'image' ? label || asset.filename : null,
            };
          },
        });
      } catch (error) {
        if (error instanceof ImportArchiveInvalidError) throw error;
        throw new ImportArchiveInvalidError(`Markdown 无法安全解析：${document.sourcePath}。`);
      }
      warnings.push(...result.warnings.map(warning => warningFor(document, warning)));
      for (const reference of extractAssetReferences(result.content)) {
        const sourcePath = assetPathById.get(reference.assetId);
        if (sourcePath !== undefined) referencedAssetPaths.add(sourcePath);
      }
      return { ...document, id: ids.get(document.sourceKey)!, content: result.content };
    });
    return { documents, warnings, referencedAssetPaths };
  }
}
