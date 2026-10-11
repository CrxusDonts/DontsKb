import { type EditorBlock, type EditorDocument, parseEditorDocument } from '../content-schema';
import { CURRENT_CONTENT_SCHEMA_VERSION } from '../content-schema-version';
import { normalizeSafeLink } from '../safe-link';
import { parseHtmlEmbedAttributes } from '../tiptap/html-embed';
import { repairMissingBlockIds } from '../tiptap/block-id';
import { createMarkdownManager } from './markdown-node-handlers';

export type ConversionWarning = {
  code: 'UNSUPPORTED_BLOCK' | 'EXTERNAL_IMAGE' | 'LOSSY_FORMAT' | 'MISSING_ASSET';
  path: string;
  message: string;
};
export type MarkdownContext = {
  assetHref: (assetId: string) => string;
  documentHref: (documentId: string, blockId: string | null) => string;
};
export type MarkdownImportAsset = {
  assetId: string;
  filename: string;
  mimeType: string;
  size: number;
  alt?: string | null;
};
export type MarkdownImportContext = {
  documentReference?: (
    href: string,
    label: string,
  ) => {
    targetDocumentId: string;
    targetBlockId: string | null;
    label: string;
  } | null;
  assetReference?: (href: string, kind: 'image' | 'attachment' | 'html', label: string) => MarkdownImportAsset | null;
};

function safeExchangeHref(value: string): string | null {
  if (/[\\\u0000-\u0020\u007f]/.test(value) || value.startsWith('/')) return null;
  if (/^(?:\.\.?\/|#)/.test(value)) return value;
  return /^(?:https?:|mailto:)/i.test(value) ? normalizeSafeLink(value) : null;
}

function normalizeImportedContent(
  node: EditorBlock,
  warnings: ConversionWarning[],
  path: string,
  context?: MarkdownImportContext,
  allowBlockAssets = false,
): EditorBlock {
  // Canonical inline code excludes every other mark. Prefer its literal text
  // semantics when Markdown nests it inside a link or presentation mark.
  const code = node.marks?.find(mark => mark.type === 'code');
  if (code && node.marks!.some(mark => mark.type !== 'code')) {
    warnings.push({
      code: 'LOSSY_FORMAT',
      path: `${path}.marks`,
      message: 'Inline code excludes other formatting; code and text are preserved.',
    });
  }
  const mappedLink = code ? null : node.marks?.find(mark => mark.type === 'link');
  if (node.type === 'text' && mappedLink) {
    const href = String(mappedLink.attrs?.href ?? '');
    const label = node.text ?? '';
    const document = context?.documentReference?.(href, label);
    if (document) {
      if (node.marks!.some(mark => mark.type !== 'link')) {
        warnings.push({
          code: 'LOSSY_FORMAT',
          path: `${path}.marks`,
          message: 'Formatting around a resolved internal link is omitted; the link and label are preserved.',
        });
      }
      return { type: 'internalLink', attrs: document };
    }
    const asset = context?.assetReference?.(href, 'attachment', label);
    if (asset) {
      if (!allowBlockAssets) {
        warnings.push({
          code: 'LOSSY_FORMAT',
          path,
          message:
            'An asset link nested in structured content remains readable text because attachments are block content.',
        });
        return { type: 'text', text: label || asset.filename };
      }
      if (node.marks!.some(mark => mark.type !== 'link')) {
        warnings.push({
          code: 'LOSSY_FORMAT',
          path: `${path}.marks`,
          message: 'Formatting around a resolved attachment is omitted; the attachment and label are preserved.',
        });
      }
      return { type: 'attachment', attrs: asset };
    }
  }
  const marks = code
    ? [code]
    : node.marks?.flatMap((mark, index) => {
        if (mark.type !== 'link') return [mark];
        const value = String(mark.attrs?.href ?? '');
        const href = /^(?:https?:|mailto:)/i.test(value) ? normalizeSafeLink(value) : null;
        if (href === null) {
          warnings.push({
            code: 'LOSSY_FORMAT',
            path: `${path}.marks[${index}]`,
            message: 'Unsafe or unresolved link omitted; its label is preserved.',
          });
          return [];
        }
        return [{ ...mark, attrs: { ...mark.attrs, href } }];
      });
  const childrenAllowBlockAssets =
    node.type === 'paragraph' ? allowBlockAssets : ['doc', 'blockquote'].includes(node.type);
  let children = node.content?.flatMap((child, i) => {
    const normalized = normalizeImportedContent(
      child,
      warnings,
      `${path}.content[${i}]`,
      context,
      childrenAllowBlockAssets,
    );
    return normalized.type === 'importBlockSequence' ? (normalized.content ?? []) : [normalized];
  });
  if (node.type === 'paragraph' && children?.some(child => ['assetImage', 'attachment'].includes(child.type))) {
    if (!allowBlockAssets) {
      children = children.map((child, index) => {
        if (!['assetImage', 'attachment'].includes(child.type)) return child;
        warnings.push({
          code: 'LOSSY_FORMAT',
          path: `${path}.content[${index}]`,
          message:
            'An image nested in structured content remains readable text because imported assets are block content.',
        });
        return { type: 'text', text: String(child.attrs?.alt || child.attrs?.filename || 'Asset') };
      });
    } else if (children.length === 1) {
      return children[0]!;
    } else {
      const blocks: EditorBlock[] = [];
      let inline: EditorBlock[] = [];
      const flush = () => {
        if (inline.length > 0) blocks.push({ ...node, content: inline });
        inline = [];
      };
      for (const child of children) {
        if (['assetImage', 'attachment'].includes(child.type)) {
          flush();
          blocks.push(child);
        } else inline.push(child);
      }
      flush();
      return { type: 'importBlockSequence', content: blocks };
    }
  }
  if (children && ['doc', 'blockquote', 'listItem', 'taskItem'].includes(node.type)) {
    children = children.map(child =>
      ['text', 'hardBreak'].includes(child.type) ? { type: 'paragraph', content: [child] } : child,
    );
  }
  return { ...node, ...(marks ? { marks } : {}), ...(children ? { content: children } : {}) };
}

export function fromMarkdown(
  markdown: string,
  context?: MarkdownImportContext,
): {
  content: EditorDocument;
  contentSchemaVersion: typeof CURRENT_CONTENT_SCHEMA_VERSION;
  warnings: ConversionWarning[];
} {
  const warnings: ConversionWarning[] = [];
  const parsed = createMarkdownManager(warnings, context).parse(markdown) as EditorDocument;
  if (!parsed.content?.length) parsed.content = [{ type: 'paragraph' }];
  const normalized = normalizeImportedContent(parsed, warnings, 'document', context) as EditorDocument;
  return {
    content: parseEditorDocument(repairMissingBlockIds(normalized)),
    contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
    warnings,
  };
}

export function toMarkdown(
  content: EditorDocument,
  context: MarkdownContext,
): { markdown: string; warnings: ConversionWarning[] } {
  parseEditorDocument(content);
  const warnings: ConversionWarning[] = [];
  const manager = createMarkdownManager(warnings);
  const warn = (path: string, message: string) => warnings.push({ code: 'LOSSY_FORMAT', path, message });
  const link = (label: string, mapped: string, path: string): EditorBlock => {
    const href = safeExchangeHref(mapped);
    if (href === null) warn(path, 'Unsafe export URL omitted; the label is preserved.');
    // Encode delimiter characters before the Markdown renderer emits the destination.
    return {
      type: 'text',
      text: label,
      ...(href
        ? {
            marks: [
              { type: 'link', attrs: { href: href.replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/"/g, '%22') } },
            ],
          }
        : {}),
    };
  };
  const visit = (node: EditorBlock, path: string, parentType?: string): EditorBlock => {
    if (
      node.type === 'text' &&
      ['paragraph', 'heading', 'detailsSummary'].includes(parentType ?? '') &&
      !node.marks?.length &&
      /[:@]|www\./i.test(node.text ?? '')
    ) {
      // Only ordinary inline containers use escaped Markdown text rendering.
      // Raw containers such as codeBlock read child.text directly.
      return { type: 'exportLiteralText', attrs: { text: node.text } };
    }
    if (node.type === 'text' && node.marks?.some(mark => mark.type === 'code')) {
      // The manager computes mark delimiters using a synthetic placeholder, so
      // code needs an inline exchange node whose renderer sees the actual text.
      return { type: 'exportCode', attrs: { text: node.text } };
    }
    if (node.type === 'internalLink') {
      warn(path, 'Internal link identity is represented by the supplied exchange URL.');
      return link(
        String(node.attrs?.label),
        context.documentHref(String(node.attrs?.targetDocumentId), node.attrs?.targetBlockId as string | null),
        path,
      );
    }
    if (node.type === 'htmlEmbed') {
      const { assetId, title, caption, height, externalResources, widthPercent, alignment, blockHeight } =
        parseHtmlEmbedAttributes(node.attrs);
      const mapped = context.assetHref(assetId);
      // JSON keeps asset paths and metadata inert, even in ordinary Markdown readers.
      const source = safeExchangeHref(mapped) ?? (/^(?![/.])[^:\\\u0000-\u0020\u007f]+$/.test(mapped) ? mapped : '');
      if (!source) warn(path, 'Unsafe HTML export URL omitted; HTML metadata is preserved.');
      return {
        type: 'codeBlock',
        attrs: { language: 'dontskb-html' },
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              source,
              title,
              caption,
              height,
              externalResources,
              widthPercent,
              alignment,
              blockHeight,
            }),
          },
        ],
      };
    }
    if (
      node.type === 'codeBlock' &&
      ((node.attrs?.widthPercent !== undefined && node.attrs.widthPercent !== 100) ||
        (node.attrs?.alignment !== undefined && node.attrs.alignment !== 'left') ||
        node.attrs?.blockHeight != null)
    )
      warn(path, 'Code diagram width, alignment and block height are omitted in Markdown; source is preserved.');
    if (node.type === 'diagram') {
      warn(path, 'Diagram editing is represented by its preview image and source attachment link.');
      if (node.attrs?.blockHeight != null)
        warn(path, 'Diagram block height is omitted in Markdown; its preview and source are preserved.');
      const title = String(node.attrs?.title ?? '图表');
      if (!node.attrs?.sourceAssetId || !node.attrs?.previewAssetId)
        return { type: 'paragraph', content: [{ type: 'text', text: title }] };
      const preview = link(title, context.assetHref(String(node.attrs.previewAssetId)), path);
      return {
        type: 'exportGroup',
        content: [
          preview.marks?.length
            ? { type: 'exportImage', attrs: { label: title, href: preview.marks[0]!.attrs!.href } }
            : { type: 'paragraph', content: [preview] },
          {
            type: 'paragraph',
            content: [link(`${title} (.drawio)`, context.assetHref(String(node.attrs.sourceAssetId)), path)],
          },
        ],
      };
    }
    if (node.type === 'assetImage' || node.type === 'attachment') {
      if (
        node.type === 'assetImage' &&
        (node.attrs?.widthPercent !== undefined ||
          node.attrs?.alignment !== undefined ||
          node.attrs?.blockHeight != null)
      )
        warn(
          path,
          'Image width, alignment and block height are omitted in Markdown; its label and image are preserved.',
        );
      const label = String(node.type === 'assetImage' ? node.attrs?.alt || node.attrs?.filename : node.attrs?.filename);
      const mapped = link(label, context.assetHref(String(node.attrs?.assetId)), path);
      if (node.type === 'assetImage' && mapped.marks?.length) {
        // A dedicated renderer keeps image syntax separate from arbitrary inline text.
        return { type: 'exportImage', attrs: { label, href: mapped.marks[0]!.attrs!.href } };
      }
      return { type: 'paragraph', content: [mapped] };
    }
    const children = node.content?.reduce<EditorBlock[]>((result, child, index) => {
      const converted = visit(child, `${path}.content[${index}]`, node.type);
      if (converted.type === 'exportGroup') {
        result.push(...(converted.content ?? []));
        return result;
      }
      const previous = result.at(-1);
      if (previous?.type === 'exportCode' && converted.type === 'exportCode') {
        previous.attrs = { text: String(previous.attrs?.text) + String(converted.attrs?.text) };
      } else result.push(converted);
      return result;
    }, []);
    if (node.type === 'columns' || node.type === 'column') {
      if (node.type === 'columns') warn(path, 'Column layout is flattened in reading order; all content is preserved.');
      return { type: 'exportGroup', content: children ?? [] };
    }
    if (node.type === 'tableCell' || node.type === 'tableHeader') {
      if (
        Number(node.attrs?.colspan ?? 1) > 1 ||
        Number(node.attrs?.rowspan ?? 1) > 1 ||
        (node.content?.length ?? 0) > 1 ||
        node.content?.some(
          child => child.type !== 'paragraph' || child.content?.some(inline => inline.type === 'hardBreak'),
        )
      ) {
        warn(path, 'Markdown tables flatten merged cells and complex cell layout; rendered cell content is preserved.');
      }
    }
    if (node.attrs?.textAlign) warn(path, 'Text alignment is omitted in Markdown; content is preserved.');
    if (node.type === 'details') {
      warn(path, 'Collapsed content is expanded in Markdown.');
      return {
        type: 'blockquote',
        content: (children ?? []).flatMap(child =>
          child.type === 'detailsContent'
            ? (child.content ?? [])
            : child.type === 'detailsSummary'
              ? [{ type: 'paragraph', content: child.content ?? [] }]
              : [child],
        ),
      };
    }
    if (node.type === 'callout') {
      warn(path, 'Callout presentation becomes a blockquote with its kind label.');
      return {
        type: 'blockquote',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: `[${String(node.attrs?.kind)}]` }] },
          ...(children ?? []),
        ],
      };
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
            title:
              typeof mark.attrs?.title === 'string'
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
