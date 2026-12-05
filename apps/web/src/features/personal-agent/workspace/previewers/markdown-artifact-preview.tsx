import { type ComponentProps, type ReactNode, useState } from 'react';
import Markdown, { defaultUrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { readableParagraphs } from '../../../../ui/readable-paragraphs';
import { ToggleGroup, ToggleGroupItem } from '../../cuelark/toggle-group';
import type { ArtifactViewMode } from '../workspace-types';
import { CodeTextPreview } from './code-text-preview';
import { truncatePreviewText } from './file-loader';

function SafeLink({ href, children }: ComponentProps<'a'>) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
      {children}
    </a>
  );
}

function SafeImage({ alt }: ComponentProps<'img'>) {
  return <span className="text-xs text-kb-fg-muted">[图片：{alt || '未内联'}]</span>;
}

export function MarkdownArtifactPreview({
  text,
  fileName,
  headerMeta,
  viewMode,
  onViewModeChange,
}: {
  text: string;
  fileName: string;
  headerMeta?: ReactNode;
  viewMode?: ArtifactViewMode | undefined;
  onViewModeChange?: ((mode: ArtifactViewMode) => void) | undefined;
}) {
  const [internalMode, setInternalMode] = useState<'rendered' | 'source'>('rendered');
  const isControlled = viewMode !== undefined;
  const mode: 'rendered' | 'source' = isControlled ? (viewMode === 'source' ? 'source' : 'rendered') : internalMode;
  const setMode = (next: 'rendered' | 'source') => {
    if (!isControlled) setInternalMode(next);
    onViewModeChange?.(next === 'source' ? 'source' : 'preview');
  };
  const { slice, truncated } = truncatePreviewText(text);
  const showTopBar = !isControlled || !!headerMeta || truncated;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2.5">
      {showTopBar && (
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
          <div className="flex min-w-0 flex-1 items-center gap-2 text-xs text-kb-fg-muted">
            {headerMeta}
            {truncated && <span className="shrink-0 text-kb-fg-faint">内容较长，仅预览前半部分</span>}
          </div>
          {!isControlled && (
            <div className="shrink-0">
              <ToggleGroup
                type="single"
                aria-label="Markdown 显示方式"
                size="sm"
                value={mode}
                onValueChange={value => {
                  if (value === 'rendered' || value === 'source') setMode(value);
                }}
              >
                <ToggleGroupItem value="rendered">阅读</ToggleGroupItem>
                <ToggleGroupItem value="source">源码</ToggleGroupItem>
              </ToggleGroup>
            </div>
          )}
        </div>
      )}

      {mode === 'rendered' ? (
        <div
          aria-label={`Markdown 预览 ${fileName}`}
          className="kb-reading-sheet min-h-0 min-w-0 flex-1 overflow-auto rounded-kb-hero-panel px-6 py-5 text-[15px] leading-[1.78] text-kb-ink [&_p]:my-3 [&_h1]:mb-3 [&_h1]:mt-1 [&_h1]:text-xl [&_h1]:font-bold [&_h2]:mt-5 [&_h2]:text-lg [&_h2]:font-semibold [&_h3]:mt-4 [&_h3]:text-base [&_h3]:font-semibold [&_ul]:my-3 [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5 [&_ol]:my-3 [&_ol]:list-decimal [&_ol]:space-y-1 [&_ol]:pl-5 [&_blockquote]:border-l-2 [&_blockquote]:border-kb-hairline [&_blockquote]:pl-3.5 [&_blockquote]:text-kb-ink-2 [&_pre]:overflow-x-auto [&_pre]:rounded-kb-tile [&_pre]:bg-kb-code-bg [&_pre]:p-3.5 [&_pre]:text-xs [&_pre]:text-kb-code-fg [&_code]:rounded-kb-track [&_code]:bg-kb-well [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:font-mono [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_table]:block [&_table]:overflow-x-auto [&_td]:border-[0.5px] [&_td]:border-kb-hairline [&_td]:px-2.5 [&_td]:py-1.5 [&_th]:border-[0.5px] [&_th]:border-kb-hairline [&_th]:bg-kb-well/75 [&_th]:px-2.5 [&_th]:py-1.5 [&_a]:text-kb-amber [&_a]:underline"
        >
          <Markdown
            skipHtml
            remarkPlugins={[remarkGfm, readableParagraphs]}
            urlTransform={defaultUrlTransform}
            components={{ a: SafeLink, img: SafeImage }}
          >
            {slice}
          </Markdown>
        </div>
      ) : (
        <CodeTextPreview text={text} fileName={fileName} languageHint="markdown" />
      )}
    </div>
  );
}
