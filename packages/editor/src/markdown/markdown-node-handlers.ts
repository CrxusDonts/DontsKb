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

const ALERT_MARKER_RE = /^\[!(NOTE|TIP|WARNING|IMPORTANT|CAUTION)\](?:[ \t]*\r?\n|[ \t]+|$)/i;
const ALERT_KIND_MAP: Record<string, 'note' | 'tip' | 'warning'> = {
  NOTE: 'note',
  TIP: 'tip',
  WARNING: 'warning',
  IMPORTANT: 'tip',
  CAUTION: 'warning',
};

function convertAlertBlockquote(
  children: JSONContent[],
): { kind: 'note' | 'tip' | 'warning'; content: JSONContent[] } | null {
  const first = children[0];
  if (!first || first.type !== 'paragraph' || !first.content?.length) return null;
  const firstInline = first.content[0];
  if (
    !firstInline ||
    firstInline.type !== 'text' ||
    firstInline.marks?.length ||
    typeof firstInline.text !== 'string'
  ) {
    return null;
  }
  const match = ALERT_MARKER_RE.exec(firstInline.text);
  if (!match) return null;
  const kind = ALERT_KIND_MAP[match[1]!.toUpperCase()];
  if (!kind) return null;

  const remainingText = firstInline.text.slice(match[0].length);
  let restInline = first.content.slice(1);
  if (!remainingText && restInline[0]?.type === 'hardBreak') {
    restInline = restInline.slice(1);
  }
  const nextFirstContent = remainingText ? [{ ...firstInline, text: remainingText }, ...restInline] : restInline;
  const nextChildren =
    nextFirstContent.length > 0 ? [{ ...first, content: nextFirstContent }, ...children.slice(1)] : children.slice(1);
  return {
    kind,
    content: nextChildren.length > 0 ? nextChildren : [{ type: 'paragraph' }],
  };
}

function escapeParagraphLines(markdown: string): string {
  return markdown
    .split('\n')
    .map(line => {
      // 用实体保留缩进，避免 CommonMark 把它识别为代码块或删掉行首空格。
      if (/^[ \t]/.test(line))
        return line.replace(/^[ \t]+/, spaces => [...spaces].map(char => `&#${char.charCodeAt(0)};`).join(''));
      // 行内渲染已转义强调和反引号；这里再处理数字列表等块级标记和后续的 setext 标题。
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
              // 显式换行能保留段首、段尾和连续换行；CommonMark 的双空格写法在段落边界会丢失。
              renderMarkdown: () => '<br>',
            })
          : extension.name === 'blockquote'
            ? extension.extend({
                parseMarkdown(token, helpers) {
                  const parseBlockChildren = helpers.parseBlockChildren ?? helpers.parseChildren;
                  const children = parseBlockChildren(token.tokens || []);
                  const alert = convertAlertBlockquote(children);
                  if (alert) {
                    return helpers.createNode('callout', { kind: alert.kind }, alert.content);
                  }
                  return helpers.createNode('blockquote', undefined, children);
                },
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
        // GFM 会把未标记的 URL 或邮箱自动变成链接。先用通用规则转义，再处理自动链接标点。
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
        // CommonMark 只在两端都有空格且内容不全为空格时删去边界空格；填充空格也能隔开反引号。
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
          // 资源信息只从可信解析器读取；指令本身不能提供私有 ID 或 HTML 原始内容。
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
        // 只把不带属性的 br 识别为换行。导出器已转义用户输入；其他 HTML 都按普通文字处理。
        if (/^(?:<br\s*\/?>\s*)+$/i.test(raw)) {
          // 块级 HTML token 可能吞掉换行后的空格；保留用户文字，结构性换行仍交给词法器处理。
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
  // 在 MarkdownManager 内置 HTML 处理调用 generateJSON 前改写 token 类型。
  // token 化仍由 Marked 负责，包括多行 HTML、注释和行内标签。
  const tokenizer = new manager.instance.Tokenizer();
  new manager.instance.Lexer({ ...manager.instance.defaults, tokenizer });
  manager.instance.use({
    extensions: [
      {
        // 当前管理器会解码命名实体，但不解码数字引用。把段落缩进用到的两种引用作为 token 处理，
        // 避免再次解码已转义的普通文字。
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
