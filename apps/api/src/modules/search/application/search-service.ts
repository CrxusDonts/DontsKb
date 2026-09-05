import type { ActorContext, DocumentId } from '@dontskb/shared';

import type { SearchPage } from '../domain/search-result';
import type { SearchCursor, SearchPort } from './search-port';

export const defaultSearchLimit = 20;
export const maxSearchLimit = 50;
export const maxSearchQueryCodePoints = 200;

const cursorKeys = ['documentId', 'score', 'updatedAt'];
const base64UrlPattern = /^[A-Za-z0-9_-]+$/;
const documentIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class InvalidSearchRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidSearchRequestError';
  }
}

export type SearchInput = {
  query: string;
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
  if (
    rawCursor.length === 0
    || rawCursor.length > 1024
    || !base64UrlPattern.test(rawCursor)
  ) {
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
  if (Object.keys(record).sort().join(',') !== cursorKeys.join(',')) {
    throw invalidCursor();
  }
  if (
    typeof record.score !== 'number'
    || !Number.isFinite(record.score)
    || record.score < 0
    || record.score > 1000
  ) {
    throw invalidCursor();
  }
  if (typeof record.updatedAt !== 'string') {
    throw invalidCursor();
  }
  const updatedAt = new Date(record.updatedAt);
  if (Number.isNaN(updatedAt.getTime()) || updatedAt.toISOString() !== record.updatedAt) {
    throw invalidCursor();
  }
  if (typeof record.documentId !== 'string' || !documentIdPattern.test(record.documentId)) {
    throw invalidCursor();
  }

  return {
    score: record.score,
    updatedAt,
    documentId: record.documentId as DocumentId,
  };
}

export function encodeSearchCursor(cursor: SearchCursor): string {
  return Buffer.from(JSON.stringify({
    score: cursor.score,
    updatedAt: cursor.updatedAt.toISOString(),
    documentId: cursor.documentId,
  }), 'utf8').toString('base64url');
}

export class SearchService {
  constructor(private readonly searchPort: SearchPort) {}

  async search(actor: ActorContext, input: SearchInput): Promise<SearchPage> {
    const query = normalizeSearchQuery(input.query);
    if ([...query].length > maxSearchQueryCodePoints) {
      throw new InvalidSearchRequestError(
        `Search queries may contain at most ${maxSearchQueryCodePoints} Unicode code points.`,
      );
    }

    const limit = input.limit ?? defaultSearchLimit;
    if (!Number.isInteger(limit) || limit < 1 || limit > maxSearchLimit) {
      throw new InvalidSearchRequestError(
        `Search limits must be integers between 1 and ${maxSearchLimit}.`,
      );
    }
    const cursor = input.cursor === undefined ? null : decodeSearchCursor(input.cursor);

    if (query.length === 0) {
      return { items: [], nextCursor: null };
    }

    const page = await this.searchPort.search({
      workspaceId: actor.workspaceId,
      query,
      limit,
      cursor,
    });
    return {
      items: page.items,
      nextCursor: page.nextCursor === null ? null : encodeSearchCursor(page.nextCursor),
    };
  }
}
