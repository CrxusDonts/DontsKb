import { createHash } from 'node:crypto';

import type { EditorDocument } from '@dontskb/editor';
import type { ActorContext, DocumentId } from '@dontskb/shared';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import type { AssetService } from '../../../../../src/modules/assets/application/asset-service';
import { assetExportPath, documentExportPath, relativeAssetHref } from '../../../../../src/modules/exports/application/export-paths';
import {
  ExportAssetIntegrityError,
  ExportAssetMissingError,
  ExportTooLargeError,
  WorkspaceExportService,
} from '../../../../../src/modules/exports/application/workspace-export-service';
import type { ExportDocument, WorkspaceExportReader } from '../../../../../src/modules/exports/application/workspace-export-port';

const actor = {
  userId: '00000000-0000-4000-8000-000000000001',
  workspaceId: '00000000-0000-4000-8000-000000000002',
} as ActorContext;
const firstId = '00000000-0000-4000-8000-000000000010' as DocumentId;
const secondId = '00000000-0000-4000-8000-000000000011' as DocumentId;
const missingId = '00000000-0000-4000-8000-000000000012' as DocumentId;
const assetId = '00000000-0000-4000-8000-000000000020';
const assetBytes = Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);

const firstContent: EditorDocument = {
  type: 'doc',
  content: [
    {
      type: 'callout', attrs: { blockId: 'first-callout', kind: 'warning' }, content: [{
        type: 'paragraph', attrs: { blockId: 'first-callout-text' }, content: [{
          type: 'text', text: '需要留意', marks: [{ type: 'highlight' }],
        }],
      }],
    },
    {
      type: 'attachment',
      attrs: { blockId: 'first-asset', assetId, filename: 'node-name.pdf', mimeType: 'application/pdf', size: assetBytes.byteLength, alt: null },
    },
    {
      type: 'paragraph', attrs: { blockId: 'first-link' }, content: [
        { type: 'internalLink', attrs: { targetDocumentId: secondId, targetBlockId: null, label: '同名子页' } },
        { type: 'text', text: ' / ' },
        { type: 'internalLink', attrs: { targetDocumentId: missingId, targetBlockId: null, label: '已删除目标' } },
      ],
    },
  ],
};

const secondContent: EditorDocument = {
  type: 'doc',
  content: [
    {
      type: 'paragraph', attrs: { blockId: 'second-link' }, content: [{
        type: 'internalLink', attrs: { targetDocumentId: firstId, targetBlockId: 'first-callout', label: '回到具体块' },
      }],
    },
    {
      type: 'attachment',
      attrs: { blockId: 'second-asset', assetId, filename: 'other-name.pdf', mimeType: 'application/pdf', size: assetBytes.byteLength, alt: null },
    },
  ],
};

function documents(): ExportDocument[] {
  return [
    {
      id: firstId, title: '同名页面 [一] <script>', parentId: null, status: 'active', revision: 3, sortOrder: 'a0',
      content: firstContent, contentSchemaVersion: 2, tags: ['中文', 'export'],
    },
    {
      id: secondId, title: '同名页面 [一] <script>', parentId: firstId, status: 'trashed', revision: 2, sortOrder: 'a1',
      content: secondContent, contentSchemaVersion: 2, tags: ['归档'],
    },
  ];
}

function createService(options: {
  snapshot?: readonly ExportDocument[];
  bytes?: Uint8Array;
  size?: number;
  sha256?: string;
  filename?: string;
  downloadError?: Error;
  maximumBytes?: number;
} = {}) {
  const reader: WorkspaceExportReader = {
    readSnapshot: async () => options.snapshot ?? documents(),
  };
  const downloads: string[] = [];
  const assets = {
    download: async (_actor: ActorContext, id: string) => {
      downloads.push(id);
      if (options.downloadError) throw options.downloadError;
      const bytes = options.bytes ?? assetBytes;
      return {
        asset: {
          id,
          filename: options.filename ?? '../原始/报告.pdf',
          mimeType: 'application/pdf' as const,
          size: options.size ?? bytes.byteLength,
          sha256: options.sha256 ?? createHash('sha256').update(bytes).digest('hex'),
          createdAt: new Date('2026-09-06T00:00:00.000Z'),
        },
        bytes,
      };
    },
  } satisfies Pick<AssetService, 'download'>;
  return {
    downloads,
    service: new WorkspaceExportService(reader, assets, {
      now: () => new Date('2026-09-07T03:04:05.000Z'),
      ...(options.maximumBytes === undefined ? {} : { maximumBytes: options.maximumBytes }),
    }),
  };
}

describe('WorkspaceExportService', () => {
  it('builds a readable current-content archive with stable relative links, warnings, and one exact shared asset', async () => {
    const { service, downloads } = createService();
    const exported = await service.create(actor);
    const files = unzipSync(exported.bytes);
    const firstMarkdown = strFromU8(files[documentExportPath(firstId)]!);
    const secondMarkdown = strFromU8(files[documentExportPath(secondId)]!);
    const manifest = JSON.parse(strFromU8(files['manifest.json']!));
    const readme = strFromU8(files['README.md']!);
    const assetPath = assetExportPath(assetId, '../原始/报告.pdf');

    expect(exported.filename).toBe('dontskb-export-2026-09-07.zip');
    expect(Object.keys(files).sort()).toEqual([
      'README.md', assetPath, documentExportPath(firstId), documentExportPath(secondId), 'manifest.json',
    ].sort());
    expect(files[assetPath]).toEqual(assetBytes);
    expect(downloads).toEqual([assetId]);
    expect(firstMarkdown).toContain('# 同名页面 \\[一\\] &lt;script&gt;');
    expect(firstMarkdown).not.toContain('<script>');
    expect(firstMarkdown).toContain(`](./${secondId}.md)`);
    expect(firstMarkdown).toContain('已删除目标');
    expect(firstMarkdown).not.toContain(missingId);
    expect(firstMarkdown).toContain(`](${relativeAssetHref(assetPath)})`);
    expect(secondMarkdown).toContain(`](./${firstId}.md)`);
    expect(secondMarkdown).not.toContain('#first-callout');
    expect(readme).toContain('[同名页面 \\[一\\] &lt;script&gt;]');
    expect(readme).toContain(`  - [同名页面 \\[一\\] &lt;script&gt;](${documentExportPath(secondId)})`);
    expect(readme).not.toContain('<script>');
    expect(readme).toContain('trashed');
    expect(readme).toContain(firstId);
    expect(manifest).toMatchObject({
      formatVersion: 1,
      createdAt: '2026-09-07T03:04:05.000Z',
      documents: [
        { id: firstId, title: '同名页面 [一] <script>', parentId: null, status: 'active', revision: 3, sortOrder: 'a0', contentSchemaVersion: 2, tags: ['中文', 'export'], path: documentExportPath(firstId) },
        { id: secondId, title: '同名页面 [一] <script>', parentId: firstId, status: 'trashed', revision: 2, sortOrder: 'a1', contentSchemaVersion: 2, tags: ['归档'], path: documentExportPath(secondId) },
      ],
      assets: [{ id: assetId, originalFilename: '../原始/报告.pdf', path: assetPath, size: assetBytes.byteLength, sha256: createHash('sha256').update(assetBytes).digest('hex') }],
    });
    expect(manifest.warnings.every((warning: { documentId?: string }) => warning.documentId)).toBe(true);
    expect(manifest.warnings).toEqual(expect.arrayContaining([
      expect.objectContaining({ documentId: firstId, code: 'LOSSY_FORMAT' }),
      expect.objectContaining({ documentId: secondId, code: 'LOSSY_FORMAT' }),
      expect.objectContaining({ documentId: firstId, message: expect.stringContaining('not included') }),
      expect.objectContaining({ documentId: secondId, message: expect.stringContaining('Block address') }),
    ]));
  });

  it('exports an empty workspace without requesting asset bytes', async () => {
    const { service, downloads } = createService({ snapshot: [] });
    const files = unzipSync((await service.create(actor)).bytes);
    const manifest = JSON.parse(strFromU8(files['manifest.json']!));

    expect(Object.keys(files).sort()).toEqual(['README.md', 'manifest.json']);
    expect(manifest).toMatchObject({ documents: [], assets: [], warnings: [] });
    expect(downloads).toEqual([]);
  });

  it('fails the whole export when referenced asset bytes are missing', async () => {
    const { service } = createService({ downloadError: new Error('missing file') });

    await expect(service.create(actor)).rejects.toBeInstanceOf(ExportAssetMissingError);
  });

  it.each([
    { size: assetBytes.byteLength + 1, label: 'size' },
    { sha256: '0'.repeat(64), label: 'SHA-256' },
  ])('fails the whole export when asset $label metadata does not match bytes', async ({ size, sha256 }) => {
    const { service } = createService({ ...(size === undefined ? {} : { size }), ...(sha256 === undefined ? {} : { sha256 }) });

    await expect(service.create(actor)).rejects.toBeInstanceOf(ExportAssetIntegrityError);
  });

  it('rejects before retaining an entry that crosses the configured aggregate limit', async () => {
    const { service } = createService({ snapshot: [], maximumBytes: 1 });

    await expect(service.create(actor)).rejects.toBeInstanceOf(ExportTooLargeError);
  });
});
