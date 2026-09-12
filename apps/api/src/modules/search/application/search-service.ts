import { createHash } from 'node:crypto';
import type { ActorContext } from '@dontskb/shared';

import type { DocumentSearchResult, SearchPage, SearchScope } from '../domain/search-result';
import type { SearchCursor, SearchPort } from './search-port';

export const defaultSearchLimit = 20;
export const maxSearchLimit = 50;
export const maxSearchQueryCodePoints = 200;

const cursorKeys = ['resultId', 'resultType', 'score', 'updatedAt'];
const base64UrlPattern = /^[A-Za-z0-9_-]+$/;
const documentIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class InvalidSearchRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidSearchRequestError';
  }
}

export type SearchInput = {
  scope?: SearchScope;
  query: string;
  tag?: string;
  rootDocumentId?: string;
  updatedAfter?: string;
  cursor?: string;
  limit?: number;
};

function invalidCursor(): InvalidSearchRequestError {
  return new InvalidSearchRequestError('The search cursor is invalid.');
}

export function normalizeSearchQuery(query: string): string {
  return query.trim().normalize('NFKC');
}

export function decodeSearchCursor(rawCursor: string): SearchCursor {
  if (rawCursor.length === 0 || rawCursor.length > 1024 || !base64UrlPattern.test(rawCursor)) {
    throw invalidCursor();
  }

  let value: unknown;
  try {
    const bytes = Buffer.from(rawCursor, 'base64url');
    if (bytes.toString('base64url') !== rawCursor) {
      throw invalidCursor();
    }
    value = JSON.parse(bytes.toString('utf8')) as unknown;
  } catch {
    throw invalidCursor();
  }

  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw invalidCursor();
  }
  const record = value as Record<string, unknown>;
  if (
    Object.keys(record)
      .filter(key => key !== 'scope')
      .sort()
      .join(',') !== cursorKeys.join(',') ||
    (record.scope !== undefined && (typeof record.scope !== 'string' || !/^[a-f0-9]{64}$/.test(record.scope)))
  ) {
    throw invalidCursor();
  }
  if (typeof record.score !== 'number' || !Number.isFinite(record.score) || record.score < 0 || record.score > 1000) {
    throw invalidCursor();
  }
  if (typeof record.updatedAt !== 'string') {
    throw invalidCursor();
  }
  const updatedAt = new Date(record.updatedAt);
  if (Number.isNaN(updatedAt.getTime()) || updatedAt.toISOString() !== record.updatedAt) {
    throw invalidCursor();
  }
  if (
    typeof record.resultId !== 'string' ||
    !documentIdPattern.test(record.resultId) ||
    (record.resultType !== 'capture' && record.resultType !== 'document')
  ) {
    throw invalidCursor();
  }

  return {
    ...(record.scope === undefined ? {} : { scope: record.scope as string }),
    score: record.score,
    updatedAt,
    resultType: record.resultType,
    resultId: record.resultId,
  };
}

export function encodeSearchCursor(cursor: SearchCursor): string {
  return Buffer.from(
    JSON.stringify({
      ...(cursor.scope === undefined ? {} : { scope: cursor.scope }),
      score: cursor.score,
      updatedAt: cursor.updatedAt.toISOString(),
      resultType: cursor.resultType,
      resultId: cursor.resultId,
    }),
    'utf8',
  ).toString('base64url');
}

export class SearchService {
  constructor(private readonly searchPort: SearchPort) {}

  search(actor: ActorContext, input: SearchInput & { scope?: 'documents' }): Promise<SearchPage<DocumentSearchResult>>;
  search(actor: ActorContext, input: SearchInput): Promise<SearchPage>;
  async search(actor: ActorContext, input: SearchInput): Promise<SearchPage> {
    const resultScope = input.scope ?? 'documents';
    if (!['documents', 'captures', 'all'].includes(resultScope))
      throw new InvalidSearchRequestError('The search scope is invalid.');
    const query = normalizeSearchQuery(input.query);
    if ([...query].length > maxSearchQueryCodePoints) {
      throw new InvalidSearchRequestError(
        `Search queries may contain at most ${maxSearchQueryCodePoints} Unicode code points.`,
      );
    }

    const limit = input.limit ?? defaultSearchLimit;
    if (!Number.isInteger(limit) || limit < 1 || limit > maxSearchLimit) {
      throw new InvalidSearchRequestError(`Search limits must be integers between 1 and ${maxSearchLimit}.`);
    }
    const tag = input.tag?.trim().normalize('NFKC').toLocaleLowerCase();
    const updatedAfter = input.updatedAfter === undefined ? undefined : new Date(input.updatedAfter);
    if (
      (tag !== undefined && (tag.length === 0 || [...tag].length > 100)) ||
      (input.rootDocumentId !== undefined && !documentIdPattern.test(input.rootDocumentId)) ||
      (updatedAfter !== undefined && Number.isNaN(updatedAfter.getTime()))
    ) {
      throw new InvalidSearchRequestError('The search filters are invalid.');
    }
    const scope = createHash('sha256')
      .update(
        JSON.stringify([
          actor.workspaceId,
          resultScope,
          query.toLocaleLowerCase(),
          tag ?? null,
          input.rootDocumentId ?? null,
          updatedAfter?.toISOString() ?? null,
        ]),
      )
      .digest('hex');
    const cursor = input.cursor === undefined ? null : decodeSearchCursor(input.cursor);

    if (cursor !== null && cursor.scope !== scope) {
      throw new InvalidSearchRequestError('The search cursor does not match these filters.');
    }
    if (query.length === 0) {
      return { items: [], nextCursor: null };
    }

    const page = await this.searchPort.search({
      ...(tag === undefined ? {} : { tag }),
      ...(input.rootDocumentId === undefined ? {} : { rootDocumentId: input.rootDocumentId }),
      ...(updatedAfter === undefined ? {} : { updatedAfter }),
      scope: resultScope,
      workspaceId: actor.workspaceId,
      query,
      limit,
      cursor:
        cursor === null
          ? null
          : {
              score: cursor.score,
              updatedAt: cursor.updatedAt,
              resultType: cursor.resultType,
              resultId: cursor.resultId,
            },
    });
    return {
      items: page.items,
      nextCursor: page.nextCursor === null ? null : encodeSearchCursor({ ...page.nextCursor, scope }),
    };
  }
}
