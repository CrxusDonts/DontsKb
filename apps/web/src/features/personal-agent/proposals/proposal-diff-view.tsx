import { Button } from '@dontskb/ui/kit/button';
import { useMemo, useState } from 'react';
import { type DiffLine, FileDiff } from '../cuelark/file-diff';
import { type ProposalDiffStats, proposalDiff } from './proposal-diff';

export function DiffStatPills({ stats }: { stats: ProposalDiffStats | null | undefined }) {
  if (!stats || (stats.added === 0 && stats.removed === 0)) return null;
  return (
    <span
      data-slot="diff-stat-pills"
      className="inline-flex shrink-0 items-center gap-1 font-mono text-[11px] font-medium tabular-nums"
    >
      {stats.added > 0 && (
        <span
          aria-label={`新增 ${stats.added} 行`}
          className="rounded-full bg-kb-success-tint px-2 py-0.5 leading-none text-kb-success"
        >
          +{stats.added}
        </span>
      )}
      {stats.removed > 0 && (
        <span
          aria-label={`删除 ${stats.removed} 行`}
          className="rounded-full bg-kb-danger-tint px-2 py-0.5 leading-none text-kb-danger"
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
  const lines = patch.hunks.flatMap(hunk => {
    let old = hunk.oldStart,
      next = hunk.newStart;
    return hunk.lines
      .filter(line => line[0] !== '\\')
      .map((line): DiffLine => {
        const marker = line[0];
        return {
          type: marker === '+' ? 'add' : marker === '-' ? 'remove' : 'context',
          content: line.slice(1),
          oldLine: marker === '+' ? null : old++,
          newLine: marker === '-' ? null : next++,
        };
      });
  });
  return (
    <section
      aria-label="提案文字差异"
      className="kb-reading-sheet overflow-hidden rounded-kb-tile font-mono text-xs leading-6"
    >
      <FileDiff filename="文字差异" lines={lines} maxLines={expanded ? undefined : 12} />
      {lines.length > 12 && (
        <Button
          variant="ghost"
          size="sm"
          className="w-full rounded-none border-t-[0.5px] border-kb-hairline bg-kb-well/50"
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? '收起差异' : '展开差异'}
        </Button>
      )}
    </section>
  );
}
