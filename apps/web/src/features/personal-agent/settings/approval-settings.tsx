import { BackendApiError } from '@dontskb/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldCheckIcon, ZapIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import { queryKeys } from '../../../app/query-keys';
import { getPlatform } from '../../../platform/runtime';
import { useAccountId } from '../../auth/account-scope';
import { SettingsGroup, SettingsRow } from '../../settings/settings-layout';
import type { ApprovalMode } from '../composer/agent-approval-control';
import { ToggleGroup, ToggleGroupItem } from '../cuelark/toggle-group';
import type { PersonalAgentApi } from '../personal-agent-api';

export function ApprovalSettingsPanel({
  api,
  scope,
}: {
  api: Pick<PersonalAgentApi, 'approvalSettings' | 'updateApprovalSettings'>;
  scope: string;
}) {
  const queryClient = useQueryClient();
  const owner = useAccountId();
  const origin = getPlatform().apiOrigin;
  const queryKey = queryKeys.personalAgent.approvalSettings(origin, owner);
  const [notice, setNotice] = useState<string | null>(null);
  const pendingOperation = useRef<{ operationId: string; mode: ApprovalMode } | null>(null);

  const settingsQuery = useQuery({
    queryKey,
    queryFn: ({ signal }) => api.approvalSettings(signal),
    enabled: Boolean(owner),
    staleTime: 30_000,
  });

  const mutation = useMutation({
    mutationFn: async ({ nextMode }: { nextMode: ApprovalMode }) => {
      const current = settingsQuery.data;
      if (!current) throw new Error('设置尚未加载');
      const reused =
        pendingOperation.current && pendingOperation.current.mode === nextMode
          ? pendingOperation.current.operationId
          : crypto.randomUUID();
      pendingOperation.current = { operationId: reused, mode: nextMode };
      return api.updateApprovalSettings({
        operationId: reused,
        baseRevision: current.revision,
        defaultMode: nextMode,
      });
    },
    onSuccess: saved => {
      pendingOperation.current = null;
      queryClient.setQueryData(queryKey, saved);
      setNotice(`已保存：新对话将默认使用${saved.defaultMode === 'bypass' ? '「Bypass 免审批」' : '「默认审批」'}。`);
    },
    onError: error => {
      pendingOperation.current = null;
      if (error instanceof BackendApiError && error.status === 409) {
        void queryClient.invalidateQueries({ queryKey });
        setNotice('审批设置已被其他终端更新，已刷新最新配置，请重新选择。');
        return;
      }
      setNotice(error instanceof Error ? error.message : '保存默认审批设置失败，请重试。');
    },
  });

  const currentMode: ApprovalMode = settingsQuery.data?.defaultMode === 'bypass' ? 'bypass' : 'default';

  return (
    <div data-scope={scope} className="mb-8">
      <SettingsGroup
        title="默认审批策略"
        description="仅影响之后新建的对话。已有对话与分支各自保留当前模式，可在输入框左下角随时切换。"
      >
        <SettingsRow
          label="新对话默认模式"
          description={
            currentMode === 'bypass'
              ? '新对话中的新建文章、编辑文章、收集条目与已授权外部服务操作会自动执行；向用户提问澄清与申请未授权外部连接仍会暂停确认。'
              : '默认审批模式下，涉及知识库文章修改、收集与外部服务调用的操作都会先生成预览并暂停等待你批准。'
          }
          control={
            settingsQuery.data ? (
              <div className="cuelark-agent">
                <ToggleGroup
                  type="single"
                  variant="segmented"
                  value={currentMode}
                  aria-label="新对话默认审批模式"
                  disabled={mutation.isPending}
                  onValueChange={value => {
                    if ((value === 'default' || value === 'bypass') && value !== currentMode) {
                      setNotice(null);
                      mutation.mutate({ nextMode: value });
                    }
                  }}
                >
                  <ToggleGroupItem value="default" className="gap-1.5 px-3 text-xs">
                    <ShieldCheckIcon aria-hidden="true" className="size-3.5" />
                    默认审批
                  </ToggleGroupItem>
                  <ToggleGroupItem value="bypass" className="gap-1.5 px-3 text-xs">
                    <ZapIcon aria-hidden="true" className="size-3.5 text-kb-amber" />
                    Bypass 免审批
                  </ToggleGroupItem>
                </ToggleGroup>
              </div>
            ) : null
          }
        />
        {settingsQuery.isError ? (
          <p role="alert" className="m-0 px-[18px] pb-3 text-xs text-kb-danger">
            读取默认审批策略失败，请稍后刷新重试。
          </p>
        ) : notice ? (
          <p
            role={mutation.isError ? 'alert' : 'status'}
            className={
              mutation.isError
                ? 'm-0 px-[18px] pb-3 text-xs text-kb-danger'
                : 'm-0 px-[18px] pb-3 text-xs text-kb-ink-2'
            }
          >
            {notice}
          </p>
        ) : null}
      </SettingsGroup>
    </div>
  );
}
