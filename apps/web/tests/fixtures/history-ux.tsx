import { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AgentHistory } from '../../src/features/agent/agent-history';
import type { useAgentConversation } from '../../src/features/agent/use-agent-conversation';
import '../../src/styles/tailwind.css';
import '../../src/styles/tokens.css';
import '../../src/styles/workspace.css';
import '../../src/features/agent/agent-panel.css';
const item = (id: string, title: string) => ({
  id,
  title,
  archived: false,
  createdAt: '2026-10-06T00:00:00Z',
  updatedAt: '2026-10-06T00:00:00Z',
});
function Fixture() {
  const [opened, setOpened] = useState('');
  const agent = useMemo(() => {
    let first = true;
    let more = true;
    return {
      busy: false,
      list: async (query: string, _archived: boolean, cursor?: string) => {
        await new Promise(resolve => setTimeout(resolve, 250));
        if (first) {
          first = false;
          throw new Error('合成读取失败');
        }
        if (cursor && more) {
          more = false;
          throw new Error('合成分页失败');
        }
        return {
          items: query
            ? [item('match', `与 ${query} 匹配的会话`)]
            : cursor
              ? [item('next', '更多会话已恢复')]
              : [item('one', '关于写作的讨论'), item('two', '知识整理的思路')],
          nextCursor: query || cursor ? null : 'next',
        };
      },
      setConversationId: setOpened,
      act: async (operation: () => Promise<unknown>) => {
        await operation();
      },
      update: async () => {},
      remove: async () => {},
    } as unknown as ReturnType<typeof useAgentConversation>;
  }, []);
  return (
    <main className="mx-auto flex h-dvh max-w-md flex-col border-x border-subtle bg-raised">
      <AgentHistory agent={agent} onSelect={() => {}} />
      <output className="px-4 pb-3 text-sm" aria-label="已打开会话">
        {opened}
      </output>
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<Fixture />);
