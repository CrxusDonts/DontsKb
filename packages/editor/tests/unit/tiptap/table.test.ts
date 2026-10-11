import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import {
  createEditorExtensions,
  fromMarkdown,
  toMarkdown,
  parseVersionedDocument,
  migrateEditorDocument,
  extractPlainText,
  extractSearchBlocks,
} from '../../../src';

const markdown = '| 名称 | 用途 |\n| --- | --- |\n| **MinIO** | 本地 S3 |';
describe('versioned tables', () => {
  it('imports a real table, validates version 3 and preserves text through Markdown export', () => {
    const imported = fromMarkdown(markdown);
    expect(imported.contentSchemaVersion).toBe(10);
    expect(imported.content.content?.[0]?.type).toBe('table');
    expect(imported.warnings).toEqual([]);
    expect(() => parseVersionedDocument(imported.content, 2)).toThrow(/unknown node type/);
    expect(parseVersionedDocument(imported.content, 3)).toEqual(imported.content);
    expect(extractPlainText(imported.content)).toContain('名称\t用途');
    expect(extractSearchBlocks(imported.content).map(block => block.text)).toContain('MinIO');
    const exported = toMarkdown(imported.content, { assetHref: () => '', documentHref: () => '' });
    expect(exported.markdown).toContain('**MinIO**');
    expect(fromMarkdown(exported.markdown).content.content?.[0]?.type).toBe('table');
  });
  it('migrates old paragraphs without changing IDs or content', () => {
    const old = { type: 'doc', content: [{ type: 'paragraph', attrs: { blockId: 'keep' } }] };
    expect(migrateEditorDocument(old, 2)).toEqual({ content: old, contentSchemaVersion: 10 });
  });
  it('rejects malformed table geometry and invalid widths', () => {
    const schema = getSchema(createEditorExtensions());
    expect(schema.nodes.table).toBeDefined();
    const imported = fromMarkdown(markdown).content;
    const malformed = structuredClone(imported);
    malformed.content![0]!.content![1]!.content!.pop();
    expect(() => parseVersionedDocument(malformed, 3)).toThrow(/table/i);
    const unsafe = structuredClone(imported);
    unsafe.content![0]!.content![0]!.content![0]!.attrs = {
      ...unsafe.content![0]!.content![0]!.content![0]!.attrs,
      colwidth: [-1],
    };
    expect(() => parseVersionedDocument(unsafe, 3)).toThrow(/table/i);
  });
});
