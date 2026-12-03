import { Spinner } from '@dontskb/ui/kit/spinner';
import { backendData } from '@dontskb/api-client';
import { useQuery } from '@tanstack/react-query';
import { BookOpenText as BookOpenTextIcon } from 'lucide-react';
import { useCallback, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { queryKeys } from '../../app/query-keys';
import { getPlatform } from '../../platform/runtime';
import { Button } from '@dontskb/ui/kit/button';

const USER_CODE_PATTERN = /^[A-Z0-9]{4}-?[A-Z0-9]{4}$/;

type Phase = 'inspect' | 'approved' | 'denied';

export function AuthorizeDevicePage({ userCode: rawCode }: { userCode?: string }) {
  const api = useBackendClient();
  const userCode = rawCode?.trim().toUpperCase() || undefined;
  const [phase, setPhase] = useState<Phase>('inspect');
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [pendingDecision, setPendingDecision] = useState<'allow' | 'deny'>();
  const busy = !!pendingDecision;
  const validCode = userCode !== undefined && USER_CODE_PATTERN.test(userCode);
  const inspection = useQuery({
    enabled: validCode,
    queryKey: queryKeys.deviceAuthorization(userCode),
    queryFn: async () => {
      return backendData(await api.POST('/api/v1/auth/device/inspect', { body: { userCode: userCode! } }));
    },
    retry: false,
  });
  const decide = useCallback(
    async (decision: 'allow' | 'deny') => {
      if (!validCode || busy) return;
      setPendingDecision(decision);
      setDecisionError(null);
      try {
        const data = backendData(
          await api.POST('/api/v1/auth/device/decision', {
            body: { userCode: userCode!, decision },
          }),
        );
        setPhase(data.status === 'approved' ? 'approved' : 'denied');
      } catch (caught) {
        setDecisionError(caught instanceof Error ? caught.message : '操作失败，请重试。');
      } finally {
        setPendingDecision(undefined);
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
        <p role="status">
          <Spinner className="me-1.5 align-middle" />
          正在读取…
        </p>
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
      info.status === 'denied' || info.status === 'expired'
        ? '该请求已过期或已被拒绝。请在终端重新运行登录命令。'
        : '该请求已被确认过。请回到终端查看结果；若终端已关闭，请重新运行登录命令。';
    return <DevicePanel title="请求不在等待状态">{message}</DevicePanel>;
  }
  if (phase === 'approved') {
    return (
      <DevicePanel title="已允许访问">
        <p>该设备已获得访问权限。回到终端或扩展查看登录结果；会话最长 12 小时，到期后需要重新授权。</p>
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
      <dl className="device-facts my-6 grid gap-3.5 rounded-[14px] border-0 bg-kb-subtle/60 p-5 [&_div]:grid [&_div]:gap-1 [&_dt]:text-xs [&_dt]:text-kb-fg-muted [&_dd]:m-0 [&_dd]:break-all [&_dd]:text-sm [&_dd]:leading-6 [&_dd]:text-kb-fg">
        <div>
          <dt>请求方（CLI 自报名称）</dt>
          <dd>{info.displayName}</dd>
        </div>
        <div>
          <dt>服务器</dt>
          <dd className="font-kb-mono">{getPlatform().apiOrigin}</dd>
        </div>
        <div>
          <dt>确认码</dt>
          <dd className="device-code font-kb-mono font-semibold tracking-widest text-kb-accent-fg">{userCode}</dd>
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
          <dd>与你当前账号相同的访问能力，包括读写知识库、管理收集和偏好。</dd>
        </div>
      </dl>
      <p className="text-sm leading-7 text-kb-fg-muted">
        请核对确认码与终端一致。名称由请求方自行填写，不代表可信身份。批准后，该 CLI
        将获得与你相同的账号访问能力，直到你在设置中撤销或会话到期。
      </p>
      {decisionError !== null && (
        <p role="alert" className="login-error my-4 text-sm leading-6 text-kb-danger">
          {decisionError}
        </p>
      )}
      <div className="device-actions mt-6 flex flex-wrap justify-end gap-2 border-t border-kb-line/70 pt-5">
        <Button
          type="button"
          variant="primary"
          busy={pendingDecision === 'allow'}
          disabled={busy}
          onClick={() => void decide('allow')}
        >
          允许
        </Button>
        <Button
          type="button"
          variant="ghost"
          busy={pendingDecision === 'deny'}
          disabled={busy}
          onClick={() => void decide('deny')}
        >
          拒绝
        </Button>
      </div>
    </DevicePanel>
  );
}

function DevicePanel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="login-page grid min-h-dvh place-items-center bg-kb-paper px-5 py-12 font-kb-ui text-kb-fg">
      <section
        className="login-panel w-full max-w-[460px] rounded-[20px] border-0 bg-kb-surface p-8 shadow-kb-composer max-sm:p-6 [&>p]:text-sm [&>p]:leading-7 [&>p]:text-kb-fg-muted"
        aria-labelledby="device-title"
      >
        <div className="mb-7 flex items-center gap-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-[9px] bg-kb-accent text-white shadow-xs">
            <BookOpenTextIcon size={17} aria-hidden="true" />
          </span>
          <p className="login-wordmark m-0 font-kb-serif text-[17px] font-[650] tracking-[-0.015em] text-kb-fg">
            DontsKb
          </p>
        </div>
        <h1
          id="device-title"
          className="m-0 mb-5 font-kb-serif text-[24px] font-[650] tracking-[-0.015em] text-kb-fg sm:text-[26px]"
        >
          {title}
        </h1>
        {children}
      </section>
    </main>
  );
}
