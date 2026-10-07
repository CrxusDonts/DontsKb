// Adapted from BeUI MIT registry; see ../provenance.json.
'use client';
// beui.dev/components/agents/code-block

import {
  CheckIcon as Check,
  CopyIcon as Copy,
  FileCodeIcon as FileCode2,
  CircleNotchIcon as LoaderCircle,
} from '@phosphor-icons/react';
import { motion, useReducedMotion } from 'motion/react';
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { SPRING_PRESS } from '../ease';
import { cn } from '../utils';
import { type AgentCodeLanguage, AgentCodeLine } from './agent-code';

export type CodeBlockStatus = 'streaming' | 'complete';

export interface CodeBlockProps {
  code: string;
  language?: AgentCodeLanguage;
  filename?: ReactNode;
  status?: CodeBlockStatus;
  showLineNumbers?: boolean;
  highlightLines?: number[];
  maxHeight?: number;
  wrap?: boolean;
  copyable?: boolean;
  onCopy?: () => void | Promise<void>;
  renderCode?: ((code: string, language?: string) => ReactNode) | undefined;
  className?: string | undefined;
}

export function CodeBlock({
  code,
  language = 'typescript',
  filename,
  status = 'complete',
  showLineNumbers = true,
  highlightLines = [],
  maxHeight = 280,
  wrap = false,
  copyable = true,
  onCopy,
  renderCode,
  className,
}: CodeBlockProps) {
  const reduce = useReducedMotion() ?? false;
  const viewportRef = useRef<HTMLDivElement>(null);
  const copyTimer = useRef<number | undefined>(undefined);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const streaming = status === 'streaming';
  const highlighted = useMemo(() => new Set(highlightLines), [highlightLines]);
  let offset = 0;
  const lines = code.split('\n').map(content => {
    const line = { content, offset };
    offset += content.length + 1;
    return line;
  });

  useEffect(
    () => () => {
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
    },
    [],
  );

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || !streaming) return;

    const frame = requestAnimationFrame(() => {
      if (viewport.scrollHeight <= viewport.clientHeight) return;
      if (typeof viewport.scrollTo === 'function') {
        viewport.scrollTo({
          top: viewport.scrollHeight,
          behavior: reduce ? 'auto' : 'smooth',
        });
      } else {
        viewport.scrollTop = viewport.scrollHeight;
      }
    });
    return () => cancelAnimationFrame(frame);
  });

  const handleCopy = useCallback(async () => {
    setCopyError(false);
    setCopied(false);
    try {
      if (onCopy) await onCopy();
      else if (navigator.clipboard) await navigator.clipboard.writeText(code);
      else throw new Error('Clipboard unavailable');
    } catch {
      setCopyError(true);
      return;
    }

    setCopied(true);
    if (copyTimer.current) window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopied(false), 1600);
  }, [code, onCopy]);

  return (
    <div
      data-state={status}
      aria-busy={streaming}
      className={cn('w-full overflow-hidden rounded-2xl bg-panel/80 text-sm', className)}
    >
      <div className="flex h-10 items-center gap-2.5 px-3">
        <FileCode2 aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
        {filename ? <span className="min-w-0 truncate font-mono text-xs text-foreground/80">{filename}</span> : null}
        <span className="text-xs font-medium uppercase tracking-wide text-muted">{language}</span>
        <span
          className={cn(
            'ml-auto inline-flex shrink-0 items-center gap-1 text-xs font-medium',
            streaming ? 'text-accent' : 'text-success',
          )}
        >
          {streaming ? (
            <LoaderCircle className={cn('size-3', !reduce && 'animate-spin')} />
          ) : (
            <Check className="size-3" />
          )}
          {streaming ? '生成中' : '就绪'}
        </span>
        {copyable || onCopy ? (
          <motion.button
            type="button"
            aria-label={copied ? '已复制' : '复制代码'}
            title={copied ? '已复制' : '复制代码'}
            onClick={handleCopy}
            whileTap={reduce ? {} : { scale: 0.9 }}
            transition={SPRING_PRESS}
            className="grid min-h-9 min-w-9 pointer-coarse:min-h-11 pointer-coarse:min-w-11 shrink-0 place-items-center rounded-full text-muted outline-none transition-colors hover:bg-surface/70 hover:text-foreground focus-visible:ring-2 focus-visible:ring-focus"
          >
            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
          </motion.button>
        ) : null}
      </div>
      {copyError ? (
        <p role="status" className="px-3 text-xs text-danger">
          复制失败，请选择代码后复制。
        </p>
      ) : null}
      <div
        ref={viewportRef}
        role={streaming ? 'log' : undefined}
        aria-live={streaming ? 'polite' : undefined}
        className="scrollbar-hide overflow-auto border-t border-foreground/[0.06] py-2"
        style={{ maxHeight }}
      >
        <pre className="m-0 min-w-max font-mono text-xs leading-5 text-foreground/85">
          <code>
            {renderCode
              ? renderCode(code, language)
              : lines.map((line, index) => {
                  const lineNumber = index + 1;
                  return (
                    <span
                      key={line.offset}
                      className={cn(
                        'grid min-h-5',
                        showLineNumbers ? 'grid-cols-[2.75rem_minmax(0,1fr)]' : 'grid-cols-1',
                        highlighted.has(lineNumber) && 'bg-selected',
                      )}
                    >
                      {showLineNumbers ? (
                        <span className="select-none pr-3 text-right tabular-nums text-muted">{lineNumber}</span>
                      ) : null}
                      <AgentCodeLine
                        code={line.content}
                        className={cn(
                          'pr-4',
                          showLineNumbers ? 'pl-1' : 'pl-4',
                          wrap ? 'whitespace-pre-wrap break-words' : 'whitespace-pre',
                        )}
                      />
                    </span>
                  );
                })}
          </code>
        </pre>
      </div>
    </div>
  );
}
