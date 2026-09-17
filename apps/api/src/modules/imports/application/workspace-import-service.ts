import { randomUUID } from 'node:crypto';
import {
  compileImport,
  duplicateWarnings,
  normalizedRoots,
  orderDocuments,
  unusedAssetWarnings,
  validateDocumentMetadata,
} from './workspace-import-plan';

import type { ActorContext, DocumentId } from '@dontskb/shared';
import { generateKeyBetween } from 'fractional-indexing';

import type { AssetService } from '../../assets/application/asset-service';
import type { AssetMetadata } from '../../assets/domain/asset';
import type { DocumentWrite, DocumentWritePort } from '../../knowledge/application/document-write-port';
import { Document } from '../../knowledge/domain/document';
import type { DocumentRepository } from '../../knowledge/domain/document-repository';
import {
  ImportArchiveInvalidError,
  parseWorkspaceImport,
  type ImportSourceFile,
  type ImportWarning,
} from './workspace-import-parser';

export class ImportCommitFailedError extends Error {
  override readonly name = 'ImportCommitFailedError';

  constructor(
    readonly possibleUnattachedAssetIds: readonly string[],
    cause: unknown,
  ) {
    super(
      possibleUnattachedAssetIds.length === 0
        ? '导入事务失败，尚未创建页面。请勿自动重试，先核实工作区。'
        : `导入事务失败，已有 ${possibleUnattachedAssetIds.length} 个附件可能未被页面引用。请勿自动重试，先核实工作区。`,
      { cause },
    );
  }
}

export class ImportAssetUploadFailedError extends Error {
  override readonly name = 'ImportAssetUploadFailedError';

  constructor(
    readonly possibleUnattachedAssetIds: readonly string[],
    cause: unknown,
  ) {
    super(
      possibleUnattachedAssetIds.length === 0
        ? '附件写入失败，尚未创建页面。请勿自动重试，先核实工作区。'
        : `附件写入失败，已有 ${possibleUnattachedAssetIds.length} 个附件可能未被页面引用。请勿自动重试，先核实工作区。`,
      { cause },
    );
  }
}

type ImportOptions = { createId?: () => DocumentId; now?: () => Date };

export type ImportPreview = {
  documents: Array<{ path: string; title: string; parentPath: string | null; tags: readonly string[] }>;
  assetCount: number;
  warnings: ImportWarning[];
};

export type ImportCommitResult = {
  documents: Array<{ id: DocumentId; title: string; path: string }>;
  warnings: ImportWarning[];
};

export class WorkspaceImportService {
  private readonly createId: () => DocumentId;
  private readonly now: () => Date;

  constructor(
    private readonly documents: Pick<DocumentRepository, 'listTree'>,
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
    const placeholderAssets = new Map<string, AssetMetadata>(
      parsed.assets.map(asset => [
        asset.sourcePath,
        {
          id: randomUUID(),
          filename: asset.filename,
          mimeType: asset.mimeType,
          size: asset.bytes.byteLength,
          sha256: '',
          createdAt: this.now(),
        } satisfies AssetMetadata,
      ]),
    );
    const compiled = compileImport(parsed, ids, placeholderAssets);
    const current = await this.documents.listTree(actor.workspaceId);
    return {
      documents: parsed.documents.map(({ path, title, parentPath, tags }) => ({ path, title, parentPath, tags })),
      assetCount: compiled.referencedAssetPaths.size,
      warnings: [
        ...parsed.warnings,
        ...compiled.warnings,
        ...unusedAssetWarnings(parsed, compiled.referencedAssetPaths),
        ...duplicateWarnings(parsed, current),
      ],
    };
  }

  async commit(actor: ActorContext, files: readonly ImportSourceFile[]): Promise<ImportCommitResult> {
    const parsed = parseWorkspaceImport(files);
    validateDocumentMetadata(parsed.documents);
    const ordered = orderDocuments(parsed.documents);
    const ids = new Map(ordered.map(document => [document.sourceKey, this.createId()]));
    const placeholderAssets = new Map<string, AssetMetadata>(
      parsed.assets.map(asset => [
        asset.sourcePath,
        {
          id: randomUUID(),
          filename: asset.filename,
          mimeType: asset.mimeType,
          size: asset.bytes.byteLength,
          sha256: '',
          createdAt: this.now(),
        } satisfies AssetMetadata,
      ]),
    );
    // Resolve every Markdown reference and validate every asset before making an external storage write.
    const preflight = compileImport(parsed, ids, placeholderAssets);

    const uploaded = new Map<string, AssetMetadata>();
    try {
      for (const asset of parsed.assets.filter(asset => preflight.referencedAssetPaths.has(asset.sourcePath))) {
        const metadata = await this.assets.upload(actor, {
          filename: asset.filename,
          mimeType: asset.mimeType,
          bytes: asset.bytes,
        });
        uploaded.set(asset.sourcePath, metadata);
      }
    } catch (error) {
      throw new ImportAssetUploadFailedError(
        [...uploaded.values()].map(asset => asset.id),
        error,
      );
    }
    const resolvedAssets = new Map(placeholderAssets);
    for (const [path, asset] of uploaded) resolvedAssets.set(path, asset);
    const compiled = compileImport(parsed, ids, resolvedAssets);
    let resultWarnings = [
      ...parsed.warnings,
      ...compiled.warnings,
      ...unusedAssetWarnings(parsed, compiled.referencedAssetPaths),
    ];
    const byKey = new Map(compiled.documents.map(document => [document.sourceKey, document]));
    const createdByKey = new Map<string, Document>();
    const created: Array<{ id: DocumentId; title: string; path: string }> = [];
    try {
      await this.writer.mutateTree(actor.workspaceId, current => {
        resultWarnings = [...resultWarnings, ...duplicateWarnings(parsed, current)];
        const repairedRoots = normalizedRoots(current, this.now());
        const lastSortByParent = new Map<DocumentId | null, string>([
          [null, repairedRoots.roots.at(-1)?.sortOrder ?? ''],
        ]);
        const writes: DocumentWrite[] = [];
        for (const source of ordered) {
          const compiledDocument = byKey.get(source.sourceKey)!;
          const parentId =
            source.parentSourceKey === null ? null : createdByKey.get(source.parentSourceKey)?.snapshot().id;
          if (source.parentSourceKey !== null && parentId === undefined)
            throw new ImportArchiveInvalidError(`导入页面的父页面缺失：${source.path}。`);
          const previousSortOrder = lastSortByParent.get(parentId ?? null);
          const sortOrder = generateKeyBetween(previousSortOrder || null, null);
          lastSortByParent.set(parentId ?? null, sortOrder);
          const document = Document.create({
            id: compiledDocument.id,
            workspaceId: actor.workspaceId,
            title: source.title,
            content: compiledDocument.content,
            parentId: parentId ?? null,
            sortOrder,
            manualSortOrder: source.manualSortOrder ?? false,
            now: this.now(),
          });
          createdByKey.set(source.sourceKey, document);
          created.push({ id: document.snapshot().id, title: document.snapshot().title, path: source.path });
          writes.push({
            document,
            expectedRevision: null,
            tags: source.tags,
            history: { actorId: actor.userId, source: 'web', reason: 'initial', now: this.now() },
          });
        }
        return {
          document: createdByKey.get(ordered[0]!.sourceKey)!.snapshot(),
          writes,
          treeWrites: repairedRoots.writes,
        };
      });
    } catch (error) {
      throw new ImportCommitFailedError(
        [...uploaded.values()].map(asset => asset.id),
        error,
      );
    }
    return { documents: created, warnings: resultWarnings };
  }
}
