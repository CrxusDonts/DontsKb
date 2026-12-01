import {
  calloutKindSchema,
  type EditorDocument,
  isEditorColor,
  normalizeSafeLink,
  parseEditorDocument,
  repairMissingBlockIds,
} from '../index';
import { DOMParser as ProseMirrorDOMParser, type Schema } from '@tiptap/pm/model';

const allowedTags = new Set([
  'details',
  'summary',
  'p',
  'div',
  'span',
  'aside',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'strong',
  'b',
  'em',
  'i',
  's',
  'del',
  'strike',
  'u',
  'mark',
  'a',
  'ul',
  'ol',
  'li',
  'blockquote',
  'pre',
  'code',
  'br',
  'hr',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'td',
  'th',
]);
const discardedTags = new Set([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'svg',
  'math',
  'template',
  'noscript',
  'head',
]);
const internalClipboardAttribute = 'data-dontskb-clipboard';

export function markerPayload(html: string): string {
  const source = document.createElement('template');
  source.innerHTML = html;
  return (
    source.content.querySelector(`[${internalClipboardAttribute}]`)?.getAttribute(internalClipboardAttribute) ?? ''
  );
}

export function markedClipboardHtml(dom: HTMLElement, payload: string): string {
  let marker = dom.firstElementChild;
  if (marker === null) {
    marker = document.createElement('div');
    while (dom.firstChild !== null) marker.append(dom.firstChild);
    dom.append(marker);
  }
  marker.setAttribute(internalClipboardAttribute, payload);
  return dom.innerHTML;
}

export function structuredHtml(html: string, schema: Schema): EditorDocument {
  // Template contents stay inert, including resource elements. Only new whitelisted
  // elements enter the parser; no source DOM or source attributes enter the editor.
  const source = document.createElement('template');
  source.innerHTML = html;
  const clean = document.createElement('div');
  function copy(node: Node, parent: HTMLElement) {
    if (node.nodeType === Node.TEXT_NODE) {
      parent.append(document.createTextNode(node.textContent ?? ''));
      return;
    }
    if (!(node instanceof Element)) return;
    const tag = node.localName.toLowerCase();
    if (discardedTags.has(tag)) return;
    if (tag === 'img') {
      parent.append(document.createTextNode(node.getAttribute('alt') || '图片'));
      return;
    }
    let target = parent;
    if (allowedTags.has(tag)) {
      target = document.createElement(tag);
      if (tag === 'div' && node.getAttribute('data-type') === 'detailsContent')
        target.setAttribute('data-type', 'detailsContent');
      const textAlign = (node as HTMLElement).style?.textAlign;
      if (
        textAlign &&
        ['left', 'center', 'right'].includes(textAlign) &&
        ['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'summary'].includes(tag)
      )
        target.style.textAlign = textAlign;
      if (tag === 'span' && isEditorColor(node.getAttribute('data-text-color')))
        target.setAttribute('data-text-color', node.getAttribute('data-text-color')!);
      if (tag === 'mark' && isEditorColor(node.getAttribute('data-color'), true))
        target.setAttribute('data-color', node.getAttribute('data-color')!);
      if (tag === 'td' || tag === 'th') {
        for (const name of ['colspan', 'rowspan']) {
          const value = Number(node.getAttribute(name));
          if (Number.isSafeInteger(value) && value >= 1 && value <= 100) target.setAttribute(name, String(value));
        }
        const align = node.getAttribute('align');
        if (align && ['left', 'center', 'right'].includes(align)) target.setAttribute('align', align);
      }
      if (tag === 'aside') {
        const kind = calloutKindSchema.safeParse(node.getAttribute('data-callout-kind'));
        if (kind.success) target.setAttribute('data-callout-kind', kind.data);
      }
      if (tag === 'ul' && node.getAttribute('data-type') === 'taskList') target.setAttribute('data-type', 'taskList');
      if (tag === 'li' && parent.matches('ul[data-type="taskList"]') && node.getAttribute('data-type') === 'taskItem') {
        target.setAttribute('data-type', 'taskItem');
        target.setAttribute('data-checked', node.getAttribute('data-checked') === 'true' ? 'true' : 'false');
      }
      if (tag === 'a') {
        const sourceHref = node.getAttribute('href') ?? '';
        const href = /^(?:https?:|mailto:)/i.test(sourceHref) ? normalizeSafeLink(sourceHref) : null;
        if (href !== null) target.setAttribute('href', href);
      }
      if (tag === 'ol' && /^\d+$/.test(node.getAttribute('start') ?? ''))
        target.setAttribute('start', node.getAttribute('start')!);
      if (tag === 'code') {
        const language = /(?:^|\s)language-([\w#+.-]+)(?:\s|$)/.exec(node.getAttribute('class') ?? '')?.[1];
        if (language) target.className = `language-${language}`;
      }
      parent.append(target);
    } else if (['tr', 'td', 'th'].includes(tag)) {
      target = document.createElement('p');
      parent.append(target);
    }
    for (const child of node.childNodes) copy(child, target);
  }
  for (const child of source.content.childNodes) copy(child, clean);
  const parsed = ProseMirrorDOMParser.fromSchema(schema).parse(clean).toJSON() as EditorDocument;
  return parseEditorDocument(repairMissingBlockIds(parsed));
}

const SEMANTIC_HTML_SELECTOR =
  'h1, h2, h3, h4, h5, h6, ul, ol, table, blockquote, details, aside, a[href], strong, b, em, i, u, s, del, strike, mark, hr, img, [data-text-color], [data-callout-kind], [data-type="taskList"], code[class*="language-"]';

export function hasSemanticHtmlStructure(html: string): boolean {
  const template = document.createElement('template');
  template.innerHTML = html;
  return template.content.querySelector(SEMANTIC_HTML_SELECTOR) !== null;
}

export function looksLikeMarkdown(plain: string): boolean {
  const trimmed = plain.trim();
  if (!trimmed) return false;
  return (
    /^#{1,6}\s+\S/m.test(trimmed) ||
    /^```[^\n]*\n[\s\S]*?^```\s*$/m.test(trimmed) ||
    /^[ \t]*[-*+]\s+(?:\[[ xX]\]\s+)?\S/m.test(trimmed) ||
    /^[ \t]*\d+\.\s+\S/m.test(trimmed) ||
    /^>\s+\S/m.test(trimmed) ||
    /^(?:---+|\*\*\*+|___+)\s*$/m.test(trimmed) ||
    /(?:^|[^\w\\])(\*\*|__)(?=\S)([^\n]*?\S)\1(?![\w])/m.test(trimmed) ||
    /\[[^\]\n]+\]\(https?:\/\/[^\s)]+\)/.test(trimmed)
  );
}
