import { extractPlainText, fromMarkdown, parseEditorDocument, toMarkdown } from '@dontskb/editor';
import { describe, expect, it } from 'vitest';
describe('Mermaid source storage contract', () => {
  it('keeps source and language through Markdown import, schema validation, text projection and export', () => {
    const source = 'flowchart LR\n  A[开始] --> B[完成]';
    const markdown = '```mermaid\n' + source + '\n```';
    const imported = fromMarkdown(markdown);
    const document = parseEditorDocument(imported.content);
    expect(document.content?.[0]?.attrs?.language).toBe('mermaid');
    expect(extractPlainText(document)).toContain(source);
    const exported = toMarkdown(document, { assetHref: () => '', documentHref: () => '' });
    expect(exported.markdown.trim()).toBe(markdown);
    expect(imported.warnings).toEqual([]);
    expect(exported.warnings).toEqual([]);
  });
});
