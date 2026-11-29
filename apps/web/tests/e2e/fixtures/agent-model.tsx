import type { BackendComponents } from '@dontskb/api-client';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { sessionStorageKey } from '../../../src/features/auth/auth-storage';
import { configurePlatform } from '../../../src/platform/runtime';
import '../../../src/styles/tailwind.css';
import '../../../src/styles/base.css';

type Schemas = BackendComponents['schemas'];
type Mode = 'normal' | 'pending' | 'lost' | 'offline' | 'rejected';
const origin = 'http://agent-model-control-fixture.invalid';
const storage = new Map<string, string>();
storage.set(
  sessionStorageKey(origin),
  JSON.stringify({
    protocol: 'opaque-bearer-v1',
    origin,
    token: 'fixture-only',
    sessionId: 'fixture-only',
    expiresAt: '2099-01-01T00:00:00Z',
    user: { id: 'agent-model-fixture', username: 'fixture' },
  }),
);
const profiles = ['Deepseek-flash', '测试模型 B', '同名模型', '同名模型', '同名模型'].map((name, index) => ({
  id: `model-${index}`,
  revision: 1,
  configurationVersionId: `version-${index}`,
  name,
  modelName: `fixture-${index}`,
  enabled: true,
  archived: false,
  providerId: index === 3 ? 'provider-b' : 'provider-a',
}));
let choice: Schemas['AgentConversationModel'] | null = null;
let mode: Mode = 'normal';
let release: (() => void) | undefined;
let notify = () => {};
const messages: Schemas['AgentPostMessageRequest'][] = [];
let skillRequests = 0;
let releaseSkills: (() => void) | undefined;
const requests: Schemas['AgentConversationModelMutation'][] = [];
const receipts = new Map<string, Schemas['AgentConversationModel']>();
function response(data: unknown, status = 200, code = 'success') {
  return new Response(JSON.stringify({ code, desc: code, data }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
const transport: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const path = new URL(request.url).pathname;
  if (path === '/api/v1/agent/model-providers')
    return response({
      revision: 1,
      items: [
        {
          id: 'provider-a',
          name: '测试服务商',
          apiStyle: 'responses',
          baseUrl: 'https://example.test/v1',
          hasApiKey: true,
          revision: 1,
          useProxy: false,
          archived: false,
        },
        {
          id: 'provider-b',
          name: '另一服务商',
          apiStyle: 'responses',
          baseUrl: 'https://other.test/v1',
          hasApiKey: true,
          revision: 1,
          useProxy: false,
          archived: false,
        },
      ],
    });
  if (path === '/api/v1/agent/model-profiles')
    return response({
      revision: 1,
      defaultSource: 'personal',
      defaultProfileId: 'model-0',
      items: profiles,
      nextCursor: null,
    });
  if (path === '/api/v1/agent/conversations') return response([]);
  if (path.endsWith('/skills')) {
    skillRequests += 1;
    notify();
    if (new URLSearchParams(location.search).has('holdSkills')) {
      await new Promise<void>(resolve => {
        releaseSkills = resolve;
      });
    }
    return response([
      {
        id: 'skill-a',
        name: 'weekly-report',
        description: '周报',
        enabled: true,
        builtin: false,
        sourceKind: 'manual',
        revision: 1,
        fileCount: 0,
        files: [],
      },
    ]);
  }
  if (path.endsWith('/messages') && request.method === 'POST') {
    const body = (await request.json()) as Schemas['AgentPostMessageRequest'];
    messages.push(body);
    notify();
    const now = new Date().toISOString();
    return response({
      sequence: 2,
      resolution: 'task_created',
      userMessage: {
        id: 'message-1',
        operationId: body.operationId,
        role: 'user',
        kind: 'user_input',
        content: body.content,
        conversationId: 'fixture-conversation',
        linkedTaskId: 'task-1',
        references: [],
        createdAt: now,
      },
      assistantMessage: null,
      task: {
        id: 'task-1',
        conversationId: 'fixture-conversation',
        goal: body.content ?? '',
        goalRevision: 1,
        status: 'queued',
        modelId: 'model-0',
        modelRequests: 0,
        activeMillis: 0,
        toolCalls: 0,
        materials: [],
        proposals: [],
        deliveries: [],
        triggerMessageId: 'message-1',
        createdAt: now,
        updatedAt: now,
      },
    });
  }
  if (path.endsWith('/model')) {
    if (request.method === 'GET') return response(choice);
    const body = (await request.json()) as Schemas['AgentConversationModelMutation'];
    requests.push(body);
    notify();
    if (mode === 'offline') throw new TypeError('Synthetic offline');
    if (mode === 'rejected') return response(null, 409, 'revision_conflict');
    if (mode === 'pending')
      await new Promise<void>(resolve => {
        release = resolve;
      });
    let receipt = receipts.get(body.operationId);
    if (!receipt) {
      if ((choice?.revision ?? 0) !== body.baseSelectionRevision) return response(null, 409, 'revision_conflict');
      receipt = { revision: (choice?.revision ?? 0) + 1, selection: body.selection };
      choice = receipt;
      receipts.set(body.operationId, receipt);
      if (mode === 'lost') throw new TypeError('Synthetic lost response');
    }
    return response(receipt);
  }
  if (path.endsWith('/snapshot'))
    return response({
      conversation: { id: path.split('/conversations/')[1]?.split('/')[0], title: '新对话' },
      sequence: 1,
      messages: [],
      references: [],
      tasks: [],
    });
  if (path.endsWith('/events'))
    return new Response(
      new ReadableStream({
        start(controller) {
          request.signal.addEventListener('abort', () => controller.close(), { once: true });
        },
      }),
      { headers: { 'Content-Type': 'text/event-stream' } },
    );
  throw new Error('Unexpected fixture request');
};
configurePlatform({
  kind: 'web',
  apiOrigin: origin,
  fetch: transport,
  storage: {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => {
      storage.set(key, value);
    },
    removeItem: key => {
      storage.delete(key);
    },
  },
});
const { AppProviders } = await import('../../../src/app/providers');
const { usePersonalAgent } = await import('../../../src/features/personal-agent/runtime/use-personal-agent');
const { AgentConversation } = await import('../../../src/features/personal-agent/conversation/agent-conversation');
function Fixture() {
  const [, refresh] = useState(0);
  const [conversation, setConversation] = useState('fixture-conversation');
  notify = () => refresh(value => value + 1);
  const agent = usePersonalAgent(conversation);
  const same = requests.length > 1 && JSON.stringify(requests.at(-1)) === JSON.stringify(requests.at(-2));
  return (
    <main className="mx-auto flex h-dvh max-w-[860px] flex-col bg-kb-surface text-kb-fg">
      <header className="flex flex-wrap items-center gap-3 border-b border-kb-line p-3 text-xs">
        <select aria-label="模拟会话" value={conversation} onChange={event => setConversation(event.target.value)}>
          <option value="fixture-conversation">会话 A</option>
          <option value="fixture-other">会话 B</option>
        </select>
        <label>
          隔离网络场景{' '}
          <select
            aria-label="模拟网络状态"
            value={mode}
            onChange={event => {
              mode = event.target.value as Mode;
              refresh(value => value + 1);
            }}
          >
            <option value="normal">正常切换</option>
            <option value="pending">延迟响应</option>
            <option value="lost">回执丢失一次</option>
            <option value="offline">离线失败</option>
            <option value="rejected">明确拒绝</option>
          </select>
        </label>
        <button type="button" onClick={() => release?.()}>
          完成延迟响应
        </button>
        <button type="button" onClick={() => releaseSkills?.()}>
          完成技能目录读取
        </button>
        <output aria-label="技能请求次数">{skillRequests}</output>
        <output aria-label="消息请求次数">{messages.length}</output>
        <output aria-label="消息绑定的技能">{messages.at(-1)?.skillIds?.join(', ')}</output>
        <output aria-label="消息绑定的模型修订">{messages.at(-1)?.expectedSelectionRevision}</output>
        <output aria-label="切换请求次数">{requests.length}</output>
        <output aria-label="末两次请求相同">{same ? '相同' : '不同'}</output>
        <span>无真实模型或业务写入</span>
      </header>
      <AgentConversation agent={agent} />
    </main>
  );
}
createRoot(document.getElementById('root')!).render(
  <AppProviders>
    <Fixture />
  </AppProviders>,
);
