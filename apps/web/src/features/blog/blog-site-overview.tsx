import { Button } from '@dontskb/ui/kit/button';
import { useEffect, useState } from 'react';
import type { createBlogApi } from './blog-api';

type ReadOverview = ReturnType<typeof createBlogApi>['overview'];

export function BlogSiteOverview({ read, revision }: { read: ReadOverview; revision: number }) {
  const [counts, setCounts] = useState<Awaited<ReturnType<ReadOverview>>>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setCounts(undefined);
    setFailed(false);
    void read(controller.signal)
      .then(value => {
        if (!controller.signal.aborted) setCounts(value);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [read, revision, retry]);
  return (
    <div className="flex items-center gap-2">
      <dl aria-label="站点数据概览" className="m-0 flex flex-wrap items-center gap-4 text-[12px] text-kb-fg-muted">
        {(
          [
            ['已发布', counts?.published],
            ['草稿', counts?.drafts],
            ['标签', counts?.tags],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="flex items-baseline gap-1.5">
            <dt className="text-kb-fg-faint">{label}</dt>
            <dd className="m-0 font-semibold text-kb-fg tabular-nums">{value ?? '—'}</dd>
          </div>
        ))}
      </dl>
      {failed && (
        <Button size="sm" variant="ghost" onClick={() => setRetry(value => value + 1)}>
          重试统计
        </Button>
      )}
    </div>
  );
}
