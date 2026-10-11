import { describe, expect, it } from 'vitest';
import { migrateEditorDocument, parseVersionedDocument } from '../../src/content-version';
import { validateContentAttributes } from '../../src/content-validation';
import { toMarkdown, fromMarkdown } from '../../src/markdown/markdown-codec';

const html = {
  type: 'htmlEmbed',
  attrs: {
    blockId: 'html',
    assetId: '00000000-0000-4000-8000-000000000001',
    filename: 'chart.html',
    mimeType: 'text/html',
    size: 200,
    title: '图表',
    caption: null,
    height: 420,
    externalResources: false,
  },
};
const mermaid = {
  type: 'codeBlock',
  attrs: { blockId: 'mermaid', language: 'mermaid' },
  content: [{ type: 'text', text: 'flowchart LR\nA-->B' }],
};

describe('media layout format 9', () => {
  it('keeps format 8 unchanged, explicitly upgrades, and rejects new attributes on old versions', () => {
    const old = { type: 'doc', content: [html, mermaid] };
    expect(parseVersionedDocument(old, 8)).toEqual(old);
    expect(migrateEditorDocument(old, 8)).toEqual({ content: old, contentSchemaVersion: 10 });
    for (const block of [html, mermaid]) {
      const attrs = { ...block.attrs, widthPercent: 55, alignment: 'center' };
      expect(validateContentAttributes(block.type, attrs, 9)).toEqual([]);
      expect(validateContentAttributes(block.type, attrs, 8).map(issue => issue.code)).toContain('unknown_attribute');
      for (const widthPercent of [0, 19, 101, 42.5, '50'])
        expect(validateContentAttributes(block.type, { ...attrs, widthPercent }, 9).length).toBeGreaterThan(0);
      expect(validateContentAttributes(block.type, { ...attrs, alignment: 'float' }, 9).length).toBeGreaterThan(0);
    }
  });

  it('round trips HTML dimensions through its Markdown directive', () => {
    const content = {
      type: 'doc' as const,
      content: [{ ...html, attrs: { ...html.attrs, widthPercent: 60, alignment: 'right' } }],
    };
    const exported = toMarkdown(content, { assetHref: () => 'chart.html', documentHref: () => '' });
    const imported = fromMarkdown(exported.markdown, {
      assetReference: () => ({ assetId: html.attrs.assetId, filename: 'chart.html', mimeType: 'text/html', size: 200 }),
    });
    expect(imported.warnings).toEqual([]);
    expect(imported.content.content).toEqual([
      { ...content.content[0], attrs: { ...content.content[0]!.attrs, blockId: expect.any(String) } },
    ]);
  });
});
