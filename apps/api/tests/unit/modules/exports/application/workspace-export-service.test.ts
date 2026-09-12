import { createHash } from 'node:crypto';

import type { EditorDocument } from '@dontskb/editor';
import type { ActorContext, DocumentId } from '@dontskb/shared';
import { strFromU8, unzipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AssetService } from '../../../../../src/modules/assets/application/asset-service';
import {
  assetExportPath,
  documentExportPath,
  relativeAssetHref,
} from '../../../../../src/modules/exports/application/export-paths';
import {
  ExportAssetIntegrityError,
  ExportAssetMissingError,
  ExportTooLargeError,
  MAX_EXPORT_ASSETS,
  MAX_EXPORT_DOCUMENTS,
  WorkspaceExportService,
} from '../../../../../src/modules/exports/application/workspace-export-service';
import type {
  ExportDocument,
  WorkspaceExportReader,
} from '../../../../../src/modules/exports/application/workspace-export-port';

const actor = {
  userId: '00000000-0000-4000-8000-000000000001',
  workspaceId: '00000000-0000-4000-8000-000000000002',
} as ActorContext;
const firstId = '00000000-0000-4000-8000-000000000010' as DocumentId;
const secondId = '00000000-0000-4000-8000-000000000011' as DocumentId;
const missingId = '00000000-0000-4000-8000-000000000012' as DocumentId;
const offScopeBlockId = 'section/问题 ?#%';
const assetId = '00000000-0000-4000-8000-000000000020';
const assetBytes = Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);

const firstContent: EditorDocument = {
  type: 'doc',
  content: [
    {
      type: 'callout',
      attrs: { blockId: 'first-callout', kind: 'warning' },
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'first-callout-text' },
          content: [
            {
              type: 'text',
              text: '需要留意',
              marks: [{ type: 'highlight' }],
            },
          ],
        },
      ],
    },
    {
      type: 'attachment',
      attrs: {
        blockId: 'first-asset',
        assetId,
        filename: 'node-name.pdf',
        mimeType: 'application/pdf',
        size: assetBytes.byteLength,
        alt: null,
      },
    },
    {
      type: 'paragraph',
      attrs: { blockId: 'first-link' },
      content: [
        { type: 'internalLink', attrs: { targetDocumentId: secondId, targetBlockId: null, label: '同名子页' } },
        { type: 'text', text: ' / ' },
        {
          type: 'internalLink',
          attrs: { targetDocumentId: missingId, targetBlockId: offScopeBlockId, label: '已删除目标' },
        },
      ],
    },
  ],
};

const secondContent: EditorDocument = {
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      attrs: { blockId: 'second-link' },
      content: [
        {
          type: 'internalLink',
          attrs: { targetDocumentId: firstId, targetBlockId: 'first-callout', label: '回到具体块' },
        },
      ],
    },
    {
      type: 'attachment',
      attrs: {
        blockId: 'second-asset',
        assetId,
        filename: 'other-name.pdf',
        mimeType: 'application/pdf',
        size: assetBytes.byteLength,
        alt: null,
      },
    },
  ],
};

function documents(): ExportDocument[] {
  return [
    {
      id: firstId,
      title: '同名页面 [一] <script>',
      parentId: null,
      status: 'active',
      revision: 3,
      sortOrder: 'a0',
      manualSortOrder: false,
      content: firstContent,
      contentSchemaVersion: 2,
      tags: ['中文', 'export'],
    },
    {
      id: secondId,
      title: '同名页面 [一] <script>',
      parentId: firstId,
      status: 'active',
      revision: 2,
      sortOrder: 'a1',
      manualSortOrder: false,
      content: secondContent,
      contentSchemaVersion: 2,
      tags: ['归档'],
    },
  ];
}

function createService(
  options: {
    snapshot?: readonly ExportDocument[];
    bytes?: Uint8Array;
    size?: number;
    sha256?: string;
    filename?: string;
    downloadError?: Error;
    maximumBytes?: number;
    maximumMarkdownBytes?: number;
  } = {},
) {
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
      appOrigin: 'https://kb.example.test',
      ...(options.maximumBytes === undefined ? {} : { maximumBytes: options.maximumBytes }),
      ...(options.maximumMarkdownBytes === undefined ? {} : { maximumMarkdownBytes: options.maximumMarkdownBytes }),
    }),
  };
}

const selected = { documentIds: [firstId], includeDescendants: true } as const;

afterEach(() => vi.useRealTimers());

describe('WorkspaceExportService', () => {
  it('builds a readable current-content archive with stable relative links, warnings, and one exact shared asset', async () => {
    const { service, downloads } = createService();
    const exported = await service.create(actor, selected);
    const files = unzipSync(exported.bytes);
    const firstMarkdown = strFromU8(files[documentExportPath(firstId)]!);
    const secondMarkdown = strFromU8(files[documentExportPath(secondId)]!);
    const manifest = JSON.parse(strFromU8(files['manifest.json']!));
    const readme = strFromU8(files['README.md']!);
    const assetPath = assetExportPath(assetId, '../原始/报告.pdf');

    expect(exported.filename).toBe('dontskb-export-2026-09-07.zip');
    expect(Object.keys(files).sort()).toEqual(
      ['README.md', assetPath, documentExportPath(firstId), documentExportPath(secondId), 'manifest.json'].sort(),
    );
    expect(files[assetPath]).toEqual(assetBytes);
    expect(downloads).toEqual([assetId]);
    expect(firstMarkdown).toContain('# 同名页面 \\[一\\] &lt;script&gt;');
    expect(firstMarkdown).not.toContain('<script>');
    expect(firstMarkdown).toContain(`](./${secondId}.md)`);
    expect(firstMarkdown).toContain('已删除目标');
    expect(firstMarkdown).toContain(
      `https://kb.example.test/documents/${missingId}?block=section%2F%E9%97%AE%E9%A2%98+%3F%23%25`,
    );
    expect(firstMarkdown).toContain(`](${relativeAssetHref(assetPath)})`);
    expect(secondMarkdown).toContain(`](./${firstId}.md)`);
    expect(secondMarkdown).not.toContain('#first-callout');
    expect(readme).toContain('[同名页面 \\[一\\] &lt;script&gt;]');
    expect(readme).toContain(`  - [同名页面 \\[一\\] &lt;script&gt;](${documentExportPath(secondId)})`);
    expect(readme).not.toContain('<script>');
    expect(readme).toContain('active');
    expect(readme).toContain(firstId);
    expect(manifest).toMatchObject({
      formatVersion: 1,
      createdAt: '2026-09-07T03:04:05.000Z',
      documents: [
        {
          id: firstId,
          title: '同名页面 [一] <script>',
          parentId: null,
          status: 'active',
          revision: 3,
          sortOrder: 'a0',
          manualSortOrder: false,
          contentSchemaVersion: 2,
          tags: ['中文', 'export'],
          path: documentExportPath(firstId),
        },
        {
          id: secondId,
          title: '同名页面 [一] <script>',
          parentId: firstId,
          status: 'active',
          revision: 2,
          sortOrder: 'a1',
          manualSortOrder: false,
          contentSchemaVersion: 2,
          tags: ['归档'],
          path: documentExportPath(secondId),
        },
      ],
      assets: [
        {
          id: assetId,
          originalFilename: '../原始/报告.pdf',
          path: assetPath,
          size: assetBytes.byteLength,
          sha256: createHash('sha256').update(assetBytes).digest('hex'),
        },
      ],
    });
    expect(manifest.warnings.every((warning: { documentId?: string }) => warning.documentId)).toBe(true);
    expect(manifest.warnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ documentId: firstId, code: 'LOSSY_FORMAT' }),
        expect.objectContaining({ documentId: secondId, code: 'LOSSY_FORMAT' }),
        expect.objectContaining({ documentId: firstId, message: expect.stringContaining('not included') }),
        expect.objectContaining({ documentId: secondId, message: expect.stringContaining('Block address') }),
      ]),
    );
    expect(manifest.warnings).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          documentId: firstId,
          path: 'document.content[2].content[2]',
          message: expect.stringContaining('Block address is omitted'),
        }),
      ]),
    );
  });

  it('exports untouched siblings in the same natural title order shown by the page tree', async () => {
    const [first, second] = documents();
    const snapshot = [
      { ...first!, title: '页面 10', parentId: null, sortOrder: 'a0', manualSortOrder: false },
      { ...second!, title: '页面 2', parentId: null, sortOrder: 'a1', manualSortOrder: false },
    ];
    const { service } = createService({ snapshot });

    const files = unzipSync(
      (
        await service.create(actor, {
          documentIds: [firstId, secondId],
          includeDescendants: false,
        })
      ).bytes,
    );
    const manifest = JSON.parse(strFromU8(files['manifest.json']!));
    const readme = strFromU8(files['README.md']!);

    expect(manifest.documents.map((document: { id: string }) => document.id)).toEqual([secondId, firstId]);
    expect(readme.indexOf('页面 2')).toBeLessThan(readme.indexOf('页面 10'));
  });

  it('fails the whole export when referenced asset bytes are missing', async () => {
    const { service } = createService({ downloadError: new Error('missing file') });

    await expect(service.create(actor, selected)).rejects.toBeInstanceOf(ExportAssetMissingError);
  });

  it.each([
    { size: assetBytes.byteLength + 1, label: 'size' },
    { sha256: '0'.repeat(64), label: 'SHA-256' },
  ])('fails the whole export when asset $label metadata does not match bytes', async ({ size, sha256 }) => {
    const { service } = createService({
      ...(size === undefined ? {} : { size }),
      ...(sha256 === undefined ? {} : { sha256 }),
    });

    await expect(service.create(actor, selected)).rejects.toBeInstanceOf(ExportAssetIntegrityError);
  });

  it('rejects before retaining an entry that crosses the configured aggregate limit', async () => {
    const { service } = createService({ maximumBytes: 1 });

    await expect(service.create(actor, selected)).rejects.toBeInstanceOf(ExportTooLargeError);
  });

  it('normalizes an unselected parent to null so the partial hierarchy can be imported', async () => {
    const child = documents()[1]!;
    const { service } = createService({ snapshot: [child] });
    const files = unzipSync(
      (
        await service.create(actor, {
          documentIds: [secondId],
          includeDescendants: false,
        })
      ).bytes,
    );
    const manifest = JSON.parse(strFromU8(files['manifest.json']!));

    expect(manifest.documents).toMatchObject([{ id: secondId, parentId: null }]);
  });

  it('breaks a cyclic selected hierarchy deterministically and records a warning', async () => {
    const [first, second] = documents();
    const { service } = createService({
      snapshot: [
        { ...first!, parentId: secondId },
        { ...second!, parentId: firstId },
      ],
    });
    const files = unzipSync((await service.create(actor, selected)).bytes);
    const manifest = JSON.parse(strFromU8(files['manifest.json']!));

    expect(manifest.documents).toMatchObject([
      { id: firstId, parentId: null },
      { id: secondId, parentId: firstId },
    ]);
    expect(manifest.warnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ documentId: firstId, message: expect.stringContaining('Cyclic hierarchy') }),
      ]),
    );
  });

  it('produces deterministic bytes for an identical snapshot and timestamp', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2030-01-01T00:00:00.000Z'));
    const first = await createService().service.create(actor, selected);
    vi.setSystemTime(new Date('2040-01-01T00:00:00.000Z'));
    const second = await createService().service.create(actor, selected);

    expect(second.bytes).toEqual(first.bytes);
  });

  it('checks the final ZIP size including metadata at the exact configured boundary', async () => {
    const exact = await createService().service.create(actor, selected);
    await expect(
      createService({ maximumBytes: exact.bytes.byteLength }).service.create(actor, selected),
    ).resolves.toBeDefined();
    await expect(
      createService({ maximumBytes: exact.bytes.byteLength - 1 }).service.create(actor, selected),
    ).rejects.toBeInstanceOf(ExportTooLargeError);
  });

  it('rejects a Markdown entry above the per-file limit', async () => {
    const content = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'large' },
          content: [{ type: 'text', text: '1234567890' }],
        },
      ],
    } as EditorDocument;
    const { service } = createService({
      snapshot: [{ ...documents()[0]!, content }],
      maximumMarkdownBytes: 8,
    });

    await expect(service.create(actor, selected)).rejects.toBeInstanceOf(ExportTooLargeError);
  });

  it('rejects more than the page cap even if a reader violates its bounded-scope contract', async () => {
    const snapshot = Array.from({ length: MAX_EXPORT_DOCUMENTS + 1 }, (_, index) => ({
      ...documents()[0]!,
      id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}` as DocumentId,
      content: firstContent,
    }));
    const { service, downloads } = createService({ snapshot });

    await expect(service.create(actor, selected)).rejects.toBeInstanceOf(ExportTooLargeError);
    expect(downloads).toEqual([]);
  });

  it('rejects more than the distinct asset cap before reading any bytes', async () => {
    const snapshot = Array.from({ length: MAX_EXPORT_DOCUMENTS }, (_, index) => {
      const id = `00000000-0000-4000-8002-${String(index).padStart(12, '0')}` as DocumentId;
      const references = index === 0 ? [0, MAX_EXPORT_ASSETS] : [index];
      return {
        ...documents()[0]!,
        id,
        parentId: null,
        content: {
          type: 'doc',
          content: references.map(assetIndex => ({
            type: 'attachment',
            attrs: {
              blockId: `asset-${assetIndex}`,
              assetId: `00000000-0000-4000-8001-${String(assetIndex).padStart(12, '0')}`,
              filename: 'a.pdf',
              mimeType: 'application/pdf',
              size: 1,
              alt: null,
            },
          })),
        } as EditorDocument,
      };
    });
    const { service, downloads } = createService({ snapshot });

    await expect(service.create(actor, selected)).rejects.toBeInstanceOf(ExportTooLargeError);
    expect(downloads).toEqual([]);
  });
});
