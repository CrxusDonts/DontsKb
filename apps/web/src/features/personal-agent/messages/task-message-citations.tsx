import { type ComponentProps, createContext, memo, useContext } from 'react';
import Markdown, { defaultUrlTransform } from 'react-markdown';
import { readableParagraphs } from '../../../ui/readable-paragraphs';
import { InlineCitation } from '../cuelark/inline-citation';
import type { SourceKind } from '../cuelark/sources';
import type { PersonalTask } from '../runtime/task-stream';
import { answerSyntax, isGenericCitationLabel, isWorkRefUrl, MATERIAL_PREFIX } from './citation-markdown';
import { InlineWorkRefChip, parseInlineWorkRef } from './inline-work-ref-chip';
import { MarkdownCodeBlock } from './markdown-code-block';
import { MarkdownBlockquote, MarkdownTable } from './markdown-rich-elements';

import { MathSpan } from './math-span';

export type TaskMaterial = PersonalTask['materials'][number];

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
      <>
        {typeof children === 'string' && isGenericCitationLabel(children) ? null : children}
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
      </>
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
  span: MathSpan,
  a: AgentMarkdownLink,
  pre: MarkdownCodeBlock,
  blockquote: MarkdownBlockquote,
  table: MarkdownTable,
};

const taskRemarkPlugins: NonNullable<ComponentProps<typeof Markdown>['remarkPlugins']> = [
  ...answerSyntax,
  [readableParagraphs, { incremental: true }],
];

const standaloneRemarkPlugins: NonNullable<ComponentProps<typeof Markdown>['remarkPlugins']> = [
  ...answerSyntax,
  readableParagraphs,
];

export const TaskAnswerMarkdown = memo(function TaskAnswerMarkdown({
  text,
  incremental = true,
}: {
  text: string;
  incremental?: boolean;
}) {
  return (
    <Markdown
      skipHtml
      remarkPlugins={incremental ? taskRemarkPlugins : standaloneRemarkPlugins}
      urlTransform={transformMaterialUrl}
      components={markdownComponents}
    >
      {text}
    </Markdown>
  );
});
