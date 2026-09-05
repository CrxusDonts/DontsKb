import { parseEditorDocument, type EditorDocument } from '@dontskb/editor';
import { ApiProperty, ApiPropertyOptional, ApiSchema } from '@nestjs/swagger';
import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';

const canonicalEditorDocumentSchema = z.unknown().transform((value, context): EditorDocument => {
  try {
    return parseEditorDocument(value);
  } catch (error) {
    context.addIssue({
      code: 'custom',
      message: error instanceof Error ? error.message : 'Invalid editor document.',
    });
    return z.NEVER;
  }
});

const titleSchema = z.string().trim().min(1).max(500);

export const createDocumentInputSchema = z.object({
  title: titleSchema,
  content: canonicalEditorDocumentSchema.optional(),
  parentId: z.uuid().nullable().optional(),
}).strict();

export const updateDocumentInputSchema = z.object({
  baseRevision: z.number().int().positive(),
  title: titleSchema.optional(),
  content: canonicalEditorDocumentSchema.optional(),
}).strict().refine(
  ({ title, content }) => title !== undefined || content !== undefined,
  'Document update requires title or content.',
);

export const moveDocumentInputSchema = z.object({
  baseRevision: z.number().int().positive(),
  targetParentId: z.uuid().nullable(),
  beforeDocumentId: z.uuid().nullable(),
}).strict();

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
  @ApiProperty({ type: String, example: 'First page' })
  title!: string;

  @ApiPropertyOptional({ type: Object, additionalProperties: true })
  content?: EditorDocument;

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

  @ApiProperty({ type: Object, additionalProperties: true })
  content!: EditorDocument;

  @ApiProperty({ type: Number, example: 1 })
  contentSchemaVersion!: 1;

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

export class BacklinkDto {
  @ApiProperty({ type: String, format: 'uuid' })
  sourceDocumentId!: string;

  @ApiProperty({ type: String })
  sourceTitle!: string;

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
