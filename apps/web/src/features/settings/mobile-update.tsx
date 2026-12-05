import { Button } from '@dontskb/ui/kit/button';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { invoke } from '@tauri-apps/api/core';
import { useEffect, useState } from 'react';
import { SettingsGroup, SettingsRow } from './settings-layout';

interface UpdateStatus {
  installedVersion: string;
  installedCode: number;
  phase: 'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'ready' | 'error';
  available: { version: string; notes: string; size: number } | null;
  received: number;
  total: number;
  error: string | null;
}

export function MobileUpdate() {
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const read = async () => {
      try {
        const value = await invoke<UpdateStatus>('mobile_update_status');
        if (active) {
          setStatus(value);
          if (value.phase === 'checking' || value.phase === 'downloading') timer = setTimeout(() => void read(), 700);
        }
      } catch {
        if (active) setMessage('无法读取更新状态，请重新打开设置后重试。');
      }
    };
    void read();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [status?.phase]);

  async function action(command: string) {
    if (pending) return;
    setPending(true);
    setMessage('');
    try {
      if (command === 'mobile_install_update') {
        const response = await invoke<{ result: 'permission' | 'installer' }>(command);
        setMessage(
          response.result === 'permission'
            ? '请在系统设置中允许安装应用，返回后再次点击“安装更新”。'
            : '已打开系统安装器，请在那里确认安装。取消后可再次安装。',
        );
      } else setStatus(await invoke<UpdateStatus>(command));
    } catch (error) {
      setMessage(typeof error === 'string' ? error : '更新操作未完成，请重试。');
    } finally {
      setPending(false);
    }
  }
  const busy = pending || status?.phase === 'checking' || status?.phase === 'downloading';
  const available = status?.available;
  return (
    <SettingsGroup title="应用更新">
      <SettingsRow label={status ? `当前版本 ${status.installedVersion}` : '正在读取应用版本…'}>
        <p role={status?.error ? 'alert' : 'status'} className="my-3 text-sm leading-relaxed text-kb-fg-muted">
          {status?.error ??
            (status?.phase === 'current'
              ? '已是最新版本'
              : status?.phase === 'checking'
                ? '正在检查更新…'
                : status?.phase === 'ready'
                  ? '更新已下载并通过校验，可以安装。'
                  : available
                    ? `发现新版本 ${available.version}`
                    : '手动检查 Android 新版本。')}
        </p>
        {available && (
          <>
            <p className="kb-tabular my-3 text-sm text-kb-ink-2">安装包 {(available.size / 1048576).toFixed(1)} MB</p>
            <p className="my-3 whitespace-pre-wrap break-words text-sm leading-relaxed">
              {available.notes || '此版本未提供更新说明。'}
            </p>
          </>
        )}
        {status?.phase === 'downloading' && (
          <div className="my-3 text-sm text-kb-fg-muted">
            {status.total > 0 ? (
              <>
                <progress
                  className="w-full accent-kb-amber"
                  aria-label="更新下载进度"
                  value={status.received}
                  max={status.total}
                />
                <p className="kb-tabular">
                  正在下载… {Math.min(100, Math.floor((status.received / status.total) * 100))}%
                </p>
              </>
            ) : (
              <p role="status" className="flex items-center gap-2">
                <Spinner />
                正在下载安装包…
              </p>
            )}
          </div>
        )}
        <div className="flex flex-wrap gap-3">
          <Button
            busy={status?.phase === 'checking'}
            disabled={busy}
            onClick={() => void action(status ? 'mobile_check_update' : 'mobile_update_status')}
          >
            {status ? '检查更新' : '重新读取版本'}
          </Button>
          {available && status?.phase !== 'ready' && status?.phase !== 'downloading' && (
            <Button variant="primary" disabled={busy} onClick={() => void action('mobile_download_update')}>
              下载更新
            </Button>
          )}
          {status?.phase === 'downloading' && (
            <Button disabled={pending} onClick={() => void action('mobile_cancel_update')}>
              取消下载
            </Button>
          )}
          {status?.phase === 'ready' && (
            <Button variant="primary" disabled={busy} onClick={() => void action('mobile_install_update')}>
              安装更新
            </Button>
          )}
        </div>
        {message && (
          <p role="status" className="my-3 text-sm leading-relaxed text-kb-fg-muted">
            {message}
          </p>
        )}
      </SettingsRow>
    </SettingsGroup>
  );
}
