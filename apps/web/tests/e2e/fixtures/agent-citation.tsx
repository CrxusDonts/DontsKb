// Real citation and router components. All API responses are local fixture data.

import { parseEditorDocument } from '@dontskb/editor';
import { createRoot } from 'react-dom/client';
import { DocumentEditor } from '../../../src/features/editor/document-editor';
import '../../../src/features/editor/editor.css';
import { createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { AgentCitation } from '../../../src/features/agent/agent-citation';
import { AgentPanel } from '../../../src/features/agent/agent-panel';
import { AgentProvider, useAgentSessionStore } from '../../../src/features/agent/agent-provider';
import { authSession } from '../../../src/features/auth/auth-client';
import '../../../src/styles/tokens.css';
import '../../../src/styles/tailwind.css';
import '../../../src/styles/workspace.css';
import '../../../src/features/agent/agent-panel.css';

const content = {
  type: 'doc',
  content: [{ type: 'paragraph', attrs: { blockId: 'one' }, content: [{ type: 'text', text: '待调整的文章' }] }],
};
const query = new URLSearchParams(location.search);
const task = {
  id: 'task',
  goal: '从行文思维考虑，再优化和扩写一下',
  goalRevision: 1,
  delivery: 'proposal',
  structured: true,
  criteria: ['读完附件草稿全貌', '定位正文结构与可扩写节点', '准备扩写建议稿'],
  progress: [
    { id: 'read', label: '读完附件草稿全貌', status: 'pending' },
    { id: 'locate', label: '定位正文结构与可扩写节点', status: 'pending' },
    { id: 'prepare', label: '准备扩写建议稿', status: 'pending' },
  ],
  status: 'active',
  modelRequests: 1,
  toolCalls: 0,
  repairCount: 0,
  updatedAt: '2026-09-15T00:00:00Z',
};
const snapshot = {
  sequence: 1,
  conversation: { id: 'conversation', title: '提案迭代' },
  messages: [],
  runs: [
    {
      id: 'run',
      status: query.has('task') ? 'running' : 'waiting_confirmation',
      modelId: 'fixture',
      networkEnabled: false,
      ...(query.has('task') ? { taskId: task.id } : {}),
    },
  ],
  proposals: query.has('task')
    ? []
    : [
        {
          id: 'proposal',
          runId: 'run',
          documentId: 'document',
          baseRevision: 1,
          digest: 'fixture',
          summary: '精简标题',
          status: query.has('conflict') ? 'conflict' : 'pending',
          expiresAt: '2099-01-01T00:00:00Z',
          preview: { before: { title: '原标题', content }, document: { title: '建议标题', content } },
        },
      ],
  tasks: query.has('task') ? [task] : [],
  artifacts: [],
};
if (query.has('applied-target'))
  Object.assign(snapshot, {
    messages: [
      {
        id: 'answer',
        runId: 'run',
        role: 'assistant',
        text: '修改已应用',
        createdAt: '2026-10-06T00:00:00Z',
        contexts: [],
      },
    ],
    runs: [{ id: 'run', status: 'completed', modelId: 'fixture', networkEnabled: false }],
    proposals: [
      {
        id: 'proposal',
        runId: 'run',
        documentId: 'document',
        baseRevision: 2,
        digest: 'fixture',
        summary: '调整文章',
        status: 'applied',
        expiresAt: '2099-01-01T00:00:00Z',
        preview: {
          before: { title: '原标题', content },
          document: { title: '建议标题', content },
          changedBlockIds: ['one'],
        },
        receipt: { document: { id: 'document', revision: 3 }, changedBlockIds: ['one'] },
      },
    ],
  });
const sendDelay = query.has('send-delay');
let delayedMessageAccepted = false;
let delayedMessageText = '';
const delayedSnapshot = () => ({
  schemaVersion: 1,
  sequence: delayedMessageAccepted ? 2 : 1,
  conversation: { id: 'conversation', title: '发送反馈' },
  messages: delayedMessageAccepted
    ? [
        {
          id: 'delayed-user',
          runId: 'delayed-run',
          role: 'user',
          text: delayedMessageText,
          createdAt: '2026-09-13T00:00:00Z',
          contexts: [],
        },
      ]
    : [],
  runs: delayedMessageAccepted
    ? [{ id: 'delayed-run', status: 'running', modelId: 'fixture', networkEnabled: false }]
    : [],
  proposals: [],
  tasks: [],
  artifacts: [],
});
const originalFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input), location.origin);
  const method = input instanceof Request ? input.method : init?.method;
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
        {
          id: 'fixture',
          name: 'Fixture',
          enabled: true,
          models: [{ id: 'fixture', name: query.get('model-name') ?? 'Fixture', enabled: true }],
        },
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
  if (sendDelay && url.pathname === '/api/v1/agent/conversations/conversation/messages' && method === 'POST') {
    window.document.documentElement.dataset.messagePosts = String(
      Number(window.document.documentElement.dataset.messagePosts ?? '0') + 1,
    );
    const body = (input instanceof Request ? await input.clone().json() : JSON.parse(String(init?.body))) as {
      text: string;
    };
    delayedMessageText = body.text;
    await new Promise(resolve => window.setTimeout(resolve, 900));
    delayedMessageAccepted = true;
    return Response.json({ id: 'delayed-run' });
  }
  if (url.pathname === '/api/v1/agent/conversations/conversation')
    return Response.json(sendDelay ? delayedSnapshot() : snapshot);
  if (url.pathname.startsWith('/api/v1/documents/')) return Response.json({ revision: 4 });
  if (url.pathname.startsWith('/api/')) return new Response(null, { status: 404 });
  return originalFetch(input, init);
};
function SelectedPanel() {
  const session = useAgentSessionStore();
  const [open, setOpen] = useState(!query.has('motion'));
  useEffect(() => session.setConversationId('conversation'), []);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        打开助手
      </button>
      <AgentPanel
        open={open}
        onClose={() => setOpen(false)}
        currentDocumentId={query.has('applied-target') ? 'document' : undefined}
        documentRevision={query.has('stale-version') ? 4 : 3}
        documentContent={query.has('applied-target') ? parseEditorDocument(content) : undefined}
        saveStatus="saved"
        onOpenDocument={(documentId, blockId) => {
          void router.navigate({
            to: '/documents/$documentId',
            params: { documentId },
            search: { block: blockId ?? '' },
          });
        }}
      />
    </>
  );
}
const root = createRootRoute({ component: () => <Outlet /> });
const fixture = createRoute({
  getParentRoute: () => root,
  path: '/tests/e2e/fixtures/agent-citation.html',
  component: () =>
    query.has('panel') ? (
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
    return (
      <main>
        <p>定位区块：{search.block}</p>
        {query.has('applied-target') && (
          <DocumentEditor
            content={parseEditorDocument(content)}
            editable={false}
            onChange={() => {}}
            targetBlockId={search.block || undefined}
            blockNavigationToken={search.block}
          />
        )}
      </main>
    );
  },
});
const router = createRouter({ routeTree: root.addChildren([fixture, document]) });
await authSession.signIn('fixture@example.test', 'fixture-only');
createRoot(globalThis.document.getElementById('root')!).render(<RouterProvider router={router} />);
