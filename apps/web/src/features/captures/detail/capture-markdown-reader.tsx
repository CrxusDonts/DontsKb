import type { ComponentProps } from 'react';
import Markdown, { defaultUrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { readableParagraphs } from '../../../ui/readable-paragraphs';
import type { CaptureDetail } from '../capture-api';
import { captureCardCopy } from '../listing/capture-copy';

function SafeLink({ href, children }: ComponentProps<'a'>) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
      {children}
    </a>
  );
}

function SafeImage({ alt }: ComponentProps<'img'>) {
  return (
    <span className="inline-block rounded bg-kb-subtle px-1.5 py-0.5 text-xs text-kb-fg-muted">
      [图片{alt ? `：${alt}` : ''}]
    </span>
  );
}

export function CaptureMarkdownReader({ markdown }: { markdown: string }) {
  return (
    <div
      data-capture-markdown-reader
      className="min-w-0 max-w-full font-kb-reading text-[15px] leading-[1.82] text-kb-fg [&_p]:my-3.5 [&_h1]:mt-2 [&_h1]:mb-4 [&_h1]:text-[22px] [&_h1]:font-semibold [&_h1]:leading-snug [&_h2]:mt-6 [&_h2]:mb-2.5 [&_h2]:text-[18px] [&_h2]:font-semibold [&_h3]:mt-5 [&_h3]:mb-2 [&_h3]:text-[16px] [&_h3]:font-semibold [&_ul]:my-3.5 [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:pl-5 [&_ol]:my-3.5 [&_ol]:list-decimal [&_ol]:space-y-1.5 [&_ol]:pl-5 [&_blockquote]:my-4 [&_blockquote]:border-l-2 [&_blockquote]:border-kb-primary/55 [&_blockquote]:pl-4 [&_blockquote]:text-kb-fg-muted [&_pre]:my-4 [&_pre]:max-w-full [&_pre]:overflow-x-auto [&_pre]:rounded-kb-control [&_pre]:bg-kb-subtle [&_pre]:p-3.5 [&_pre]:font-kb-mono [&_pre]:text-[13px] [&_code]:rounded [&_code]:bg-kb-subtle [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:font-kb-mono [&_code]:text-[13px] [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_table]:my-4 [&_table]:block [&_table]:overflow-x-auto [&_td]:border [&_td]:border-kb-line [&_td]:px-3 [&_td]:py-1.5 [&_th]:border [&_th]:border-kb-line [&_th]:bg-kb-subtle [&_th]:px-3 [&_th]:py-1.5 [&_a]:text-kb-primary [&_a]:underline [&_a]:underline-offset-2 [&_hr]:my-6 [&_hr]:border-kb-line"
    >
      <Markdown
        skipHtml
        remarkPlugins={[remarkGfm, readableParagraphs]}
        urlTransform={defaultUrlTransform}
        components={{ a: SafeLink, img: SafeImage }}
      >
        {markdown}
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
  if (detail.enrichment?.summary) {
    lines.push('', `## 摘要`, '', detail.enrichment.summary);
  }
  const readable = detail.snapshot?.readableMarkdown?.trim();
  if (readable) {
    lines.push('', '## 正文', '', readable);
  } else if (detail.rawText.trim()) {
    lines.push('', '## 内容', '', detail.rawText.trim());
  }
  if (detail.entries.length > 0) {
    lines.push('', '## 追记');
    for (const entry of detail.entries) {
      lines.push('', `- (${entry.createdAt}) ${entry.body}`);
    }
  }
  return lines.join('\n');
}
