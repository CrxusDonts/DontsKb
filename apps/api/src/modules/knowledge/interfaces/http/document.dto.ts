import {
  type ContentSchemaVersion,
  CURRENT_CONTENT_SCHEMA_VERSION,
  type EditorDocument,
  migrateEditorDocument,
  SUPPORTED_CONTENT_SCHEMA_VERSIONS,
} from '@dontskb/editor';
import { BadRequestException } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional, ApiSchema } from '@nestjs/swagger';
import { z } from 'zod';
import { normalizeDocumentTitle } from '../../domain/document-title';

function normalizeVersionedContent(
  value: unknown,
  version: number | undefined,
  context: z.RefinementCtx,
): { content: EditorDocument; contentSchemaVersion: typeof CURRENT_CONTENT_SCHEMA_VERSION } | typeof z.NEVER {
  try {
    return migrateEditorDocument(value, version ?? CURRENT_CONTENT_SCHEMA_VERSION);
  } catch (error) {
    context.addIssue({
      code: 'custom',
      message: error instanceof Error ? error.message : 'Invalid editor document.',
    });
    return z.NEVER;
  }
}

const titleSchema = z.string().transform((value, context) => {
  try {
    return normalizeDocumentTitle(value);
  } catch (error) {
    context.addIssue({ code: 'custom', message: error instanceof Error ? error.message : 'Invalid document title.' });
    return z.NEVER;
  }
});

export const createDocumentInputSchema = z
  .object({
    operationId: z.uuid().optional(),
    title: titleSchema,
    content: z.unknown().optional(),
    contentSchemaVersion: z.number().int().positive().optional(),
    parentId: z.uuid().nullable().optional(),
  })
  .strict()
  .transform((value, context) => {
    if (value.content === undefined) {
      if (value.contentSchemaVersion !== undefined) {
        context.addIssue({ code: 'custom', message: 'contentSchemaVersion requires content.' });
        return z.NEVER;
      }
      return {
        title: value.title,
        ...(value.operationId === undefined ? {} : { operationId: value.operationId }),
        ...(value.parentId === undefined ? {} : { parentId: value.parentId }),
      };
    }
    const normalized = normalizeVersionedContent(value.content, value.contentSchemaVersion, context);
    if (normalized === z.NEVER) return z.NEVER;
    return {
      title: value.title,
      ...(value.operationId === undefined ? {} : { operationId: value.operationId }),
      content: normalized.content,
      contentSchemaVersion: normalized.contentSchemaVersion,
      ...(value.parentId === undefined ? {} : { parentId: value.parentId }),
    };
  });

export const updateDocumentInputSchema = z
  .object({
    baseRevision: z.number().int().positive(),
    title: titleSchema.optional(),
    content: z.unknown().optional(),
    contentSchemaVersion: z.number().int().positive().optional(),
  })
  .strict()
  .refine(
    ({ title, content }) => title !== undefined || content !== undefined,
    'Document update requires title or content.',
  )
  .superRefine(({ content, contentSchemaVersion }, context) => {
    if (content === undefined && contentSchemaVersion !== undefined) {
      context.addIssue({ code: 'custom', message: 'contentSchemaVersion requires content.' });
    }
  })
  .transform((value, context) => {
    if (value.content === undefined) {
      return { baseRevision: value.baseRevision, ...(value.title === undefined ? {} : { title: value.title }) };
    }
    const normalized = normalizeVersionedContent(value.content, value.contentSchemaVersion, context);
    if (normalized === z.NEVER) return z.NEVER;
    return {
      baseRevision: value.baseRevision,
      ...(value.title === undefined ? {} : { title: value.title }),
      content: normalized.content,
      contentSchemaVersion: normalized.contentSchemaVersion,
    };
  });

export const moveDocumentInputSchema = z
  .object({
    baseRevision: z.number().int().positive(),
    targetParentId: z.uuid().nullable(),
    beforeDocumentId: z.uuid().nullable(),
  })
  .strict();

export const documentLifecycleInputSchema = z
  .object({
    baseRevision: z.number().int().positive(),
  })
  .strict();

export const documentIdSchema = z.uuid();

export function parseHttpInput<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new BadRequestException({
      type: 'https://dontskb.local/problems/invalid-request',
      title: 'Invalid request',
      status: 400,
      code: 'INVALID_REQUEST',
      detail: 'The request body is invalid.',
      errors: parsed.error.issues,
    });
  }
  return parsed.data;
}

export class CreateDocumentDto {
  @ApiPropertyOptional({
    type: String,
    format: 'uuid',
    description:
      'Stable client operation ID. Matching retries return the existing page; different payloads return 409.',
  })
  operationId?: string;

  @ApiProperty({ type: String, example: 'First page' })
  title!: string;

  @ApiPropertyOptional({ type: Object, additionalProperties: true })
  content?: EditorDocument;

  @ApiPropertyOptional({
    type: Number,
    enum: SUPPORTED_CONTENT_SCHEMA_VERSIONS,
    example: CURRENT_CONTENT_SCHEMA_VERSION,
  })
  contentSchemaVersion?: ContentSchemaVersion;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  parentId?: string | null;
}

export class UpdateDocumentDto {
  @ApiProperty({ type: Number, example: 1, minimum: 1 })
  baseRevision!: number;

  @ApiPropertyOptional({ type: String, example: 'Renamed page' })
  title?: string;

  @ApiPropertyOptional({ type: Object, additionalProperties: true })
  content?: EditorDocument;

  @ApiPropertyOptional({
    type: Number,
    enum: SUPPORTED_CONTENT_SCHEMA_VERSIONS,
    example: CURRENT_CONTENT_SCHEMA_VERSION,
  })
  contentSchemaVersion?: ContentSchemaVersion;
}

const closedMoveDocumentSchema = {
  name: 'MoveDocumentDto',
  additionalProperties: false,
};

@ApiSchema(closedMoveDocumentSchema)
export class MoveDocumentDto {
  @ApiProperty({ type: 'integer', example: 1, minimum: 1 })
  baseRevision!: number;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  targetParentId!: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  beforeDocumentId!: string | null;
}

const closedDocumentLifecycleSchema = {
  name: 'DocumentLifecycleDto',
  additionalProperties: false,
};

@ApiSchema(closedDocumentLifecycleSchema)
export class DocumentLifecycleDto {
  @ApiProperty({ type: 'integer', example: 1, minimum: 1 })
  baseRevision!: number;
}

export class DocumentResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  workspaceId!: string;

  @ApiProperty({ type: String })
  title!: string;

  @ApiProperty({ type: String, nullable: true, format: 'uuid' })
  parentId!: string | null;

  @ApiProperty({ type: String })
  sortOrder!: string;

  @ApiProperty({ type: Boolean })
  manualSortOrder!: boolean;

  @ApiProperty({ type: Object, additionalProperties: true })
  content!: EditorDocument;

  @ApiProperty({ type: Number, enum: SUPPORTED_CONTENT_SCHEMA_VERSIONS, example: CURRENT_CONTENT_SCHEMA_VERSION })
  contentSchemaVersion!: ContentSchemaVersion;

  @ApiProperty({ type: Number, example: 1 })
  revision!: number;

  @ApiProperty({ type: String, enum: ['active', 'trashed'] })
  status!: 'active' | 'trashed';

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt!: string;
}

export class DocumentTreeItemDto {
  @ApiPropertyOptional({
    type: String,
    maxLength: 512,
    description: 'Bounded persisted body text for an unnamed navigation label. Does not change the title.',
  })
  previewText?: string;

  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  workspaceId!: string;

  @ApiProperty({ type: String })
  title!: string;

  @ApiProperty({ type: String, nullable: true, format: 'uuid' })
  parentId!: string | null;

  @ApiProperty({ type: String })
  sortOrder!: string;

  @ApiProperty({ type: Boolean })
  manualSortOrder!: boolean;

  @ApiProperty({ type: Number, example: 1 })
  revision!: number;

  @ApiProperty({ type: String, enum: ['active', 'trashed'] })
  status!: 'active' | 'trashed';

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt!: string;
}

export class DocumentTreeResponseDto {
  @ApiProperty({ type: [DocumentTreeItemDto] })
  items!: DocumentTreeItemDto[];
}

export class TrashedDocumentTreeItemDto extends DocumentTreeItemDto {
  @ApiProperty({ type: String, format: 'date-time' })
  trashedAt!: string;
}

export class BacklinkDto {
  @ApiProperty({ type: String, format: 'uuid' })
  sourceDocumentId!: string;

  @ApiProperty({ type: String })
  sourceTitle!: string;

  @ApiPropertyOptional({ type: String })
  sourceExcerpt?: string;

  @ApiProperty({ type: String })
  sourceBlockId!: string;

  @ApiProperty({ type: String, nullable: true })
  targetBlockId!: string | null;
}

export class BacklinkResponseDto {
  @ApiProperty({ type: [BacklinkDto] })
  items!: BacklinkDto[];
}

export class ProblemDetailsDto {
  @ApiProperty({ type: String, format: 'uri' })
  type!: string;

  @ApiProperty({ type: String })
  title!: string;

  @ApiProperty({ type: Number })
  status!: number;

  @ApiProperty({ type: String })
  code!: string;

  @ApiProperty({ type: String })
  detail!: string;
}
