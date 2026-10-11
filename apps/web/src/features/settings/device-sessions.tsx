import { TerminalIcon } from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useApiClient } from '../../app/providers';
import { queryKeys } from '../../app/query-keys';
import { Button } from '../../ui/button';
import { confirmAction } from '../../ui/confirm-action';
import { EmptyState } from '../../ui/empty-state';
import { LoadingPlaceholder } from '../../ui/loading-placeholder';

type DeviceSession = {
  id: string;
  clientName: string | null;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
};

function sessionStatus(item: DeviceSession): { label: string; active: boolean } {
  if (item.revokedAt !== null) return { label: '已撤销', active: false };
  if (new Date(item.expiresAt).getTime() <= Date.now()) return { label: '已过期', active: false };
  return { label: '活跃', active: true };
}

function formatTime(value: string): string {
  return new Date(value).toLocaleString(undefined, { hour12: false });
}

export function DeviceSessionsSection() {
  const api = useApiClient();
  const cache = useQueryClient();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [failure, setFailure] = useState('');
  const query = useQuery({
    queryKey: queryKeys.authDevices,
    queryFn: async () => {
      const { data, error } = await api.GET('/api/v1/auth/devices');
      if (error || !data) throw new Error('无法读取已授权 CLI，请重试。');
      return data.items;
    },
  });

  async function revoke(item: DeviceSession) {
    if (busyId !== null) return;
    if (
      !(await confirmAction('撤销后该 CLI 将立即失去访问权限，需要重新登录授权。', {
        title: '撤销此 CLI 授权？',
        confirmLabel: '撤销授权',
        cancelLabel: '保留授权',
      }))
    )
      return;
    setBusyId(item.id);
    setNotice('');
    setFailure('');
    try {
      const { error } = await api.POST('/api/v1/auth/devices/{id}/revoke', { params: { path: { id: item.id } } });
      if (error) throw new Error('撤销失败，请重试。');
      setNotice('已撤销该 CLI 的授权。');
      await cache.invalidateQueries({ queryKey: queryKeys.authDevices });
    } catch (error) {
      setFailure(error instanceof Error ? error.message : '撤销失败，请重试。');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="settings-card settings-device-sessions" aria-labelledby="cli-authorization-heading">
      <h3 id="cli-authorization-heading" className="m-0 text-sm font-semibold">
        CLI 授权
      </h3>
      <p className="mt-2 mb-4 text-xs leading-6 text-muted">
        这里列出通过浏览器设备授权登录的 CLI。撤销后对应 CLI 的刷新凭据立即失效；名称由 CLI 自报，不可作为信任依据。
      </p>
      {query.isPending ? (
        <LoadingPlaceholder list compact label="正在读取已授权 CLI…" />
      ) : query.isError ? (
        <p role="alert">
          {(query.error instanceof Error ? query.error.message : null) ?? '无法读取已授权 CLI。'}{' '}
          <Button type="button" onClick={() => void query.refetch()}>
            重试
          </Button>
        </p>
      ) : null}
      {query.data &&
        (query.data.length === 0 ? (
          <EmptyState icon={<TerminalIcon size={24} />}>尚未授权 CLI，授权后可在这里管理终端的访问权限。</EmptyState>
        ) : (
          <ul className="settings-device-list">
            {query.data.map(item => {
              const status = sessionStatus(item);
              return (
                <li className="settings-device-card" key={item.id}>
                  <div className="min-w-0">
                    <p className="m-0 break-words text-sm font-medium">
                      {item.clientName?.trim() || '未命名 CLI'}
                      <span className="settings-device-status" data-active={status.active}>
                        {status.label}
                      </span>
                    </p>
                    <p className="m-0 mt-1 break-words text-xs leading-6 text-muted">
                      授权于 {formatTime(item.createdAt)} · 有效期至 {formatTime(item.expiresAt)}
                    </p>
                  </div>
                  {status.active && (
                    <Button type="button" variant="danger" disabled={busyId !== null} onClick={() => void revoke(item)}>
                      {busyId === item.id ? '正在撤销…' : '撤销授权'}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        ))}
      {notice && (
        <p className="my-3 text-sm leading-7 text-muted" role="status">
          {notice}
        </p>
      )}
      {failure && (
        <p className="my-3 text-sm leading-7 text-danger" role="alert">
          {failure}
        </p>
      )}
    </section>
  );
}
