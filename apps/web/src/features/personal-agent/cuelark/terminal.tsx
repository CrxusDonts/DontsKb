'use client';

import { Spinner } from '@dontskb/ui/kit/spinner';

import * as React from 'react';

import { enterChildren, motionScale } from './motion';
import { cn } from './utils';

type TerminalProps = React.ComponentProps<'div'> & {
  lines: string[];
  title?: string;
  /** Shows a live caret and keeps the view pinned to the newest line. */
  streaming?: boolean;
};

const tone = (line: string) =>
  line.startsWith('$ ')
    ? 'text-[oklch(0.9_0.18_127)]'
    : /^(✓|✔|done|ok\b)/i.test(line)
      ? 'text-[oklch(0.78_0.15_150)]'
      : /^(✗|✘|error|fail)/i.test(line)
        ? 'text-[oklch(0.72_0.18_25)]'
        : /^(warn|!)/i.test(line)
          ? 'text-[oklch(0.82_0.14_80)]'
          : 'text-kb-float-fg/90';

/**
 * Command output from an agent: always a dark console (readable in both themes), prompts in signal, success and
 * failure lines colored, new lines sliding in while it streams, auto-following the bottom.
 */
function Terminal({ lines, title = 'Terminal', streaming = false, className, ...props }: TerminalProps) {
  const body = React.useRef<HTMLDivElement>(null);
  const count = React.useRef(lines.length);

  React.useLayoutEffect(() => {
    const el = body.current;
    if (!el) return;
    const added = Array.from(el.querySelectorAll('[data-line]')).slice(count.current);
    count.current = lines.length;
    if (added.length && motionScale(el)) {
      enterChildren(added, { opacity: 0, x: -4 }, { duration: 0.2, stagger: 0.03 });
    }
    el.scrollTop = el.scrollHeight;
  }, [lines.length]);

  return (
    <div
      data-slot="terminal"
      className={cn(
        'min-w-0 max-w-full overflow-hidden rounded-kb-tile bg-kb-float-bg text-kb-float-fg shadow-kb-glass ring-1 ring-white/10',
        className,
      )}
      {...props}
    >
      <div className="flex items-center gap-1.5 border-b border-white/10 px-3 py-2">
        <span className="size-2.5 rounded-full bg-white/20" />
        <span className="size-2.5 rounded-full bg-white/20" />
        <span className="size-2.5 rounded-full bg-white/20" />
        <span className="ms-2 font-mono text-[0.6875rem] text-kb-float-fg/65">{title}</span>
        {streaming && <Spinner className="ms-auto text-[oklch(0.9_0.18_127)]" label="执行中" />}
      </div>
      <div
        ref={body}
        role="log"
        aria-live="polite"
        className="max-h-64 overflow-y-auto p-3 font-mono text-xs leading-relaxed"
      >
        {lines.map((l, i) => (
          <div key={i} data-line className={cn('whitespace-pre-wrap break-words [overflow-wrap:anywhere]', tone(l))}>
            {l || ' '}
          </div>
        ))}
        {streaming && (
          <span
            aria-hidden="true"
            className="inline-block h-3.5 w-1.5 translate-y-0.5 motion-safe:animate-pulse bg-[oklch(0.9_0.18_127)]"
          />
        )}
      </div>
    </div>
  );
}

export type { TerminalProps };
export { Terminal };
