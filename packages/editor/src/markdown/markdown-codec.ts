import { type EditorBlock, type EditorDocument, parseEditorDocument } from '../content-schema';
import { normalizeSafeLink } from '../safe-link';
import { repairMissingBlockIds } from '../tiptap/block-id';
import { createMarkdownManager } from './markdown-node-handlers';

export type ConversionWarning = {
  code: 'UNSUPPORTED_BLOCK' | 'EXTERNAL_IMAGE' | 'LOSSY_FORMAT';
  path: string;
  message: string;
};
export type MarkdownContext = {
  assetHref: (assetId: string) => string;
  documentHref: (documentId: string, blockId: string | null) => string;
};

function safeExchangeHref(value: string): string | null {
  if (/[\\\u0000-\u0020\u007f]/.test(value) || value.startsWith('/')) return null;
  if (/^(?:\.\.?\/|#)/.test(value)) return value;
  return /^(?:https?:|mailto:)/i.test(value) ? normalizeSafeLink(value) : null;
}

function normalizeImportedContent(node: EditorBlock, warnings: ConversionWarning[], path: string): EditorBlock {
  // Canonical inline code excludes every other mark. Prefer its literal text
  // semantics when Markdown nests it inside a link or presentation mark.
  const code = node.marks?.find(mark => mark.type === 'code');
  if (code && node.marks!.some(mark => mark.type !== 'code')) {
    warnings.push({ code: 'LOSSY_FORMAT', path: `${path}.marks`, message: 'Inline code excludes other formatting; code and text are preserved.' });
  }
  const marks = code ? [code] : node.marks?.flatMap((mark, index) => {
    if (mark.type !== 'link') return [mark];
    const value = String(mark.attrs?.href ?? '');
    const href = /^(?:https?:|mailto:)/i.test(value) ? normalizeSafeLink(value) : null;
    if (href === null) {
      warnings.push({ code: 'LOSSY_FORMAT', path: `${path}.marks[${index}]`, message: 'Unsafe or unresolved link omitted; its label is preserved.' });
      return [];
    }
    return [{ ...mark, attrs: { ...mark.attrs, href } }];
  });
  let children = node.content?.map((child, i) => normalizeImportedContent(child, warnings, `${path}.content[${i}]`));
  if (children && ['doc', 'blockquote', 'listItem', 'taskItem'].includes(node.type)) {
    children = children.map(child => ['text', 'hardBreak'].includes(child.type) ? { type: 'paragraph', content: [child] } : child);
  }
  return { ...node, ...(marks ? { marks } : {}), ...(children ? { content: children } : {}) };
}

export function fromMarkdown(markdown: string): { content: EditorDocument; contentSchemaVersion: 4; warnings: ConversionWarning[] } {
  const warnings: ConversionWarning[] = [];
  const parsed = createMarkdownManager(warnings).parse(markdown) as EditorDocument;
  if (!parsed.content?.length) parsed.content = [{ type: 'paragraph' }];
  const normalized = normalizeImportedContent(parsed, warnings, 'document') as EditorDocument;
  return { content: parseEditorDocument(repairMissingBlockIds(normalized)), contentSchemaVersion: 4, warnings };
}

export function toMarkdown(content: EditorDocument, context: MarkdownContext): { markdown: string; warnings: ConversionWarning[] } {
  parseEditorDocument(content);
  const warnings: ConversionWarning[] = [];
  const manager = createMarkdownManager(warnings);
  const warn = (path: string, message: string) => warnings.push({ code: 'LOSSY_FORMAT', path, message });
  const link = (label: string, mapped: string, path: string): EditorBlock => {
    const href = safeExchangeHref(mapped);
    if (href === null) warn(path, 'Unsafe export URL omitted; the label is preserved.');
    // Encode delimiter characters before the Markdown renderer emits the destination.
    return { type: 'text', text: label, ...(href ? { marks: [{ type: 'link', attrs: { href: href.replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/"/g, '%22') } }] } : {}) };
  };
  const visit = (node: EditorBlock, path: string): EditorBlock => {
    if (node.type === 'text' && node.marks?.some(mark => mark.type === 'code')) {
      // The manager computes mark delimiters using a synthetic placeholder, so
      // code needs an inline exchange node whose renderer sees the actual text.
      return { type: 'exportCode', attrs: { text: node.text } };
    }
    if (node.type === 'internalLink') {
      warn(path, 'Internal link identity is represented by the supplied exchange URL.');
      return link(String(node.attrs?.label), context.documentHref(String(node.attrs?.targetDocumentId), node.attrs?.targetBlockId as string | null), path);
    }
    if (node.type === 'assetImage' || node.type === 'attachment') {
      const label = String(node.type === 'assetImage' ? node.attrs?.alt || node.attrs?.filename : node.attrs?.filename);
      const mapped = link(label, context.assetHref(String(node.attrs?.assetId)), path);
      if (node.type === 'assetImage' && mapped.marks?.length) {
        // A dedicated renderer keeps image syntax separate from arbitrary inline text.
        return { type: 'exportImage', attrs: { label, href: mapped.marks[0]!.attrs!.href } };
      }
      return { type: 'paragraph', content: [mapped] };
    }
    const children = node.content?.reduce<EditorBlock[]>((result, child, index) => {
      const converted = visit(child, `${path}.content[${index}]`);
      const previous = result.at(-1);
      if (previous?.type === 'exportCode' && converted.type === 'exportCode') {
        previous.attrs = { text: String(previous.attrs?.text) + String(converted.attrs?.text) };
      } else result.push(converted);
      return result;
    }, []);
    if (node.type === 'tableCell' || node.type === 'tableHeader') {
      if (Number(node.attrs?.colspan ?? 1) > 1 || Number(node.attrs?.rowspan ?? 1) > 1
        || (node.content?.length ?? 0) > 1 || node.content?.some(child => child.type !== 'paragraph' || child.content?.some(inline => inline.type === 'hardBreak'))) {
        warn(path, 'Markdown tables flatten merged cells and complex cell layout; rendered cell content is preserved.');
      }
    }
    if (node.type === 'callout') {
      warn(path, 'Callout presentation becomes a blockquote with its kind label.');
      return { type: 'blockquote', content: [{ type: 'paragraph', content: [{ type: 'text', text: `[${String(node.attrs?.kind)}]` }] }, ...(children ?? [])] };
    }
    const marks = node.marks?.flatMap((mark, i) => {
      if (mark.type === 'highlight' || mark.type === 'underline' || mark.type === 'textColor') {
        warn(`${path}.marks[${i}]`, `${mark.type} presentation is omitted; text is preserved.`);
        return [];
      }
      if (mark.type === 'link') {
        const mapped = link(node.text ?? '', String(mark.attrs?.href ?? ''), `${path}.marks[${i}]`);
        return (mapped.marks ?? []).map(safeMark => ({
          ...safeMark,
          attrs: {
            ...safeMark.attrs,
            title: typeof mark.attrs?.title === 'string'
              ? mark.attrs.title.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
              : null,
          },
        }));
      }
      return [mark];
    });
    return { ...node, ...(children ? { content: children } : {}), ...(marks ? { marks } : {}) };
  };
  const exchange = visit(content, 'document');
  return { markdown: manager.serialize(exchange), warnings };
}
