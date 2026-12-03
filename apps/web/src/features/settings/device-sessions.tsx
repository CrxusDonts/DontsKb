import { type BackendComponents, backendData } from '@dontskb/api-client';
import { Badge } from '@dontskb/ui/kit/badge';
import { Button } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { LogOut, Monitor, MonitorSmartphone, Puzzle, Terminal } from 'lucide-react';
import { useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { queryKeys } from '../../app/query-keys';
import { confirmAction } from '../../ui/confirm-action';
import { LoadingPlaceholder } from '../../ui/loading-placeholder';
import { SettingsGroup, SettingsRow } from './settings-layout';

type DeviceSession = BackendComponents['schemas']['DeviceSession'];

function sessionStatus(item: DeviceSession): { label: string; active: boolean } {
  if (item.revokedAt !== null) return { label: '已撤销', active: false };
  if (new Date(item.expiresAt).getTime() <= Date.now()) return { label: '已过期', active: false };
  return { label: '已授权', active: true };
}

function formatTime(value: string): string {
  return new Date(value).toLocaleString(undefined, { hour12: false });
}

function deviceIcon(clientName: string | null | undefined) {
  const lower = (clientName ?? '').toLowerCase();
  if (lower.includes('cli') || lower.includes('terminal')) return Terminal;
  if (lower.includes('extension') || lower.includes('chrome') || lower.includes('browser') || lower.includes('扩展')) {
    return Puzzle;
  }
  return Monitor;
}

export function DeviceSessionsSection() {
  const api = useBackendClient();
  const cache = useQueryClient();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [failure, setFailure] = useState('');
  const query = useInfiniteQuery({
    queryKey: [...queryKeys.authDevices, 'settings-list'],
    initialPageParam: 1,
    queryFn: async ({ pageParam }) =>
      backendData(
        await api.GET('/api/v1/auth/devices', {
          params: { query: { page: pageParam, pageSize: 20 } },
        }),
      ),
    getNextPageParam: last => (last.page * last.pageSize < last.total ? last.page + 1 : undefined),
  });
  const items = query.data?.pages.flatMap(page => page.items) ?? [];
  const activeCount = items.filter(item => sessionStatus(item).active).length;

  async function revoke(item: DeviceSession) {
    if (busyId !== null) return;
    if (
      !(await confirmAction('撤销后该设备将立即失去访问权限，需要重新登录授权。', {
        title: '撤销此设备授权？',
        confirmLabel: '撤销授权',
        cancelLabel: '保留授权',
      }))
    )
      return;
    setBusyId(item.id);
    setNotice('');
    setFailure('');
    try {
      backendData(await api.POST('/api/v1/auth/devices/{id}/revoke', { params: { path: { id: item.id } } }));
      setNotice('已撤销该设备的授权。');
      await cache.invalidateQueries({ queryKey: queryKeys.authDevices });
    } catch (error) {
      setFailure(error instanceof Error ? error.message : '撤销失败，请重试。');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section aria-label="设备授权">
      <SettingsGroup
        title="已登录的 CLI 与浏览器扩展"
        icon={<MonitorSmartphone size={15} />}
        badge={
          query.data ? <Badge tone={activeCount > 0 ? 'success' : 'neutral'}>{activeCount} 台活跃</Badge> : undefined
        }
        description="会话有效期 30 天（活跃访问自动续期）。撤销后对应设备立即失去访问权限；名称由设备自报，不可作为信任依据。"
      >
        {query.isPending && (
          <div className="px-4 py-3.5">
            <LoadingPlaceholder list compact label="正在读取已授权设备…" />
          </div>
        )}
        {query.isError && !query.isFetchNextPageError && (
          <div role="alert" className="px-4 py-3.5 text-[12px] text-kb-danger">
            {query.error instanceof Error ? query.error.message : '无法读取已授权设备。'}
            <Button size="sm" variant="ghost" onClick={() => void query.refetch()}>
              重试
            </Button>
          </div>
        )}
        {query.isSuccess && !items.length && <SettingsRow label="还没有登录过的 CLI 或浏览器扩展。" />}
        {items.map(item => {
          const status = sessionStatus(item);
          const DeviceIcon = deviceIcon(item.clientName);
          return (
            <div
              key={item.id}
              className={cn(
                'flex items-start gap-3 border-0 border-b border-solid border-kb-line/75 px-4.5 py-4 last:border-b-0',
                !status.active && 'opacity-70',
              )}
            >
              <span className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-kb-control border-0 bg-kb-subtle text-kb-fg-muted">
                <DeviceIcon size={15} aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      aria-hidden="true"
                      className={cn('size-2 shrink-0 rounded-full', status.active ? 'bg-kb-success' : 'bg-kb-fg-faint')}
                    />
                    <span className="min-w-0 break-words text-[13.5px] font-medium text-kb-fg">
                      {item.clientName?.trim() || '未命名设备'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={status.active ? 'success' : 'neutral'}>{status.label}</Badge>
                    {status.active && (
                      <Button
                        busy={busyId === item.id}
                        aria-label={busyId === item.id ? '正在撤销…' : undefined}
                        size="sm"
                        variant="danger"
                        disabled={busyId !== null}
                        onClick={() => void revoke(item)}
                      >
                        <LogOut size={14} aria-hidden="true" />
                        撤销
                      </Button>
                    )}
                  </div>
                </div>
                <p className="mt-1 mb-0 break-words text-[12px] text-kb-fg-faint">
                  授权于 {formatTime(item.createdAt)} · 有效期至 {formatTime(item.expiresAt)}
                </p>
              </div>
            </div>
          );
        })}
      </SettingsGroup>
      {query.hasNextPage && (
        <div className="flex items-center gap-2">
          {query.isFetchNextPageError && (
            <span role="alert" className="text-xs text-kb-danger">
              无法加载更多设备。
            </span>
          )}
          <Button
            aria-label={query.isFetchingNextPage ? '正在加载更多设备…' : undefined}
            size="sm"
            variant="ghost"
            busy={query.isFetchingNextPage}
            disabled={query.isFetching}
            onClick={() => void query.fetchNextPage()}
          >
            {query.isFetchNextPageError ? '重试加载更多设备' : '加载更多'}
          </Button>
        </div>
      )}
      {notice && (
        <p className="my-3 text-[12px] text-kb-fg-muted" role="status">
          {notice}
        </p>
      )}
      {failure && (
        <p className="my-3 text-[12px] text-kb-danger" role="alert">
          {failure}
        </p>
      )}
    </section>
  );
}
