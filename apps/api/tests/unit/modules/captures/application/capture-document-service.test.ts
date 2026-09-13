import { describe, expect, it } from 'vitest';
import {
  buildCaptureDocumentMarkdown,
  captureDocumentCommitSchema,
} from '../../../../../src/modules/captures/application/capture-document-service';

describe('capture document preview', () => {
  it('preserves literal user input without interpreting Markdown as instructions or media', () => {
    const result = buildCaptureDocumentMarkdown(
      {
        rawText: '# Heading\n![bad](https://remote.test/pixel)',
        note: 'my *reason*',
        sourceUrl: 'https://example.test/a(b)',
      },
      [],
    );
    expect(result).toContain('\\# Heading');
    expect(result).toContain('my \\*reason\\*');
    expect(result).toContain('## 来源');
    expect(result).toContain('<https://example.test/a%28b%29>');
  });
  it('requires preview digest and a stable operation id for commit', () => {
    expect(
      captureDocumentCommitSchema.safeParse({ baseRevision: 1, title: '页面', markdown: 'text', parentId: null })
        .success,
    ).toBe(false);
  });
});
