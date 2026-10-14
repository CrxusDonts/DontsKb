// Actual AgentPanel/session/auth transport. In-memory API/SSE replace only external IO.

import { parseEditorDocument } from '@dontskb/editor';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AgentPanel } from '../../../src/features/agent/agent-panel';
import { AgentProvider, useAgentSessionStore } from '../../../src/features/agent/agent-provider';
import type { AgentEvent, AgentSnapshot } from '../../../src/features/agent/agent-types';
import { AssetContentProvider } from '../../../src/features/assets/asset-content';
import { useDocumentApi } from '../../../src/features/documents/use-document';
import { startAgentSelectionCommand } from '../../../src/features/editor/agent-selection-command';
import { DocumentEditor } from '../../../src/features/editor/document-editor';
import { WorkspaceShell } from '../../../src/features/workspace/workspace-shell';
import { editorTypographyContent } from './editor-typography-content';
import { nodesFidelityAssets, nodesFidelityContent } from './nodes-fidelity-content';
import '../../../src/features/editor/editor.css';
import { configurePlatform, getPlatform } from '../../../src/platform/runtime';
import { initializeMobileWindow } from '../../../src/platform/mobile-window';
import { authSession } from '../../../src/features/auth/auth-client';
import '../../../src/styles/tokens.css';
import '../../../src/styles/tailwind.css';
import '../../../src/styles/workspace.css';

const now = '2026-10-07T00:00:00Z';
const referenceReadingContent = {
  ...editorTypographyContent,
  content: [
    ...(editorTypographyContent.content ?? []).slice(1, 4),
    ...(editorTypographyContent.content ?? []).filter(block => block.type === 'codeBlock'),
  ],
};
const run: AgentSnapshot['runs'][number] = {
  id: 'run',
  taskId: 'task',
  conversationId: 'chat',
  clientOperationId: 'fixture-op',
  status: 'running',
  modelId: 'fixture',
  networkEnabled: false,
  traceId: 'trace',
  createdAt: now,
};
const snapshot: AgentSnapshot = {
  schemaVersion: 1,
  sequence: 1,
  conversation: { id: 'chat', title: '知识整理', archived: false, createdAt: now, updatedAt: now },
  messages: [
    {
      id: 'user',
      runId: 'run',
      role: 'user',
      text: '请整理这些资料，保留依据和待确认修改。',
      contexts: [],
      createdAt: now,
    },
  ],
  runs: [run],
  proposals: [],
  tasks: [
    {
      id: 'task',
      runId: 'run',
      goal: '整理资料并形成带依据的建议',
      goalRevision: 1,
      delivery: 'answer',
      structured: true,
      criteria: ['提供回答'],
      progress: [
        { id: 'read', label: '阅读资料', status: 'completed' },
        { id: 'answer', label: '形成回答', status: 'in_progress' },
      ],
      status: 'active',
      modelRequests: 1,
      toolCalls: 1,
      repairCount: 0,
      updatedAt: now,
    },
  ],
  artifacts: [],
  live: { run: '' },
  responsePhases: { run: 'generating' },
  nextMessageCursor: null,
};
const events: AgentEvent[] = [];
const initialTasks = structuredClone(snapshot.tasks);
const streams = new Set<ReadableStreamDefaultController<Uint8Array>>();
const send = (type: string, payload: Record<string, unknown> = {}) => {
  const event = {
    schemaVersion: 1,
    conversationId: 'chat',
    runId: run.id,
    sequence: ++snapshot.sequence,
    type,
    payload,
  };
  if (['model_status', 'tool_status'].includes(type)) {
    run.timeline ??= [];
    const index = run.timeline.findIndex(step => step.spanId === payload.spanId);
    if (index < 0) run.timeline.push({ type, ...payload });
    else run.timeline[index] = { ...run.timeline[index], ...payload };
  }
  events.push(event);
  for (const stream of streams) stream.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`));
};
const command = (action: string, text = '') => {
  if (action === 'append') {
    snapshot.live = { ...snapshot.live, run: (snapshot.live?.run ?? '') + text };
    send('text_delta', { text });
  }
  if (action === 'replace') {
    snapshot.live = { run: text };
    send('text_replace', { text });
  }
  if (['generating', 'checking', 'repairing'].includes(action)) {
    snapshot.responsePhases = { run: action as 'generating' | 'checking' | 'repairing' };
    send('response_phase', { phase: action });
  }
  if (action === 'many-tools') {
    send('model_status', { spanId: 'model-1', modelCallIndex: 1, turnIndex: 1, status: 'completed' });
    for (let i = 0; i < 15; i++)
      send('tool_status', {
        spanId: `search-${i}`,
        turnIndex: 1,
        name: 'search_knowledge',
        status: 'completed',
        inputSummary: { query: `检索保存机制 ${i + 1}` },
        resultSummary: { itemCount: 3 },
      });
  }
  if (action === 'tool-round') {
    send('model_status', {
      spanId: 'model-1',
      modelCallIndex: 1,
      turnIndex: 1,
      status: 'completed',
      commentary: snapshot.live?.run ?? '',
    });
    send('tool_status', {
      spanId: 'search-1',
      turnIndex: 1,
      name: 'search_knowledge',
      status: 'running',
      inputSummary: { query: '保存机制' },
    });
  }
  if (action === 'tool-done') {
    send('tool_status', {
      spanId: 'search-1',
      turnIndex: 1,
      name: 'search_knowledge',
      status: 'completed',
      resultSummary: { itemCount: 3 },
    });
    send('model_status', { spanId: 'model-2', modelCallIndex: 2, turnIndex: 2, status: 'running' });
    snapshot.live = { run: '' };
    send('text_replace', { text: '' });
  }
  if (action === 'finish') {
    snapshot.messages.push({
      id: 'answer',
      runId: 'run',
      role: 'assistant',
      text: snapshot.live?.run ?? text,
      contexts: [],
      createdAt: now,
    });
    snapshot.live = {};
    snapshot.responsePhases = {};
    run.status = 'completed';
    snapshot.tasks[0]!.status = 'completed';
    send('assistant_message', { text: snapshot.messages.at(-1)!.text });
  }
  if (action === 'stop') {
    run.status = 'cancelled';
    snapshot.tasks[0]!.status = 'cancelled';
    send('run_status', { status: 'cancelled' });
  }
  if (action === 'disconnect') {
    for (const stream of streams) stream.close();
    streams.clear();
  }
  if (action === 'history') {
    snapshot.messages = Array.from({ length: 24 }, (_, i): AgentSnapshot['messages'][number] => ({
      id: `past-${i}`,
      runId: `past-run-${i}`,
      role: 'assistant' as const,
      text: `历史回答 ${i}\n\n${'这段资料说明已有结论、依据和尚未解决的问题。\n\n'.repeat(8)}`,
      contexts: [],
      createdAt: now,
    })).concat(snapshot.messages);
    snapshot.nextMessageCursor = 'past-0';
    send('history_loaded');
  }
  if (action === 'proposal') {
    snapshot.proposals = [
      {
        id: 'proposal',
        runId: 'run',
        documentId: 'doc',
        baseRevision: 1,
        digest: 'fixture',
        summary: '精简文章标题',
        status: 'pending',
        expiresAt: '2099-01-01T00:00:00Z',
        preview: {
          before: { title: '原标题', content: { type: 'doc', content: [] } },
          document: { title: '建议标题', content: { type: 'doc', content: [] } },
        },
      },
    ];
    run.status = 'waiting_confirmation';
    snapshot.tasks[0]!.status = 'waiting_confirmation';
    send('proposal');
  }
  if (action === 'blocked') {
    snapshot.tasks[0]!.status = 'blocked';
    run.status = 'failed';
    send('run_status', { status: 'failed' });
  }
  if (action === 'question') {
    run.status = 'completed';
    run.interaction = { mode: 'research' };
    snapshot.tasks[0]!.status = 'waiting_input';
    snapshot.tasks[0]!.question = {
      id: 'q1',
      prompt: '需要面向哪类读者？',
      options: [
        { id: 'beginner', label: '初学者' },
        { id: 'expert', label: '熟悉主题的读者' },
      ],
    };
    snapshot.messages.push({
      id: 'question-answer',
      runId: run.id,
      role: 'assistant',
      text: '请确认读者范围。',
      contexts: [],
      createdAt: now,
    });
    snapshot.live = {};
    send('task_updated');
  }
};
declare global {
  interface Window {
    agentFixture: {
      command: typeof command;
      posts: number;
      pages: number;
      after: number[];
      submissions: {
        mode?: string;
        text: string;
        editTargetDocumentId?: string;
        replyToTaskId?: string;
        contexts: { documentId?: string; text?: string; content?: unknown; kind: string; baseRevision?: number }[];
      }[];
    };
  }
}
window.agentFixture = { command, posts: 0, pages: 0, after: [], submissions: [] };
const fixtureQuery = new URLSearchParams(location.search);
if (fixtureQuery.has('mobile')) {
  configurePlatform({ ...getPlatform(), kind: 'mobile' });
  document.documentElement.dataset.platform = 'mobile';
  initializeMobileWindow();
}
if (fixtureQuery.has('stitch-preview')) {
  snapshot.messages[0]!.text = '结合这篇文章和我之前的笔记，总结工具调用应该怎样向用户展示。';
  run.timeline = [
    {
      type: 'tool_status',
      spanId: 'search',
      name: 'search_knowledge',
      status: 'completed',
      turnIndex: 1,
      inputSummary: { query: '工具调用与执行边界' },
      resultSummary: { itemCount: 3 },
    },
    {
      type: 'tool_status',
      spanId: 'read',
      name: 'read_document',
      status: 'completed',
      turnIndex: 1,
      resultSummary: { title: 'Agent 边界设计规范' },
    },
    {
      type: 'tool_status',
      spanId: 'context',
      name: 'read_document',
      status: 'completed',
      turnIndex: 1,
      resultSummary: { title: '阅读与卡片沉淀' },
    },
  ];
  command(
    'replace',
    '结合当前文章与知识库中的相关资料，工具调用应遵循以下原则：\n\n1. **状态显式化**：展示搜索与提取摘录的实际进度。\n2. **可验证的来源**：回答附带原文章锚点，支持定位核对。\n3. **确认型写入**：正文修改先生成差异建议，由你审阅并确认。',
  );
  command('finish');
  snapshot.tasks[0]!.structured = false;
  snapshot.tasks[0]!.progress = [];
}
const purpose = fixtureQuery.get('purpose');
if (purpose === 'blog_metadata' || purpose === 'capture_enrichment') {
  snapshot.conversation.purpose = purpose;
  snapshot.conversation.title = purpose === 'blog_metadata' ? '博客发布信息 · Pi Telemetry' : '收集卡片 · AI 处理';
  snapshot.messages[0]!.text = '内部自动指令：只回复一个 JSON 对象，不要解释。';
  snapshot.tasks[0]!.structured = false;
  snapshot.tasks[0]!.progress = [];
  if (purpose === 'capture_enrichment')
    snapshot.artifacts = [
      { id: 'draft', taskId: 'task', revision: 2, kind: 'draft', title: '收集整理结果', size: 120, createdAt: now },
    ];
}
const metadataReply = JSON.stringify({
  title: 'Pi Telemetry：看清执行步骤与结果',
  summary: '介绍步骤、关联和执行结果的记录方式。',
  slug: 'pi-telemetry',
  tags: ['Agent', '可观测性'],
});
if (fixtureQuery.has('completed')) {
  command('replace', metadataReply);
  command('finish');
}
if (new URLSearchParams(location.search).has('history')) command('history');
const slowSnapshot = new URLSearchParams(location.search).has('slow-snapshot');
if (slowSnapshot || new URLSearchParams(location.search).has('empty')) {
  snapshot.messages = [];
  snapshot.runs = [];
  snapshot.tasks = [];
  snapshot.live = {};
  snapshot.responsePhases = {};
}
const originalFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input), location.origin);
  const method = input instanceof Request ? input.method : (init?.method ?? 'GET');
  const signal = input instanceof Request ? input.signal : init?.signal;
  if (url.pathname === '/api/v1/auth/me')
    return Response.json({ userId: 'mobile-fixture-user', workspaceId: 'mobile-fixture-workspace' });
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
          models: [
            {
              id: 'fixture',
              name: fixtureQuery.has('long-model') ? 'DeepSeek-V4.1-Flash' : '测试模型',
              enabled: true,
              supportsImages: false,
            },
          ],
        },
      ],
    });
  if (url.pathname.endsWith('/events')) {
    window.agentFixture.after.push(Number(url.searchParams.get('after')));
    return new Response(
      new ReadableStream({
        start(controller) {
          streams.add(controller);
          for (const event of events.filter(event => event.sequence > Number(url.searchParams.get('after'))))
            controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`));
          signal?.addEventListener(
            'abort',
            () => {
              if (streams.delete(controller)) controller.close();
            },
            { once: true },
          );
        },
        cancel() {
          streams.clear();
        },
      }),
      { headers: { 'Content-Type': 'text/event-stream' } },
    );
  }
  if (url.pathname === '/api/v1/agent/conversations/chat/messages' && method === 'GET') {
    window.agentFixture.pages++;
    return Response.json({
      items: [
        { id: 'earliest', runId: 'older', role: 'assistant', text: '前插的历史回答', contexts: [], createdAt: now },
      ],
      runs: [],
      tasks: [],
      proposals: [],
      artifacts: [],
      nextCursor: null,
      live: {},
      responsePhases: {},
      sequence: snapshot.sequence,
    });
  }
  if (url.pathname === '/api/v1/agent/conversations/chat/messages' && method === 'POST') {
    window.agentFixture.posts++;
    const body = input instanceof Request ? await input.clone().json() : JSON.parse(String(init?.body));
    window.agentFixture.submissions.push(body);
    await new Promise(resolve => setTimeout(resolve, fixtureQuery.has('selection-race') ? 1000 : 250));
    if (slowSnapshot || new URLSearchParams(location.search).has('empty')) {
      snapshot.runs = [run];
      snapshot.tasks = initialTasks;
    }
    snapshot.messages.push({
      id: `sent-${window.agentFixture.posts}`,
      runId: 'run',
      role: 'user',
      text: body.text,
      contexts: body.contexts ?? [],
      createdAt: now,
    });
    send('user_message');
    return Response.json({ id: 'run' });
  }
  if (url.pathname === '/api/v1/agent/conversations/chat') {
    const response = Response.json(snapshot);
    if (slowSnapshot && snapshot.runs.length) {
      command('append', '传输期间的新正文');
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    return response;
  }
  if (url.pathname === '/api/v1/agent/conversations') {
    const group = url.searchParams.get('group');
    const chat = !snapshot.conversation.purpose || snapshot.conversation.purpose === 'chat';
    return Response.json({
      items: !group || (group === 'chat') === chat ? [snapshot.conversation] : [],
      nextCursor: null,
    });
  }
  if (url.pathname === '/api/v1/documents/tree')
    return Response.json({
      items: [
        { id: 'reference-a', workspaceId: 'workspace', title: '参考A', parentId: null, sortOrder: 'a', revision: 2 },
        {
          id: 'reference-b',
          workspaceId: 'workspace',
          title: '参考B',
          parentId: 'reference-a',
          sortOrder: 'b',
          revision: 4,
        },
      ],
    });
  if (url.pathname === '/api/v1/documents/reference-a' || url.pathname === '/api/v1/documents/reference-b')
    return Response.json({
      id: url.pathname.endsWith('a') ? 'reference-a' : 'reference-b',
      workspaceId: 'workspace',
      title: url.pathname.endsWith('a') ? '参考A' : '参考B',
      revision: url.pathname.endsWith('a') ? 2 : 4,
      contentSchemaVersion: 8,
      updatedAt: now,
      content: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            attrs: { blockId: 'reference-block' },
            content: [{ type: 'text', text: '冻结参考内容' }],
          },
        ],
      },
    });
  if (url.pathname.endsWith('/artifacts/draft'))
    return Response.json({
      ...snapshot.artifacts[0],
      content: JSON.stringify({
        title: '收集材料标题',
        summary: '真实材料的摘要。',
        suggestions: ['核对来源再采用'],
        limitations: null,
      }),
    });
  if (url.pathname.endsWith('/cancel')) {
    command('stop');
    return Response.json({ id: 'run' });
  }
  if (url.pathname.endsWith('/resume')) {
    const previous = structuredClone(run);
    run.id = 'run-resumed';
    run.status = 'running';
    run.resumedFrom = previous.id;
    snapshot.runs = [previous, run];
    snapshot.tasks[0]!.runId = run.id;
    snapshot.tasks[0]!.status = 'active';
    snapshot.live = { [run.id]: '' };
    snapshot.responsePhases = { [run.id]: 'generating' };
    return Response.json({ id: run.id });
  }
  if (url.pathname.endsWith('/decision')) {
    snapshot.proposals[0]!.status = 'applied';
    snapshot.tasks[0]!.status = 'active';
    run.status = 'completed';
    send('proposal');
    return Response.json(snapshot.proposals[0]);
  }
  if (url.pathname.startsWith('/api/')) return new Response(null, { status: 404 });
  return originalFetch(input, init);
};
function View() {
  const session = useAgentSessionStore();
  const documentApi = useDocumentApi();
  const [open, setOpen] = useState(true);
  const [draftText, setDraftText] = useState('未保存的当前稿事实');
  const [saved, setSaved] = useState(false);
  const currentContent = parseEditorDocument({
    type: 'doc',
    content: [{ type: 'paragraph', attrs: { blockId: 'current-block' }, content: [{ type: 'text', text: draftText }] }],
  });
  useEffect(() => session.setConversationId('chat'), []);
  const mediaSettings = fixtureQuery.has('media-settings');
  const workspaceContent = mediaSettings
    ? parseEditorDocument({
        type: 'doc',
        content: nodesFidelityContent.content?.filter(
          block => block.type === 'paragraph' || block.type === 'assetImage',
        ),
      })
    : referenceReadingContent;
  if (fixtureQuery.has('workspace'))
    return (
      <WorkspaceShell
        api={documentApi}
        documentTitle="工具调用与可验证的知识整理"
        currentDocumentId="current"
        documentRevision={3}
        saveStatus="saved"
        documentContent={workspaceContent}
        viewMode={mediaSettings ? 'edit' : 'browse'}
        onOpenDocument={async () => {}}
        editor={
          <AssetContentProvider value={nodesFidelityAssets}>
            <DocumentEditor
              content={workspaceContent}
              onChange={() => {}}
              editable={mediaSettings}
              ariaLabel="正文编辑器"
            />
          </AssetContentProvider>
        }
      />
    );
  return (
    <div className="flex min-h-screen justify-end bg-canvas">
      <main className="min-w-0 flex-1 p-4 max-md:hidden">
        <button type="button" onClick={() => setOpen(true)}>
          打开助手
        </button>
        <h1>写作工作区</h1>
        {fixtureQuery.has('contextual') ? (
          <button type="button" onClick={() => setDraftText('发送时最新的当前稿事实')}>
            更新当前稿
          </button>
        ) : null}
        <p>{'很长的文章正文。'.repeat(50)}</p>
        {fixtureQuery.has('editor') ? (
          <DocumentEditor
            documentId="current"
            content={currentContent}
            onChange={() => {}}
            onAgentSelection={(snapshot, command) =>
              startAgentSelectionCommand({
                documentId: 'current',
                title: '当前文章',
                baseRevision: saved ? 4 : 3,
                snapshot,
                command,
                prepareEdit: async () => {
                  await new Promise(resolve => setTimeout(resolve, 150));
                  setSaved(true);
                  return 4;
                },
              })
            }
          />
        ) : null}
      </main>
      <AgentPanel
        open={open}
        onClose={() => setOpen(false)}
        {...(fixtureQuery.has('contextual')
          ? {
              currentDocumentId: 'current',
              documentTitle: '当前文章',
              documentRevision: saved ? 4 : 3,
              saveStatus: saved ? ('saved' as const) : ('dirty' as const),
              prepareAgentEdit: async () => 4,
              documentContent: parseEditorDocument({
                type: 'doc',
                content: [
                  {
                    type: 'paragraph',
                    attrs: { blockId: 'current-block' },
                    content: [{ type: 'text', text: draftText }],
                  },
                ],
              }),
            }
          : {})}
      />
    </div>
  );
}
const root = createRootRoute({ component: () => <Outlet /> });
const route = createRoute({
  getParentRoute: () => root,
  path: '/tests/e2e/fixtures/agent-chat.html',
  component: () => (
    <AgentProvider>
      <View />
    </AgentProvider>
  ),
});
const router = createRouter({ routeTree: root.addChildren([route]) });
await authSession.signIn('fixture@example.test', 'fixture-only');
const fixtureQueryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={fixtureQueryClient}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
);
