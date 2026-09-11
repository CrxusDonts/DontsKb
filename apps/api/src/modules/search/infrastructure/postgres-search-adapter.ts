import type { DocumentId } from '@dontskb/shared';
import { and, asc, desc, eq, sql } from 'drizzle-orm';

import type { DatabaseClient } from '../../../db/client';
import { documents, documentSearch, documentTags, tags } from '../../../db/schema';
import type { SearchPort, SearchPortPage } from '../application/search-port';
import type { SearchResult } from '../domain/search-result';

const maxSnippetCodePoints = 180;
const fuzzyMatchThreshold = 0.3;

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
  return typeof record.blockId === 'string' && record.blockId.length > 0 && typeof record.text === 'string';
}

type ComparableToken = {
  value: string;
  start: number;
};

type TextMatch = {
  start: number;
};

function tokenizeComparable(value: string): ComparableToken[] {
  const comparable = normalizeComparable(value);
  return [...comparable.matchAll(/[\p{L}\p{N}]+/gu)].map(match => ({
    value: match[0],
    start: [...comparable.slice(0, match.index)].length,
  }));
}

type PositionalTrigram = {
  value: string;
  start: number;
};

function orderedTrigrams(value: string): PositionalTrigram[] {
  const result: PositionalTrigram[] = [];
  for (const token of tokenizeComparable(value)) {
    const padded = [...`  ${token.value} `];
    for (let index = 0; index <= padded.length - 3; index += 1) {
      result.push({
        value: padded.slice(index, index + 3).join(''),
        start: token.start + Math.max(0, index - 2),
      });
    }
  }
  return result;
}

function wordSimilarityExtent(query: string, text: string): { score: number; start: number } | null {
  const queryTrigrams = new Set(orderedTrigrams(query).map(trigram => trigram.value));
  const textTrigrams = orderedTrigrams(text);
  if (queryTrigrams.size === 0 || textTrigrams.length === 0) {
    return null;
  }

  // Mirrors pg_trgm's iterate_word_similarity: query trigrams are unique,
  // while text trigrams retain their order and duplicates inside the extent.
  const lastPositions = new Map<string, number>();
  let extentUniqueCount = 0;
  let matchingUniqueCount = 0;
  let lower = -1;
  let best: { score: number; start: number } | null = null;

  for (let upper = 0; upper < textTrigrams.length; upper += 1) {
    const trigram = textTrigrams[upper]!;
    const matchesQuery = queryTrigrams.has(trigram.value);

    if (lower >= 0 || matchesQuery) {
      if (!lastPositions.has(trigram.value)) {
        extentUniqueCount += 1;
        if (matchesQuery) {
          matchingUniqueCount += 1;
        }
      }
      lastPositions.set(trigram.value, upper);
    }

    if (!matchesQuery) {
      continue;
    }
    if (lower === -1) {
      lower = upper;
      extentUniqueCount = 1;
    }

    const similarity = (common: number, extent: number): number =>
      Math.fround(common / (queryTrigrams.size + extent - common));
    let currentScore = similarity(matchingUniqueCount, extentUniqueCount);
    let temporaryMatchingCount = matchingUniqueCount;
    let temporaryExtentCount = extentUniqueCount;
    const previousLower = lower;

    for (let candidateLower = lower; candidateLower <= upper; candidateLower += 1) {
      const candidateScore = similarity(temporaryMatchingCount, temporaryExtentCount);
      if (candidateScore > currentScore) {
        currentScore = candidateScore;
        lower = candidateLower;
        matchingUniqueCount = temporaryMatchingCount;
        extentUniqueCount = temporaryExtentCount;
      }

      const lowerTrigram = textTrigrams[candidateLower]!;
      if (lastPositions.get(lowerTrigram.value) === candidateLower) {
        temporaryExtentCount -= 1;
        if (queryTrigrams.has(lowerTrigram.value)) {
          temporaryMatchingCount -= 1;
        }
      }
    }

    if (best === null || currentScore > best.score) {
      const firstMatchingTrigram = textTrigrams
        .slice(lower, upper + 1)
        .find(candidate => queryTrigrams.has(candidate.value));
      best = {
        score: currentScore,
        start: firstMatchingTrigram?.start ?? trigram.start,
      };
    }

    for (let removed = previousLower; removed < lower; removed += 1) {
      const removedTrigram = textTrigrams[removed]!;
      if (lastPositions.get(removedTrigram.value) === removed) {
        lastPositions.delete(removedTrigram.value);
      }
    }
  }

  return best;
}

function findTextMatch(text: string, query: string): TextMatch | null {
  const comparableText = normalizeComparable(text);
  const comparableQuery = normalizeComparable(query);
  const substringIndex = comparableText.indexOf(comparableQuery);
  if (substringIndex !== -1) {
    return {
      start: [...comparableText.slice(0, substringIndex)].length,
    };
  }

  const textTokens = tokenizeComparable(text);
  const queryTokens = tokenizeComparable(query);
  if (queryTokens.length > 0) {
    const textLexemes = new Set(textTokens.map(token => token.value));
    if (queryTokens.every(token => textLexemes.has(token.value))) {
      const firstQueryToken = textTokens.find(token =>
        queryTokens.some(queryToken => queryToken.value === token.value),
      );
      return { start: firstQueryToken?.start ?? 0 };
    }
  }

  const bestFuzzyMatch = wordSimilarityExtent(comparableQuery, comparableText);
  return bestFuzzyMatch !== null && bestFuzzyMatch.score >= fuzzyMatchThreshold
    ? { start: bestFuzzyMatch.start }
    : null;
}

function snippetAroundMatch(text: string, matchIndex: number | null): string {
  const trimmed = text.trim();
  const codePoints = [...trimmed];
  if (codePoints.length <= maxSnippetCodePoints) {
    return trimmed;
  }

  if (matchIndex === null) {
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
  const blocks = Array.isArray(serializedBlocks) ? serializedBlocks.filter(isSearchBlockRecord) : [];
  for (const block of blocks) {
    const match = findTextMatch(block.text, query);
    if (match !== null) {
      return {
        sourceBlockId: block.blockId,
        snippet: snippetAroundMatch(block.text, match.start),
      };
    }
  }
  const bodyMatch = findTextMatch(bodyText, query);
  return {
    sourceBlockId: null,
    snippet: snippetAroundMatch(bodyText, bodyMatch?.start ?? null),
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
      .innerJoin(
        documents,
        and(eq(documents.id, documentSearch.documentId), eq(documents.workspaceId, documentSearch.workspaceId)),
      )
      .where(
        and(
          eq(documentSearch.workspaceId, input.workspaceId),
          eq(documents.workspaceId, input.workspaceId),
          eq(documents.status, 'active'),
          input.tag === undefined
            ? undefined
            : sql`exists (
          select 1 from ${documentTags} inner join ${tags} on ${tags.id} = ${documentTags.tagId}
          where ${documentTags.documentId} = ${documents.id}
            and ${tags.workspaceId} = ${input.workspaceId} and ${tags.normalizedName} = ${input.tag}
        )`,
          input.updatedAfter === undefined ? undefined : sql`${documentSearch.updatedAt} >= ${input.updatedAfter}`,
          input.rootDocumentId === undefined
            ? undefined
            : sql`${documents.id} in (
          with recursive subtree as (
            select id from documents where id = ${input.rootDocumentId}::uuid
              and workspace_id = ${input.workspaceId}::uuid and status = 'active'
            union
            select child.id from documents child join subtree parent on child.parent_id = parent.id
              where child.workspace_id = ${input.workspaceId}::uuid and child.status = 'active'
          ) select id from subtree
        )`,
          sql<boolean>`(${titleFuzzyMatch} OR ${tagMatch} OR ${bodyMatch})`,
        ),
      )
      .as('ranked_search');

    const rows = await this.db
      .select()
      .from(ranked)
      .where(
        input.cursor === null
          ? undefined
          : sql<boolean>`(
          ${ranked.score} < ${input.cursor.score}
          OR (${ranked.score} = ${input.cursor.score} AND ${ranked.updatedAt} < ${input.cursor.updatedAt})
          OR (
            ${ranked.score} = ${input.cursor.score}
            AND ${ranked.updatedAt} = ${input.cursor.updatedAt}
            AND ${ranked.documentId} > ${input.cursor.documentId}
          )
        )`,
      )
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
      nextCursor:
        last === undefined
          ? null
          : {
              score: last.score,
              updatedAt: last.updatedAt,
              documentId: last.documentId as DocumentId,
            },
    };
  }
}
