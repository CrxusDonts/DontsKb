import { randomUUID } from 'node:crypto';
import type { ActorContext } from '@dontskb/shared';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AgentConversationService } from '../../../../../../src/modules/agent/application/agent-conversation-service';
import { AgentService } from '../../../../../../src/modules/agent/application/agent-service';
import { AgentController } from '../../../../../../src/modules/agent/interfaces/http/agent.controller';
import { ACTOR_CONTEXT } from '../../../../../../src/modules/identity/identity.tokens';
import { listenTestHttpApp } from '../../../../../support/http-testing';

const actor = { userId: randomUUID(), workspaceId: randomUUID() } as ActorContext;
const id = randomUUID();
const before = randomUUID();
let app: INestApplication;
const create = vi.fn().mockResolvedValue({ id });
const list = vi.fn().mockResolvedValue({ items: [], nextCursor: null });
const page = vi.fn().mockResolvedValue({ items: [], nextCursor: null });
const send = vi.fn().mockResolvedValue({ id: randomUUID(), networkEnabled: true });
const taskArtifact = vi.fn().mockResolvedValue({
  id: randomUUID(),
  taskId: randomUUID(),
  revision: 2,
  kind: 'note',
  title: '材料',
  content: '正文',
  size: 2,
  createdAt: new Date().toISOString(),
});
beforeEach(async () => {
  vi.clearAllMocks();
  const module = await Test.createTestingModule({
    controllers: [AgentController],
    providers: [
      { provide: AgentService, useValue: { send, taskArtifact } },
      { provide: AgentConversationService, useValue: { messagePage: page, create, list } },
      { provide: ACTOR_CONTEXT, useValue: actor },
    ],
  }).compile();
  app = module.createNestApplication();
  app.use((req: { authSessionId: string }, _res: unknown, next: () => void) => {
    req.authSessionId = 'test-session';
    next();
  });
  await listenTestHttpApp(app);
});
afterEach(async () => app.close());
it('passes the authenticated actor and default or explicit seek window', async () => {
  await request(app.getHttpServer())
    .get(`/agent/conversations/${id}/messages`)
    .expect(200, { items: [], nextCursor: null });
  expect(page).toHaveBeenLastCalledWith(actor, id, undefined, 30);
  await request(app.getHttpServer())
    .get(`/agent/conversations/${id}/messages`)
    .query({ before, limit: 100 })
    .expect(200);
  expect(page).toHaveBeenLastCalledWith(actor, id, before, 100);
});
it.each([
  'before=bad',
  'limit=0',
  'limit=101',
  'limit=1.5',
  'limit=1e1',
  'limit=01',
  'limit=',
  'limit=30&limit=31',
  'offset=30',
])('rejects malformed pagination %s', async query => {
  await request(app.getHttpServer()).get(`/agent/conversations/${id}/messages?${query}`).expect(400);
  expect(page).not.toHaveBeenCalled();
});
it('returns malformed Agent input as Problem Details', async () => {
  const response = await request(app.getHttpServer())
    .get(`/agent/conversations/${id}/messages?limit=0`)
    .expect('Content-Type', /application\/problem\+json/)
    .expect(400);

  expect(response.body).toMatchObject({
    type: 'https://dontskb.local/problems/invalid-agent-request',
    title: 'Invalid Agent request',
    status: 400,
    code: 'INVALID_AGENT_REQUEST',
  });
});
it('accepts automatic network selection and rejects client network overrides', async () => {
  const body = { clientOperationId: randomUUID(), text: 'Search recent facts', contexts: [] };
  await request(app.getHttpServer()).post(`/agent/conversations/${id}/messages`).send(body).expect(200);
  expect(send).toHaveBeenCalledWith(actor, 'test-session', id, body);
  send.mockClear();
  await request(app.getHttpServer())
    .post(`/agent/conversations/${id}/messages`)
    .send({ ...body, networkEnabled: false })
    .expect(400);
  expect(send).not.toHaveBeenCalled();
});

it('accepts an explicit refinement ID but rejects forged internal context bindings', async () => {
  const body = { clientOperationId: randomUUID(), text: '再精简结尾', contexts: [], refineProposalId: randomUUID() };
  await request(app.getHttpServer()).post(`/agent/conversations/${id}/messages`).send(body).expect(200);
  expect(send).toHaveBeenCalledWith(actor, 'test-session', id, body);
  send.mockClear();
  await request(app.getHttpServer())
    .post(`/agent/conversations/${id}/messages`)
    .send({ ...body, contexts: [{ kind: 'draft', documentId: randomUUID(), proposalId: body.refineProposalId }] })
    .expect(400);
  expect(send).not.toHaveBeenCalled();
});

it('reads one authorized artifact revision through the scoped task route', async () => {
  const taskId = randomUUID();
  const artifactId = randomUUID();
  await request(app.getHttpServer())
    .get(`/agent/conversations/${id}/tasks/${taskId}/artifacts/${artifactId}?revision=2`)
    .expect(200);
  expect(taskArtifact).toHaveBeenCalledWith(actor, id, taskId, artifactId, 2);
  await request(app.getHttpServer())
    .get(`/agent/conversations/${id}/tasks/${taskId}/artifacts/${artifactId}?revision=0`)
    .expect(400);
});

it('accepts only public purposes and preserves default chat creation', async () => {
  const clientOperationId = randomUUID();
  await request(app.getHttpServer()).post('/agent/conversations').send({ clientOperationId }).expect(200);
  expect(create).toHaveBeenLastCalledWith(actor, clientOperationId, '新对话', 'chat');
  await request(app.getHttpServer())
    .post('/agent/conversations')
    .send({ clientOperationId, title: '整理', purpose: 'blog_metadata' })
    .expect(200);
  expect(create).toHaveBeenLastCalledWith(actor, clientOperationId, '整理', 'blog_metadata');
});
it.each(['capture_enrichment', 'unknown', '', null])('rejects unsupported public purpose %s', async purpose => {
  await request(app.getHttpServer())
    .post('/agent/conversations')
    .send({ clientOperationId: randomUUID(), purpose })
    .expect(400);
  expect(create).not.toHaveBeenCalled();
});
it('passes the selected history group and leaves omitted group compatible', async () => {
  await request(app.getHttpServer()).get('/agent/conversations').expect(200);
  expect(list).toHaveBeenLastCalledWith(actor, '', false, undefined, undefined);
  await request(app.getHttpServer()).get('/agent/conversations').query({ group: 'tasks', query: '整理' }).expect(200);
  expect(list).toHaveBeenLastCalledWith(actor, '整理', false, undefined, 'tasks');
});
it.each(['unknown', '', 'chat&group=tasks'])('rejects invalid history group %s', async group => {
  await request(app.getHttpServer()).get(`/agent/conversations?group=${group}`).expect(400);
  expect(list).not.toHaveBeenCalled();
});

it.each(['edit', 'auto'])(
  'forwards explicit %s mode, target and exact selection ranges while rejecting malformed ranges and mixed continuation identities',
  async mode => {
    const documentId = randomUUID();
    const body = {
      clientOperationId: randomUUID(),
      text: '精简选区',
      mode,
      editTargetDocumentId: documentId,
      contexts: [
        {
          kind: 'selection',
          documentId,
          baseRevision: 1,
          selectionRanges: [{ blockId: 'a', from: 1, to: 3, selectedText: '重复' }],
        },
      ],
    };
    await request(app.getHttpServer()).post(`/agent/conversations/${id}/messages`).send(body).expect(200);
    expect(send).toHaveBeenCalledWith(actor, 'test-session', id, body);
    await request(app.getHttpServer())
      .post(`/agent/conversations/${id}/messages`)
      .send({
        ...body,
        contexts: [{ ...body.contexts[0], selectionRanges: [{ blockId: 'a', from: -1, to: 3, selectedText: '重复' }] }],
      })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/agent/conversations/${id}/messages`)
      .send({ ...body, refineProposalId: randomUUID(), replyToTaskId: randomUUID() })
      .expect(400);
  },
);
