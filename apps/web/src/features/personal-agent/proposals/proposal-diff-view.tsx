import { Button } from '@dontskb/ui/kit/button';
import { useMemo, useState } from 'react';
import { type ProposalDiffStats, proposalDiff } from './proposal-diff';

export function DiffStatPills({ stats }: { stats: ProposalDiffStats | null | undefined }) {
  if (!stats || (stats.added === 0 && stats.removed === 0)) return null;
  return (
    <span data-slot="diff-stat-pills" className="inline-flex shrink-0 items-center gap-1 font-mono text-[11px] font-medium tabular-nums">
      {stats.added > 0 && (
        <span
          aria-label={`新增 ${stats.added} 行`}
          className="rounded-kb-menu-item bg-kb-success-tint px-1.5 py-0.5 leading-none text-kb-success"
        >
          +{stats.added}
        </span>
      )}
      {stats.removed > 0 && (
        <span
          aria-label={`删除 ${stats.removed} 行`}
          className="rounded-kb-menu-item bg-kb-danger-tint px-1.5 py-0.5 leading-none text-kb-danger"
        >
          -{stats.removed}
        </span>
      )}
    </span>
  );
}

export function ProposalDiffView({ before, after }: { before: string; after: string }) {
  const patch = useMemo(() => proposalDiff(before, after), [before, after]);
  const [expanded, setExpanded] = useState(false);
  if (!patch)
    return (
      <p role="status" className="text-xs text-kb-fg-muted">
        变更较大，请查看全文对比；差异未截断展示。
      </p>
    );
  if (!patch.hunks.length)
    return <p className="text-xs text-kb-fg-muted">标题与交换文本没有差异，请核对完整正文和格式属性。</p>;
  const lines = patch.hunks.flatMap((hunk, h) => {
    let old = hunk.oldStart,
      next = hunk.newStart;
    return hunk.lines
      .filter(line => line[0] !== '\\')
      .map((line, i) => {
        const marker = line[0];
        return {
          key: `${h}:${i}`,
          marker,
          text: line.slice(1),
          old: marker === '+' ? '' : old++,
          next: marker === '-' ? '' : next++,
        };
      });
  });
  return (
    <section
      aria-label="提案文字差异"
      className="overflow-hidden rounded-kb-control border border-kb-line bg-kb-paper font-mono text-xs leading-6"
    >
      {(expanded ? lines : lines.slice(0, 12)).map(line => (
        <div
          key={line.key}
          data-change={line.marker === '+' ? 'added' : line.marker === '-' ? 'removed' : 'context'}
          className={`flex min-w-0 gap-2 px-2.5 py-0.5 ${line.marker === '+' ? 'bg-kb-success-tint text-kb-success' : line.marker === '-' ? 'bg-kb-danger-tint text-kb-danger line-through' : 'text-kb-fg-muted'}`}
        >
          <span aria-hidden className="inline-block w-6 shrink-0 text-right no-underline opacity-50">
            {line.old}
          </span>
          <span aria-hidden className="inline-block w-6 shrink-0 text-right no-underline opacity-50">
            {line.next}
          </span>
          <span
            aria-label={line.marker === '+' ? '新增' : line.marker === '-' ? '删除' : '保留'}
            className="inline-block no-underline"
          >
            {line.marker}
          </span>
          <code className="min-w-0 whitespace-pre-wrap break-words font-mono">{line.text}</code>
        </div>
      ))}
      {lines.length > 12 && (
        <Button
          variant="ghost"
          size="sm"
          className="w-full rounded-none border-t border-kb-line bg-kb-sidebar"
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? '收起差异' : '展开差异'}
        </Button>
      )}
    </section>
  );
}
