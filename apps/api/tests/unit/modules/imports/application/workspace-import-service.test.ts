import { createHash } from 'node:crypto';

import { createEmptyDocument, type EditorBlock } from '@dontskb/editor';
import type { ActorContext, DocumentId } from '@dontskb/shared';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';

import type { AssetService } from '../../../../../src/modules/assets/application/asset-service';
import {
  ImportArchiveInvalidError,
  type ImportSourceFile,
} from '../../../../../src/modules/imports/application/workspace-import-parser';
import {
  ImportCommitFailedError,
  WorkspaceImportService,
} from '../../../../../src/modules/imports/application/workspace-import-service';
import type { DocumentWritePort } from '../../../../../src/modules/knowledge/application/document-write-port';
import { Document } from '../../../../../src/modules/knowledge/domain/document';
import type { DocumentRepository } from '../../../../../src/modules/knowledge/domain/document-repository';

const actor = {
  userId: '00000000-0000-4000-8000-000000000001',
  workspaceId: '00000000-0000-4000-8000-000000000002',
} as ActorContext;
const now = new Date('2026-09-07T10:00:00.000Z');
const newDocumentIds = [
  '00000000-0000-4000-8000-000000000101',
  '00000000-0000-4000-8000-000000000102',
  '00000000-0000-4000-8000-000000000103',
] as DocumentId[];
const newImageId = '00000000-0000-4000-8000-000000000201';
const newPdfId = '00000000-0000-4000-8000-000000000202';

const nodes = (node: EditorBlock): EditorBlock[] => [node, ...(node.content ?? []).flatMap(nodes)];

function uploadZip(entries: Record<string, Uint8Array>): ImportSourceFile[] {
  const bytes = zipSync(entries);
  return [{ filename: 'notes.zip', mimeType: 'application/zip', bytes }];
}

function genericArchive(markdown = '[Child](./child.md)\n\n![Plot](./plot.png)') {
  return uploadZip({
    'parent.md': strToU8(`# Parent\n\n${markdown}`),
    'child.md': strToU8('# Child\n\n[report.pdf](./files/report.pdf)'),
    'plot.png': Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
    'files/report.pdf': Uint8Array.of(0x25, 0x50, 0x44, 0x46, 0x2d, 0x31),
  });
}

function createService(options: { existing?: Document[]; failWrite?: boolean } = {}) {
  const uploads: string[] = [];
  const plans: ReturnType<Parameters<DocumentWritePort['mutateTree']>[1]>[] = [];
  const assets = {
    upload: vi.fn(async (_actor: ActorContext, input: Parameters<AssetService['upload']>[1]) => {
      uploads.push(input.filename);
      const id = input.filename === 'plot.png' ? newImageId : newPdfId;
      const mimeType = input.filename === 'plot.png' ? ('image/png' as const) : ('application/pdf' as const);
      return {
        id,
        filename: input.filename,
        mimeType,
        size: input.bytes.byteLength,
        sha256: createHash('sha256').update(input.bytes).digest('hex'),
        createdAt: now,
      };
    }),
  } satisfies Pick<AssetService, 'upload'>;
  const writer = {
    persist: vi.fn(),
    mutateTree: vi.fn(async (_workspaceId, mutation) => {
      const plan = mutation((options.existing ?? []).map(document => document.snapshot()));
      plans.push(plan);
      if (options.failWrite) throw new Error('database unavailable');
      if (!('content' in plan.document)) throw new Error('Import must return created content');
      return plan.document;
    }),
  } satisfies DocumentWritePort;
  const documents = {
    listTree: vi.fn(async () => (options.existing ?? []).map(document => document.snapshot())),
  } satisfies Pick<DocumentRepository, 'listTree'>;
  let index = 0;
  return {
    assets,
    writer,
    plans,
    uploads,
    service: new WorkspaceImportService(documents, writer, assets, {
      createId: () => newDocumentIds[index++]!,
      now: () => now,
    }),
  };
}

describe('WorkspaceImportService', () => {
  it('previews content and duplicate names without uploading assets or opening a write transaction', async () => {
    const existing = Document.create({
      id: '00000000-0000-4000-8000-000000000099' as DocumentId,
      workspaceId: actor.workspaceId,
      title: 'Parent',
      content: createEmptyDocument('existing'),
      now,
    });
    const { service, assets, writer } = createService({ existing: [existing] });

    const preview = await service.preview(actor, genericArchive());

    expect(preview).toMatchObject({
      assetCount: 2,
      documents: [
        { path: 'parent.md', title: 'Parent', parentPath: null, tags: [] },
        { path: 'child.md', title: 'Child', parentPath: null, tags: [] },
      ],
    });
    expect(preview.warnings).toContainEqual({
      path: 'parent.md',
      message: '工作区已存在同层级同名页面；导入时仍会创建新页面。',
    });
    expect(assets.upload).not.toHaveBeenCalled();
    expect(writer.mutateTree).not.toHaveBeenCalled();
  });

  it('uploads validated assets then creates all pages, projections and initial history in one tree mutation', async () => {
    const { service, writer, plans, uploads } = createService();

    const result = await service.commit(actor, genericArchive());

    expect(uploads).toEqual(['plot.png', 'report.pdf']);
    expect(writer.mutateTree).toHaveBeenCalledTimes(1);
    expect(result.documents).toEqual([
      { id: newDocumentIds[0], title: 'Parent', path: 'parent.md' },
      { id: newDocumentIds[1], title: 'Child', path: 'child.md' },
    ]);
    expect(plans[0]?.writes).toHaveLength(2);
    const parentWrite = plans[0]!.writes[0]!;
    const childWrite = plans[0]!.writes[1]!;
    expect(nodes(parentWrite.document.snapshot().content)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'internalLink',
          attrs: expect.objectContaining({ targetDocumentId: newDocumentIds[1], label: 'Child' }),
        }),
        expect.objectContaining({
          type: 'assetImage',
          attrs: expect.objectContaining({ assetId: newImageId, filename: 'plot.png' }),
        }),
      ]),
    );
    expect(nodes(childWrite.document.snapshot().content)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'attachment',
          attrs: expect.objectContaining({ assetId: newPdfId, filename: 'report.pdf' }),
        }),
      ]),
    );
    expect(
      plans[0]!.writes.every(write => write.history?.reason === 'initial' && write.history.actorId === actor.userId),
    ).toBe(true);
    expect(plans[0]!.writes.every(write => write.tags?.length === 0)).toBe(true);
  });

  it('rejects a missing relative resource before any asset upload or page transaction', async () => {
    const { service, assets, writer } = createService();
    const files = uploadZip({ 'page.md': strToU8('# Page\n\n![missing](./missing.png)') });

    await expect(service.commit(actor, files)).rejects.toBeInstanceOf(ImportArchiveInvalidError);
    expect(assets.upload).not.toHaveBeenCalled();
    expect(writer.mutateTree).not.toHaveBeenCalled();
  });

  it('does not upload unreferenced archive files and reports that decision in preview', async () => {
    const files = uploadZip({
      'page.md': strToU8('# Page\n\nbody'),
      'unused.txt': strToU8('not referenced'),
    });
    const { service, assets } = createService();

    const preview = await service.preview(actor, files);
    const result = await service.commit(actor, files);

    expect(preview.assetCount).toBe(0);
    expect(preview.warnings).toContainEqual({ path: 'unused.txt', message: '归档资源未被任何导入页面引用，已跳过。' });
    expect(result.warnings).toContainEqual({ path: 'unused.txt', message: '归档资源未被任何导入页面引用，已跳过。' });
    expect(assets.upload).not.toHaveBeenCalled();
  });

  it('normalizes NFD ZIP names and matching relative links to NFC without losing the link', async () => {
    const nfd = 'cafe\u0301.md';
    const nfc = 'caf\u00e9.md';
    const files = uploadZip({
      'source.md': strToU8(`# Source\n\n[Target](./${nfd})`),
      [nfd]: strToU8('# Target\n\nbody'),
    });
    const { service } = createService();

    const preview = await service.preview(actor, files);

    expect(preview.documents.map(document => document.path)).toEqual(['source.md', nfc]);
    expect(preview.warnings).toEqual([]);
  });

  it('reports a possible unattached asset when the single page transaction fails and does not retry', async () => {
    const { service, assets, writer } = createService({ failWrite: true });

    await expect(service.commit(actor, genericArchive())).rejects.toMatchObject({
      name: 'ImportCommitFailedError',
      possibleUnattachedAssetIds: [newImageId, newPdfId],
    } satisfies Partial<ImportCommitFailedError>);
    expect(assets.upload).toHaveBeenCalledTimes(2);
    expect(writer.mutateTree).toHaveBeenCalledTimes(1);
  });

  it('creates manifest hierarchy in parent order and carries tags into the same batch writes', async () => {
    const parentSourceId = '00000000-0000-4000-8000-000000000301';
    const childSourceId = '00000000-0000-4000-8000-000000000302';
    const earlyChildSourceId = '00000000-0000-4000-8000-000000000303';
    const manifest = {
      formatVersion: 1,
      documents: [
        {
          id: childSourceId,
          title: 'Child',
          parentId: parentSourceId,
          sortOrder: 'a0',
          status: 'active',
          revision: 1,
          contentSchemaVersion: 3,
          tags: ['child-tag'],
          path: 'documents/child.md',
          warnings: [],
        },
        {
          id: parentSourceId,
          title: 'Parent',
          parentId: null,
          sortOrder: 'a0',
          status: 'active',
          revision: 1,
          contentSchemaVersion: 3,
          tags: ['Parent Tag'],
          path: 'documents/parent.md',
          warnings: [],
        },
        {
          id: earlyChildSourceId,
          title: 'Early child',
          parentId: parentSourceId,
          sortOrder: 'Zz',
          status: 'active',
          revision: 1,
          contentSchemaVersion: 3,
          tags: [],
          path: 'documents/early.md',
          warnings: [],
        },
      ],
      assets: [],
      warnings: [],
    };
    const files = uploadZip({
      'manifest.json': strToU8(JSON.stringify(manifest)),
      'documents/child.md': strToU8('# Child\n\nchild'),
      'documents/parent.md': strToU8('# Parent\n\nparent'),
      'documents/early.md': strToU8('# Early child\n\nearly'),
    });
    const { service, plans } = createService();

    await service.commit(actor, files);

    expect(
      plans[0]!.writes.map(write => ({
        title: write.document.snapshot().title,
        parentId: write.document.snapshot().parentId,
        tags: write.tags,
      })),
    ).toEqual([
      { title: 'Parent', parentId: null, tags: ['Parent Tag'] },
      { title: 'Early child', parentId: newDocumentIds[0], tags: [] },
      { title: 'Child', parentId: newDocumentIds[0], tags: ['child-tag'] },
    ]);
  });

  it.each(['  标题  ', ` ${'界'.repeat(500)} `, '', ' \t ', '界'.repeat(501)])(
    'applies the domain title boundary to manifest imports with source diagnostics',
    async title => {
      const files = uploadZip({
        'manifest.json': strToU8(
          JSON.stringify({
            formatVersion: 1,
            documents: [
              {
                id: '00000000-0000-4000-8000-000000000301',
                title,
                parentId: null,
                sortOrder: 'a0',
                status: 'active',
                revision: 1,
                contentSchemaVersion: 3,
                tags: [],
                path: 'documents/page.md',
                warnings: [],
              },
            ],
            assets: [],
            warnings: [],
          }),
        ),
        'documents/page.md': strToU8('# Page\n\nbody'),
      });
      const { service, assets, writer } = createService();
      if (title.trim().length > 0 && title.trim().length <= 500) {
        const result = await service.commit(actor, files);
        expect(result.documents[0]?.title).toBe(title.trim());
      } else {
        await expect(service.commit(actor, files)).rejects.toThrow('documents/page.md');
        expect(assets.upload).not.toHaveBeenCalled();
        expect(writer.mutateTree).not.toHaveBeenCalled();
      }
    },
  );

  it('rejects invalid manifest tags before assets or page writes', async () => {
    const id = '00000000-0000-4000-8000-000000000301';
    const files = uploadZip({
      'manifest.json': strToU8(
        JSON.stringify({
          formatVersion: 1,
          documents: [
            {
              id,
              title: 'Page',
              parentId: null,
              sortOrder: 'a0',
              status: 'active',
              revision: 1,
              contentSchemaVersion: 3,
              tags: ['   '],
              path: 'documents/page.md',
              warnings: [],
            },
          ],
          assets: [],
          warnings: [],
        }),
      ),
      'documents/page.md': strToU8('# Page\n\nbody'),
    });
    const { service, assets, writer } = createService();

    await expect(service.commit(actor, files)).rejects.toMatchObject({
      name: 'Error',
      message: '页面包含无效标签：documents/page.md。',
    });
    expect(assets.upload).not.toHaveBeenCalled();
    expect(writer.mutateTree).not.toHaveBeenCalled();
  });
});
