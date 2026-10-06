import { useQuery } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { useApiClient } from '../../app/providers';
import { queryKeys } from '../../app/query-keys';
import { getPlatform } from '../../platform/runtime';
import { Button } from '../../ui/button';

const USER_CODE_PATTERN = /^[A-Z0-9]{4}-?[A-Z0-9]{4}$/;

type Phase = 'inspect' | 'approved' | 'denied';

export function AuthorizeDevicePage({ userCode: rawCode }: { userCode?: string }) {
  const api = useApiClient();
  const userCode = rawCode?.trim().toUpperCase() || undefined;
  const [phase, setPhase] = useState<Phase>('inspect');
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const validCode = userCode !== undefined && USER_CODE_PATTERN.test(userCode);
  const inspection = useQuery({
    enabled: validCode,
    queryKey: queryKeys.deviceAuthorization(userCode),
    queryFn: async () => {
      const { data, error } = await api.POST('/api/v1/auth/device/inspect', { body: { userCode: userCode! } });
      if (error || !data) throw new Error('无法读取授权请求。确认码可能不正确，或请求已过期。');
      return data;
    },
    retry: false,
  });
  const decide = useCallback(
    async (decision: 'allow' | 'deny') => {
      if (!validCode || busy) return;
      setBusy(true);
      setDecisionError(null);
      try {
        const { data, error } = await api.POST('/api/v1/auth/device/decision', {
          body: { userCode: userCode!, decision },
        });
        if (error || !data) throw new Error('操作失败，请重试。');
        setPhase(data.status === 'approved' ? 'approved' : 'denied');
      } catch (caught) {
        setDecisionError(caught instanceof Error ? caught.message : '操作失败，请重试。');
      } finally {
        setBusy(false);
      }
    },
    [api, userCode, validCode, busy],
  );

  if (userCode === undefined || userCode.trim() === '') {
    return (
      <DevicePanel title="缺少确认码">
        <p>请从终端显示的链接打开本页，或手动输入终端显示的确认码。</p>
      </DevicePanel>
    );
  }
  if (!validCode) {
    return (
      <DevicePanel title="确认码格式不正确">
        <p>确认码应为 8 位数字与大写字母（例如 ABCD-2345）。请检查终端显示的内容。</p>
      </DevicePanel>
    );
  }
  if (inspection.isPending)
    return (
      <DevicePanel title="正在读取授权请求…">
        <p role="status">正在读取…</p>
      </DevicePanel>
    );
  if (inspection.isError) {
    return (
      <DevicePanel title="无法读取授权请求">
        <p role="alert">{inspection.error.message}</p>
      </DevicePanel>
    );
  }
  const info = inspection.data;
  if (phase === 'inspect' && info.status !== 'pending') {
    const message =
      info.status === 'denied'
        ? '该请求已过期或已被拒绝。请在终端重新运行登录命令。'
        : '该请求已被确认过。请回到终端查看结果；若终端已关闭，请重新运行登录命令。';
    return <DevicePanel title="请求不在等待状态">{message}</DevicePanel>;
  }
  if (phase === 'approved') {
    return (
      <DevicePanel title="已允许访问">
        <p>该 CLI 已获得访问权限。回到终端查看登录结果；刷新凭据只会保存在该 CLI 本机。</p>
      </DevicePanel>
    );
  }
  if (phase === 'denied') {
    return (
      <DevicePanel title="已拒绝访问">
        <p>该请求已被拒绝。若这是误操作，请在终端重新运行登录命令。</p>
      </DevicePanel>
    );
  }
  return (
    <DevicePanel title="CLI 访问请求">
      <dl className="device-facts my-6 grid gap-4 rounded-xl border border-subtle bg-panel p-5 [&_div]:grid [&_div]:gap-1 [&_dt]:text-xs [&_dt]:text-muted [&_dd]:m-0 [&_dd]:break-all [&_dd]:text-sm [&_dd]:leading-6">
        <div>
          <dt>请求方（CLI 自报名称）</dt>
          <dd>{info.displayName}</dd>
        </div>
        <div>
          <dt>服务器</dt>
          <dd>{getPlatform().apiOrigin}</dd>
        </div>
        <div>
          <dt>确认码</dt>
          <dd className="device-code font-mono font-semibold tracking-widest text-accent">{userCode}</dd>
        </div>
        <div>
          <dt>请求时间</dt>
          <dd>{new Date(info.createdAt).toLocaleString()}</dd>
        </div>
        <div>
          <dt>有效期至</dt>
          <dd>{new Date(info.expiresAt).toLocaleString()}</dd>
        </div>
        <div>
          <dt>授权范围</dt>
          <dd>读写并删除知识库内容、上传附件与图片；不包含设置修改。</dd>
        </div>
      </dl>
      <p className="text-sm leading-7 text-muted">
        请核对确认码与终端一致。名称由请求方自行填写，不代表可信身份。批准后，该 CLI
        将获得与你相同的账号访问能力，直到你在设置中撤销或会话到期。
      </p>
      {decisionError !== null && (
        <p role="alert" className="login-error my-4 text-sm leading-6 text-danger">
          {decisionError}
        </p>
      )}
      <div className="device-actions mt-6 flex flex-wrap justify-end gap-2 border-t border-subtle pt-5">
        <Button type="button" variant="primary" disabled={busy} onClick={() => void decide('allow')}>
          {busy ? '正在处理…' : '允许'}
        </Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={() => void decide('deny')}>
          拒绝
        </Button>
      </div>
    </DevicePanel>
  );
}

function DevicePanel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="login-page grid min-h-dvh place-items-center bg-surface px-5 py-12 text-foreground">
      <section
        className="login-panel w-full max-w-lg [&>p]:text-sm [&>p]:leading-7 [&>p]:text-muted"
        aria-labelledby="device-title"
      >
        <p className="login-wordmark m-0 mb-8 text-sm font-semibold tracking-wide !text-accent">DontsKb</p>
        <h1 id="device-title" className="m-0 mb-5 text-[1.625rem] font-semibold tracking-tight sm:text-[1.875rem]">
          {title}
        </h1>
        {children}
      </section>
    </main>
  );
}
