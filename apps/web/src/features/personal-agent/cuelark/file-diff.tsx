'use client';

import { FileCodeIcon } from 'lucide-react';
import * as React from 'react';

import { enterChildren, motionScale } from './motion';
import { cn } from './utils';

type DiffLine = { type: 'add' | 'remove' | 'context'; content: string; oldLine: number | null; newLine: number | null };

type FileDiffProps = Omit<React.ComponentProps<'div'>, 'onChange'> & {
  filename: string;
  lines: DiffLine[];
  /** Unchanged runs longer than this fold into "N unchanged lines". */
  foldAfter?: number;
  maxLines?: number | undefined;
};

/** Read-only patch excerpt with full-patch counts and original line numbers. */
function FileDiff({ filename, lines, maxLines, foldAfter = 6, className, ...props }: FileDiffProps) {
  const [unfolded, setUnfolded] = React.useState<Set<number>>(new Set());
  const body = React.useRef<HTMLTableSectionElement>(null);
  React.useLayoutEffect(() => {
    const el = body.current;
    if (el && motionScale(el))
      enterChildren(
        el.querySelectorAll('tr.bg-success\\/10, tr.bg-destructive\\/10'),
        { opacity: 0, x: -6 },
        { stagger: 0.03, duration: 0.3 },
      );
  }, []);
  const added = lines.filter(l => l.type === 'add').length;
  const removed = lines.filter(l => l.type === 'remove').length;

  const rows = maxLines === undefined ? lines : lines.slice(0, maxLines);
  const blocks: ({ fold: number; start: number } | (typeof rows)[number])[] = [];
  for (let i = 0; i < rows.length; ) {
    let j = i;
    while (j < rows.length && rows[j]!.type === 'context') j++;
    const run = j - i;
    if (run > foldAfter && !unfolded.has(i)) {
      blocks.push(...rows.slice(i, i + 2), { fold: run - 4, start: i }, ...rows.slice(j - 2, j));
      i = j;
    } else if (run > 0) {
      blocks.push(...rows.slice(i, j));
      i = j;
    } else {
      blocks.push(rows[i]!);
      i++;
    }
  }

  return (
    <div
      data-slot="file-diff"
      className={cn(
        'kb-reading-sheet min-w-0 max-w-full overflow-hidden rounded-kb-tile text-sm text-kb-ink',
        className,
      )}
      {...props}
    >
      <div className="flex min-w-0 items-center gap-2.5 border-b-[0.5px] border-kb-hairline px-3.5 py-2">
        <FileCodeIcon className="size-4 shrink-0 text-kb-ink-2" />
        <span className="min-w-0 flex-1 truncate font-mono text-[0.8125rem]">{filename}</span>
        <span className="shrink-0 font-mono text-xs kb-tabular">
          <span className="text-kb-success">+{added}</span> <span className="text-kb-danger">−{removed}</span>
        </span>
      </div>
      <div className="overflow-x-auto font-mono text-xs leading-6">
        <table className="w-full border-collapse">
          <tbody ref={body}>
            {blocks.map((b, i) =>
              'fold' in b ? (
                <tr key={`fold-${i}`}>
                  <td colSpan={3}>
                    <button
                      type="button"
                      onClick={() => setUnfolded(s => new Set(s).add(b.start))}
                      className="w-full bg-muted/40 py-1 text-center text-[0.6875rem] text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      展开 {b.fold} 行未变更内容
                    </button>
                  </td>
                </tr>
              ) : (
                <tr
                  key={i}
                  data-change={b.type === 'add' ? 'added' : b.type === 'remove' ? 'removed' : 'context'}
                  className={cn(b.type === 'add' && 'bg-success/10', b.type === 'remove' && 'bg-destructive/10')}
                >
                  <td className="w-10 border-e border-border pe-2 text-right text-muted-foreground/70 select-none">
                    {b.oldLine ?? ''}
                  </td>
                  <td className="w-10 border-e border-border pe-2 text-right text-muted-foreground/70 select-none">
                    {b.newLine ?? ''}
                  </td>
                  <td className="ps-2 pe-4 whitespace-pre">
                    <span
                      className={cn(
                        'me-2 inline-block w-2 select-none',
                        b.type === 'add'
                          ? 'text-success'
                          : b.type === 'remove'
                            ? 'text-destructive'
                            : 'text-transparent',
                      )}
                    >
                      {b.type === 'add' ? '+' : b.type === 'remove' ? '−' : ' '}
                    </span>
                    {b.content}
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export type { DiffLine, FileDiffProps };
export { FileDiff };
