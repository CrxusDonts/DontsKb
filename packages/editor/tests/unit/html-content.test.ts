import { getSchema } from '@tiptap/core';
import { describe, expect, it } from 'vitest';
import {
  applyContentOperations,
  duplicateBlockWithFreshIds,
  extractAssetReferences,
  extractPlainText,
  extractSearchBlocks,
  fromMarkdown,
  getContentCapabilities,
  parseVersionedDocument,
  parseHtmlEmbedAttributes,
  repairMissingBlockIds,
  toMarkdown,
  validateContentAttributes,
  type EditorBlock,
  type EditorDocument,
} from '../../src';
import { createContentExtensions } from '../../src/tiptap/create-content-extensions';

const assetId = '00000000-0000-4000-8000-000000000080';
const replacementId = '00000000-0000-4000-8000-000000000081';
const attrs = {
  blockId: 'html',
  assetId,
  filename: 'report.html',
  mimeType: 'text/html',
  size: 128,
  title: '季度报告',
  caption: '互动图表',
  height: 420,
  externalResources: true,
};
const block: EditorBlock = { type: 'htmlEmbed', attrs };
const doc: EditorDocument = { type: 'doc', content: [block] };
const exchange = {
  source: './assets/report.html',
  title: '季度报告',
  caption: '互动图表',
  height: 420,
  externalResources: true,
};
const directive = `\`\`\`dontskb-html\n${JSON.stringify(exchange)}\n\`\`\``;
const exportContext = { assetHref: () => './assets/report.html', documentHref: () => './page.md' };
const importContext = {
  assetReference: (href: string, kind: string) =>
    href === './assets/report.html' && kind === 'html'
      ? { assetId, filename: 'report.html', mimeType: 'text/html', size: 128 }
      : null,
};

describe('HTML content contract', () => {
  it('reads HTML in the current schema and rejects earlier versions', () => {
    expect(parseVersionedDocument(doc, 10)).toEqual(doc);
    for (const version of [1, 2, 3, 4, 5, 6, 7, 8, 9])
      expect(() => parseVersionedDocument(doc, version)).toThrow(/Unsupported/);
  });

  it('opens persisted HTML without the optional caption', () => {
    const { caption: _caption, ...withoutCaption } = attrs;
    const legacy = { type: 'doc', content: [{ type: 'htmlEmbed', attrs: withoutCaption }] };
    expect(parseVersionedDocument(legacy, 10)).toEqual(legacy);
    expect(parseHtmlEmbedAttributes(withoutCaption).caption).toBeNull();
  });

  it('accepts complete boundary values without defaulting persisted attributes', () => {
    expect(validateContentAttributes('htmlEmbed', attrs)).toEqual([]);
    expect(
      validateContentAttributes('htmlEmbed', {
        ...attrs,
        title: '标'.repeat(200),
        caption: '说'.repeat(2000),
        height: 280,
        size: 5 * 1024 * 1024,
        externalResources: false,
      }),
    ).toEqual([]);
    expect(
      validateContentAttributes('htmlEmbed', { ...attrs, title: '标', caption: null, height: 960, size: 0 }),
    ).toEqual([]);
  });

  it.each([
    { title: '' },
    { title: '   ' },
    { title: '标'.repeat(201) },
    { caption: '说'.repeat(2001) },
    { caption: 0 },
    { height: undefined },
    { height: 279 },
    { height: 961 },
    { height: 420.5 },
    { externalResources: undefined },
    { externalResources: 'true' },
    { mimeType: 'text/plain' },
    { size: 5 * 1024 * 1024 + 1 },
    { size: -1 },
    { size: 1.5 },
    { filename: ' ' },
    { assetId: 'not-uuid' },
    { blockId: ' ' },
    { source: '<script>alert(1)</script>' },
  ])('rejects malformed or incomplete attributes %j', patch => {
    expect(validateContentAttributes('htmlEmbed', { ...attrs, ...patch }).length).toBeGreaterThan(0);
  });

  it('exposes HTML capabilities and projects only readable metadata and its asset', () => {
    const parsed = parseVersionedDocument(doc, 10);
    expect(extractAssetReferences(parsed)).toEqual([{ assetId, blockId: 'html' }]);
    expect(extractSearchBlocks(parsed)).toEqual([{ blockId: 'html', text: '季度报告\n互动图表\nreport.html' }]);
    expect(extractPlainText(parsed)).toBe('季度报告\n互动图表\nreport.html');
    expect(getContentCapabilities().nodes.find(node => node.type === 'htmlEmbed')).toMatchObject({
      addressable: true,
      searchable: true,
      assetAttributes: ['assetId'],
      attributes: { blockId: { mutable: false }, title: { mutable: true }, height: { mutable: true } },
    });
  });

  it('constructs new HTML nodes with defaults and renders a safe non-executable summary', () => {
    const schema = getSchema(createContentExtensions());
    expect(schema.nodes.htmlEmbed).toBeDefined();
    const node = schema.nodes.htmlEmbed!.create({
      blockId: 'new',
      assetId,
      filename: 'report.html',
      mimeType: 'text/html',
      size: 128,
      title: '报告',
    });
    expect(node.attrs).toMatchObject({ height: 420, externalResources: true, caption: null });
    const dom = schema.nodes.htmlEmbed!.spec.toDOM!(node);
    expect(JSON.stringify(dom)).toContain('报告');
    expect(JSON.stringify(dom)).not.toMatch(/iframe|srcdoc|<script/);
  });

  it('repairs missing identities and copies HTML with a new block ID and the same immutable asset', () => {
    expect(
      repairMissingBlockIds(
        { type: 'doc', content: [{ type: 'htmlEmbed', attrs: { ...attrs, blockId: null } }] },
        () => 'repaired',
      ),
    ).toEqual({ type: 'doc', content: [{ type: 'htmlEmbed', attrs: { ...attrs, blockId: 'repaired' } }] });
    expect(duplicateBlockWithFreshIds(block, () => 'copy')).toEqual({
      type: 'htmlEmbed',
      attrs: { ...attrs, blockId: 'copy' },
    });
    expect(block.attrs?.blockId).toBe('html');
  });

  it('replaces one copied block through attributes without changing its peer or its identity', () => {
    const copy = duplicateBlockWithFreshIds(block, () => 'copy');
    const result = applyContentOperations({ type: 'doc', content: [block, copy] }, [
      {
        type: 'updateBlockAttributes',
        blockId: 'copy',
        attributes: {
          assetId: replacementId,
          filename: 'replacement.htm',
          size: 256,
          height: 600,
          externalResources: false,
        },
      },
    ]);
    expect(result.changedBlockIds).toEqual(['copy']);
    expect(result.content.content).toEqual([
      block,
      {
        type: 'htmlEmbed',
        attrs: {
          ...attrs,
          blockId: 'copy',
          assetId: replacementId,
          filename: 'replacement.htm',
          size: 256,
          height: 600,
          externalResources: false,
        },
      },
    ]);
    expect(extractAssetReferences(result.content)).toEqual([
      { assetId, blockId: 'html' },
      { assetId: replacementId, blockId: 'copy' },
    ]);
    expect(() =>
      applyContentOperations(doc, [
        { type: 'updateBlockAttributes', blockId: 'html', attributes: { source: '<html>' } },
      ]),
    ).toThrow(/invalid_content/);
    expect(() =>
      applyContentOperations(doc, [
        { type: 'updateBlockAttributes', blockId: 'html', attributes: { blockId: 'changed' } },
      ]),
    ).toThrow(/block_id_immutable/);
  });
});

describe('HTML Markdown exchange', () => {
  it('exports an asset-mapped directive and restores metadata with attachment context', () => {
    const exported = toMarkdown(doc, exportContext);
    expect(exported.markdown).toBe(directive);
    expect(exported.warnings).toEqual([]);
    expect(exported.markdown).not.toContain(assetId);
    const imported = fromMarkdown(exported.markdown, importContext);
    expect(imported.warnings).toEqual([]);
    expect(imported.content.content).toEqual([{ type: 'htmlEmbed', attrs: { ...attrs, blockId: expect.any(String) } }]);
  });

  it('retains a readable directive and reports a missing asset without inventing a reference', () => {
    const imported = fromMarkdown(directive);
    expect(imported.content.content).toEqual([
      {
        type: 'codeBlock',
        attrs: { language: 'dontskb-html', blockId: expect.any(String) },
        content: [{ type: 'text', text: JSON.stringify(exchange) }],
      },
    ]);
    expect(imported.warnings).toEqual([expect.objectContaining({ code: 'MISSING_ASSET' })]);
    expect(toMarkdown(imported.content, exportContext).markdown).toBe(directive);
  });

  it('retains malformed directives and wrong MIME assets as readable source with a warning', () => {
    for (const markdown of [directive.replace('"height":420', '"height":2000'), '```dontskb-html\nnot JSON\n```']) {
      const imported = fromMarkdown(markdown, importContext);
      expect(imported.content.content?.[0]?.type).toBe('codeBlock');
      expect(imported.warnings.length).toBeGreaterThan(0);
      expect(toMarkdown(imported.content, exportContext).markdown).toBe(markdown);
    }
    const invalidAsset = fromMarkdown(directive, {
      assetReference: () => ({
        assetId,
        filename: 'report.txt',
        mimeType: 'text/plain',
        size: 128,
      }),
    });
    expect(invalidAsset.content.content?.[0]?.type).toBe('codeBlock');
    expect(invalidAsset.warnings.length).toBeGreaterThan(0);
  });

  it('never treats an ordinary html fence as an executable HTML block', () => {
    const imported = fromMarkdown('```html\n<script>alert(1)</script>\n```', importContext);
    expect(imported.content.content).toEqual([
      {
        type: 'codeBlock',
        attrs: { language: 'html', blockId: expect.any(String) },
        content: [{ type: 'text', text: '<script>alert(1)</script>' }],
      },
    ]);
    expect(extractAssetReferences(imported.content)).toEqual([]);
  });
});
