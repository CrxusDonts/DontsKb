import { useMemo } from 'react';
import { proposalDiff } from './proposal-diff';

export function ProposalDiffView({ before, after }: { before: string; after: string }) {
  const patch = useMemo(() => proposalDiff(before, after), [before, after]);
  if (!patch)
    return (
      <p className="personal-diff-limit" role="status">
        变更较大，请展开完整前后文核对；差异未截断展示。
      </p>
    );
  if (!patch.hunks.length)
    return <p className="personal-diff-limit">标题与交换文本没有差异，请核对完整正文和格式属性。</p>;
  return (
    <section className="personal-diff" aria-label="提案文字差异">
      <header>
        <span>标题与正文</span>
        <span>预览差异</span>
      </header>
      <div className="personal-diff-scroll">
        {patch.hunks.map((hunk, h) => {
          let oldLine = hunk.oldStart,
            newLine = hunk.newStart;
          return (
            <div key={h} className="personal-diff-hunk">
              <div className="personal-diff-range">
                原文 {hunk.oldStart} 行 · 候选 {hunk.newStart} 行
              </div>
              {hunk.lines.map((line, i) => {
                const marker = line[0];
                if (marker === '\\')
                  return (
                    <div key={i} className="personal-diff-eof">
                      此处没有末尾换行
                    </div>
                  );
                const beforeLine = marker === '+' ? '' : oldLine++;
                const afterLine = marker === '-' ? '' : newLine++;
                return (
                  <div
                    key={i}
                    className="personal-diff-line"
                    data-change={marker === '+' ? 'added' : marker === '-' ? 'removed' : 'context'}
                  >
                    <span className="personal-diff-number" aria-hidden>
                      {beforeLine}
                    </span>
                    <span className="personal-diff-number" aria-hidden>
                      {afterLine}
                    </span>
                    <span
                      className="personal-diff-sign"
                      aria-label={marker === '+' ? '新增' : marker === '-' ? '删除' : '保留'}
                    >
                      {marker === ' ' ? ' ' : marker}
                    </span>
                    <code>{line.slice(1)}</code>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </section>
  );
}
