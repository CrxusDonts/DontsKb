import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { getPlatform } from '../../platform/runtime';
import { Button } from '../../ui/button';
import { Select } from '../../ui/select';
import { Tabs } from '../../ui/tabs';
import { useAccountId } from '../auth/account-scope';
import { authenticatedFetch } from '../auth/auth-client';
import type { AgentSettingsTab } from '../settings/settings-search';
import { CapturePermissions } from './capture-permissions';
import { ConnectionSettingsPanel } from './connection-settings';
import { MemorySettingsPanel } from './memory-settings';
import { createPersonalAgentApi } from './personal-agent-api';

export function PersonalAgentSettings({
  tab = 'memory',
  conversation,
  onTabChange,
  close,
}: {
  tab?: AgentSettingsTab | undefined;
  conversation?: string | undefined;
  onTabChange?: ((tab: AgentSettingsTab) => void) | undefined;
  close: () => void;
}) {
  const client = useBackendClient();
  const owner = useAccountId();
  const origin = getPlatform().apiOrigin;
  const api = useMemo(() => createPersonalAgentApi(client, authenticatedFetch, origin), [client, origin]);
  const scope = JSON.stringify([origin, owner]);
  const [active, setActive] = useState(tab);
  const [visited, setVisited] = useState(new Set<AgentSettingsTab>([tab]));
  const [selectedConversation, setSelectedConversation] = useState(conversation ?? '');
  const conversations = useQuery({
    queryKey: ['personal-agent', origin, owner, 'conversations'],
    queryFn: ({ signal }) => api.list(signal),
    enabled: !!owner && active === 'permissions',
  });
  useEffect(() => {
    setActive(tab);
    setVisited(previous => new Set([...previous, tab]));
  }, [tab]);
  useEffect(() => setSelectedConversation(conversation ?? ''), [conversation, owner]);
  if (!owner) return <p role="status">正在读取账号…</p>;
  return (
    <div className="agent-settings-content">
      <Tabs
        id="settings-agent"
        label="Agent 设置分类"
        value={active}
        items={[
          { value: 'memory', label: '个人记忆' },
          { value: 'connections', label: '服务连接' },
          { value: 'permissions', label: '收集授权' },
        ]}
        onValueChange={next => {
          setActive(next);
          setVisited(previous => new Set([...previous, next]));
          onTabChange?.(next);
        }}
        className="settings-subtabs"
      />
      {(['memory', 'connections', 'permissions'] as const)
        .filter(name => visited.has(name))
        .map(name => (
          <div
            key={scope + name}
            hidden={active !== name}
            role="tabpanel"
            id={active === name ? 'settings-agent-panel' : undefined}
            aria-labelledby={`settings-agent-${name}`}
          >
            {name === 'memory' ? (
              <MemorySettingsPanel
                api={api}
                scope={scope}
                conversation={conversation ?? null}
                close={close}
                presentation="page"
              />
            ) : name === 'connections' ? (
              <ConnectionSettingsPanel api={api} scope={scope} close={close} presentation="page" />
            ) : (
              <>
                <div className="settings-card agent-permissions-picker">
                  <label htmlFor="settings-agent-conversation">管理哪个会话的授权</label>
                  <Select
                    id="settings-agent-conversation"
                    aria-label="授权会话"
                    value={selectedConversation}
                    onValueChange={setSelectedConversation}
                    disabled={conversations.isPending || conversations.isError}
                  >
                    <option value="">选择会话</option>
                    {conversations.data?.map(item => (
                      <option key={item.id} value={item.id}>
                        {item.title}
                      </option>
                    ))}
                  </Select>
                  {conversations.isError ? (
                    <p role="alert">
                      会话暂时无法读取。
                      <Button variant="ghost" size="sm" onClick={() => void conversations.refetch()}>
                        重试
                      </Button>
                    </p>
                  ) : !conversations.isPending && !conversations.data?.length ? (
                    <p>
                      还没有会话。<a href="/agent">前往 Agent 新建会话</a>
                    </p>
                  ) : null}
                </div>
                {selectedConversation && conversations.data?.some(item => item.id === selectedConversation) ? (
                  <CapturePermissions
                    key={selectedConversation}
                    api={api}
                    scope={scope}
                    conversation={selectedConversation}
                    close={close}
                    presentation="page"
                  />
                ) : null}
              </>
            )}
          </div>
        ))}
    </div>
  );
}
