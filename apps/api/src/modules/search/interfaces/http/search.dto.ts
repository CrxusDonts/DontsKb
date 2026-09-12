import { ApiProperty } from '@nestjs/swagger';
import { z } from 'zod';

import {
  decodeSearchCursor,
  defaultSearchLimit,
  maxSearchLimit,
  maxSearchQueryCodePoints,
  normalizeSearchQuery,
} from '../../application/search-service';

const queryTextSchema = z.string().superRefine((value, context) => {
  if ([...normalizeSearchQuery(value)].length > maxSearchQueryCodePoints) {
    context.addIssue({
      code: 'custom',
      message: `Search queries may contain at most ${maxSearchQueryCodePoints} Unicode code points.`,
    });
  }
});

const cursorSchema = z.string().superRefine((value, context) => {
  try {
    decodeSearchCursor(value);
  } catch {
    context.addIssue({ code: 'custom', message: 'The search cursor is invalid.' });
  }
});

export const searchQuerySchema = z
  .object({
    q: queryTextSchema,
    tag: z.string().trim().min(1).max(100).optional(),
    rootDocumentId: z.uuid().optional(),
    updatedAfter: z.iso.datetime({ offset: true }).optional(),
    cursor: cursorSchema.optional(),
    limit: z.coerce.number().int().min(1).max(maxSearchLimit).optional(),
  })
  .strict();

export class SearchResultDto {
  @ApiProperty({ type: String, format: 'uuid' })
  documentId!: string;

  @ApiProperty({ type: String })
  title!: string;

  @ApiProperty({ type: String, maxLength: 180 })
  snippet!: string;

  @ApiProperty({ type: String, nullable: true })
  sourceBlockId!: string | null;

  @ApiProperty({ type: String, enum: ['title', 'tag', 'body'] })
  matchedBy!: 'title' | 'tag' | 'body';

  @ApiProperty({ type: Number })
  score!: number;

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt!: string;
}

export class SearchResponseDto {
  @ApiProperty({ type: [SearchResultDto] })
  items!: SearchResultDto[];

  @ApiProperty({ type: String, nullable: true })
  nextCursor!: string | null;
}

export const searchOpenApiDefaults = {
  limit: defaultSearchLimit,
  maxLimit: maxSearchLimit,
  maxQueryCodePoints: maxSearchQueryCodePoints,
};
