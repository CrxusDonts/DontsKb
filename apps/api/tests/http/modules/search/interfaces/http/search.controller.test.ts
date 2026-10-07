import type { ActorContext, DocumentId } from '@dontskb/shared';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CaptureSourceHostnameUpgradeRequiredError } from '../../../../../../src/modules/search/application/search-port';
import { ACTOR_CONTEXT } from '../../../../../../src/modules/identity/identity.tokens';
import type {
  SearchPort,
  SearchPortPage,
  SearchRequest,
} from '../../../../../../src/modules/search/application/search-port';
import { SEARCH_PORT, SearchModule } from '../../../../../../src/modules/search/search.module';
import { listenTestHttpApp } from '../../../../../support/http-testing';

const actor = {
  userId: 'search-user' as never,
  workspaceId: '00000000-0000-4000-8000-000000000001' as never,
} satisfies ActorContext;

const documentId = '00000000-0000-4000-8000-000000000002' as DocumentId;
const updatedAt = new Date('2026-09-05T04:00:00.000Z');

class RecordingSearchPort implements SearchPort {
  readonly requests: SearchRequest[] = [];

  response: SearchPortPage = {
    items: [
      {
        type: 'document',
        documentId,
        title: 'Architecture',
        snippet: 'Architecture search result',
        sourceBlockId: 'architecture-block',
        matchedBy: 'title',
        score: 1000,
        updatedAt,
      },
    ],
    nextCursor: {
      resultType: 'document',
      resultId: documentId,
      score: 1000,
      updatedAt,
    },
  };

  async search(input: SearchRequest): Promise<SearchPortPage> {
    this.requests.push(input);
    return this.response;
  }
}

describe('SearchController', () => {
  let app: INestApplication;
  let port: RecordingSearchPort;

  beforeEach(async () => {
    port = new RecordingSearchPort();
    const module = await Test.createTestingModule({ imports: [SearchModule] })
      .overrideProvider(SEARCH_PORT)
      .useValue(port)
      .overrideProvider(ACTOR_CONTEXT)
      .useValue(actor)
      .compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    await listenTestHttpApp(app);
  });

  afterEach(async () => {
    await app?.close();
  });

  it('returns 503 without partial results when hostname upgrade is unverified', async () => {
    vi.spyOn(port, 'search').mockRejectedValue(new CaptureSourceHostnameUpgradeRequiredError());
    const response = await request(app.getHttpServer())
      .get('/api/v1/search')
      .query({ q: 'example', scope: 'captures' })
      .expect(503);
    expect(response.body).not.toHaveProperty('items');
  });

  it('returns ranked result DTOs and propagates normalized query parameters', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/search')
      .query({ q: '  Ａrchitecture  ', limit: '1' })
      .expect(200);

    expect(response.body).toEqual({
      items: [
        {
          type: 'document',
          documentId,
          title: 'Architecture',
          snippet: 'Architecture search result',
          sourceBlockId: 'architecture-block',
          matchedBy: 'title',
          score: 1000,
          updatedAt: '2026-09-05T04:00:00.000Z',
        },
      ],
      nextCursor: expect.any(String),
    });
    expect(port.requests).toEqual([
      {
        scope: 'documents',
        workspaceId: actor.workspaceId,
        query: 'Architecture',
        limit: 1,
        cursor: null,
      },
    ]);

    await request(app.getHttpServer())
      .get('/api/v1/search')
      .query({ q: 'architecture', cursor: response.body.nextCursor })
      .expect(200);
    expect(port.requests[1]?.cursor).toEqual({ resultType: 'document', resultId: documentId, score: 1000, updatedAt });
  });

  it('serializes discriminated capture results and rejects invalid scope', async () => {
    port.response = {
      items: [
        {
          type: 'capture',
          captureId: documentId,
          kind: 'link',
          title: 'Capture',
          snippet: 'safe',
          sourceUrl: 'https://example.test',
          matchedBy: 'raw',
          score: 200,
          updatedAt,
        },
      ],
      nextCursor: null,
    };
    const response = await request(app.getHttpServer())
      .get('/api/v1/search')
      .query({ q: 'Capture', scope: 'captures' })
      .expect(200);
    expect(response.body.items).toMatchObject([
      { type: 'capture', captureId: documentId, kind: 'link', updatedAt: updatedAt.toISOString() },
    ]);
    expect(port.requests.at(-1)).toMatchObject({ scope: 'captures' });
    await request(app.getHttpServer()).get('/api/v1/search').query({ q: 'Capture', scope: 'invalid' }).expect(400);
  });

  it('accepts combined filters and reports cursor scope mismatch as a validation error', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/search')
      .query({ q: 'architecture', tag: ' ＡPI ', rootDocumentId: documentId, updatedAfter: '2026-09-01T00:00:00.000Z' })
      .expect(200);
    expect(port.requests.at(-1)).toMatchObject({
      tag: 'api',
      rootDocumentId: documentId,
      updatedAfter: new Date('2026-09-01T00:00:00.000Z'),
    });
    await request(app.getHttpServer())
      .get('/api/v1/search')
      .query({ q: 'architecture', tag: 'other', cursor: response.body.nextCursor })
      .expect(400)
      .expect('Content-Type', /application\/problem\+json/);
  });

  it('returns an empty page without touching the port for blank q', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/search')
      .query({ q: '   ' })
      .expect(200)
      .expect({ items: [], nextCursor: null });

    expect(port.requests).toEqual([]);
  });

  it.each([
    { query: {}, label: 'missing q' },
    { query: { q: 'valid', unexpected: 'true' }, label: 'unknown parameter' },
    { query: { q: 'valid', limit: '0' }, label: 'zero limit' },
    { query: { q: 'valid', limit: '51' }, label: 'limit above fifty' },
    { query: { q: 'valid', limit: '1.5' }, label: 'fractional limit' },
    { query: { q: 'valid', cursor: 'not+base64url' }, label: 'invalid cursor' },
    { query: { q: '😀'.repeat(201) }, label: 'query over two hundred code points' },
  ])('rejects $label as RFC9457 problem details', async ({ query }) => {
    await request(app.getHttpServer())
      .get('/api/v1/search')
      .query(query)
      .expect(400)
      .expect('content-type', /application\/problem\+json/)
      .expect(({ body }) =>
        expect(body).toMatchObject({
          status: 400,
          code: 'INVALID_REQUEST',
        }),
      );

    expect(port.requests).toEqual([]);
  });
});
