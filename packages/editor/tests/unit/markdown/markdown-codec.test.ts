import { describe, expect, it } from 'vitest';
import {
  type EditorBlock,
  type EditorDocument,
  extractPlainText,
  parseEditorDocument,
} from '../../../src/content-schema';
import { CURRENT_CONTENT_SCHEMA_VERSION } from '../../../src/content-schema-version';
import { fromMarkdown, toMarkdown } from '../../../src/markdown/markdown-codec';
import { repairMissingBlockIds } from '../../../src/tiptap/block-id';
import {
  codeSpanRoundtripCases,
  paragraphRoundtripCases,
  supportedMarkdown,
  unsupportedMarkdown,
} from '../../fixtures/markdown/samples';

const context = {
  assetHref: (id: string) => `https://export.test/assets/${id}`,
  documentHref: (id: string, block: string | null) => `https://export.test/${id}${block ? `#${block}` : ''}`,
};
const nodes = (node: EditorBlock): EditorBlock[] => [node, ...(node.content ?? []).flatMap(nodes)];
describe('standalone markdown codec', () => {
  it.each(['[`label`](https://example.test)', '**`label`**', '*`label`*', '~~`label`~~'])(
    'keeps code and reports incompatible Markdown marks: %s',
    source => {
      const result = fromMarkdown(`# Heading\n\n${source}\n\n- **ordinary**`);
      expect(parseEditorDocument(result.content)).toEqual(result.content);
      expect(result.content.content?.map(node => node.type)).toEqual(['heading', 'paragraph', 'bulletList']);
      expect(nodes(result.content).find(node => node.text === 'label')?.marks).toEqual([{ type: 'code' }]);
      expect(nodes(result.content).find(node => node.text === 'ordinary')?.marks).toEqual([{ type: 'bold' }]);
      expect(extractPlainText(result.content)).toContain('label');
      expect(result.warnings).toEqual([
        {
          code: 'LOSSY_FORMAT',
          path: 'document.content[1].content[0].marks',
          message: 'Inline code excludes other formatting; code and text are preserved.',
        },
      ]);
    },
  );
  it('imports standard structures and marks with fresh valid version 4 block identities', () => {
    const result = fromMarkdown(supportedMarkdown);
    expect(result.contentSchemaVersion).toBe(CURRENT_CONTENT_SCHEMA_VERSION);
    expect(result.content.content?.map(n => n.type)).toEqual([
      'heading',
      'paragraph',
      'orderedList',
      'bulletList',
      'taskList',
      'blockquote',
      'horizontalRule',
      'codeBlock',
      'paragraph',
    ]);
    expect(nodes(result.content).find(n => n.type === 'orderedList')?.attrs?.start).toBe(3);
    expect(
      nodes(result.content)
        .filter(n => n.type === 'taskItem')
        .map(n => n.attrs?.checked),
    ).toEqual([true, false]);
    expect(
      nodes(result.content)
        .flatMap(n => n.marks ?? [])
        .map(n => n.type),
    ).toEqual(expect.arrayContaining(['bold', 'italic', 'strike', 'code', 'link']));
    expect(parseEditorDocument(result.content)).toEqual(result.content);
    const ids = nodes(result.content).flatMap(n => (n.attrs?.blockId ? [n.attrs.blockId] : []));
    expect(new Set(ids).size).toBe(ids.length);
    expect(nodes(fromMarkdown(supportedMarkdown).content).some(n => ids.some(id => id === n.attrs?.blockId))).toBe(
      false,
    );
    expect(extractPlainText(fromMarkdown(toMarkdown(result.content, context).markdown).content)).toBe(
      extractPlainText(result.content),
    );
  });
  it('preserves table structure, external image labels and literal raw HTML with warnings', () => {
    const result = fromMarkdown(unsupportedMarkdown);
    const text = extractPlainText(result.content);
    for (const value of [
      'a',
      'b',
      '1',
      '2',
      'remote',
      '<script>alert(1)</script>',
      '<span onclick="evil()">visible</span>',
    ])
      expect(text).toContain(value);
    expect(result.warnings.map(w => w.code)).toEqual(expect.arrayContaining(['EXTERNAL_IMAGE', 'LOSSY_FORMAT']));
    expect(nodes(result.content).some(n => n.type === 'assetImage')).toBe(false);
    expect(result.warnings.every(w => w.path.length > 0 && w.message.length > 0)).toBe(true);
  });
  it('exports every custom node and lossy mark using safe supplied URLs without mutating content', () => {
    const id = '00000000-0000-4000-8000-000000000010';
    const content = repairMissingBlockIds({
      type: 'doc',
      content: [
        {
          type: 'callout',
          attrs: { kind: 'warning' },
          content: [
            {
              type: 'blockquote',
              content: [
                {
                  type: 'paragraph',
                  content: [{ type: 'text', text: 'notice', marks: [{ type: 'highlight' }, { type: 'underline' }] }],
                },
              ],
            },
          ],
        },
        {
          type: 'assetImage',
          attrs: { assetId: id, filename: 'photo.png', mimeType: 'image/png', size: 7, alt: 'photo' },
        },
        {
          type: 'attachment',
          attrs: { assetId: id, filename: 'file.pdf', mimeType: 'application/pdf', size: 7, alt: null },
        },
        {
          type: 'paragraph',
          content: [{ type: 'internalLink', attrs: { targetDocumentId: id, targetBlockId: 'block', label: 'target' } }],
        },
        { type: 'codeBlock', attrs: { language: 'md' }, content: [{ type: 'text', text: '```\ncontent\n```' }] },
      ],
    } as EditorDocument);
    const before = JSON.stringify(content);
    const result = toMarkdown(content, context);
    expect(extractPlainText(fromMarkdown(result.markdown).content)).toContain('[warning]');
    expect(result.markdown).toContain('notice');
    expect(result.markdown).toContain(`![photo](https://export.test/assets/${id})`);
    expect(result.markdown).toContain(`[file.pdf](https://export.test/assets/${id})`);
    expect(result.markdown).toContain(`[target](https://export.test/${id}#block)`);
    expect(result.warnings.filter(w => w.code === 'LOSSY_FORMAT').length).toBeGreaterThanOrEqual(3);
    expect(extractPlainText(fromMarkdown(result.markdown).content)).toContain('```\ncontent\n```');
    expect(JSON.stringify(content)).toBe(before);
    const unsafe = toMarkdown(content, { assetHref: () => 'blob:private', documentHref: () => '/private/user/file' });
    expect(unsafe.markdown).not.toMatch(/blob:|\/private\/user/);
    expect(unsafe.markdown).toContain('photo');
  });
  it('removes unsafe imported links while preserving labels and ordinary empty content', () => {
    const content = fromMarkdown('[label](javascript:alert%281%29)').content;
    expect(extractPlainText(content)).toBe('label');
    expect(nodes(content).flatMap(n => n.marks ?? [])).toEqual([]);
    expect(parseEditorDocument(fromMarkdown('').content).content?.[0]?.type).toBe('paragraph');
  });
  it('supports trusted portable export references and rejects filesystem and unsafe URL forms', () => {
    const document = repairMissingBlockIds({
      type: 'doc',
      content: [
        {
          type: 'attachment',
          attrs: {
            assetId: '00000000-0000-4000-8000-000000000010',
            filename: 'file.pdf',
            mimeType: 'application/pdf',
            size: 1,
          },
        },
      ],
    } as EditorDocument);
    for (const href of ['./assets/file.pdf', '../assets/file.pdf', '#asset']) {
      expect(toMarkdown(document, { ...context, assetHref: () => href }).markdown).toBe(`[file.pdf](${href})`);
    }
    for (const href of [
      '/private/file.pdf',
      '//host/path',
      'C:\\private\\file.pdf',
      'javascript:alert(1)',
      'data:text/plain,x',
      'file:///private/file.pdf',
      'blob:private',
      './bad\npath',
    ]) {
      const result = toMarkdown(document, { ...context, assetHref: () => href });
      expect(result.markdown).toBe('file.pdf');
      expect(result.warnings.map(w => w.code)).toContain('LOSSY_FORMAT');
    }
    const imported = fromMarkdown('[relative](./note.md)');
    expect(extractPlainText(imported.content)).toBe('relative');
    expect(nodes(imported.content).flatMap(n => n.marks ?? [])).toEqual([]);
    expect(imported.warnings.map(w => w.code)).toContain('LOSSY_FORMAT');
  });
  it('restores trusted relative document and asset references with caller supplied identities', () => {
    const documentId = '00000000-0000-4000-8000-000000000010';
    const imageId = '00000000-0000-4000-8000-000000000011';
    const attachmentId = '00000000-0000-4000-8000-000000000012';
    const result = fromMarkdown(
      '[Child](./child.md)\n\n![Plot](../assets/image.png)\n\n[report.pdf](../assets/report.pdf)',
      {
        documentReference: (href, label) =>
          href === './child.md' ? { targetDocumentId: documentId, targetBlockId: null, label } : null,
        assetReference: (href, kind, label) => {
          if (href === '../assets/image.png' && kind === 'image') {
            return { assetId: imageId, filename: 'image.png', mimeType: 'image/png', size: 8, alt: label };
          }
          if (href === '../assets/report.pdf' && kind === 'attachment') {
            return { assetId: attachmentId, filename: 'report.pdf', mimeType: 'application/pdf', size: 12, alt: null };
          }
          return null;
        },
      },
    );

    expect(result.content.content?.map(node => node.type)).toEqual(['paragraph', 'assetImage', 'attachment']);
    expect(result.content.content?.[0]?.content).toEqual([
      {
        type: 'internalLink',
        attrs: { targetDocumentId: documentId, targetBlockId: null, label: 'Child' },
      },
    ]);
    expect(result.content.content?.[1]?.attrs).toMatchObject({ assetId: imageId, filename: 'image.png', alt: 'Plot' });
    expect(result.content.content?.[2]?.attrs).toMatchObject({ assetId: attachmentId, filename: 'report.pdf' });
    expect(parseEditorDocument(result.content)).toEqual(result.content);
    expect(result.warnings).toEqual([]);
  });
  it('splits root paragraphs around mapped block assets and keeps nested labels readable', () => {
    const assetId = '00000000-0000-4000-8000-000000000012';
    const assetReference = (_href: string, kind: 'image' | 'attachment' | 'html', label: string) => ({
      assetId,
      filename: 'report.pdf',
      mimeType: 'application/pdf',
      size: 12,
      alt: kind === 'image' ? label : null,
    });
    const result = fromMarkdown('before [report](./report.pdf) after\n\n- nested [report](./report.pdf) text', {
      assetReference,
    });

    expect(result.content.content?.map(node => node.type)).toEqual([
      'paragraph',
      'attachment',
      'paragraph',
      'bulletList',
    ]);
    expect(extractPlainText(result.content)).toContain('before \nreport.pdf\n after');
    expect(extractPlainText(result.content)).toContain('nested report text');
    expect(nodes(result.content).filter(node => node.type === 'attachment')).toHaveLength(1);
    expect(parseEditorDocument(result.content)).toEqual(result.content);
    expect(result.warnings).toContainEqual(
      expect.objectContaining({
        code: 'LOSSY_FORMAT',
        message: expect.stringContaining('nested'),
      }),
    );
  });
  it('keeps inline HTML literal and image alt text readable inside nested list paragraphs', () => {
    const result = fromMarkdown('- before <em>literal</em> ![alt](https://example.test/img.png) after');
    expect(extractPlainText(result.content)).toContain('before <em>literal</em> alt after');
    expect(nodes(result.content).some(n => n.type === 'assetImage')).toBe(false);
    expect(
      nodes(result.content)
        .flatMap(n => n.marks ?? [])
        .some(m => m.type === 'italic'),
    ).toBe(false);
    expect(result.warnings.map(w => w.code)).toEqual(expect.arrayContaining(['LOSSY_FORMAT', 'EXTERNAL_IMAGE']));
  });

  it('preserves standard link titles and does not reinterpret bare relative destinations as hosts', () => {
    const source = fromMarkdown('[title](https://example.test "a title")');
    const exported = toMarkdown(source.content, context);
    const roundtrip = fromMarkdown(exported.markdown);
    expect(
      nodes(roundtrip.content)
        .flatMap(n => n.marks ?? [])
        .find(m => m.type === 'link')?.attrs?.title,
    ).toBe('a title');
    const relative = fromMarkdown('[relative](notes/page.md)');
    expect(nodes(relative.content).flatMap(n => n.marks ?? [])).toEqual([]);
    expect(relative.warnings.map(w => w.code)).toContain('LOSSY_FORMAT');
  });

  it.each(paragraphRoundtripCases)('keeps paragraph syntax literal: %j', value => {
    const source = repairMissingBlockIds({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: value }] }],
    } as EditorDocument);
    const exported = toMarkdown(source, context);
    const imported = fromMarkdown(exported.markdown);
    expect(imported.content.content?.map(node => node.type)).toEqual(['paragraph']);
    expect(extractPlainText(imported.content)).toBe(value);
    expect(exported.warnings).toEqual([]);
  });
  it.each(codeSpanRoundtripCases)('roundtrips inline code delimiters and boundary spaces: %j', value => {
    const source = repairMissingBlockIds({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: value, marks: [{ type: 'code' }] }] }],
    } as EditorDocument);
    const exported = toMarkdown(source, context);
    const imported = fromMarkdown(exported.markdown);
    expect(imported.content.content?.map(node => node.type)).toEqual(['paragraph']);
    expect(extractPlainText(imported.content)).toBe(value);
    expect(
      nodes(imported.content)
        .filter(node => node.type === 'text')
        .every(node => node.marks?.some(mark => mark.type === 'code')),
    ).toBe(true);
    expect(exported.warnings).toEqual([]);
  });

  it('keeps adjacent inline code segments and surrounding text intact', () => {
    const source = repairMissingBlockIds({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'before ' },
            { type: 'text', text: 'a`', marks: [{ type: 'code' }] },
            { type: 'text', text: '`b', marks: [{ type: 'code' }] },
            { type: 'text', text: ' after' },
          ],
        },
      ],
    } as EditorDocument);
    const imported = fromMarkdown(toMarkdown(source, context).markdown);
    expect(extractPlainText(imported.content)).toBe('before a``b after');
    expect(
      nodes(imported.content)
        .filter(node => node.marks?.some(mark => mark.type === 'code'))
        .map(node => node.text)
        .join(''),
    ).toBe('a``b');
  });
});

it('roundtrips leading, repeated and trailing hard breaks without losing literal HTML text', () => {
  const content = parseEditorDocument(
    repairMissingBlockIds({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'hardBreak' },
            { type: 'text', text: '<br> &amp;' },
            { type: 'hardBreak' },
            { type: 'hardBreak' },
            { type: 'text', text: '中文' },
            { type: 'hardBreak' },
          ],
        },
      ],
    }),
  );
  const exported = toMarkdown(content, context);
  const parsed = fromMarkdown(exported.markdown).content;
  const withoutIds = (node: EditorBlock): unknown => ({
    type: node.type,
    ...(node.text === undefined ? {} : { text: node.text }),
    ...(node.content ? { content: node.content.map(withoutIds) } : {}),
  });
  expect(withoutIds(parsed)).toEqual(withoutIds(content));
  expect(nodes(fromMarkdown('<br onclick="bad()">').content).some(node => node.type === 'hardBreak')).toBe(false);
});

it.each([
  'https://example.test/a hello@example.test',
  'www.example.com',
  'before www.example.com/path?q=value after',
  'www.example.com https://example.test hello@example.test &amp; \\:',
])('preserves unmarked URLs and email text without GFM link promotion: %j', value => {
  const content = parseEditorDocument(
    repairMissingBlockIds({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: value }] }],
    }),
  );
  const parsed = fromMarkdown(toMarkdown(content, context).markdown).content;
  expect(parsed.content?.[0]?.content).toEqual([{ type: 'text', text: value }]);
});

it.each([
  ['typescript', 'const value: string = "hello";\nconst url = "https://example.test";'],
  ['json', '{\n  "email": "hello@example.test",\n  "url": "www.example.com"\n}'],
  [null, 'hello@example.test'],
  ['text', 'www.example.com\n\\:@ &amp;\n```nested fence```'],
])('roundtrips raw code block text and its language: %j', (language, value) => {
  const content = parseEditorDocument(
    repairMissingBlockIds({
      type: 'doc',
      content: [{ type: 'codeBlock', attrs: { language }, content: [{ type: 'text', text: value! }] }],
    }),
  );
  const exported = toMarkdown(content, context);
  const parsed = fromMarkdown(exported.markdown);
  expect(parsed.content.content).toHaveLength(1);
  expect(parsed.content.content?.[0]).toMatchObject({
    type: 'codeBlock',
    attrs: { language },
    content: [{ type: 'text', text: value }],
  });
  expect(exported.warnings).toEqual([]);
  expect(parsed.warnings).toEqual([]);
});

it.each(['\n   ', '\n\t  ', '\n \n\t  ', '\n\n   \n', 'before\n\t  ', '\t\n  \n\t\n'])(
  'roundtrips whitespace alongside leading, repeated and trailing hard breaks: %j',
  value => {
    const inline = value
      .split('\n')
      .flatMap((line, index) => [
        ...(index ? [{ type: 'hardBreak' }] : []),
        ...(line ? [{ type: 'text', text: line }] : []),
      ]);
    const content = parseEditorDocument(
      repairMissingBlockIds({ type: 'doc', content: [{ type: 'paragraph', content: inline }] }),
    );
    const parsed = fromMarkdown(toMarkdown(content, context).markdown).content;
    expect(parsed.content).toHaveLength(1);
    expect(parsed.content?.[0]?.content).toEqual(inline);
  },
);

it('preserves explicit links, marked URLs and inline code while guarding plain autolinks', () => {
  const value = 'www.example.com https://example.test hello@example.test';
  const content = parseEditorDocument(
    repairMissingBlockIds({
      type: 'doc',
      content: ['bold', 'italic', 'strike', 'code', 'link'].map(type => ({
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text: value,
            marks: [
              { type, ...(type === 'link' ? { attrs: { href: 'https://example.test', title: 'explicit' } } : {}) },
            ],
          },
        ],
      })),
    }),
  );
  const parsed = fromMarkdown(toMarkdown(content, context).markdown).content;
  for (const [index, type] of ['bold', 'italic', 'strike', 'code', 'link'].entries()) {
    const texts = nodes(parsed.content![index]!).filter(node => node.type === 'text');
    expect(texts.map(node => node.text).join('')).toBe(value);
    expect(texts.every(node => node.marks?.some(mark => mark.type === type))).toBe(true);
  }
  expect(parsed.content?.[4]?.content?.[0]?.marks).toEqual([
    expect.objectContaining({
      type: 'link',
      attrs: expect.objectContaining({ href: 'https://example.test', title: 'explicit' }),
    }),
  ]);
});

describe('GitHub alert blockquote import', () => {
  it.each([
    ['NOTE', 'note'],
    ['TIP', 'tip'],
    ['WARNING', 'warning'],
    ['IMPORTANT', 'tip'],
    ['CAUTION', 'warning'],
  ] as const)('imports > [!%s] as a native callout node of kind %s', (marker, expectedKind) => {
    const imported = fromMarkdown(`> [!${marker}]\n> First line\n>\n> - Bullet item`);
    expect(parseEditorDocument(imported.content)).toEqual(imported.content);
    expect(imported.content.content).toHaveLength(1);
    const callout = imported.content.content![0]!;
    expect(callout.type).toBe('callout');
    expect(callout.attrs?.kind).toBe(expectedKind);
    expect(callout.content?.map(child => child.type)).toEqual(['paragraph', 'bulletList']);
    expect(callout.content?.[0]?.content).toEqual([{ type: 'text', text: 'First line' }]);
    expect(extractPlainText(imported.content)).toContain('First line');
    expect(extractPlainText(imported.content)).toContain('Bullet item');
  });

  it('supports inline body on the marker line and bold text following the marker', () => {
    const inline = fromMarkdown('> [!TIP] Inline hint\n> Second line');
    expect(inline.content.content?.[0]).toMatchObject({
      type: 'callout',
      attrs: { kind: 'tip' },
    });
    expect(extractPlainText(inline.content)).toContain('Inline hint');

    const boldAfter = fromMarkdown('> [!NOTE]\n> **Important** detail');
    expect(boldAfter.content.content?.[0]).toMatchObject({
      type: 'callout',
      attrs: { kind: 'note' },
    });
    expect(extractPlainText(boldAfter.content)).toBe('Important detail');
  });

  it('handles marker-only alert blockquotes without violating block+ schema', () => {
    const imported = fromMarkdown('> [!WARNING]');
    expect(parseEditorDocument(imported.content)).toEqual(imported.content);
    expect(imported.content.content?.[0]).toMatchObject({
      type: 'callout',
      attrs: { kind: 'warning' },
      content: [{ type: 'paragraph' }],
    });
  });

  it('keeps [note] and normal blockquotes as blockquote nodes', () => {
    const imported = fromMarkdown('> [note]\n>\n> Legacy label\n\n> Regular quote');
    expect(imported.content.content?.map(node => node.type)).toEqual(['blockquote', 'blockquote']);
    expect(extractPlainText(imported.content)).toContain('[note]');
    expect(extractPlainText(imported.content)).toContain('Regular quote');
  });
});
