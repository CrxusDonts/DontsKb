import type { ActorContext, DocumentId } from '@dontskb/shared';
import { describe, expect, it } from 'vitest';

import type {
  SearchCursor,
  SearchPort,
  SearchPortPage,
  SearchRequest,
} from '../../../../../src/modules/search/application/search-port';
import { InvalidSearchRequestError, SearchService } from '../../../../../src/modules/search/application/search-service';

const actor = {
  userId: 'user-1' as never,
  workspaceId: '00000000-0000-4000-8000-000000000001' as never,
} satisfies ActorContext;

const resultDocumentId = '00000000-0000-4000-8000-000000000002' as DocumentId;
const resultUpdatedAt = new Date('2026-09-05T00:00:00.000Z');

class RecordingSearchPort implements SearchPort {
  readonly requests: SearchRequest[] = [];

  response: SearchPortPage = {
    items: [
      {
        type: 'document',
        documentId: resultDocumentId,
        title: 'Architecture',
        snippet: 'Searchable body',
        sourceBlockId: 'body-block',
        matchedBy: 'body',
        score: 250,
        updatedAt: resultUpdatedAt,
      },
    ],
    nextCursor: null,
  };

  async search(input: SearchRequest): Promise<SearchPortPage> {
    this.requests.push(input);
    return this.response;
  }
}

function createService() {
  const port = new RecordingSearchPort();
  return { port, service: new SearchService(port) };
}

describe('SearchService', () => {
  it('normalizes the query and propagates the actor workspace with the default limit', async () => {
    const { port, service } = createService();

    await expect(service.search(actor, { query: '  Ａrchitecture  ' })).resolves.toEqual({
      items: port.response.items,
      nextCursor: null,
    });
    expect(port.requests).toEqual([
      {
        scope: 'documents',
        workspaceId: actor.workspaceId,
        query: 'Architecture',
        limit: 20,
        cursor: null,
      },
    ]);
  });

  it('binds pagination to normalized filters and rejects a changed scope', async () => {
    const { port, service } = createService();
    port.response.nextCursor = {
      score: 400,
      updatedAt: resultUpdatedAt,
      resultType: 'document',
      resultId: resultDocumentId,
    };
    const first = await service.search(actor, {
      query: 'notes',
      tag: ' ＡPI ',
      rootDocumentId: resultDocumentId,
      updatedAfter: '2026-09-01T00:00:00.000Z',
    });
    expect(port.requests[0]).toMatchObject({
      tag: 'api',
      rootDocumentId: resultDocumentId,
      updatedAfter: new Date('2026-09-01T00:00:00.000Z'),
    });
    await expect(service.search(actor, { query: 'notes', tag: 'other', cursor: first.nextCursor! })).rejects.toThrow(
      InvalidSearchRequestError,
    );
  });

  it('passes explicit scopes and binds cursors to result scope', async () => {
    const { port, service } = createService();
    port.response.nextCursor = {
      resultType: 'capture',
      resultId: resultDocumentId,
      score: 800,
      updatedAt: resultUpdatedAt,
    };
    const first = await service.search(actor, { query: '搜索', scope: 'all' });
    expect(port.requests[0]).toMatchObject({ scope: 'all' });
    expect(JSON.parse(Buffer.from(first.nextCursor!, 'base64url').toString())).toMatchObject({
      resultType: 'capture',
      resultId: resultDocumentId,
    });
    await expect(
      service.search(actor, { query: '搜索', scope: 'captures', cursor: first.nextCursor! }),
    ).rejects.toThrow(InvalidSearchRequestError);
    await expect(
      service.search(actor, { query: '搜索', scope: 'all', cursor: first.nextCursor! }),
    ).resolves.toBeDefined();
  });

  it('returns an empty page without querying the port for blank input', async () => {
    const { port, service } = createService();

    await expect(service.search(actor, { query: ' \t\n ' })).resolves.toEqual({
      items: [],
      nextCursor: null,
    });
    expect(port.requests).toEqual([]);
  });

  it('accepts up to two hundred Unicode code points after normalization', async () => {
    const { port, service } = createService();

    await service.search(actor, { query: '😀'.repeat(200), limit: 50 });

    expect(port.requests[0]).toMatchObject({
      query: '😀'.repeat(200),
      limit: 50,
    });
  });

  it.each([
    { input: { query: '😀'.repeat(201) }, label: 'query over 200 code points' },
    { input: { query: 'valid', limit: 0 }, label: 'zero limit' },
    { input: { query: 'valid', limit: 51 }, label: 'limit above 50' },
    { input: { query: 'valid', limit: 1.5 }, label: 'non-integer limit' },
  ])('rejects $label before querying the port', async ({ input }) => {
    const { port, service } = createService();

    await expect(service.search(actor, input)).rejects.toThrow(InvalidSearchRequestError);
    expect(port.requests).toEqual([]);
  });

  it('strictly decodes a valid cursor and encodes the next cursor returned by the port', async () => {
    const { port, service } = createService();
    const cursor = {
      score: 800,
      updatedAt: resultUpdatedAt,
      resultType: 'document',
      resultId: resultDocumentId,
    } satisfies SearchCursor;
    const nextCursor = {
      score: 400,
      updatedAt: new Date('2026-09-04T23:00:00.000Z'),
      resultType: 'document',
      resultId: '00000000-0000-4000-8000-000000000003',
    } satisfies SearchCursor;
    port.response = { ...port.response, nextCursor };

    port.response = { ...port.response, nextCursor: cursor };
    const first = await service.search(actor, { query: 'Architecture' });
    port.response = { ...port.response, nextCursor };
    const second = await service.search(actor, { query: 'Architecture', cursor: first.nextCursor! });
    expect(second.items).toEqual(port.response.items);
    expect(port.requests[1]?.cursor).toMatchObject(cursor);
    expect(second.nextCursor).not.toBeNull();
  });

  it.each([
    'not+base64url',
    Buffer.from('not json', 'utf8').toString('base64url'),
    Buffer.from(
      JSON.stringify({
        score: 800,
        updatedAt: resultUpdatedAt.toISOString(),
        resultType: 'document',
        resultId: resultDocumentId,
        extra: true,
      }),
      'utf8',
    ).toString('base64url'),
    Buffer.from(
      JSON.stringify({
        score: '800',
        updatedAt: resultUpdatedAt.toISOString(),
        resultType: 'document',
        resultId: resultDocumentId,
      }),
      'utf8',
    ).toString('base64url'),
    Buffer.from(
      JSON.stringify({
        score: 1001,
        updatedAt: resultUpdatedAt.toISOString(),
        resultType: 'document',
        resultId: resultDocumentId,
      }),
      'utf8',
    ).toString('base64url'),
    Buffer.from(
      JSON.stringify({
        score: 800,
        updatedAt: '2026-09-05',
        resultType: 'document',
        resultId: resultDocumentId,
      }),
      'utf8',
    ).toString('base64url'),
    Buffer.from(
      JSON.stringify({
        score: 800,
        updatedAt: resultUpdatedAt.toISOString(),
        resultType: 'document',
        resultId: 'not-a-uuid',
      }),
      'utf8',
    ).toString('base64url'),
  ])('rejects a malformed opaque cursor before querying the port', async cursor => {
    const { port, service } = createService();

    await expect(service.search(actor, { query: 'Architecture', cursor })).rejects.toThrow(InvalidSearchRequestError);
    expect(port.requests).toEqual([]);
  });
});
