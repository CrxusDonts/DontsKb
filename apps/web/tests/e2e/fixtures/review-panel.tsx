import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@dontskb/ui/kit/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@dontskb/ui/kit/popover';
import { Sheet, SheetContent, SheetTitle } from '@dontskb/ui/kit/sheet';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { ReviewHost, useReviewHost } from '../../../src/features/personal-agent/approval/review-host';
import type { PersonalAgentApi } from '../../../src/features/personal-agent/personal-agent-api';
import { ProposalViewer } from '../../../src/features/personal-agent/proposals/proposal-controller';
import '../../../src/styles/tailwind.css';
import '../../../src/styles/tokens.css';
import '../../../src/styles/base.css';

const proposal = {
  id: 'fixture',
  taskId: 'task',
  kind: 'document_edit' as const,
  targetId: 'doc',
  baseRevision: 1,
  goalRevision: 1,
  summary: '更新文章中的架构说明',
  digest: 'a'.repeat(64),
  status: 'pending' as const,
  expiresAt: '2099-01-01T00:00:00Z',
};
const api = {
  proposal: async () => ({
    proposal,
    beforeTitle: '系统架构',
    afterTitle: '系统架构',
    beforeMarkdown: '原来的说明',
    afterMarkdown: '更新后的说明\n\n保留完整的文章内容。',
    beforeContent: null,
    afterContent: null,
    warnings: [],
    changedBlockIds: ['block'],
    artifacts: [],
  }),
} as unknown as PersonalAgentApi;
function ExtraMenu() {
  const host = useReviewHost();
  return host?.selected && host.target
    ? createPortal(
        <>
          <Popover>
            <PopoverTrigger>审阅浮层</PopoverTrigger>
            <PopoverContent>浮层内容</PopoverContent>
          </Popover>
          <DropdownMenu>
            <DropdownMenuTrigger>审阅更多</DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem>菜单项</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </>,
        host.target,
      )
    : null;
}
const embedded = new URLSearchParams(location.search).has('embedded');
const nested = new URLSearchParams(location.search).has('nested');
const content = (
  <main className="flex h-dvh bg-kb-surface p-4 text-kb-fg">
    <ReviewHost embedded={embedded}>
      <div className="max-w-lg">
        <p>Agent 对话</p>
        <ProposalViewer
          proposal={proposal}
          api={api}
          scope="fixture"
          close={() => {}}
          refresh={() => {}}
          presentation="inline"
        />
      </div>
      {nested && <ExtraMenu />}
    </ReviewHost>
  </main>
);
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={new QueryClient()}>
    {nested ? (
      <Sheet open>
        <SheetContent side="right">
          <SheetTitle>Agent 父面板</SheetTitle>
          {content}
        </SheetContent>
      </Sheet>
    ) : (
      content
    )}
  </QueryClientProvider>,
);
