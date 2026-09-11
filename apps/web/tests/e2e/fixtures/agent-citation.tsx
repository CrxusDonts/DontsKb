// Real citation and router components. All API responses are local fixture data.
import { createRoot } from 'react-dom/client';
import { useEffect } from 'react';
import { AgentPanel } from '../../../src/features/agent/agent-panel';
import { AgentProvider, useAgentSessionStore } from '../../../src/features/agent/agent-provider';
import { createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router';
import { AgentCitation } from '../../../src/features/agent/agent-citation';
import { authSession } from '../../../src/features/auth/auth-client';
import '../../../src/styles/tokens.css';
import '../../../src/styles/workspace.css';
import '../../../src/features/agent/agent-panel.css';
const content = {
  type: 'doc',
  content: [{ type: 'paragraph', attrs: { blockId: 'one' }, content: [{ type: 'text', text: '待调整的文章' }] }],
};
const snapshot = {
  sequence: 1,
  conversation: { id: 'conversation', title: '提案迭代' },
  messages: [],
  runs: [{ id: 'run', status: 'waiting_confirmation', modelId: 'fixture', networkEnabled: false }],
  proposals: [
    {
      id: 'proposal',
      runId: 'run',
      documentId: 'document',
      baseRevision: 1,
      digest: 'fixture',
      summary: '精简标题',
      status: 'pending',
      expiresAt: '2099-01-01T00:00:00Z',
      preview: { before: { title: '原标题', content }, document: { title: '建议标题', content } },
    },
  ],
};
const originalFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input), location.origin);
  if (url.pathname === '/api/v1/auth/login')
    return Response.json({
      tokenType: 'Bearer',
      accessToken: crypto.randomUUID(),
      refreshToken: crypto.randomUUID(),
      expiresIn: 3600,
      refreshExpiresAt: '2099-01-01T00:00:00Z',
    });
  if (url.pathname === '/api/v1/settings')
    return Response.json({
      defaultModelId: 'fixture',
      connections: [
        { id: 'fixture', name: 'Fixture', enabled: true, models: [{ id: 'fixture', name: 'Fixture', enabled: true }] },
      ],
    });
  if (url.pathname.endsWith('/events'))
    return new Response(
      new ReadableStream({
        start(controller) {
          init?.signal?.addEventListener('abort', () => controller.close(), { once: true });
        },
      }),
      { headers: { 'Content-Type': 'text/event-stream' } },
    );
  if (url.pathname === '/api/v1/agent/conversations/conversation') return Response.json(snapshot);
  if (url.pathname.startsWith('/api/v1/documents/')) return Response.json({ revision: 4 });
  if (url.pathname.startsWith('/api/')) return new Response(null, { status: 404 });
  return originalFetch(input, init);
};
function SelectedPanel() {
  const session = useAgentSessionStore();
  useEffect(() => session.setConversationId('conversation'), []);
  return <AgentPanel open onClose={() => {}} />;
}
const root = createRootRoute({ component: () => <Outlet /> });
const fixture = createRoute({
  getParentRoute: () => root,
  path: '/tests/e2e/fixtures/agent-citation.html',
  component: () =>
    new URLSearchParams(location.search).has('panel') ? (
      <AgentProvider>
        <SelectedPanel />
      </AgentProvider>
    ) : (
      <main
        className="agent-panel"
        style={{ width: 'min(100%, 560px)', height: 'auto', margin: '24px auto', padding: 16 }}
      >
        <h1>回答来源</h1>
        <AgentCitation
          source={{
            citationId: 'citation',
            documentId: '00000000-0000-4000-8000-000000000001',
            title: '自动保存设计',
            blockId: '保存 顺序',
            revision: 3,
            excerpt: '本地草稿先持久化，再提交服务器。',
          }}
        />
      </main>
    ),
});
const document = createRoute({
  getParentRoute: () => root,
  path: '/documents/$documentId',
  validateSearch: (search: Record<string, unknown>) => ({
    block: typeof search.block === 'string' ? search.block : '',
  }),
  component: () => {
    const search = document.useSearch();
    return <p>定位区块：{search.block}</p>;
  },
});
const router = createRouter({ routeTree: root.addChildren([fixture, document]) });
await authSession.signIn('fixture@example.test', 'fixture-only');
createRoot(globalThis.document.getElementById('root')!).render(<RouterProvider router={router} />);
