import {
  CURRENT_CONTENT_SCHEMA_VERSION,
  SUPPORTED_CONTENT_SCHEMA_VERSIONS,
  type ContentSchemaVersion,
  type EditorDocument,
} from '@dontskb/editor';
import { BadRequestException } from '@nestjs/common';
import { ApiProperty, ApiSchema } from '@nestjs/swagger';
import { z } from 'zod';

export const versionIdSchema = z.uuid();
export const versionListQuerySchema = z
  .object({
    cursor: z.string().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();
export const versionCommandSchema = z.object({ baseRevision: z.number().int().positive() }).strict();

export function parseVersionInput<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new BadRequestException({
      type: 'https://dontskb.local/problems/invalid-request',
      title: 'Invalid request',
      status: 400,
      code: 'INVALID_REQUEST',
      detail: 'The request is invalid.',
      errors: parsed.error.issues,
    });
  }
  return parsed.data;
}

export class DocumentVersionMetadataDto {
  @ApiProperty({ type: String, format: 'uuid' }) id!: string;
  @ApiProperty({ type: String, format: 'uuid' }) documentId!: string;
  @ApiProperty({ type: Number, minimum: 1 }) revision!: number;
  @ApiProperty({ type: Number, enum: SUPPORTED_CONTENT_SCHEMA_VERSIONS, example: CURRENT_CONTENT_SCHEMA_VERSION })
  contentSchemaVersion!: ContentSchemaVersion;
  @ApiProperty({ type: String }) title!: string;
  @ApiProperty({ type: String, format: 'uuid' }) actorId!: string;
  @ApiProperty({ type: String, enum: ['web', 'api'] }) source!: 'web' | 'api';
  @ApiProperty({
    type: String,
    enum: ['initial', 'interval', 'checkpoint', 'before-restore', 'restore', 'before-change', 'change'],
  })
  reason!: 'initial' | 'interval' | 'checkpoint' | 'before-restore' | 'restore' | 'before-change' | 'change';
  @ApiProperty({ type: String }) summary!: string;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt!: string;
}

export class DocumentVersionSnapshotDto extends DocumentVersionMetadataDto {
  @ApiProperty({ type: Object, additionalProperties: true }) content!: EditorDocument;
}

export class DocumentVersionListResponseDto {
  @ApiProperty({ type: [DocumentVersionMetadataDto] }) items!: DocumentVersionMetadataDto[];
  @ApiProperty({ type: String, nullable: true }) nextCursor!: string | null;
}

const closedVersionCommandSchema = { name: 'DocumentVersionCommandDto', additionalProperties: false };

@ApiSchema(closedVersionCommandSchema)
export class DocumentVersionCommandDto {
  @ApiProperty({ type: Number, minimum: 1 }) baseRevision!: number;
}
