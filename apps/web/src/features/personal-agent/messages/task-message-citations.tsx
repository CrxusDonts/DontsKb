import { type ComponentProps, createContext, memo, useContext } from 'react';
import Markdown, { defaultUrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { readableParagraphs } from '../../../ui/readable-paragraphs';
import { InlineCitation } from '../cuelark/inline-citation';
import type { SourceKind } from '../cuelark/sources';
import type { PersonalTask } from '../runtime/task-stream';
import { InlineWorkRefChip, isWorkRefUrl, parseInlineWorkRef } from './inline-work-ref-chip';
import { MarkdownCodeBlock } from './markdown-code-block';
import { MarkdownBlockquote, MarkdownTable } from './markdown-rich-elements';

export type TaskMaterial = PersonalTask['materials'][number];

const MATERIAL_PREFIX = 'dontskb-material:';
const GENERIC_SOURCE_TITLES = new Set(['网络搜索', '网页正文', '同站资料', '研究报告', '网页正文提取']);

function stripVendorPrefix(title: string): string {
  return title
    .replace(/^Tavily\s*(?:搜索|网页|站点|研究)\s*·\s*/i, '')
    .replace(/^Tavily\s+/i, '')
    .trim();
}

export function describeSource(material: TaskMaterial): {
  primary: string;
  secondary?: string | undefined;
  fullLabel: string;
} {
  const card = material.card ?? null;
  const subtitle = card?.subtitle?.trim() || undefined;
  const cleanedTitle = stripVendorPrefix(material.title) || material.title;
  const revisionLabel = material.documentId && material.revision > 0 ? `修订 v${material.revision}` : undefined;
  const isWeb = card?.kind === 'web_page' || card?.kind === 'web_search';
  const isGenericTitle = GENERIC_SOURCE_TITLES.has(cleanedTitle);

  let primary: string;
  let secondary: string | undefined;

  if (isWeb && subtitle) {
    if (!isGenericTitle && cleanedTitle !== subtitle) {
      primary = cleanedTitle;
      secondary = subtitle;
    } else {
      primary = subtitle;
      secondary = undefined;
    }
  } else {
    primary = cleanedTitle;
    if (revisionLabel) {
      secondary =
        subtitle && subtitle !== cleanedTitle && subtitle !== revisionLabel
          ? `${revisionLabel} · ${subtitle}`
          : revisionLabel;
    } else if (subtitle && subtitle !== cleanedTitle) {
      secondary = subtitle;
    } else if (!card && material.characters > 0) {
      secondary = `${material.characters.toLocaleString('zh-CN')} 字`;
    }
  }

  const description = revisionLabel ? secondary : subtitle;
  return {
    primary,
    secondary,
    fullLabel: description && description !== material.title ? `${material.title} · ${description}` : material.title,
  };
}

export const CitationContext = createContext<{
  numbers: Map<string, number>;
  materials: TaskMaterial[];
  open: (id: string) => void;
} | null>(null);

export function AgentMarkdownLink({ href, children }: ComponentProps<'a'>) {
  const citations = useContext(CitationContext);
  if (isWorkRefUrl(href)) {
    const parsed = parseInlineWorkRef(href);
    if (!parsed) return <span>{children}</span>;
    return <InlineWorkRefChip parsed={parsed}>{children}</InlineWorkRefChip>;
  }
  if (!href?.startsWith(MATERIAL_PREFIX)) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
        {children}
      </a>
    );
  }
  if (!citations) {
    return <span>{children}</span>;
  }
  const id = href.slice(MATERIAL_PREFIX.length);
  const number = citations.numbers.get(id);
  const material = number ? citations.materials.find(m => m.id === id) : undefined;
  if (number && material) {
    const { primary, secondary } = describeSource(material);
    const kind: SourceKind =
      material.card?.kind ?? (material.documentId ? 'document' : material.captureId ? 'capture' : 'text');
    const excerpt = material.card?.summary?.trim() || undefined;
    const url = material.card?.url?.trim() || undefined;
    return (
      <InlineCitation
        index={number}
        ariaLabel={`引用 ${number}：${material.title}`}
        source={{
          title: primary,
          kind,
          detail: secondary,
          excerpt,
          url,
        }}
        onSelect={() => citations.open(id)}
      />
    );
  }
  return <span>{children}（来源未核实）</span>;
}

function MaterialImage({ alt }: ComponentProps<'img'>) {
  return <span>[图片：{alt || '未加载'}]</span>;
}

export function transformMaterialUrl(url: string) {
  return url.startsWith(MATERIAL_PREFIX) || isWorkRefUrl(url) ? url : defaultUrlTransform(url);
}

const markdownComponents = {
  img: MaterialImage,
  a: AgentMarkdownLink,
  pre: MarkdownCodeBlock,
  blockquote: MarkdownBlockquote,
  table: MarkdownTable,
};

const taskRemarkPlugins: NonNullable<ComponentProps<typeof Markdown>['remarkPlugins']> = [
  remarkGfm,
  [readableParagraphs, { incremental: true }],
];

function stripFencedCodeBlocks(markdown: string): string {
  const lines = markdown.split(/\r?\n/);
  const kept: string[] = [];
  let fenceChar = '';
  let fenceLen = 0;
  for (const line of lines) {
    const match = /^[ \t]{0,3}(`{3,}|~{3,})/.exec(line);
    if (!fenceChar) {
      if (match) {
        const marker = match[1]!;
        if (marker[0] === '`' && line.slice(match[0].length).includes('`')) {
          kept.push(line);
        } else {
          fenceChar = marker[0]!;
          fenceLen = marker.length;
        }
      } else {
        kept.push(line);
      }
    } else {
      const closeMatch = /^[ \t]{0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
      if (closeMatch && closeMatch[1]![0] === fenceChar && closeMatch[1]!.length >= fenceLen) {
        fenceChar = '';
        fenceLen = 0;
      }
    }
  }
  return kept.join('\n');
}

function stripInlineCodeSpans(text: string): string {
  let out = '';
  let i = 0;
  while (i < text.length) {
    if (text[i] === '`') {
      let ticks = 1;
      while (i + ticks < text.length && text[i + ticks] === '`') ticks++;
      const closing = text.indexOf('`'.repeat(ticks), i + ticks);
      if (closing >= 0) {
        i = closing + ticks;
        continue;
      }
      out += '`'.repeat(ticks);
      i += ticks;
      continue;
    }
    out += text[i];
    i++;
  }
  return out;
}

export function collectCitedMaterialNumbers(markdown: string, materialIds: ReadonlySet<string>): Map<string, number> {
  const numbers = new Map<string, number>();
  if (!markdown || materialIds.size === 0) return numbers;
  const withoutFences = stripFencedCodeBlocks(markdown);
  const definitions = new Map<string, string>();
  const defPattern = /^[ \t]{0,3}\[([^\]]+)\]:[ \t]*<?(dontskb-material:[^\s>]+)>?/gm;
  for (let match = defPattern.exec(withoutFences); match !== null; match = defPattern.exec(withoutFences)) {
    const label = match[1]!.trim().replace(/\s+/g, ' ').toLowerCase();
    const url = match[2]!;
    if (!definitions.has(label)) definitions.set(label, url);
  }
  const prose = stripInlineCodeSpans(withoutFences.replace(defPattern, ''));
  const tokenPattern = /\[((?:[^\]\\]|\\.)*)\](?:\(\s*<?(dontskb-material:[^\s)>]+)>?[^)]*\)|\[([^\]]*)\])?/g;
  for (let match = tokenPattern.exec(prose); match !== null; match = tokenPattern.exec(prose)) {
    const labelText = match[1] ?? '';
    const inlineUrl = match[2];
    const refLabel = match[3];
    let url: string | undefined;
    if (inlineUrl) {
      url = inlineUrl;
    } else if (refLabel !== undefined) {
      const lookup = (refLabel.trim() || labelText.trim()).replace(/\s+/g, ' ').toLowerCase();
      url = definitions.get(lookup);
    } else if (definitions.size > 0) {
      const nextChar = prose[tokenPattern.lastIndex];
      if (nextChar !== '(' && nextChar !== '[' && nextChar !== ':') {
        const lookup = labelText.trim().replace(/\s+/g, ' ').toLowerCase();
        url = definitions.get(lookup);
      }
    }
    if (!url?.startsWith(MATERIAL_PREFIX)) continue;
    const id = url.slice(MATERIAL_PREFIX.length);
    if (materialIds.has(id) && !numbers.has(id)) {
      numbers.set(id, numbers.size + 1);
    }
  }
  return numbers;
}

export const TaskAnswerMarkdown = memo(function TaskAnswerMarkdown({ text }: { text: string }) {
  return (
    <Markdown
      skipHtml
      remarkPlugins={taskRemarkPlugins}
      urlTransform={transformMaterialUrl}
      components={markdownComponents}
    >
      {text}
    </Markdown>
  );
});
