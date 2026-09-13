import { type EditorBlock, extractPlainText } from '@dontskb/editor';
import { fromMarkdown } from '@dontskb/editor/markdown';

const literalText = (node: EditorBlock): string =>
  node.type === 'hardBreak' ? '\n' : (node.text ?? node.content?.map(literalText).join('') ?? '');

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
    expect(fromMarkdown(result).content.content?.at(-1)?.content?.[0]?.marks).toEqual([
      { type: 'link', attrs: expect.objectContaining({ href: 'https://example.test/a%28b%29' }) },
    ]);
  });
  it('requires preview digest and a stable operation id for commit', () => {
    expect(
      captureDocumentCommitSchema.safeParse({ baseRevision: 1, title: '页面', markdown: 'text', parentId: null })
        .success,
    ).toBe(false);
  });
  it.each([
    ['entities', '&amp; &lt; &#32; &#9; &#x4e2d; &nbsp; 中文'],
    ['setext', 'abc\n===\ndef\n---'],
    ['block syntax', '# heading\n- item\n1. item\n> quote\n```ts\nconst value = 1\n```'],
    ['indentation', '    four spaces\n\ttab\n  two spaces'],
    ['backslashes', String.raw`a \\ b \* c`],
    ['blank lines', '\n中文\n\n\n第二段\n\n'],
    ['chinese', '你好，世界。\n第二行：原样保留！'],
    ['literal HTML', '<br> <br/> &lt;br&gt; <script>alert(1)</script>'],
    ['GFM www autolink', 'www.example.com/path?q=value'],
    ['break with trailing spaces', '\n   '],
    ['break with trailing tab and spaces', '\n\t  '],
    ['whitespace only', '\n'],
    ['trailing whitespace', 'abc  \n末行\t  '],
  ])('roundtrips %s as literal paragraphs through the shared codec', (_label, rawText) => {
    const markdown = buildCaptureDocumentMarkdown({ rawText: rawText!, note: rawText!, sourceUrl: null }, []);
    const parsed = fromMarkdown(markdown).content;
    expect(
      parsed.content
        ?.filter(block => block.type === 'heading')
        .map(block => extractPlainText({ type: 'doc', content: [block] })),
    ).toEqual(['我的备注', '原始输入']);
    const sections = parsed.content?.filter(block => block.type !== 'heading') ?? [];
    expect(sections.every(block => block.type === 'paragraph')).toBe(true);
    expect(sections).toHaveLength(2);
    for (const paragraph of sections) expect(literalText(paragraph)).toBe(rawText);
  });

  it('accepts the expanded Markdown of the maximum legal literal input', () => {
    const markdown = buildCaptureDocumentMarkdown(
      { rawText: '&'.repeat(20000), note: '&'.repeat(10000), sourceUrl: null },
      [],
    );
    expect(markdown.length).toBeGreaterThan(100000);
    expect(
      captureDocumentCommitSchema.safeParse({
        baseRevision: 1,
        title: '最大输入',
        markdown,
        parentId: null,
        digest: 'a'.repeat(64),
        clientOperationId: '11111111-1111-4111-8111-111111111111',
      }).success,
    ).toBe(true);
    const paragraphs = fromMarkdown(markdown).content.content?.filter(node => node.type === 'paragraph') ?? [];
    expect(paragraphs.map(literalText)).toEqual(['&'.repeat(10000), '&'.repeat(20000)]);
  });
  it('does not promote literal URLs into links or captured asset blocks', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const rawText = `https://capture-assets.invalid/${id}`;
    const markdown = buildCaptureDocumentMarkdown({ rawText, note: 'hello@example.test', sourceUrl: null }, [id]);
    const content = fromMarkdown(markdown, {
      assetReference: href =>
        href === rawText ? { assetId: id, filename: '保存的附件', mimeType: 'image/png', size: 10 } : null,
    }).content;
    expect(content.content?.slice(0, 4).map(node => node.type)).toEqual([
      'heading',
      'paragraph',
      'heading',
      'paragraph',
    ]);
    expect(content.content?.[3]?.content).toEqual([{ type: 'text', text: rawText }]);
    expect(content.content?.filter(node => node.type === 'attachment')).toHaveLength(1);
  });
});
