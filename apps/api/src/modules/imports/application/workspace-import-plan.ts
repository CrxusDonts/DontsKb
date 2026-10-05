import { posix } from 'node:path';
import { normalizeDocumentTitle } from '../../knowledge/domain/document-title';

import { extractAssetReferences, fromMarkdown, type ConversionWarning, type EditorDocument } from '@dontskb/editor';
import type { DocumentId } from '@dontskb/shared';
import { generateKeyBetween, generateNKeysBetween } from 'fractional-indexing';

import type { AssetMetadata } from '../../assets/domain/asset';
import type { DocumentTreeWrite } from '../../knowledge/application/document-write-port';
import { maxDocumentTags, normalizeTagName } from '../../knowledge/application/tag-service';
import { changeDocumentTree, type DocumentTreeSnapshot } from '../../knowledge/domain/document-tree-state';
import { compareDocumentTreeOrder, normalizeSiblingOrder } from '../../knowledge/domain/document-tree';
import {
  ImportArchiveInvalidError,
  type ImportWarning,
  type ParsedImportDocument,
  type ParsedWorkspaceImport,
} from './workspace-import-parser';

type CompiledDocument = ParsedImportDocument & { id: DocumentId; content: EditorDocument };

export function currentTreePaths(current: readonly DocumentTreeSnapshot[]): Set<string> {
  const byId = new Map(current.map(document => [document.id, document]));
  const cache = new Map<DocumentId, string>();
  const visiting = new Set<DocumentId>();
  const pathFor = (document: DocumentTreeSnapshot): string => {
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

export function duplicateWarnings(
  parsed: ParsedWorkspaceImport,
  current: readonly DocumentTreeSnapshot[],
): ImportWarning[] {
  const warnings: ImportWarning[] = [];
  const existing = currentTreePaths(current);
  const seen = new Set<string>();
  for (const document of parsed.documents) {
    if (existing.has(document.displayPath))
      warnings.push({ path: document.path, message: '工作区已存在同层级同名页面；导入时仍会创建新页面。' });
    if (seen.has(document.displayPath))
      warnings.push({ path: document.path, message: '导入内容包含同层级同名页面；每个页面都会使用新 ID 创建。' });
    seen.add(document.displayPath);
  }
  return warnings;
}

export function externalHref(href: string): boolean {
  return /^[A-Za-z][A-Za-z\d+.-]*:/.test(href) || href.startsWith('//');
}

export function localReference(sourcePath: string, href: string): { path: string; fragment: string | null } | null {
  if (externalHref(href)) return null;
  const hash = href.indexOf('#');
  const query = href.indexOf('?');
  const cut = Math.min(...[hash, query].filter(index => index >= 0), href.length);
  let pathname: string;
  try {
    pathname = decodeURIComponent(href.slice(0, cut)).normalize('NFC');
  } catch {
    throw new ImportArchiveInvalidError(`Markdown 引用包含无效编码：${sourcePath} → ${href}。`);
  }
  if (pathname.includes('\\') || pathname.startsWith('/') || /^[A-Za-z]:/.test(pathname) || pathname.includes('\0')) {
    throw new ImportArchiveInvalidError(`Markdown 包含不安全的本地引用：${sourcePath} → ${href}。`);
  }
  const resolved = pathname ? posix.normalize(posix.join(posix.dirname(sourcePath), pathname)) : sourcePath;
  if (resolved === '..' || resolved.startsWith('../'))
    throw new ImportArchiveInvalidError(`Markdown 本地引用越出归档：${sourcePath} → ${href}。`);
  return { path: resolved, fragment: hash < 0 ? null : href.slice(hash + 1) || null };
}

export function validateDocumentMetadata(documents: readonly ParsedImportDocument[]): void {
  for (const document of documents) {
    try {
      normalizeDocumentTitle(document.title);
    } catch {
      throw new ImportArchiveInvalidError(`页面标题无效：${document.sourcePath}。`);
    }
    let tags: Set<string>;
    try {
      tags = new Set(document.tags.map(tag => normalizeTagName(tag).normalizedName));
    } catch {
      throw new ImportArchiveInvalidError(`页面包含无效标签：${document.path}。`);
    }
    if (tags.size > maxDocumentTags)
      throw new ImportArchiveInvalidError(`页面标签超过 ${maxDocumentTags} 个上限：${document.path}。`);
  }
}

export function orderDocuments(documents: readonly ParsedImportDocument[]): ParsedImportDocument[] {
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
      if (
        left.document.sortOrder !== undefined &&
        right.document.sortOrder !== undefined &&
        left.document.sortOrder !== right.document.sortOrder
      ) {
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

export function normalizedRoots(
  current: readonly DocumentTreeSnapshot[],
  now: Date,
): { roots: DocumentTreeSnapshot[]; writes: DocumentTreeWrite[] } {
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
    const tree = changeDocumentTree(
      snapshot,
      { parentId: null, sortOrder: snapshot.sortOrder },
      snapshot.revision,
      now,
    );
    return [{ tree, expectedRevision: snapshot.revision }];
  });
  return { roots, writes };
}

export function warningFor(document: ParsedImportDocument, warning: ConversionWarning): ImportWarning {
  return { path: document.path, message: `${warning.message} (${warning.path})` };
}

export function unusedAssetWarnings(parsed: ParsedWorkspaceImport, referenced: ReadonlySet<string>): ImportWarning[] {
  return parsed.assets.flatMap(asset =>
    referenced.has(asset.sourcePath)
      ? []
      : [{ path: asset.sourcePath, message: '归档资源未被任何导入页面引用，已跳过。' }],
  );
}

export function compileImport(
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
          if (local.fragment !== null)
            warnings.push({ path: document.path, message: `块定位 #${local.fragment} 无法保留，已链接到目标页面。` });
          return { targetDocumentId: ids.get(target.sourceKey)!, targetBlockId: null, label: label || target.title };
        },
        assetReference: (href, kind, label) => {
          const local = localReference(document.sourcePath, href);
          if (local === null) return null;
          const asset = assets.get(local.path);
          if (asset === undefined)
            throw new ImportArchiveInvalidError(`Markdown 引用了缺失资源：${document.sourcePath} → ${local.path}。`);
          if (kind === 'html' && asset.mimeType !== 'text/html')
            throw new ImportArchiveInvalidError(
              `HTML 内容引用了非 HTML 资源：${document.sourcePath} → ${local.path}。`,
            );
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
