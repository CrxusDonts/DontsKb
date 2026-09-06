import { Extension, type Extensions, type JSONContent, type MarkdownToken } from '@tiptap/core';
import { MarkdownManager } from '@tiptap/markdown';
import StarterKit from '@tiptap/starter-kit';
import Link from '@tiptap/extension-link';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';

import type { ConversionWarning } from './markdown-codec';

const text = (value: string): JSONContent[] => value ? [{ type: 'text', text: value }] : [];

/** Only exchange syntax belongs here; no Editor instance, DOM or command overrides. */
export function createMarkdownManager(warnings: ConversionWarning[]): MarkdownManager {
  let tokenIndex = 0;
  const warn = (code: ConversionWarning['code'], message: string) => {
    warnings.push({ code, path: `markdown.tokens[${tokenIndex++}]`, message });
  };
  const extensions: Extensions = [
    Extension.create({
      name: 'exportImage',
      renderMarkdown: node => `![${String(node.attrs?.label).replace(/[\\\[\]]/g, '\\$&')}](${String(node.attrs?.href)})`,
    }),
    StarterKit.configure({ link: false, codeBlock: false }), Link, TaskList, TaskItem,
    Extension.create({
      name: 'codeBlock', markdownTokenName: 'code',
      parseMarkdown: token => ({ type: 'codeBlock', attrs: { language: String(token.lang ?? '').split(/\s/)[0] || null }, content: text(token.text ?? '') }),
      renderMarkdown: node => {
        const body = (node.content ?? []).map(child => child.text ?? '').join('');
        const longest = Math.max(2, ...(body.match(/`+/g) ?? []).map(run => run.length));
        const fence = '`'.repeat(longest + 1);
        const language = String(node.attrs?.language ?? '').replace(/[^\w#+.-]/g, '');
        return `${fence}${language}\n${body}\n${fence}`;
      },
    }),
    Extension.create({
      name: 'literalHtml', markdownTokenName: 'literalHtml',
      parseMarkdown: token => {
        warn('LOSSY_FORMAT', 'Raw HTML is preserved as literal text.');
        return token.block ? { type: 'paragraph', content: text((token.text ?? '').trimEnd()) } : text(token.text ?? '');
      },
    }),
    Extension.create({
      name: 'readableTable', markdownTokenName: 'table',
      parseMarkdown: (token, helpers) => {
        warn('UNSUPPORTED_BLOCK', 'Table cells are preserved as paragraphs; table layout is omitted.');
        const rows = [token.header, ...token.rows] as Array<Array<{ tokens: MarkdownToken[] }>>;
        return rows.flatMap(row => row.map(cell => ({ type: 'paragraph', content: helpers.parseInline(cell.tokens) })));
      },
    }),
    Extension.create({
      name: 'readableImage', markdownTokenName: 'image',
      parseMarkdown: token => {
        warn('EXTERNAL_IMAGE', 'Image reference retained as readable text; no image is fetched or uploaded.');
        return text(token.text || token.href || 'Image');
      },
    }),
  ];
  const manager = new MarkdownManager({ extensions, markedOptions: { gfm: true } });
  // Rename HTML tokens before MarkdownManager's built-in HTML path can call generateJSON.
  // Marked still owns tokenization (including multiline HTML, comments and inline tags).
  const tokenizer = new manager.instance.Tokenizer();
  new manager.instance.Lexer({ ...manager.instance.defaults, tokenizer });
  manager.instance.use({ extensions: [
    {
      name: 'literalHtml', level: 'block',
      tokenizer(src) {
        const token = tokenizer.html(src);
        return token ? { ...token, type: 'literalHtml', block: true } : undefined;
      },
    },
    {
      name: 'literalHtml', level: 'inline',
      tokenizer(src) {
        const token = tokenizer.tag(src);
        return token ? { ...token, type: 'literalHtml', block: false } : undefined;
      },
    },
  ] });
  return manager;
}
