import { describe, expect, it } from 'vitest';
import type { DocumentId } from '@dontskb/shared';
import type { AssetMetadata } from '../../../../../src/modules/assets/domain/asset';
import { compileImport } from '../../../../../src/modules/imports/application/workspace-import-plan';
import {
  ImportArchiveInvalidError,
  type ParsedWorkspaceImport,
} from '../../../../../src/modules/imports/application/workspace-import-parser';

const asset: AssetMetadata = {
  id: '00000000-0000-4000-8000-000000000010',
  filename: 'report.html',
  mimeType: 'text/html',
  size: 123,
  sha256: 'a'.repeat(64),
  createdAt: new Date(),
};
const parsed: ParsedWorkspaceImport = {
  assets: [],
  warnings: [],
  documents: [
    {
      sourceKey: 'documents/page.md',
      sourcePath: 'documents/page.md',
      parentSourceKey: null,
      path: 'documents/page.md',
      parentPath: null,
      displayPath: 'Page',
      title: 'Page',
      tags: [],
      markdown:
        '```dontskb-html\n' +
        JSON.stringify({
          source: '../assets/report.html',
          title: '报告',
          caption: null,
          height: 420,
          externalResources: true,
        }) +
        '\n```',
    },
  ],
};
const ids = new Map([['documents/page.md', '00000000-0000-4000-8000-000000000020' as DocumentId]]);

describe('HTML import resolution', () => {
  it('resolves an HTML directive to new confirmed asset metadata and marks the original source as referenced', () => {
    const compiled = compileImport(parsed, ids, new Map([['assets/report.html', asset]]));
    expect(compiled.documents[0]!.content.content![0]).toMatchObject({
      type: 'htmlEmbed',
      attrs: { assetId: asset.id, filename: asset.filename, mimeType: 'text/html', size: 123, title: '报告' },
    });
    expect(compiled.referencedAssetPaths).toEqual(new Set(['assets/report.html']));
    expect(compiled.warnings).toEqual([]);
  });

  it('rejects a missing HTML source instead of silently dropping the directive', () => {
    expect(() => compileImport(parsed, ids, new Map())).toThrow(ImportArchiveInvalidError);
  });

  it('rejects a directive whose source resolves to a non-HTML asset', () => {
    expect(() =>
      compileImport(parsed, ids, new Map([['assets/report.html', { ...asset, mimeType: 'text/plain' }]])),
    ).toThrow(ImportArchiveInvalidError);
  });
});
