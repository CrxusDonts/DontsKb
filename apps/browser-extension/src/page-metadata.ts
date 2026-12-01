import type { CaptureInput, ClientSnapshotInput } from '@dontskb/sdk';

export interface PageMetadata {
  url: string;
  title: string | null;
  description: string | null;
  siteName: string | null;
  author: string | null;
  coverImageUrl: string | null;
  readableMarkdown: string | null;
  selection: string | null;
}

export interface CaptureInputOptions {
  entry?: string;
  tags?: string[];
  title?: string;
}

export function isSafeHttpUrl(raw: string | null | undefined, base?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = base ? new URL(trimmed, base) : new URL(trimmed);
    if (
      !['http:', 'https:'].includes(parsed.protocol) ||
      parsed.username ||
      parsed.password ||
      !parsed.hostname ||
      /[\s\u0000-\u001F\u007F]/u.test(parsed.href) ||
      parsed.href.length > 4096 ||
      [...parsed.href].length > 4096
    )
      return null;
    return parsed.href;
  } catch {
    return null;
  }
}

function stripInvalidChars(text: string): string {
  return text.replace(/[\u0000\uD800-\uDFFF]/gu, '');
}

function clampCodePoints(text: string | null | undefined, limit: number): string | null {
  if (!text) return null;
  const trimmed = stripInvalidChars(text).trim();
  if (!trimmed) return null;
  const chars = [...trimmed];
  return chars.length <= limit ? trimmed : chars.slice(0, limit).join('').trim() || null;
}

function clampMarkdown(text: string | null | undefined, limit = 100_000): string | null {
  if (!text) return null;
  const trimmed = stripInvalidChars(text).trim();
  if (!trimmed) return null;
  if (trimmed.length <= limit) return trimmed;
  let end = limit;
  const last = trimmed.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return trimmed.slice(0, end).trimEnd() || null;
}

/**
 * 可由 chrome.scripting.executeScript 单独序列化；不得引用外部辅助函数或变量。
 * 仅读取当前页面公开可见 DOM，不读取表单输入、可编辑区域、Cookie、Storage 或脚本内容。
 */
export function readPageMetadata(doc: Document = document): PageMetadata {
  const MAX_MARKDOWN_CHARS = 100_000;
  const SKIP_TAGS = new Set([
    'nav',
    'header',
    'footer',
    'aside',
    'script',
    'style',
    'noscript',
    'form',
    'svg',
    'input',
    'textarea',
    'select',
    'button',
    'option',
    'fieldset',
    'datalist',
    'output',
    'iframe',
    'object',
    'embed',
    'canvas',
    'template',
    'dialog',
  ]);
  const HEADING_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
  const BLOCK_TAGS = new Set([
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'p',
    'div',
    'section',
    'article',
    'main',
    'blockquote',
    'pre',
    'ul',
    'ol',
    'hr',
    'table',
    'figure',
    'dl',
  ]);
  const POSITIVE_RE = /article|content|entry|post|story|main|markdown|prose|body|text/i;
  const NEGATIVE_RE = /nav|sidebar|footer|comment|share|promo|related|breadcrumb|cookie|banner|popup|menu|toc|ad-/i;

  const cleanText = (text: string): string => text.replace(/[\u0000\uD800-\uDFFF]/gu, '');

  const bounded = (text: string | null | undefined, limit: number) => {
    if (!text) return null;
    const cleaned = cleanText(text).trim();
    return cleaned ? [...cleaned].slice(0, limit).join('') : null;
  };

  const boundedLabel = (text: string | null | undefined, limit: number) => {
    if (!text) return null;
    const normalized = cleanText(text).replace(/\s+/g, ' ').trim();
    if (!normalized) return null;
    const chars = [...normalized];
    return chars.length <= limit ? normalized : chars.slice(0, limit).join('').trim() || null;
  };

  const metaContent = (selectors: string[]) => {
    for (const selector of selectors) {
      const value = doc.querySelector<HTMLMetaElement>(selector)?.content;
      if (value && value.trim()) return value;
    }
    return null;
  };

  const pageHref = doc.location?.href ?? '';

  const safeHttpUrl = (raw: string | null | undefined): string | null => {
    if (!raw) return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;
    try {
      const parsed = pageHref ? new URL(trimmed, pageHref) : new URL(trimmed);
      if (
        !['http:', 'https:'].includes(parsed.protocol) ||
        parsed.username ||
        parsed.password ||
        !parsed.hostname ||
        /[\s\u0000-\u001F\u007F]/.test(parsed.href) ||
        parsed.href.length > 4096 ||
        [...parsed.href].length > 4096
      )
        return null;
      return parsed.href;
    } catch {
      return null;
    }
  };

  const isEditable = (node: Node | null | undefined): boolean => {
    let cur: Node | null = node ?? null;
    while (cur) {
      if (cur.nodeType === 1) {
        const el = cur as Element;
        if (el.matches('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return true;
      }
      cur = cur.parentNode;
    }
    return false;
  };

  const isExcludedElement = (el: Element): boolean => {
    const tag = el.tagName.toLowerCase();
    if (SKIP_TAGS.has(tag)) return true;
    if (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true') return true;
    if (el.hasAttribute('contenteditable') && el.getAttribute('contenteditable')?.toLowerCase() !== 'false')
      return true;
    const htmlEl = el as HTMLElement;
    if (htmlEl.isContentEditable) return true;
    if (htmlEl.style?.display === 'none' || htmlEl.style?.visibility === 'hidden') return true;
    return false;
  };

  const hasExcludedAncestor = (el: Element, stopAt: Element | null): boolean => {
    let cur: Element | null = el.parentElement;
    while (cur && cur !== stopAt) {
      if (isExcludedElement(cur)) return true;
      cur = cur.parentElement;
    }
    return false;
  };

  const collectVisibleStats = (root: Element) => {
    let totalLen = 0;
    let paragraphLen = 0;
    let punctuationCount = 0;
    let linkLen = 0;

    const walk = (node: Node, insideParagraph: boolean, insideLink: boolean) => {
      if (node.nodeType === 3) {
        const text = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
        if (!text) return;
        totalLen += text.length;
        if (insideLink) linkLen += text.length;
        if (insideParagraph) {
          paragraphLen += text.length;
          for (let i = 0; i < text.length; i++) {
            const ch = text[i];
            if (ch === ',' || ch === '.' || ch === '，' || ch === '。' || ch === '；') punctuationCount++;
          }
        }
        return;
      }
      if (node.nodeType !== 1) return;
      const el = node as Element;
      if (isExcludedElement(el)) return;
      const tag = el.tagName.toLowerCase();
      const nextPara = insideParagraph || tag === 'p' || tag === 'li' || tag === 'blockquote' || tag === 'pre';
      const nextLink = insideLink || tag === 'a';
      for (let i = 0; i < el.childNodes.length; i++) {
        walk(el.childNodes[i]!, nextPara, nextLink);
      }
    };

    walk(root, false, false);
    return { totalLen, paragraphLen, punctuationCount, linkLen };
  };

  const scoreContainer = (el: Element): number => {
    const stats = collectVisibleStats(el);
    if (stats.totalLen === 0) return -Infinity;
    const tag = el.tagName.toLowerCase();
    let score = tag === 'article' ? 60 : tag === 'main' ? 45 : 0;
    if (el.getAttribute('role')?.toLowerCase() === 'main') score += 40;
    const marker = `${el.id} ${typeof el.className === 'string' ? el.className : ''}`;
    if (POSITIVE_RE.test(marker)) score += 18;
    if (tag !== 'article' && tag !== 'main' && el.getAttribute('role')?.toLowerCase() !== 'main') {
      if (NEGATIVE_RE.test(marker) && !el.querySelector('article, main, [role="main"]')) score -= 30;
    }
    const linkRatio = stats.totalLen > 100 ? stats.linkLen / stats.totalLen : 0;
    score += Math.min(200, stats.paragraphLen / 20);
    score += Math.min(60, stats.punctuationCount * 2);
    score -= linkRatio * 60;
    return score;
  };

  const pickMainContainer = (body: Element): Element => {
    let best = body;
    let bestScore = scoreContainer(body) * 0.5;
    if (!Number.isFinite(bestScore)) bestScore = -Infinity;
    const candidates = body.querySelectorAll('article, main, [role="main"], section, div');
    for (let i = 0; i < candidates.length; i++) {
      const candidate = candidates[i]!;
      if (isExcludedElement(candidate) || hasExcludedAncestor(candidate, body)) continue;
      const score = scoreContainer(candidate);
      if (score > bestScore) {
        bestScore = score;
        best = candidate;
      }
    }
    return best;
  };

  const collapseSpaces = (raw: string): string => {
    const lines = raw.split('\n');
    const out: string[] = [];
    for (const line of lines) {
      out.push(line.replace(/[ \t\f\r]+/g, ' ').trim());
    }
    return out.join('\n').trim();
  };

  const extractRawCodeText = (node: Node): string => {
    if (node.nodeType === 3) return node.textContent ?? '';
    if (node.nodeType !== 1) return '';
    const el = node as Element;
    if (isExcludedElement(el)) return '';
    if (el.tagName.toLowerCase() === 'br') return '\n';
    let text = '';
    for (let i = 0; i < el.childNodes.length; i++) {
      text += extractRawCodeText(el.childNodes[i]!);
    }
    return text;
  };

  const escapeInlineBrackets = (text: string): string => text.replace(/[\\[\]\\]/g, '\\$&');

  const formatImage = (img: Element): string => {
    const w = (img.getAttribute('width') ?? '').trim();
    const h = (img.getAttribute('height') ?? '').trim();
    if (w === '0' || w === '1' || h === '0' || h === '1') return '';
    const src = safeHttpUrl(img.getAttribute('src') || img.getAttribute('data-src'));
    if (!src) return '';
    const alt = escapeInlineBrackets((img.getAttribute('alt') ?? '').replace(/\s+/g, ' ').trim());
    return `![${alt}](${src})`;
  };

  const renderInline = (el: Element): string => {
    let sb = '';
    for (let i = 0; i < el.childNodes.length; i++) {
      sb += renderInlineNode(el.childNodes[i]!);
    }
    return collapseSpaces(sb);
  };

  const renderInlineNode = (node: Node): string => {
    if (node.nodeType === 3) {
      return escapeInlineBrackets((node.textContent ?? '').replace(/[ \t\r\n]+/g, ' '));
    }
    if (node.nodeType !== 1) return '';
    const el = node as Element;
    if (isExcludedElement(el)) return '';
    const tag = el.tagName.toLowerCase();
    switch (tag) {
      case 'br':
        return '  \n';
      case 'strong':
      case 'b': {
        const inner = renderInline(el).trim();
        return inner ? `**${inner}**` : '';
      }
      case 'em':
      case 'i': {
        const inner = renderInline(el).trim();
        return inner ? `*${inner}*` : '';
      }
      case 'del':
      case 's': {
        const inner = renderInline(el).trim();
        return inner ? `~~${inner}~~` : '';
      }
      case 'code': {
        const raw = extractRawCodeText(el).replace(/\s+/g, ' ').trim();
        if (!raw) return '';
        return raw.includes('`') ? `\`\` ${raw} \`\`` : `\`${raw}\``;
      }
      case 'a': {
        const label = renderInline(el).trim();
        const href = safeHttpUrl(el.getAttribute('href'));
        if (!href || !label) return label;
        return `[${label}](${href})`;
      }
      case 'img':
        return formatImage(el);
      default: {
        let out = '';
        for (let i = 0; i < el.childNodes.length; i++) {
          out += renderInlineNode(el.childNodes[i]!);
        }
        return out;
      }
    }
  };

  const extractMarkdownFromElement = (container: Element): string | null => {
    const blocks: string[] = [];

    const appendBlock = (block: string) => {
      const trimmed = block.trim();
      if (trimmed) blocks.push(trimmed);
    };

    const hasBlockChild = (el: Element): boolean => {
      for (let i = 0; i < el.children.length; i++) {
        const child = el.children[i]!;
        if (isExcludedElement(child)) continue;
        if (BLOCK_TAGS.has(child.tagName.toLowerCase())) return true;
      }
      return false;
    };

    const renderListToLines = (listEl: Element, ordered: boolean, depth: number): string[] => {
      const lines: string[] = [];
      const startAttr = ordered ? Number.parseInt(listEl.getAttribute('start') ?? '1', 10) : 1;
      let index = Number.isFinite(startAttr) && startAttr >= 1 ? startAttr : 1;
      const indent = '  '.repeat(depth);

      for (let i = 0; i < listEl.children.length; i++) {
        const item = listEl.children[i]!;
        if (isExcludedElement(item) || item.tagName.toLowerCase() !== 'li') continue;
        const prefix = ordered ? `${index++}. ` : '- ';
        let textBuf = '';
        const nestedLines: string[] = [];

        for (let j = 0; j < item.childNodes.length; j++) {
          const child = item.childNodes[j]!;
          if (child.nodeType === 1) {
            const childEl = child as Element;
            if (isExcludedElement(childEl)) continue;
            const childTag = childEl.tagName.toLowerCase();
            if (childTag === 'ul' || childTag === 'ol') {
              nestedLines.push(...renderListToLines(childEl, childTag === 'ol', depth + 1));
              continue;
            }
            if (childTag === 'p') {
              const pText = renderInline(childEl).trim();
              if (pText) textBuf += (textBuf ? ' ' : '') + pText;
              continue;
            }
          }
          textBuf += renderInlineNode(child);
        }

        const itemText = collapseSpaces(textBuf);
        if (itemText) lines.push(`${indent}${prefix}${itemText}`);
        else if (nestedLines.length > 0) lines.push(`${indent}${prefix.trimEnd()}`);
        lines.push(...nestedLines);
      }
      return lines;
    };

    const renderBlockNode = (node: Node) => {
      if (node.nodeType === 3) {
        const text = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
        if (text) appendBlock(text);
        return;
      }
      if (node.nodeType !== 1) return;
      const el = node as Element;
      if (isExcludedElement(el)) return;
      const tag = el.tagName.toLowerCase();

      if (HEADING_TAGS.has(tag)) {
        const text = renderInline(el).replace(/\s+/g, ' ').trim();
        if (text) {
          const level = Math.min(6, Math.max(1, Number.parseInt(tag.slice(1), 10) || 1));
          appendBlock(`${'#'.repeat(level)} ${text}`);
        }
        return;
      }

      switch (tag) {
        case 'p': {
          const text = renderInline(el).trim();
          if (text) appendBlock(text);
          break;
        }
        case 'blockquote': {
          const inner = renderSubtree(el);
          if (!inner) break;
          const quoted = inner
            .split('\n')
            .map(line => (line.trim() ? `> ${line}` : '>'))
            .join('\n');
          appendBlock(quoted);
          break;
        }
        case 'pre': {
          const codeEl = el.querySelector('code') ?? el;
          if (isExcludedElement(codeEl)) break;
          const raw = extractRawCodeText(codeEl).replace(/\r\n/g, '\n').replace(/\s+$/, '');
          if (!raw.trim()) break;
          let lang = '';
          const classSources = [codeEl.className, el.className];
          for (const cls of classSources) {
            if (typeof cls !== 'string') continue;
            for (const token of cls.split(/\s+/)) {
              if (token.startsWith('language-') && token.length > 9) {
                lang = token.slice(9).replace(/[^a-zA-Z0-9_+-]/g, '');
                break;
              }
              if (token.startsWith('lang-') && token.length > 5) {
                lang = token.slice(5).replace(/[^a-zA-Z0-9_+-]/g, '');
                break;
              }
            }
            if (lang) break;
          }
          const fence = raw.includes('```') ? '~~~~' : '```';
          appendBlock(`${fence}${lang}\n${raw}\n${fence}`);
          break;
        }
        case 'ul':
        case 'ol': {
          const lines = renderListToLines(el, tag === 'ol', 0);
          if (lines.length > 0) appendBlock(lines.join('\n'));
          break;
        }
        case 'hr':
          appendBlock('---');
          break;
        case 'table': {
          const rows: string[][] = [];
          const trs = el.querySelectorAll('tr');
          for (let i = 0; i < trs.length; i++) {
            const tr = trs[i]!;
            if (isExcludedElement(tr)) continue;
            const cells: string[] = [];
            for (let j = 0; j < tr.children.length; j++) {
              const cell = tr.children[j]!;
              const cTag = cell.tagName.toLowerCase();
              if ((cTag !== 'th' && cTag !== 'td') || isExcludedElement(cell)) continue;
              cells.push(renderInline(cell).replace(/\s+/g, ' ').trim().replace(/\|/g, '\\|'));
            }
            if (cells.length > 0) rows.push(cells);
          }
          const cols = rows[0]?.length ?? 0;
          if (cols === 0) break;
          const formatRow = (cells: string[]) => {
            const padded: string[] = [];
            for (let c = 0; c < cols; c++) padded.push(cells[c] ?? '');
            return `| ${padded.join(' | ')} |`;
          };
          const tableLines = [formatRow(rows[0]!), `|${' --- |'.repeat(cols)}`];
          for (let r = 1; r < rows.length; r++) tableLines.push(formatRow(rows[r]!));
          appendBlock(tableLines.join('\n'));
          break;
        }
        case 'img': {
          const md = formatImage(el);
          if (md) appendBlock(md);
          break;
        }
        case 'figure': {
          const img = el.querySelector('img');
          if (img && !isExcludedElement(img)) {
            const md = formatImage(img);
            if (md) appendBlock(md);
          }
          const caption = el.querySelector('figcaption');
          if (caption && !isExcludedElement(caption)) {
            const capText = renderInline(caption).replace(/\s+/g, ' ').trim();
            if (capText) appendBlock(`*${capText}*`);
          }
          break;
        }
        default: {
          if (hasBlockChild(el)) {
            for (let i = 0; i < el.childNodes.length; i++) {
              renderBlockNode(el.childNodes[i]!);
            }
          } else {
            const inline = renderInline(el).trim();
            if (inline) appendBlock(inline);
          }
          break;
        }
      }
    };

    const renderSubtree = (root: Element): string => {
      const savedLen = blocks.length;
      if (hasBlockChild(root)) {
        for (let i = 0; i < root.childNodes.length; i++) {
          renderBlockNode(root.childNodes[i]!);
        }
      } else {
        const inline = renderInline(root).trim();
        if (inline) appendBlock(inline);
      }
      const slice = blocks.splice(savedLen);
      return slice.join('\n\n');
    };

    for (let i = 0; i < container.childNodes.length; i++) {
      renderBlockNode(container.childNodes[i]!);
    }

    const joined = cleanText(blocks.join('\n\n'))
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    if (!joined) return null;
    if (joined.length <= MAX_MARKDOWN_CHARS) return joined;
    let end = MAX_MARKDOWN_CHARS;
    const code = joined.charCodeAt(end - 1);
    if (code >= 0xd800 && code <= 0xdbff) end -= 1;
    return joined.slice(0, end).trimEnd() || null;
  };

  const title = boundedLabel(
    metaContent(['meta[property="og:title"]', 'meta[name="twitter:title"]']) || doc.title,
    300,
  );
  const description = boundedLabel(
    metaContent(['meta[property="og:description"]', 'meta[name="twitter:description"]', 'meta[name="description"]']),
    2000,
  );
  const siteName = boundedLabel(metaContent(['meta[property="og:site_name"]', 'meta[name="application-name"]']), 200);
  const relAuthorEl = doc.querySelector('[rel="author"]');
  const relAuthorText =
    relAuthorEl &&
    !isEditable(relAuthorEl) &&
    !relAuthorEl.closest('script, style, noscript, form, input, textarea, select, nav, footer, aside')
      ? relAuthorEl.textContent
      : null;
  const author = boundedLabel(
    metaContent([
      'meta[name="author"]',
      'meta[property="article:author"]',
      'meta[name="article:author"]',
      'meta[property="og:article:author"]',
    ]) || relAuthorText,
    200,
  );
  const coverCandidates = [
    'meta[property="og:image:secure_url"]',
    'meta[property="og:image"]',
    'meta[property="og:image:url"]',
    'meta[name="twitter:image"]',
    'meta[name="twitter:image:src"]',
    'meta[property="twitter:image"]',
  ];
  let coverImageUrl: string | null = null;
  for (const selector of coverCandidates) {
    const resolved = safeHttpUrl(doc.querySelector<HTMLMetaElement>(selector)?.content);
    if (resolved) {
      coverImageUrl = resolved;
      break;
    }
  }

  const sel = doc.getSelection();
  const active = doc.activeElement;
  const selection =
    active?.matches('input, textarea, select, [contenteditable]:not([contenteditable="false"])') ||
    isEditable(sel?.anchorNode) ||
    isEditable(sel?.focusNode)
      ? null
      : bounded(sel?.toString(), 20001);

  const readableMarkdown = doc.body ? extractMarkdownFromElement(pickMainContainer(doc.body)) : null;

  return {
    url: pageHref,
    title,
    description,
    siteName,
    author,
    coverImageUrl,
    readableMarkdown,
    selection,
  };
}

export function normalizeTagToken(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const tag = trimmed.replace(/^#+/u, '').trim();
  if (!tag || [...tag].length > 50 || /[\s\u0000-\u001F\u007F\uD800-\uDFFF]/u.test(tag)) {
    throw new Error('INVALID_TAG');
  }
  return tag;
}

export function parseTagsText(raw: string): string[] {
  return normalizeTags(raw.split(/[\s,，]+/).filter(part => part.trim().length > 0));
}

function normalizeTags(rawTags: string[] | undefined): string[] {
  if (!rawTags?.length) return [];
  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const raw of rawTags) {
    const tag = normalizeTagToken(raw);
    if (!tag) continue;
    const lower = tag.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    deduped.push(tag);
    if (deduped.length > 20) throw new Error('TOO_MANY_TAGS');
  }
  return deduped;
}

export function toCaptureInput(
  page: PageMetadata,
  entryOrOptions: string | CaptureInputOptions,
  clientOperationId: string,
): CaptureInput {
  if (!isSafeHttpUrl(page.url)) throw new Error('PAGE_UNAVAILABLE');
  const rawSelection = page.selection ? stripInvalidChars(page.selection) : '';
  if ([...rawSelection].length > 20000) throw new Error('SELECTION_TOO_LONG');

  const options: CaptureInputOptions =
    typeof entryOrOptions === 'string' ? { entry: entryOrOptions } : (entryOrOptions ?? {});
  const trimmedEntry = options.entry ? stripInvalidChars(options.entry).trim() : undefined;
  if (trimmedEntry && [...trimmedEntry].length > 10000) throw new Error('ENTRY_TOO_LONG');
  const customTitle = clampCodePoints(options.title, 300);
  const tags = normalizeTags(options.tags);

  const snapshotTitle = clampCodePoints(page.title, 300);
  const snapshotDescription = clampCodePoints(page.description, 2000);
  const snapshotSiteName = clampCodePoints(page.siteName, 200);
  const snapshotAuthor = clampCodePoints(page.author, 200);
  const snapshotCover = isSafeHttpUrl(page.coverImageUrl, page.url);
  const snapshotMarkdown = clampMarkdown(page.readableMarkdown, 100_000);

  const clientSnapshot: ClientSnapshotInput = {
    ...(snapshotTitle ? { title: snapshotTitle } : {}),
    ...(snapshotDescription ? { description: snapshotDescription } : {}),
    ...(snapshotSiteName ? { siteName: snapshotSiteName } : {}),
    ...(snapshotAuthor ? { author: snapshotAuthor } : {}),
    ...(snapshotCover ? { coverImageUrl: snapshotCover } : {}),
    ...(snapshotMarkdown ? { readableMarkdown: snapshotMarkdown } : {}),
  };

  return {
    clientOperationId,
    sourceUrl: page.url,
    rawText: rawSelection,
    ...(customTitle ? { title: customTitle } : {}),
    ...(trimmedEntry ? { entry: trimmedEntry } : {}),
    ...(tags.length > 0 ? { tags } : {}),
    ...(Object.keys(clientSnapshot).length > 0 ? { clientSnapshot } : {}),
  };
}

/** 仅从弹窗激活或用户明确触发的选区菜单调用。 */
export async function readTabMetadata(tabId: number, frameId?: number) {
  const results = await chrome.scripting.executeScript({
    target: { tabId, ...(frameId !== undefined ? { frameIds: [frameId] } : {}) },
    func: readPageMetadata,
  });
  const page = results[0]?.result;
  if (!page) throw new Error('PAGE_UNAVAILABLE');
  return page;
}
