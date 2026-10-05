import { createHash } from 'node:crypto';

import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import {
  ImportArchiveInvalidError,
  ImportLimitExceededError,
  parseWorkspaceImport,
} from '../../../../../src/modules/imports/application/workspace-import-parser';

function upload(
  filename: string,
  bytes: Uint8Array,
  mimeType = filename.endsWith('.zip') ? 'application/zip' : 'text/markdown',
) {
  return { filename, mimeType, bytes };
}

describe('workspace import parser', () => {
  it.each(['report.html', 'report.HTM'])('keeps a ZIP HTML source as a private asset: %s', filename => {
    const html = strToU8('<script>console.log("源码")</script>');
    const archive = zipSync({ 'page.md': strToU8('# HTML\n\n内容'), [`assets/${filename}`]: html });
    const parsed = parseWorkspaceImport([upload('html.zip', archive)]);
    expect(parsed.assets).toEqual([expect.objectContaining({ filename, mimeType: 'text/html', bytes: html })]);
  });
  it('parses a DontsKb export manifest, preserves hierarchy and tags, and strips only its generated title heading', () => {
    const asset = Uint8Array.of(0x25, 0x50, 0x44, 0x46, 0x2d, 0x31);
    const manifest = {
      formatVersion: 1,
      createdAt: '2026-09-07T00:00:00.000Z',
      documents: [
        {
          id: '00000000-0000-4000-8000-000000000001',
          title: 'Parent [one]',
          parentId: null,
          sortOrder: 'a0',
          manualSortOrder: false,
          status: 'active',
          revision: 1,
          contentSchemaVersion: 3,
          tags: ['alpha'],
          path: 'documents/parent.md',
          warnings: [],
        },
        {
          id: '00000000-0000-4000-8000-000000000002',
          title: 'Child',
          parentId: '00000000-0000-4000-8000-000000000001',
          sortOrder: 'a0',
          manualSortOrder: true,
          status: 'trashed',
          revision: 2,
          contentSchemaVersion: 3,
          tags: ['beta'],
          path: 'documents/child.md',
          warnings: [],
        },
      ],
      assets: [
        {
          id: '00000000-0000-4000-8000-000000000003',
          originalFilename: 'report.pdf',
          path: 'assets/report.pdf',
          size: asset.byteLength,
          sha256: createHash('sha256').update(asset).digest('hex'),
        },
      ],
      warnings: [],
    };
    const archive = zipSync({
      'manifest.json': strToU8(JSON.stringify(manifest)),
      'README.md': strToU8('# index'),
      'documents/parent.md': strToU8('# Parent \\[one\\]\n\nBody\n\n# Kept'),
      'documents/child.md': strToU8('# Child\n\nChild body'),
      'assets/report.pdf': asset,
    });

    const parsed = parseWorkspaceImport([upload('dontskb.zip', archive)]);

    expect(
      parsed.documents.map(document => ({
        sourcePath: document.sourcePath,
        path: document.path,
        parentPath: document.parentPath,
        title: document.title,
        tags: document.tags,
        markdown: document.markdown,
        manualSortOrder: document.manualSortOrder,
      })),
    ).toEqual([
      {
        sourcePath: 'documents/parent.md',
        path: 'documents/parent.md',
        parentPath: null,
        title: 'Parent [one]',
        tags: ['alpha'],
        markdown: 'Body\n\n# Kept',
        manualSortOrder: false,
      },
      {
        sourcePath: 'documents/child.md',
        path: 'documents/child.md',
        parentPath: 'documents/parent.md',
        title: 'Child',
        tags: ['beta'],
        markdown: 'Child body',
        manualSortOrder: true,
      },
    ]);
    expect(parsed.assets).toEqual([
      expect.objectContaining({
        sourcePath: 'assets/report.pdf',
        sourceId: manifest.assets[0]!.id,
        filename: 'report.pdf',
        mimeType: 'application/pdf',
        bytes: asset,
      }),
    ]);
    expect(parsed.warnings).toContainEqual({ path: 'documents/child.md', message: '回收站页面将作为新页面导入。' });
  });

  it('turns ordinary ZIP directories into folder pages and derives a Markdown title from the first H1', () => {
    const archive = zipSync({
      'guides/setup.md': strToU8('# Install\n\nRun it.'),
      'guides/reference/details.md': strToU8('Details body'),
    });

    const parsed = parseWorkspaceImport([upload('notes.zip', archive)]);

    expect(
      parsed.documents.map(document => ({
        path: document.path,
        parentPath: document.parentPath,
        title: document.title,
        markdown: document.markdown,
      })),
    ).toEqual([
      { path: 'guides/', parentPath: null, title: 'guides', markdown: '' },
      { path: 'guides/setup.md', parentPath: 'guides/', title: 'Install', markdown: 'Run it.' },
      { path: 'guides/reference/', parentPath: 'guides/', title: 'reference', markdown: '' },
      {
        path: 'guides/reference/details.md',
        parentPath: 'guides/reference/',
        title: 'details',
        markdown: 'Details body',
      },
    ]);
  });

  it.each([
    { name: 'unsafe path', entries: { '../outside.md': strToU8('x') }, error: ImportArchiveInvalidError },
    {
      name: 'unsupported manifest',
      entries: { 'manifest.json': strToU8('{"formatVersion":2,"documents":[],"assets":[]}') },
      error: ImportArchiveInvalidError,
    },
    {
      name: 'too many pages including folders',
      entries: Object.fromEntries(Array.from({ length: 101 }, (_, index) => [`p${index}.md`, strToU8('x')])),
      error: ImportLimitExceededError,
    },
  ])('rejects $name', ({ entries, error }) => {
    expect(() => parseWorkspaceImport([upload('bad.zip', zipSync(entries))])).toThrow(error);
  });

  it('rejects a ZIP whose central directory declares more than the inflated limit before extraction', () => {
    const archive = zipSync({ 'small.md': strToU8('small') });
    const central = archive.findIndex(
      (_, index) =>
        archive[index] === 0x50 &&
        archive[index + 1] === 0x4b &&
        archive[index + 2] === 0x01 &&
        archive[index + 3] === 0x02,
    );
    const forged = archive.slice();
    new DataView(forged.buffer, forged.byteOffset, forged.byteLength).setUint32(central + 24, 65 * 1024 * 1024, true);

    expect(() => parseWorkspaceImport([upload('bomb.zip', forged)])).toThrow(ImportLimitExceededError);
  });

  it('rejects forged small declared output even when its prefix CRC matches', () => {
    const archive = zipSync({ 'large.md': strToU8('x'.repeat(10_000)) });
    const reference = zipSync({ 'small.md': strToU8('x') });
    const central = archive.findIndex(
      (_, index) =>
        archive[index] === 0x50 &&
        archive[index + 1] === 0x4b &&
        archive[index + 2] === 0x01 &&
        archive[index + 3] === 0x02,
    );
    const referenceCentral = reference.findIndex(
      (_, index) =>
        reference[index] === 0x50 &&
        reference[index + 1] === 0x4b &&
        reference[index + 2] === 0x01 &&
        reference[index + 3] === 0x02,
    );
    const forged = archive.slice();
    const view = new DataView(forged.buffer, forged.byteOffset, forged.byteLength);
    view.setUint32(
      central + 16,
      new DataView(reference.buffer, reference.byteOffset, reference.byteLength).getUint32(referenceCentral + 16, true),
      true,
    );
    view.setUint32(central + 24, 1, true);

    expect(() => parseWorkspaceImport([upload('forged.zip', forged)])).toThrow(ImportArchiveInvalidError);
  });

  it('caps tiny archive assets before any upload loop can begin', () => {
    const entries = Object.fromEntries([
      ['page.md', strToU8('page')],
      ...(Array.from({ length: 101 }, (_, index) => [`asset-${index}.txt`, strToU8('x')]) as Array<
        [string, Uint8Array]
      >),
    ]);

    expect(() => parseWorkspaceImport([upload('assets.zip', zipSync(entries))])).toThrow(ImportLimitExceededError);
  });

  it('rejects duplicate direct Markdown paths instead of silently importing ambiguous pages', () => {
    expect(() =>
      parseWorkspaceImport([upload('same.md', strToU8('# one')), upload('same.md', strToU8('# two'))]),
    ).toThrow(ImportArchiveInvalidError);
  });

  it('ignores common macOS ZIP metadata with an explicit preview warning', () => {
    const parsed = parseWorkspaceImport([
      upload(
        'finder.zip',
        zipSync({
          'page.md': strToU8('# Page\n\nbody'),
          '.DS_Store': Uint8Array.of(0, 1),
          '__MACOSX/._page.md': Uint8Array.of(0, 1),
        }),
      ),
    ]);

    expect(parsed.documents).toHaveLength(1);
    expect(parsed.assets).toEqual([]);
    expect(parsed.warnings).toEqual([
      { path: '.DS_Store', message: '已忽略 macOS 归档元数据。' },
      { path: '__MACOSX/._page.md', message: '已忽略 macOS 归档元数据。' },
    ]);
  });

  it('rejects an empty supported manifest for both preview and commit preflight', () => {
    const archive = zipSync({
      'manifest.json': strToU8(JSON.stringify({ formatVersion: 1, documents: [], assets: [], warnings: [] })),
    });

    expect(() => parseWorkspaceImport([upload('empty.zip', archive)])).toThrow('manifest.json 不包含可导入页面。');
  });
});
