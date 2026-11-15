import type { BackendComponents } from '@dontskb/api-client';
import { Button } from '@dontskb/ui/kit/button';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AccountMenu } from '../../../src/features/shell/account-menu';
import { ReviewHost } from '../../../src/features/personal-agent/approval/review-host';
import { AgentHistory } from '../../../src/features/personal-agent/conversation/agent-history';
import type { PersonalAgentApi } from '../../../src/features/personal-agent/personal-agent-api';
import { ProposalViewer } from '../../../src/features/personal-agent/proposals/proposal-controller';
import { SettingsNavigation } from '../../../src/features/settings/settings-navigation';
import { initialSettingsSection, parseSettingsSearch } from '../../../src/features/settings/settings-search';
import '../../../src/styles/tailwind.css';
import '../../../src/styles/tokens.css';
import '../../../src/styles/base.css';

const proposal: BackendComponents['schemas']['AgentProposal'] = {
  id: 'saved-article',
  taskId: 'mysql',
  kind: 'document_create',
  targetId: 'mysql-article',
  baseRevision: 0,
  goalRevision: 1,
  summary: 'MySQL 架构简图',
  digest: 'a'.repeat(64),
  status: 'applied',
  expiresAt: '2099-01-01T00:00:00Z',
  receipt: {
    action: 'document_create',
    targetId: 'mysql-article',
    operationId: 'saved',
    revision: 1,
    resultHash: 'hash',
    changedBlockIds: [],
  },
};
const api = {
  proposal: async () => ({
    proposal,
    beforeTitle: '',
    afterTitle: 'MySQL 架构简图',
    beforeMarkdown: '',
    afterMarkdown: '# MySQL 架构简图\n\n连接管理、查询处理和存储引擎。',
    beforeContent: null,
    afterContent: null,
    changedBlockIds: [],
    warnings: [],
  }),
} as unknown as PersonalAgentApi;
const now = new Date(2026, 10, 15, 12);
const conversations = [0, 1, 4, 12].map((days, index) => ({
  id: String(index),
  title: index === 0 ? 'MySQL 架构简图' : `历史对话 ${index}`,
  attention: [],
  sequence: 0,
  createdAt: now.toISOString(),
  updatedAt: new Date(2026, 10, 15 - days, 8).toISOString(),
}));

function Fixture() {
  const [selectedId, select] = useState<string | null>('0');
  const [settings, showSettings] = useState(false);
  const [section, setSection] = useState<Parameters<typeof SettingsNavigation>[0]['value']>('通用');
  const openTrash = () => {
    setSection(initialSettingsSection(parseSettingsSearch({ section: 'trash' }).section));
    showSettings(true);
  };
  return (
    <main className="flex h-dvh gap-2 bg-kb-subtle p-2 text-kb-fg">
      <aside className="flex w-56 shrink-0 flex-col max-sm:w-40">
        <p className="px-3 text-sm font-semibold">DontsKb</p>
        <AgentHistory
          conversations={conversations}
          selectedId={selectedId}
          onSelect={select}
          onCreate={() => select(null)}
          onLocate={select}
          now={now}
          scope="followup-fixture"
        />
        <AccountMenu
          displayName="owner"
          onSettings={() => showSettings(true)}
          onOpenTrash={openTrash}
          onOpenShortcuts={() => {}}
        />
      </aside>
      <section className="flex min-w-0 flex-1 flex-col overflow-auto rounded-kb-card bg-kb-surface">
        <header className="flex h-[46px] shrink-0 items-center justify-between border-b border-kb-line px-4 text-[13px] font-semibold">
          {settings ? section : 'MySQL 架构简图'}
          <Button variant="ghost" size="sm" onClick={() => showSettings(value => !value)}>
            {settings ? '返回对话' : '设置'}
          </Button>
        </header>
        {settings ? (
          <div className="flex min-h-0 flex-1 max-sm:flex-col">
            <SettingsNavigation value={section} onChange={setSection} />
            <h1 className="px-6 text-lg">{section}</h1>
          </div>
        ) : (
          <div className="mx-auto w-full max-w-[680px] px-4 py-8">
            <p className="text-sm leading-7">已保存《MySQL 架构简图》，包含中文分层图和简短说明。</p>
            <ReviewHost embedded={window.innerWidth < 768}>
              <ProposalViewer
                proposal={proposal}
                api={api}
                scope="fixture"
                close={() => {}}
                refresh={() => {}}
                presentation="inline"
              />
            </ReviewHost>
          </div>
        )}
      </section>
    </main>
  );
}
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={new QueryClient()}>
    <Fixture />
  </QueryClientProvider>,
);
