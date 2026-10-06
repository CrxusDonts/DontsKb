import {
  type EditorBlock,
  extractInternalDocumentLinks,
  normalizeSafeLink,
  parseVersionedDocument,
} from '@dontskb/editor';
import { BLOG_RENDERER_VERSION, type BlogProjection, type ProjectBlogInput } from './types';

export class BlogContentError extends Error {
  constructor(
    message: string,
    readonly blockId: string | null = null,
  ) {
    super(message);
    this.name = 'BlogContentError';
  }
}

export function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!,
  );
}

export function projectBlogContent(input: ProjectBlogInput): BlogProjection {
  let document;
  try {
    document = parseVersionedDocument(input.content, input.contentSchemaVersion);
  } catch {
    throw new BlogContentError('正文版本或结构无法发布，请检查内容。');
  }
  const result: BlogProjection = {
    rendererVersion: BLOG_RENDERER_VERSION,
    html: '',
    text: '',
    headings: [],
    anchors: Object.create(null),
    resources: [],
    warnings: [],
    readingMinutes: 1,
  };
  let nodes = 0;
  let characters = 0;
  let headingIndex = 0;
  let blockIndex = 0;
  const text: string[] = [];
  const resourceKeys = new Set<string>();
  const downloads = new Set(input.downloadAssetIds ?? []);
  const titleText = (node: EditorBlock): string =>
    node.type === 'text'
      ? (node.text ?? '')
      : node.type === 'internalLink'
        ? String(node.attrs?.label ?? '')
        : (node.content ?? []).map(titleText).join('');
  function href(value: string, blockId: string): string | null {
    const links = extractInternalDocumentLinks(
      {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            attrs: { blockId: 'projection' },
            content: [{ type: 'text', text: 'link', marks: [{ type: 'link', attrs: { href: value } }] }],
          },
        ],
      },
      { appOrigin: input.appOrigin },
    );
    if (links[0]) return internal(links[0].targetDocumentId, links[0].targetBlockId, blockId);
    try {
      if (new URL(value, input.appOrigin).origin === new URL(input.appOrigin).origin) {
        result.warnings.push({ blockId, message: '私人站点链接已转为普通文字。' });
        return null;
      }
    } catch {
      return null;
    }
    const normalized = normalizeSafeLink(value);
    if (!normalized) return null;
    try {
      const url = new URL(normalized);
      return url.username || url.password ? null : normalized;
    } catch {
      return null;
    }
  }
  function internal(id: string, target: string | null, blockId: string): string | null {
    const path = input.resolveLink(id, target);
    if (path && /^\/blog\/[a-z0-9-]+(?:#[a-z0-9-]+)?$/.test(path)) return path;
    result.warnings.push({ blockId, message: '未公开的页面链接已转为普通文字。' });
    return null;
  }
  function resource(id: unknown, blockId: string, purpose: 'image' | 'download' = 'image') {
    const asset = typeof id === 'string' ? input.resolveAsset(id, purpose) : null;
    if (!asset || !/^\/media\/[a-zA-Z0-9/-]+$/.test(asset.path))
      throw new BlogContentError('引用的图片或附件不可用。', blockId);
    if (!resourceKeys.has(asset.key)) {
      resourceKeys.add(asset.key);
      result.resources.push(asset);
    }
    return asset;
  }
  function visit(node: EditorBlock, parentId = ''): string {
    if (++nodes > 30_000) throw new BlogContentError('文章区块过多，暂时无法发布。');
    const attrs = node.attrs ?? {};
    const blockId = typeof attrs.blockId === 'string' ? attrs.blockId : parentId;
    let anchor = '';
    if (typeof attrs.blockId === 'string') {
      anchor = node.type === 'heading' ? `section-${++headingIndex}` : `block-${++blockIndex}`;
      result.anchors[attrs.blockId] = anchor;
    }
    const anchorAttr = anchor ? ` id="${anchor}"` : '';
    const children = () => (node.content ?? []).map(child => visit(child, blockId)).join('');
    const wrap = (tag: string, attributes = '') => `<${tag}${anchorAttr}${attributes}>${children()}</${tag}>`;
    switch (node.type) {
      case 'doc':
        return children();
      case 'text': {
        const value = node.text ?? '';
        characters += value.length;
        if (characters > 2_000_000) throw new BlogContentError('文章文字过长，暂时无法发布。', blockId);
        text.push(value);
        let rendered = escapeHtml(value);
        for (const mark of node.marks ?? []) {
          const tags: Record<string, string> = {
            bold: 'strong',
            italic: 'em',
            strike: 's',
            underline: 'u',
            code: 'code',
            highlight: 'mark',
          };
          if (tags[mark.type]) rendered = `<${tags[mark.type]}>${rendered}</${tags[mark.type]}>`;
          else if (mark.type === 'link') {
            const url = href(String(mark.attrs?.href ?? ''), blockId);
            if (url) rendered = `<a href="${escapeHtml(url)}" rel="noopener noreferrer">${rendered}</a>`;
          } else if (!['textStyle', 'textColor'].includes(mark.type))
            throw new BlogContentError('文章包含未支持的文字样式。', blockId);
        }
        return rendered;
      }
      case 'paragraph': {
        const html = wrap('p');
        text.push('\n');
        return html;
      }
      case 'heading': {
        const level = Number(attrs.level ?? 1);
        result.headings.push({ anchor, level, title: titleText(node) });
        const html = wrap(`h${level}`);
        text.push('\n');
        return html;
      }
      case 'hardBreak':
        text.push('\n');
        return '<br>';
      case 'horizontalRule':
        return `<hr${anchorAttr}>`;
      case 'blockquote':
        return wrap('blockquote');
      case 'bulletList':
        return wrap('ul');
      case 'orderedList':
        return wrap('ol', Number(attrs.start) > 1 ? ` start="${Number(attrs.start)}"` : '');
      case 'listItem':
        return wrap('li');
      case 'taskList':
        return wrap('ul', ' class="task-list"');
      case 'taskItem':
        return `<li${anchorAttr} class="task-item"><input type="checkbox" disabled${attrs.checked === true ? ' checked' : ''} aria-label="${attrs.checked === true ? '已完成' : '未完成'}">${children()}</li>`;
      case 'codeBlock':
        return `<pre${anchorAttr}><code${typeof attrs.language === 'string' && /^[a-zA-Z0-9_+-]{1,40}$/.test(attrs.language) ? ` class="language-${escapeHtml(attrs.language)}"` : ''}>${children()}</code></pre>`;
      case 'callout':
        return wrap('aside', ' class="callout"');
      case 'columns':
        return wrap('div', ' class="columns"');
      case 'column':
        return wrap('div', ' class="column"');
      case 'details':
        return wrap('details');
      case 'detailsSummary':
        return wrap('summary');
      case 'detailsContent':
        return wrap('div');
      case 'table':
        return `<div class="table-scroll"><table${anchorAttr}><tbody>${children()}</tbody></table></div>`;
      case 'tableRow':
        return wrap('tr');
      case 'tableCell':
      case 'tableHeader': {
        const colspan = Number(attrs.colspan ?? 1);
        const rowspan = Number(attrs.rowspan ?? 1);
        return wrap(node.type === 'tableHeader' ? 'th' : 'td', ` colspan="${colspan}" rowspan="${rowspan}"`);
      }
      case 'internalLink': {
        const label = String(attrs.label ?? '');
        text.push(label);
        const url = internal(
          String(attrs.targetDocumentId),
          typeof attrs.targetBlockId === 'string' ? attrs.targetBlockId : null,
          blockId,
        );
        return url ? `<a href="${escapeHtml(url)}">${escapeHtml(label)}</a>` : escapeHtml(label);
      }
      case 'assetImage':
      case 'diagram': {
        if (node.type === 'diagram' && attrs.previewAssetId == null)
          throw new BlogContentError('图表需要预览图片才能发布。', blockId);
        const asset = resource(node.type === 'diagram' ? attrs.previewAssetId : attrs.assetId, blockId);
        if (!/^image\/(png|jpeg|gif|webp|avif)$/.test(asset.mimeType))
          throw new BlogContentError('图片类型暂不支持公开展示。', blockId);
        const alt = String(node.type === 'diagram' ? (attrs.title ?? '图表') : (attrs.alt ?? ''));
        const caption = String(attrs.caption ?? (node.type === 'diagram' ? (attrs.title ?? '') : ''));
        text.push(alt, '\n', caption, '\n');
        return `<figure${anchorAttr}><img src="${escapeHtml(asset.path)}" alt="${escapeHtml(alt)}" loading="lazy" decoding="async">${caption ? `<figcaption>${escapeHtml(caption)}</figcaption>` : ''}</figure>`;
      }
      case 'attachment': {
        const filename = String(attrs.filename ?? '附件');
        text.push(filename, '\n');
        if (!downloads.has(String(attrs.assetId))) {
          result.warnings.push({ blockId, message: '此附件只显示文件名，未允许读者下载。' });
          return `<p${anchorAttr} class="attachment-label">${escapeHtml(filename)}</p>`;
        }
        const asset = resource(attrs.assetId, blockId, 'download');
        return `<p${anchorAttr}><a href="${escapeHtml(asset.path)}" download>${escapeHtml(filename)}</a></p>`;
      }
      case 'htmlEmbed':
        throw new BlogContentError('HTML 内容不能直接公开，请先替换为截图或普通内容。', blockId);
      default:
        throw new BlogContentError(`暂不支持发布 ${node.type} 区块。`, blockId);
    }
  }
  result.html = visit(document);
  result.text = text.join('').trim();
  result.readingMinutes = Math.max(1, Math.ceil(result.text.length / 500));
  return result;
}
