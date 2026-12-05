import type { ComponentProps } from 'react';
import Markdown, { defaultUrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { readableParagraphs } from '../../../ui/readable-paragraphs';
import type { CaptureDetail } from '../capture-api';
import {
  captureCardCopy,
  captureLinkInput,
  captureSnapshotDescription,
  readableCaptureMarkdown,
} from '../listing/capture-copy';

function SafeLink({ href, children }: ComponentProps<'a'>) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
      {children}
    </a>
  );
}

function SafeImage({ alt }: ComponentProps<'img'>) {
  return (
    <span className="inline-block rounded-kb-ribbon border-[0.5px] border-kb-hairline bg-kb-well px-1.5 py-0.5 text-xs text-kb-ink-2">
      [图片{alt ? `：${alt}` : ''}]
    </span>
  );
}

export function CaptureMarkdownReader({ markdown, title }: { markdown: string; title?: string }) {
  const firstLine = markdown.split('\n', 1)[0] ?? '';
  const heading = /^#\s+(.+?)\s*#*\s*$/.exec(firstLine)?.[1];
  const body = heading && heading === title ? markdown.slice(firstLine.length).trimStart() : markdown;
  return (
    <div
      data-capture-markdown-reader
      className="min-w-0 max-w-full font-kb-ui text-[15px] leading-[1.82] text-kb-ink [&_p]:my-3.5 [&_h1]:mt-2 [&_h1]:mb-4 [&_h1]:text-[22px] [&_h1]:font-bold [&_h1]:tracking-[-0.02em] [&_h1]:leading-snug [&_h2]:mt-6 [&_h2]:mb-2.5 [&_h2]:text-[18.5px] [&_h2]:font-semibold [&_h3]:mt-5 [&_h3]:mb-2 [&_h3]:text-[15.5px] [&_h3]:font-semibold [&_ul]:my-3.5 [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:pl-5 [&_ol]:my-3.5 [&_ol]:list-decimal [&_ol]:space-y-1.5 [&_ol]:pl-5 [&_blockquote]:my-4 [&_blockquote]:border-l-2 [&_blockquote]:border-kb-amber/75 [&_blockquote]:bg-transparent [&_blockquote]:py-1 [&_blockquote]:pr-3 [&_blockquote]:pl-4 [&_blockquote]:text-kb-ink [&_pre]:my-4 [&_pre]:max-w-full [&_pre]:overflow-x-auto [&_pre]:rounded-kb-tile [&_pre]:border-[0.5px] [&_pre]:border-kb-hairline [&_pre]:bg-kb-code-bg [&_pre]:p-4 [&_pre]:font-kb-mono [&_pre]:text-[12.5px] [&_pre]:text-kb-code-fg [&_code]:rounded-kb-ribbon [&_code]:bg-kb-well [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:font-kb-mono [&_code]:text-[12.5px] [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_pre_code]:text-inherit [&_table]:my-4 [&_table]:block [&_table]:overflow-x-auto [&_td]:border-[0.5px] [&_td]:border-kb-hairline [&_td]:px-3 [&_td]:py-1.5 [&_th]:border-[0.5px] [&_th]:border-kb-hairline [&_th]:bg-kb-well/65 [&_th]:px-3 [&_th]:py-1.5 [&_a]:text-kb-amber [&_a]:underline [&_a]:decoration-kb-amber/40 [&_a]:underline-offset-2 [&_hr]:my-6 [&_hr]:border-t-[0.5px] [&_hr]:border-kb-hairline"
    >
      <Markdown
        skipHtml
        remarkPlugins={[remarkGfm, readableParagraphs]}
        urlTransform={defaultUrlTransform}
        components={{ a: SafeLink, img: SafeImage }}
      >
        {body}
      </Markdown>
    </div>
  );
}

/** 构造可供剪贴板导出的完整 Markdown 文档。 */
export function buildCaptureExportMarkdown(detail: CaptureDetail): string {
  const { title } = captureCardCopy(detail);
  const lines: string[] = [`# ${title}`];
  if (detail.sourceUrl) lines.push('', `来源: ${detail.sourceUrl}`);
  if (detail.tags.length > 0) {
    lines.push('', `标签: ${detail.tags.map(t => `#${t.name}`).join(' ')}`);
  }
  const readable = readableCaptureMarkdown(detail);
  if (detail.kind === 'link' && !readable) {
    const description = captureSnapshotDescription(detail);
    if (description) lines.push('', description);
  } else if (detail.enrichment?.summary) {
    lines.push('', `## 摘要`, '', detail.enrichment.summary);
  }
  const input = detail.kind === 'link' ? captureLinkInput(detail) : detail.rawText.trim();
  if (readable) {
    lines.push('', '## 正文', '', readable);
  }
  if (input) lines.push('', '## 内容', '', input);
  if (detail.entries.length > 0) {
    lines.push('', '## 追记');
    for (const entry of detail.entries) {
      lines.push('', `- (${entry.createdAt}) ${entry.body}`);
    }
  }
  return lines.join('\n');
}
