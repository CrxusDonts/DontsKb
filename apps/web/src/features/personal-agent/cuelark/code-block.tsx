'use client';

import { CheckIcon, CopyIcon, DownloadIcon, WrapTextIcon } from 'lucide-react';
import * as React from 'react';

import { cn } from './utils';

type CodeBlockProps = Omit<React.ComponentProps<'div'>, 'children'> & {
  code: string;
  formatted?: React.ReactNode;
  label?: string;
  language?: string;
  filename?: string;
  /** Lines to highlight (1-based). */
  highlight?: number[];
  showLineNumbers?: boolean;
  defaultWrap?: boolean;
  onDownloadText?: (() => void) | undefined;
};

/**
 * Code in an agent's reply: filename and language, line numbers, highlighted lines, soft-wrap toggle and copy. No
 * highlighter bundled, so it stays light; pass pre-highlighted HTML through your own renderer if you need colors.
 */
function CodeBlock({
  code,
  formatted,
  label,
  language,
  filename,
  highlight = [],
  showLineNumbers = true,
  defaultWrap = false,
  onDownloadText,
  className,
  ...props
}: CodeBlockProps) {
  const [wrap, setWrap] = React.useState(defaultWrap);
  const [copied, setCopied] = React.useState(false);
  const [copyFailed, setCopyFailed] = React.useState(false);
  React.useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1400);
    return () => clearTimeout(timer);
  }, [copied]);
  const lines = code.replace(/\n$/, '').split('\n');
  const btn =
    'grid size-7 cursor-pointer place-items-center rounded-full text-kb-code-muted outline-none hover:bg-kb-hover hover:text-kb-code-fg focus-visible:ring-[3px] focus-visible:ring-kb-ring aria-pressed:bg-kb-accent-soft aria-pressed:text-kb-accent-fg aria-pressed:hover:bg-kb-accent-soft aria-pressed:hover:text-kb-accent-fg [&_svg]:size-3.5';
  return (
    <div
      data-slot="code-block"
      className={cn(
        'min-w-0 max-w-full overflow-hidden rounded-kb-tile border-[0.5px] border-kb-hairline bg-kb-code-bg text-sm text-kb-code-fg',
        className,
      )}
      {...props}
    >
      <div className="flex min-w-0 items-center gap-2 border-b-[0.5px] border-kb-hairline bg-kb-code-head px-3.5 py-2 text-kb-code-muted">
        {filename && <span className="min-w-0 truncate font-mono text-xs text-kb-code-fg">{filename}</span>}
        {language && <span className="cue-label text-kb-code-muted">{language}</span>}
        <span className="ms-auto flex items-center gap-0.5">
          <button
            type="button"
            aria-label="自动换行"
            aria-pressed={wrap}
            onClick={() => setWrap(w => !w)}
            className={btn}
          >
            <WrapTextIcon />
          </button>
          {onDownloadText && (
            <button type="button" aria-label="下载到本地" title="下载到本地" onClick={onDownloadText} className={btn}>
              <DownloadIcon aria-hidden />
            </button>
          )}
          <button
            type="button"
            aria-label={copied ? '已复制' : '复制代码'}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(code);
                setCopied(true);
                setCopyFailed(false);
              } catch {
                setCopyFailed(true);
              }
            }}
            className={btn}
          >
            {copied ? <CheckIcon className="text-success" /> : <CopyIcon />}
          </button>
        </span>
      </div>
      {copyFailed && (
        <span role="status" className="px-3 text-xs text-destructive">
          复制失败，请重试。
        </span>
      )}
      <pre
        data-wrapped={wrap}
        aria-label={label}
        tabIndex={0}
        className={cn(
          'overflow-x-auto py-2.5 font-mono text-xs leading-6',
          wrap && 'whitespace-pre-wrap [overflow-wrap:anywhere]',
        )}
      >
        <code>
          {formatted ??
            lines.map((l, i) => (
              <span
                key={i}
                className={cn(
                  'block pe-4',
                  highlight.includes(i + 1) ? 'bg-signal/15 shadow-[inset_2px_0_0_var(--signal)]' : '',
                )}
              >
                {showLineNumbers && (
                  <span className="inline-block w-10 pe-3 text-right text-kb-code-muted/70 select-none">{i + 1}</span>
                )}
                <span className={showLineNumbers ? '' : 'ps-4'}>{l || ' '}</span>
              </span>
            ))}
        </code>
      </pre>
    </div>
  );
}

export type { CodeBlockProps };
export { CodeBlock };
