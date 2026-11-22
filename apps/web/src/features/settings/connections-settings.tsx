import { Button } from '@dontskb/ui/kit/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dontskb/ui/kit/select';
import { useQuery } from '@tanstack/react-query';
import { Globe, Plug, ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { getPlatform } from '../../platform/runtime';
import { isImeComposing } from '../../ui/ime';
import { SettingsListSkeleton } from '../../ui/settings-list-skeleton';
import { useAccountId } from '../auth/account-scope';
import { authenticatedFetch } from '../auth/auth-client';
import { createPersonalAgentApi } from '../personal-agent/personal-agent-api';
import { CapturePermissions } from '../personal-agent/settings/capture-permissions';
import { ConnectionSettingsPanel } from '../personal-agent/settings/connection-settings';
import { ToolServiceSettingsPanel } from './tool-service-settings';
import { createToolServiceSettingsApi } from './tool-service-settings-api';

export function ConnectionsSettings({
  conversation,
  focusPermissions = false,
  close,
}: {
  conversation?: string | undefined;
  focusPermissions?: boolean;
  close: () => void;
}) {
  const client = useBackendClient();
  const services = useMemo(() => createToolServiceSettingsApi(client), [client]);
  const owner = useAccountId();
  const origin = getPlatform().apiOrigin;
  const api = useMemo(() => createPersonalAgentApi(client, authenticatedFetch, origin), [client, origin]);
  const scope = JSON.stringify([origin, owner]);
  const [selected, setSelected] = useState(conversation ?? '');
  const servicesRef = useRef<HTMLDivElement>(null);
  const mcpRef = useRef<HTMLDivElement>(null);
  const permissions = useRef<HTMLDivElement>(null);
  const composing = useRef(false);
  useEffect(() => setSelected(conversation ?? ''), [conversation, owner]);
  const positionPermissions = useCallback(() => {
    if (focusPermissions) permissions.current?.scrollIntoView({ block: 'start' });
  }, [focusPermissions]);
  useEffect(positionPermissions, [positionPermissions, owner]);
  const conversations = useQuery({
    queryKey: ['personal-agent', origin, owner, 'conversations'],
    queryFn: ({ signal }) => api.list(signal),
    enabled: !!owner,
  });
  if (!owner) {
    return (
      <div className="rounded-kb-card border border-kb-line">
        <SettingsListSkeleton label="正在读取账号…" rows={3} />
      </div>
    );
  }
  const active = conversations.data?.some(item => item.id === selected) ? selected : undefined;
  return (
    <>
      <nav aria-label="连接分区跳转" className="mb-5 flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-8 rounded-kb-control border border-solid border-kb-line bg-kb-surface px-3 text-[12px] text-kb-fg-muted hover:border-kb-line-strong hover:bg-kb-subtle hover:text-kb-fg"
          onClick={() => servicesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
        >
          <Globe size={13} aria-hidden="true" />
          工具服务
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-8 rounded-kb-control border border-solid border-kb-line bg-kb-surface px-3 text-[12px] text-kb-fg-muted hover:border-kb-line-strong hover:bg-kb-subtle hover:text-kb-fg"
          onClick={() => mcpRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
        >
          <Plug size={13} aria-hidden="true" />
          MCP 服务
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-8 rounded-kb-control border border-solid border-kb-line bg-kb-surface px-3 text-[12px] text-kb-fg-muted hover:border-kb-line-strong hover:bg-kb-subtle hover:text-kb-fg"
          onClick={() => permissions.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
        >
          <ShieldCheck size={13} aria-hidden="true" />
          收集授权
        </Button>
      </nav>
      <div ref={servicesRef}>
        <ToolServiceSettingsPanel key={`services:${scope}`} api={services} scope={scope} />
      </div>
      <div ref={mcpRef}>
        <ConnectionSettingsPanel
          key={scope}
          api={api}
          scope={scope}
          close={close}
          presentation="page"
          onReady={positionPermissions}
        />
      </div>
      <div ref={permissions}>
        <CapturePermissions
          key={scope}
          api={api}
          scope={scope}
          conversation={active}
          close={close}
          presentation="page"
          titleControl={
            <Select
              value={active ?? ''}
              onValueChange={setSelected}
              disabled={conversations.isPending || conversations.isError || !conversations.data?.length}
            >
              <SelectTrigger
                aria-label="授权会话"
                className="h-7 max-w-[260px]"
                onCompositionStart={() => {
                  composing.current = true;
                }}
                onCompositionEnd={() => {
                  composing.current = false;
                }}
                onKeyDownCapture={event => {
                  if (
                    (composing.current || isImeComposing(event)) &&
                    (event.key === 'Enter' || event.key === 'Escape')
                  ) {
                    event.preventDefault();
                    event.stopPropagation();
                  }
                }}
              >
                <SelectValue placeholder="选择会话" />
              </SelectTrigger>
              <SelectContent
                onCompositionStart={() => {
                  composing.current = true;
                }}
                onCompositionEnd={() => {
                  composing.current = false;
                }}
                onKeyDownCapture={event => {
                  if (
                    (composing.current || isImeComposing(event)) &&
                    (event.key === 'Enter' || event.key === 'Escape')
                  ) {
                    event.preventDefault();
                    event.stopPropagation();
                  }
                }}
                onEscapeKeyDown={event => {
                  if (composing.current || isImeComposing(event)) event.preventDefault();
                }}
              >
                {conversations.data?.map(item => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          }
          emptyState={
            conversations.isError ? (
              <p role="alert">
                会话暂时无法读取。
                <Button variant="ghost" size="sm" onClick={() => void conversations.refetch()}>
                  重试
                </Button>
              </p>
            ) : conversations.isPending ? (
              <p role="status">正在读取会话…</p>
            ) : !conversations.data?.length ? (
              <p>
                还没有会话。
                <a className="text-kb-primary" href="/agent">
                  前往 Agent 新建会话
                </a>
              </p>
            ) : (
              '选择会话后管理收集授权。'
            )
          }
        />
      </div>
    </>
  );
}
