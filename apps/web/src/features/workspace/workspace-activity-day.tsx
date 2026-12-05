import { type BackendComponents, backendData } from '@dontskb/api-client';
import { Button } from '@dontskb/ui/kit/button';
import { DialogContent, DialogHeader, DialogTitle } from '@dontskb/ui/kit/dialog';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { queryKeys } from '../../app/query-keys';
import { getPlatform } from '../../platform/runtime';
import { authSession } from '../auth/auth-client';

type ActivityItem = BackendComponents['schemas']['WorkspaceActivityItem'];
type ActivityDayPage = BackendComponents['schemas']['WorkspaceActivityDayPage'];

const itemLabels = { document: '页面', capture: '收集', conversation: '会话' } satisfies Record<
  ActivityItem['kind'],
  string
>;

function itemTarget({ id, kind }: ActivityItem) {
  switch (kind) {
    case 'document':
      return { to: '/documents/$documentId', params: { documentId: id }, search: {} } as const;
    case 'capture':
      return { to: '/captures/$captureId', params: { captureId: id }, search: {} } as const;
    case 'conversation':
      return { to: '/agent', search: { c: id } } as const;
  }
}

export function WorkspaceActivityDay({
  accountId,
  date,
  dateLabel,
  timeZone,
}: {
  accountId: string;
  date: string;
  dateLabel: string;
  timeZone: string;
}) {
  const [page, setPage] = useState(1);
  const [lastPage, setLastPage] = useState(1);
  const client = useBackendClient();
  const query = useQuery({
    queryKey: queryKeys.workspaceActivity.day(getPlatform().apiOrigin, accountId, timeZone, date, page),
    queryFn: async ({ signal }): Promise<ActivityDayPage> => {
      const isCurrent = authSession.createSessionGuard();
      const result = backendData(
        await client.GET('/api/v1/workspace/activity/day', {
          params: { query: { date, timeZone, page } },
          signal,
        }),
      );
      if (!isCurrent()) throw new Error('账号会话已改变。');
      return result;
    },
    placeholderData: keepPreviousData,
    retry: false,
    staleTime: 0,
  });
  const data = query.data;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : lastPage;

  function changePage(nextPage: number) {
    setLastPage(totalPages);
    setPage(nextPage);
  }

  return (
    <DialogContent aria-describedby={undefined}>
      <DialogHeader>
        <DialogTitle>{dateLabel}的活动</DialogTitle>
      </DialogHeader>
      {query.isPending && !data && (
        <p role="status" className="m-0 py-4 text-kb-fg-muted">
          <Spinner className="me-1.5 align-middle" />
          正在加载当天活动…
        </p>
      )}
      {query.isError && (
        <div role="alert" className="grid justify-items-start gap-2 text-kb-danger">
          <p className="m-0">{data ? '当天活动刷新失败。' : '当天活动暂时无法加载。'}</p>
          <Button onClick={() => void query.refetch()}>重试加载当天活动</Button>
        </div>
      )}
      {data &&
        (data.items.length ? (
          <ul className="m-0 grid max-h-[min(52dvh,24rem)] list-none gap-1 overflow-y-auto p-1">
            {data.items.map(item => (
              <li key={`${item.kind}:${item.id}`}>
                <Link
                  {...itemTarget(item)}
                  className="flex items-center gap-2.5 rounded-kb-ribbon px-2.5 py-2.5 text-kb-ink no-underline transition-colors hover:bg-kb-well focus-visible:outline-2 focus-visible:outline-kb-amber"
                >
                  <span className="shrink-0 rounded-full bg-kb-well px-2 py-0.5 text-[11px] font-medium text-kb-ink-2">
                    {itemLabels[item.kind]}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[14px]">{item.title}</span>
                  <ChevronRight aria-hidden="true" size={14} strokeWidth={2.25} className="shrink-0 text-kb-ink-3" />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 py-4 text-kb-fg-muted">当天没有活动。</p>
        ))}
      {(totalPages > 1 || page > 1) && (
        <div className="flex items-center justify-between gap-2 border-t-[0.5px] border-kb-hairline pt-3">
          <p role="status" className="kb-tabular m-0 inline-flex items-center gap-1.5 text-[12px] text-kb-ink-2">
            <span>
              第 {page} 页，共 {totalPages} 页
            </span>
            {query.isFetching && data && <Spinner size="sm" className="size-3" />}
          </p>
          <div className="flex gap-2">
            <Button size="sm" disabled={page === 1} onClick={() => changePage(page - 1)}>
              上一页
            </Button>
            <Button size="sm" disabled={page >= totalPages} onClick={() => changePage(page + 1)}>
              下一页
            </Button>
          </div>
        </div>
      )}
    </DialogContent>
  );
}
