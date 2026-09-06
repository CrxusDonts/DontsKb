import { describe, expect, it } from 'vitest';

import { assetExportPath, documentExportPath } from '../../../../../src/modules/exports/application/export-paths';

describe('export archive paths', () => {
  it('uses stable UUID document paths and strips unsafe attachment path components', () => {
    const id = '00000000-0000-4000-8000-000000000001';

    expect(documentExportPath(id)).toBe(`documents/${id}.md`);
    expect(assetExportPath(id, '../../private/notes.txt')).toBe(`assets/${id}/notes.txt`);
    expect(assetExportPath(id, '..\\private\\diagram.png')).toBe(`assets/${id}/diagram.png`);
  });

  it('removes control characters and falls back when no safe filename remains', () => {
    const id = '00000000-0000-4000-8000-000000000001';

    expect(assetExportPath(id, ' report\u0000\r\n.pdf ')).toBe(`assets/${id}/report.pdf`);
    expect(assetExportPath(id, '../\u0000\u0001')).toBe(`assets/${id}/attachment`);
    expect(assetExportPath(id, '..')).toBe(`assets/${id}/attachment`);
    expect(assetExportPath(id, '.')).toBe(`assets/${id}/attachment`);
  });
});
