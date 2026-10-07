import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CaptureEnrichmentService } from '../../../../../../src/modules/captures/application/capture-enrichment-service';
import { CaptureEnrichmentController } from '../../../../../../src/modules/captures/interfaces/http/capture-enrichment.controller';
import { CaptureProblemDetailsFilter } from '../../../../../../src/modules/captures/interfaces/http/capture-problem-details.filter';
import {
  testActor,
  installTestAuth,
  listenTestHttpApp,
  requestActorProvider,
} from '../../../../../support/http-testing';
let app: INestApplication;
const service = { get: vi.fn(), retry: vi.fn() };
beforeEach(async () => {
  service.get.mockReset().mockResolvedValue(null);
  service.retry.mockReset().mockResolvedValue({ status: 'pending' });
  const module = await Test.createTestingModule({
    controllers: [CaptureEnrichmentController],
    providers: [
      CaptureProblemDetailsFilter,
      requestActorProvider(),
      { provide: CaptureEnrichmentService, useValue: service },
    ],
  }).compile();
  app = module.createNestApplication();
  installTestAuth(app, testActor);
  await listenTestHttpApp(app);
});
afterEach(async () => {
  await app.close();
});
it('represents historical unprocessed cards explicitly and requires authentication', async () => {
  const path = '/api/v1/captures/00000000-0000-4000-8000-000000000020/enrichment';
  await request(app.getHttpServer()).get(path).expect(401);
  const response = await request(app.getHttpServer()).get(path).set('Authorization', 'Bearer test-access').expect(200);
  expect(response.body).toEqual({ enrichment: null });
});
it('uses the current server-verified session for retry, never a client-supplied credential', async () => {
  const id = '00000000-0000-4000-8000-000000000020',
    operation = '00000000-0000-4000-8000-000000000021';
  await request(app.getHttpServer())
    .post(`/api/v1/captures/${id}/enrichment/retry`)
    .set('Authorization', 'Bearer test-access')
    .send({ clientOperationId: operation })
    .expect(200);
  expect(service.retry).toHaveBeenCalledWith(testActor, id, '00000000-0000-4000-8000-000000000005', {
    clientOperationId: operation,
  });
});
