import { Extension, type Extensions, type JSONContent } from '@tiptap/core';
import Link from '@tiptap/extension-link';
import { TableKit } from '@tiptap/extension-table';
import TaskItem from '@tiptap/extension-task-item';
import TaskList from '@tiptap/extension-task-list';
import { MarkdownManager } from '@tiptap/markdown';
import StarterKit from '@tiptap/starter-kit';

import { z } from 'zod';
import { htmlEmbedAttributesSchema, parseHtmlEmbedAttributes } from '../tiptap/html-embed';
import type { ConversionWarning, MarkdownImportContext } from './markdown-codec';

const htmlDirectiveSchema = htmlEmbedAttributesSchema
  .pick({
    title: true,
    caption: true,
    height: true,
    externalResources: true,
    widthPercent: true,
    alignment: true,
    blockHeight: true,
  })
  .extend({ source: z.string().min(1) })
  .strict();

const text = (value: string): JSONContent[] => (value ? [{ type: 'text', text: value }] : []);

function escapeParagraphLines(markdown: string): string {
  return markdown
    .split('\n')
    .map(line => {
      // Entities preserve indentation without allowing CommonMark to interpret it as
      // an indented code block (or strip it as block-prefix whitespace).
      if (/^[ \t]/.test(line))
        return line.replace(/^[ \t]+/, spaces => [...spaces].map(char => `&#${char.charCodeAt(0)};`).join(''));
      // Inline rendering already escapes emphasis/backticks. Guard the remaining
      // block openers, including setext headings on subsequent paragraph lines.
      if (/^\d{1,9}[.)]\s/.test(line)) return line.replace(/^(\d{1,9})([.)])/, '$1\\$2');
      return /^(?:#{1,6}(?:\s|$)|>|[-+](?:\s|$)|[-=]+\s*$|~{3,})/.test(line) ? `\\${line}` : line;
    })
    .join('\n');
}

const ExchangeStarterKit = StarterKit.extend({
  addExtensions() {
    return (this.parent?.() ?? []).map(extension =>
      extension.name === 'paragraph'
        ? extension.extend({
            renderMarkdown(node, helpers, context) {
              if (!node.content?.length) {
                return context.previousNode?.type === 'paragraph' && !context.previousNode.content?.length
                  ? '&nbsp;'
                  : '';
              }
              return escapeParagraphLines(helpers.renderChildren(node.content));
            },
          })
        : extension.name === 'hardBreak'
          ? extension.extend({
              // An explicit break survives leading/trailing and consecutive breaks;
              // CommonMark's two-space syntax loses these at paragraph boundaries.
              renderMarkdown: () => '<br>',
            })
          : extension,
    );
  },
});

/** Only exchange syntax belongs here; no Editor instance, DOM or command overrides. */
export function createMarkdownManager(warnings: ConversionWarning[], context?: MarkdownImportContext): MarkdownManager {
  let tokenIndex = 0;
  const warn = (code: ConversionWarning['code'], message: string) => {
    warnings.push({ code, path: `markdown.tokens[${tokenIndex++}]`, message });
  };
  const extensions: Extensions = [
    Extension.create({
      name: 'paragraphIndent',
      markdownTokenName: 'paragraphIndent',
      parseMarkdown: token => text(token.text ?? ''),
    }),
    Extension.create({
      name: 'exportLiteralText',
      renderMarkdown: (node, helpers) =>
        // GFM otherwise promotes an unmarked URL/email into a link on re-import.
        // Keep shared inline escaping, then guard only the autolink punctuation.
        helpers
          .renderChildren([{ type: 'text', text: String(node.attrs?.text ?? '') }])
          .replace(/[:@]/g, '\\$&')
          .replace(/www\./gi, prefix => `${prefix.slice(0, -1)}\\.`),
    }),
    Extension.create({
      name: 'exportImage',
      renderMarkdown: node =>
        `![${String(node.attrs?.label).replace(/[\\\[\]]/g, '\\$&')}](${String(node.attrs?.href)})`,
    }),
    Extension.create({
      name: 'exportCode',
      renderMarkdown: node => {
        const body = String(node.attrs?.text ?? '');
        const fence = '`'.repeat(Math.max(0, ...(body.match(/`+/g) ?? []).map(run => run.length)) + 1);
        // CommonMark strips one boundary space only when both ends are spaces
        // and the content is not entirely spaces. Padding also separates ticks.
        const pad =
          body.startsWith('`') ||
          body.endsWith('`') ||
          (body.startsWith(' ') && body.endsWith(' ') && /[^ ]/.test(body));
        return `${fence}${pad ? ' ' : ''}${body}${pad ? ' ' : ''}${fence}`;
      },
    }),
    ExchangeStarterKit.configure({ link: false, codeBlock: false }),
    Link,
    TaskList,
    TaskItem,
    Extension.create({
      name: 'codeBlock',
      markdownTokenName: 'code',
      parseMarkdown: token => {
        const language = String(token.lang ?? '').split(/\s/)[0] || null;
        const fallback = { type: 'codeBlock', attrs: { language }, content: text(token.text ?? '') };
        if (language !== 'dontskb-html') return fallback;
        let directive: z.infer<typeof htmlDirectiveSchema>;
        try {
          directive = htmlDirectiveSchema.parse(JSON.parse(token.text ?? ''));
        } catch {
          warn('LOSSY_FORMAT', 'Invalid HTML directive is preserved as readable source.');
          return fallback;
        }
        const asset = context?.assetReference?.(directive.source, 'html', directive.title);
        if (!asset) {
          warn('MISSING_ASSET', 'HTML asset is unavailable; the directive is preserved for re-upload or re-import.');
          return fallback;
        }
        try {
          // Asset metadata comes from the trusted resolver; private identity and
          // raw HTML bytes are never accepted from the directive itself.
          const attrs = parseHtmlEmbedAttributes({
            blockId: 'imported-html',
            assetId: asset.assetId,
            filename: asset.filename,
            mimeType: asset.mimeType,
            size: asset.size,
            title: directive.title,
            caption: directive.caption,
            height: directive.height,
            externalResources: directive.externalResources,
            ...(directive.widthPercent !== undefined ? { widthPercent: directive.widthPercent } : {}),
            ...(directive.alignment !== undefined ? { alignment: directive.alignment } : {}),
            ...(directive.blockHeight !== undefined ? { blockHeight: directive.blockHeight } : {}),
          });
          const { blockId: _blockId, ...attributes } = attrs;
          return { type: 'htmlEmbed', attrs: attributes };
        } catch {
          warn('LOSSY_FORMAT', 'Invalid HTML asset metadata; the directive is preserved as readable source.');
          return fallback;
        }
      },
      renderMarkdown: node => {
        const body = (node.content ?? []).map(child => child.text ?? '').join('');
        const longest = Math.max(2, ...(body.match(/`+/g) ?? []).map(run => run.length));
        const fence = '`'.repeat(longest + 1);
        const language = String(node.attrs?.language ?? '').replace(/[^\w#+.-]/g, '');
        return `${fence}${language}\n${body}\n${fence}`;
      },
    }),
    Extension.create({
      name: 'literalHtml',
      markdownTokenName: 'literalHtml',
      parseMarkdown: token => {
        const raw = token.text ?? token.raw ?? '';
        // This exact, attribute-free HTML subset is a safe Markdown line break.
        // Literal user text is entity-escaped by the exporter and never reaches
        // this token handler. All other HTML remains inert, literal text.
        if (/^(?:<br\s*\/?>\s*)+$/i.test(raw)) {
          // Block HTML tokens may absorb spaces/tabs following the break. Keep
          // that user text, while leaving structural block newlines to the lexer.
          const breaks = [...raw.matchAll(/<br\s*\/?>([ \t]*)/gi)].flatMap(match => [
            { type: 'hardBreak' },
            ...text(match[1] ?? ''),
          ]);
          return token.block ? { type: 'paragraph', content: breaks } : breaks;
        }
        warn('LOSSY_FORMAT', 'Raw HTML is preserved as literal text.');
        return token.block
          ? { type: 'paragraph', content: text((token.text ?? '').trimEnd()) }
          : text(token.text ?? '');
      },
    }),
    TableKit,
    Extension.create({
      name: 'readableImage',
      markdownTokenName: 'image',
      parseMarkdown: token => {
        const resolved = context?.assetReference?.(String(token.href ?? ''), 'image', String(token.text ?? ''));
        if (resolved) return { type: 'assetImage', attrs: resolved };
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
  manager.instance.use({
    extensions: [
      {
        // The pinned manager decodes named entities but not numeric references.
        // Consume the two standard references emitted for paragraph indentation
        // as lexer tokens, so escaped literal entity text is never decoded twice.
        name: 'paragraphIndent',
        level: 'inline',
        start: src => src.indexOf('&#'),
        tokenizer(src) {
          const raw = /^(?:&#(?:32|9);)+/.exec(src)?.[0];
          return raw
            ? { type: 'paragraphIndent', raw, text: raw.replace(/&#32;/g, ' ').replace(/&#9;/g, '\t') }
            : undefined;
        },
      },
      {
        name: 'literalHtml',
        level: 'block',
        tokenizer(src) {
          const token = tokenizer.html(src);
          return token ? { ...token, type: 'literalHtml', block: true } : undefined;
        },
      },
      {
        name: 'literalHtml',
        level: 'inline',
        tokenizer(src) {
          const token = tokenizer.tag(src);
          return token ? { ...token, type: 'literalHtml', block: false } : undefined;
        },
      },
    ],
  });
  return manager;
}
