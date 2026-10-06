import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CaptureWorkflowService } from '../../../../../../src/modules/captures/application/capture-workflow-service';
import type { CaptureWorkflowPort } from '../../../../../../src/modules/captures/application/capture-workflow-port';
import { CaptureSuggestionService } from '../../../../../../src/modules/captures/application/capture-suggestion-service';
import { CaptureRevisionConflictError } from '../../../../../../src/modules/captures/application/capture-service';
import { CaptureWorkflowController } from '../../../../../../src/modules/captures/interfaces/http/capture-workflow.controller';
import { CaptureController } from '../../../../../../src/modules/captures/interfaces/http/capture.controller';
import { CaptureService } from '../../../../../../src/modules/captures/application/capture-service';
import { CaptureDocumentService } from '../../../../../../src/modules/captures/application/capture-document-service';
import {
  testActor as actor,
  installTestAuth,
  listenTestHttpApp,
  requestActorProvider,
} from '../../../../../support/http-testing';
describe('capture workflow public HTTP contract', () => {
  let app: INestApplication;
  const batch = vi.fn();
  const mergeCommit = vi.fn();
  const get = vi.fn();
  const items = [{ id: randomUUID(), baseRevision: 1 }];
  const clientOperationId = randomUUID();
  beforeEach(async () => {
    batch.mockReset().mockResolvedValue({
      clientOperationId,
      items: [{ id: items[0]!.id, revision: 2, organizationState: 'archived' }],
    });
    const module = await Test.createTestingModule({
      controllers: [CaptureWorkflowController, CaptureController],
      providers: [
        requestActorProvider(),
        {
          provide: CaptureWorkflowService,
          useValue: new CaptureWorkflowService({ batch, mergeCommit } as unknown as CaptureWorkflowPort),
        },
        { provide: CaptureSuggestionService, useValue: { get } },
        { provide: CaptureService, useValue: {} },
        { provide: CaptureDocumentService, useValue: {} },
      ],
    }).compile();
    app = module.createNestApplication();
    installTestAuth(app, actor);
    await listenTestHttpApp(app);
  });
  afterEach(async () => {
    await app.close();
  });
  it('maps strict version-bound batch payloads and conflicts, rejects missing authorization', async () => {
    const body = { clientOperationId, items, action: 'archive' };
    await request(app.getHttpServer()).post('/api/v1/captures/batch').send(body).expect(401);
    await request(app.getHttpServer())
      .post('/api/v1/captures/batch')
      .set('Authorization', 'Bearer test-access')
      .send({ ...body, items: [...items, ...items] })
      .expect(400);
    expect(batch).not.toHaveBeenCalled();
    await request(app.getHttpServer())
      .post('/api/v1/captures/batch')
      .set('Authorization', 'Bearer test-access')
      .send(body)
      .expect(200);
    expect(batch).toHaveBeenCalledWith(actor, body);
    batch.mockRejectedValue(new CaptureRevisionConflictError());
    await request(app.getHttpServer())
      .post('/api/v1/captures/batch')
      .set('Authorization', 'Bearer test-access')
      .send(body)
      .expect(409)
      .expect('content-type', /application\/problem\+json/);
  });
  it('routes static workflow resources ahead of card details and binds confirms to digest', async () => {
    get.mockResolvedValue({ clientOperationId, status: 'running', markdown: null });
    await request(app.getHttpServer())
      .get(`/api/v1/captures/organization-suggestions/${clientOperationId}`)
      .set('Authorization', 'Bearer test-access')
      .expect(200);
    expect(get).toHaveBeenCalledWith(actor, clientOperationId);
    await request(app.getHttpServer())
      .post('/api/v1/captures/merge-confirm')
      .set('Authorization', 'Bearer test-access')
      .send({ clientOperationId, digest: 'bad' })
      .expect(400);
  });
});
