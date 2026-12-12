import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { remarkAgentMath } from './agent-math';

export const answerSyntax = [remarkGfm, remarkAgentMath];
const parser = unified().use(remarkParse).use(answerSyntax);

type MarkdownNode = ReturnType<typeof parser.parse>['children'][number];
type Link = Extract<MarkdownNode, { type: 'link' | 'linkReference' }>;
export const MATERIAL_PREFIX = 'dontskb-material:';
const WORK_REF_PREFIX = 'dontskb-ref:';

export function isWorkRefUrl(href: string | undefined): boolean {
  return Boolean(href && href.toLowerCase().startsWith(WORK_REF_PREFIX));
}

const GENERIC_CITATION_LABEL_RE =
  /^(?:\[?\d+\]?|来源\s*\d*|依据\s*\d*|引用\s*\d*|参考\s*\d*|材料\s*\d*|source\s*\d*|ref\s*\d*|citation\s*\d*)$/i;

export function isGenericCitationLabel(label: string) {
  return !label.trim() || GENERIC_CITATION_LABEL_RE.test(label.trim());
}

const REFERENCE_SECTION_HEADERS = new Set([
  '参考依据',
  '参考来源',
  '参考资料',
  '参考文献',
  '引用来源',
  '引用依据',
  '引用资料',
  '资料来源',
  '信息来源',
  '本文来源',
  '相关来源',
  '来源',
  'references',
  'reference',
  'sources',
  'source',
  'citations',
  'citation',
]);

function escapeTitle(title: string) {
  return title.replace(/[\r\n]+/g, ' ').replace(/[!-/:-@[-`{-~]/g, '\\$&');
}

function referenceSectionStart(nodes: MarkdownNode[], source: string, verified: (link: Link) => boolean) {
  let found = false;
  function onlySources(node: MarkdownNode): boolean {
    switch (node.type) {
      case 'link':
      case 'linkReference':
        if (!verified(node)) return false;
        found = true;
        return true;
      case 'text':
        return /^[·,，、;；.。|/()（）\s]*$/.test(node.value);
      case 'list':
      case 'listItem':
      case 'paragraph':
      case 'strong':
      case 'emphasis':
        return node.children.every(onlySources);
      default:
        return false;
    }
  }

  const blocks = nodes.filter(node => node.type !== 'definition');
  let index = blocks.length - 1;
  while (index > 0 && onlySources(blocks[index]!)) index--;
  const header = blocks[index];
  if (!found || !header || index === 0 || index === blocks.length - 1) return source.length;
  if (header.type !== 'heading' && header.type !== 'paragraph') return source.length;
  const label = source
    .slice(header.position?.start.offset, header.position?.end.offset)
    .replace(/^#{1,6}\s+/, '')
    .replace(/[*_：:]/g, '')
    .trim()
    .toLowerCase();
  if (!REFERENCE_SECTION_HEADERS.has(label)) return source.length;
  if (blocks[index - 1]?.type === 'thematicBreak') index--;
  return index > 0 ? (blocks[index]?.position?.start.offset ?? source.length) : source.length;
}

/** Keep Markdown source offsets so copying a reply never reserializes code or ordinary links. */
export function prepareAgentCitations(
  markdown: string,
  verifiedTitles: ReadonlyMap<string, string>,
  streaming = false,
) {
  const numbers = new Map<string, number>();
  if (!markdown.includes(MATERIAL_PREFIX) && !markdown.includes(WORK_REF_PREFIX))
    return { displayText: markdown, copyText: markdown, numbers };

  const { children } = parser.parse(markdown);
  const definitions = new Map<string, string>();
  function collectDefinitions(node: MarkdownNode) {
    if (node.type === 'definition' && !definitions.has(node.identifier)) definitions.set(node.identifier, node.url);
    if ('children' in node) node.children.forEach(collectDefinitions);
  }
  children.forEach(collectDefinitions);
  function destination(link: Link) {
    return link.type === 'link' ? link.url : definitions.get(link.identifier);
  }
  function materialId(link: Link) {
    const url = destination(link);
    return url?.startsWith(MATERIAL_PREFIX) ? url.slice(MATERIAL_PREFIX.length) : undefined;
  }
  const end = streaming
    ? markdown.length
    : referenceSectionStart(children, markdown, link => verifiedTitles.has(materialId(link) ?? ''));

  let displayText = '';
  let copyText = '';
  let cursor = 0;
  const trailingDefinitions: string[] = [];
  function visit(node: MarkdownNode, inList = false, leading = false) {
    if (node.type !== 'link' && node.type !== 'linkReference' && node.type !== 'definition') {
      if ('children' in node) {
        const showTitle = node.type === 'paragraph' ? inList || node.children.length === 1 : leading;
        node.children.forEach((child, index) =>
          visit(child, inList || node.type === 'listItem', index === 0 && showTitle),
        );
      }
      return;
    }
    const start = node.position?.start.offset;
    const stop = node.position?.end.offset;
    if (start == null || stop == null) return;
    if (node.type === 'definition') {
      if (start >= end) trailingDefinitions.push(markdown.slice(start, stop));
      if (!node.url.startsWith(MATERIAL_PREFIX) && !isWorkRefUrl(node.url)) return;
      displayText += markdown.slice(cursor, Math.min(stop, end));
      copyText += markdown.slice(cursor, start);
      cursor = stop;
      return;
    }
    const id = materialId(node);
    const workRef = isWorkRefUrl(destination(node));
    if (!id && !workRef) return;
    const title = id && verifiedTitles.get(id);
    if (id && title && !numbers.has(id)) numbers.set(id, numbers.size + 1);
    const label = node.children.length
      ? markdown.slice(node.children[0]?.position?.start.offset, node.children.at(-1)?.position?.end.offset)
      : '';
    const generic = isGenericCitationLabel(label);
    const prefix = markdown.slice(cursor, start);
    const fallback = title && generic ? escapeTitle(title) : '';
    displayText += markdown.slice(cursor, Math.min(start, end));
    if (start < end) displayText += (leading ? fallback : '') + markdown.slice(start, stop);
    const copyLabel = fallback && !leading ? `（${fallback}）` : fallback || label;
    copyText += prefix + (workRef || title ? copyLabel : label + '（来源未核实）');
    cursor = stop;
  }
  children.forEach(node => visit(node));
  displayText += markdown.slice(cursor, end);
  if (end < markdown.length) displayText = displayText.trimEnd();
  if (trailingDefinitions.length) displayText += '\n\n' + trailingDefinitions.join('\n');
  copyText += markdown.slice(cursor);
  return { displayText, copyText: cursor ? copyText.trimEnd() : copyText, numbers };
}
