import type { DocumentId } from '@dontskb/shared';
import { and, asc, desc, eq, sql } from 'drizzle-orm';

import type { DatabaseClient } from '../../../db/client';
import { documents, documentSearch, documentTags, tags } from '../../../db/schema';
import type { SearchPort, SearchPortPage } from '../application/search-port';
import type { SearchResult } from '../domain/search-result';

const maxSnippetCodePoints = 180;

type SearchBlockRecord = {
  blockId: string;
  text: string;
};

function normalizeComparable(value: string): string {
  return value.normalize('NFKC').toLocaleLowerCase();
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

function isSearchBlockRecord(value: unknown): value is SearchBlockRecord {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return typeof record.blockId === 'string'
    && record.blockId.length > 0
    && typeof record.text === 'string';
}

function snippetAroundMatch(text: string, query: string): string {
  const trimmed = text.trim();
  const codePoints = [...trimmed];
  if (codePoints.length <= maxSnippetCodePoints) {
    return trimmed;
  }

  const comparableCodePoints = [...normalizeComparable(trimmed)];
  const queryCodePoints = [...normalizeComparable(query)];
  let matchIndex = -1;
  outer: for (let index = 0; index <= comparableCodePoints.length - queryCodePoints.length; index += 1) {
    for (let offset = 0; offset < queryCodePoints.length; offset += 1) {
      if (comparableCodePoints[index + offset] !== queryCodePoints[offset]) {
        continue outer;
      }
    }
    matchIndex = index;
    break;
  }

  if (matchIndex === -1) {
    return codePoints.slice(0, maxSnippetCodePoints).join('');
  }
  const lastStart = Math.max(0, codePoints.length - maxSnippetCodePoints);
  const start = Math.min(Math.max(0, matchIndex - 60), lastStart);
  return codePoints.slice(start, start + maxSnippetCodePoints).join('');
}

export function selectSearchBlockPresentation(
  serializedBlocks: unknown,
  bodyText: string,
  query: string,
): { sourceBlockId: string | null; snippet: string } {
  const comparableQuery = normalizeComparable(query);
  const queryTerms = comparableQuery.match(/[\p{L}\p{N}_]+/gu) ?? [];
  const blocks = Array.isArray(serializedBlocks)
    ? serializedBlocks.filter(isSearchBlockRecord)
    : [];
  const matchingBlock = blocks.find((block) => {
    const comparableText = normalizeComparable(block.text);
    return comparableText.includes(comparableQuery)
      || (queryTerms.length > 0 && queryTerms.every((term) => comparableText.includes(term)));
  });

  if (matchingBlock !== undefined) {
    return {
      sourceBlockId: matchingBlock.blockId,
      snippet: snippetAroundMatch(matchingBlock.text, query),
    };
  }
  return {
    sourceBlockId: null,
    snippet: snippetAroundMatch(bodyText, query),
  };
}

export class PostgresSearchAdapter implements SearchPort {
  constructor(private readonly db: DatabaseClient) {}

  async search(input: Parameters<SearchPort['search']>[0]): Promise<SearchPortPage> {
    const bodySubstringPattern = `%${escapeLikePattern(input.query)}%`;
    const normalizedQuery = sql<string>`lower(${input.query})`;
    const normalizedTitle = sql<string>`lower(normalize(${documentSearch.title}, NFKC))`;
    const normalizedBody = sql<string>`lower(normalize(${documentSearch.bodyText}, NFKC))`;
    const textSearchQuery = sql`plainto_tsquery('simple', ${input.query})`;
    const titleExactMatch = sql<boolean>`${normalizedTitle} = ${normalizedQuery}`;
    const titlePrefixMatch = sql<boolean>`left(${normalizedTitle}, char_length(${normalizedQuery})) = ${normalizedQuery}`;
    const titleTextSearchMatch = sql<boolean>`to_tsvector('simple', ${documentSearch.title}) @@ ${textSearchQuery}`;
    const titleSimilarity = sql<number>`similarity(${normalizedTitle}, ${normalizedQuery})`;
    const titleFuzzyMatch = sql<boolean>`(
      strpos(${normalizedTitle}, ${normalizedQuery}) > 0
      OR ${titleSimilarity} >= 0.3
      OR ${documentSearch.title} % ${input.query}
      OR ${titleTextSearchMatch}
    )`;
    const tagMatch = sql<boolean>`exists (
      select 1
      from ${documentTags}
      inner join ${tags} on ${tags.id} = ${documentTags.tagId}
      where ${documentTags.documentId} = ${documentSearch.documentId}
        and ${tags.workspaceId} = ${documentSearch.workspaceId}
        and (
          strpos(${tags.normalizedName}, ${normalizedQuery}) > 0
          or similarity(${tags.normalizedName}, ${normalizedQuery}) >= 0.3
        )
    )`;
    const bodyTextSearchMatch = sql<boolean>`to_tsvector('simple', ${documentSearch.bodyText}) @@ ${textSearchQuery}`;
    const bodySimilarity = sql<number>`word_similarity(${normalizedQuery}, ${normalizedBody})`;
    const bodyMatch = sql<boolean>`(
      strpos(${normalizedBody}, ${normalizedQuery}) > 0
      OR ${documentSearch.bodyText} ILIKE ${bodySubstringPattern}
      OR ${bodySimilarity} >= 0.3
      OR ${bodyTextSearchMatch}
      OR ${documentSearch.searchVector} @@ ${textSearchQuery}
    )`;
    const bodyRelevance = sql<number>`least(
      0.999999,
      greatest(
        ${bodySimilarity},
        ts_rank_cd(to_tsvector('simple', ${documentSearch.bodyText}), ${textSearchQuery})
      )
    )`;
    const score = sql<number>`(
      case
        when ${titleExactMatch} then 1000
        when ${titlePrefixMatch} then 800
        when ${titleFuzzyMatch} then 600 + least(0.999999, ${titleSimilarity}) * 100
        when ${tagMatch} then 400
        else 200 + ${bodyRelevance} * 100
      end
    )::double precision`;
    const matchedBy = sql<SearchResult['matchedBy']>`case
      when ${titleExactMatch} or ${titlePrefixMatch} or ${titleFuzzyMatch} then 'title'
      when ${tagMatch} then 'tag'
      else 'body'
    end`;

    const ranked = this.db
      .select({
        documentId: documentSearch.documentId,
        title: documentSearch.title,
        bodyText: documentSearch.bodyText,
        blocks: documentSearch.blocks,
        score: score.as('score'),
        matchedBy: matchedBy.as('matched_by'),
        updatedAt: documentSearch.updatedAt,
      })
      .from(documentSearch)
      .innerJoin(documents, and(
        eq(documents.id, documentSearch.documentId),
        eq(documents.workspaceId, documentSearch.workspaceId),
      ))
      .where(and(
        eq(documentSearch.workspaceId, input.workspaceId),
        eq(documents.workspaceId, input.workspaceId),
        eq(documents.status, 'active'),
        sql<boolean>`(${titleFuzzyMatch} OR ${tagMatch} OR ${bodyMatch})`,
      ))
      .as('ranked_search');

    const rows = await this.db
      .select()
      .from(ranked)
      .where(input.cursor === null
        ? undefined
        : sql<boolean>`(
          ${ranked.score} < ${input.cursor.score}
          OR (${ranked.score} = ${input.cursor.score} AND ${ranked.updatedAt} < ${input.cursor.updatedAt})
          OR (
            ${ranked.score} = ${input.cursor.score}
            AND ${ranked.updatedAt} = ${input.cursor.updatedAt}
            AND ${ranked.documentId} > ${input.cursor.documentId}
          )
        )`)
      .orderBy(desc(ranked.score), desc(ranked.updatedAt), asc(ranked.documentId))
      .limit(input.limit + 1);

    const hasMore = rows.length > input.limit;
    const pageRows = rows.slice(0, input.limit);
    const items = pageRows.map((row): SearchResult => {
      const presentation = selectSearchBlockPresentation(row.blocks, row.bodyText, input.query);
      return {
        documentId: row.documentId as DocumentId,
        title: row.title,
        ...presentation,
        matchedBy: row.matchedBy,
        score: row.score,
        updatedAt: row.updatedAt,
      };
    });
    const last = hasMore ? pageRows.at(-1) : undefined;

    return {
      items,
      nextCursor: last === undefined
        ? null
        : {
            score: last.score,
            updatedAt: last.updatedAt,
            documentId: last.documentId as DocumentId,
          },
    };
  }
}
