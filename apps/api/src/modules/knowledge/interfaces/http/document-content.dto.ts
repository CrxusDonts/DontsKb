import type { ContentOperation } from '@dontskb/editor';
import { ApiProperty, ApiPropertyOptional, getSchemaPath } from '@nestjs/swagger';
import { ContentBlockDto, DocumentBlockDto, operationSchemas } from './document-changes.dto';
import { ProblemDetailsDto } from './document.dto';

const id = { type: 'string' as const, minLength: 1 };
const blockArray = { type: 'array' as const, items: { $ref: getSchemaPath(ContentBlockDto) } };
const editAnchor = {
  afterBlockId: {
    type: 'string',
    minLength: 1,
    description: 'Place immediately after this block. One anchor form only.',
  },
  beforeBlockId: {
    type: 'string',
    minLength: 1,
    description: 'Place immediately before this block. One anchor form only.',
  },
  parentBlockId: { type: 'string', minLength: 1, description: 'Place inside this block; combine with at.' },
  at: { type: 'string', enum: ['start', 'end'] },
};
export const contentEditSchemas = [
  {
    type: 'object' as const,
    additionalProperties: false,
    required: ['type', 'blockId', 'markdown'],
    properties: {
      type: { type: 'string' as const, enum: ['replace'] },
      blockId: id,
      markdown: { type: 'string', minLength: 1 },
    },
  },
  {
    type: 'object' as const,
    additionalProperties: false,
    required: ['type', 'blockId', 'blocks'],
    properties: {
      type: { type: 'string' as const, enum: ['replace'] },
      blockId: id,
      blocks: { ...blockArray, minItems: 1 },
    },
  },
  {
    type: 'object' as const,
    additionalProperties: false,
    required: ['type', 'blockId', 'find', 'replace'],
    properties: {
      type: { type: 'string' as const, enum: ['replace_text'] },
      blockId: id,
      find: { type: 'string', minLength: 1 },
      replace: { type: 'string' },
      replaceAll: { type: 'boolean' },
    },
  },
  {
    type: 'object' as const,
    additionalProperties: false,
    required: ['type', 'markdown'],
    properties: {
      type: { type: 'string' as const, enum: ['insert'] },
      markdown: { type: 'string', minLength: 1 },
      ...editAnchor,
    },
  },
  {
    type: 'object' as const,
    additionalProperties: false,
    required: ['type', 'blocks'],
    properties: {
      type: { type: 'string' as const, enum: ['insert'] },
      blocks: { ...blockArray, minItems: 1 },
      ...editAnchor,
    },
  },
  {
    type: 'object' as const,
    additionalProperties: false,
    required: ['type', 'blockIds'],
    properties: {
      type: { type: 'string' as const, enum: ['delete'] },
      blockIds: { type: 'array', minItems: 1, items: id },
    },
  },
  {
    type: 'object' as const,
    additionalProperties: false,
    required: ['type', 'blockIds'],
    properties: {
      type: { type: 'string' as const, enum: ['move'] },
      blockIds: { type: 'array', minItems: 1, items: id },
      ...editAnchor,
    },
  },
  {
    type: 'object' as const,
    additionalProperties: false,
    required: ['type', 'blockId', 'attributes'],
    properties: {
      type: { type: 'string' as const, enum: ['set_attributes'] },
      blockId: id,
      attributes: { type: 'object', additionalProperties: true },
    },
  },
  {
    type: 'object' as const,
    additionalProperties: false,
    required: ['type', 'blockId', 'assetId'],
    properties: {
      type: { type: 'string' as const, enum: ['set_image'] },
      blockId: id,
      assetId: { type: 'string', format: 'uuid' },
    },
  },
  {
    type: 'object' as const,
    additionalProperties: false,
    required: ['type', 'blockId', 'sourceAssetId', 'previewAssetId'],
    properties: {
      type: { type: 'string' as const, enum: ['set_diagram'] },
      blockId: id,
      sourceAssetId: { type: 'string', format: 'uuid' },
      previewAssetId: { type: 'string', format: 'uuid' },
    },
  },
];

export class ContentEditIssueDto {
  @ApiPropertyOptional({ type: String, description: 'Issue code; absent for argument-level issues.' }) code?: string;
  @ApiProperty({
    type: 'array',
    items: { oneOf: [{ type: 'string' }, { type: 'integer' }] },
    description: 'Field path into the failing value; numbers identify array indexes.',
  })
  path!: (string | number)[];
  @ApiProperty({ type: String }) message!: string;
  @ApiPropertyOptional({ type: String }) blockId?: string;
}

export class DocumentContentProblemDto extends ProblemDetailsDto {
  @ApiPropertyOptional({
    type: 'array',
    items: { $ref: getSchemaPath(ContentEditIssueDto) },
    description: 'Structured issue list for invalid arguments or invalid content.',
  })
  issues?: ContentEditIssueDto[];
  @ApiPropertyOptional({ type: 'integer', description: 'Total issue count before truncation.' }) issueCount?: number;
  @ApiPropertyOptional({
    type: 'integer',
    description: 'Zero-based index of the failing edit; absent for input-level failures.',
  })
  editIndex?: number;
  @ApiPropertyOptional({ type: String }) blockId?: string;
}

export class DocumentContentDto {
  @ApiProperty({ type: String, format: 'uuid' }) documentId!: string;
  @ApiProperty({ type: 'integer' }) revision!: number;
  @ApiProperty({
    type: 'integer',
    description: 'Content schema version of the snapshot this response was rendered from.',
  })
  contentSchemaVersion!: number;
  @ApiPropertyOptional({ type: String }) title?: string;
  @ApiProperty({ type: 'string', enum: ['markdown', 'outline', 'blocks'] }) view!: 'markdown' | 'outline' | 'blocks';
  @ApiProperty({ type: 'integer' }) totalBlocks!: number;
  @ApiPropertyOptional({ type: 'string', description: 'markdown/outline views: this page of text.' }) text?: string;
  @ApiPropertyOptional({ type: 'integer', description: 'markdown/outline views: full length of the rendered text.' })
  totalCharacters?: number;
  @ApiPropertyOptional({
    type: 'array',
    description: 'blocks view: complete block rows for this page.',
    items: { $ref: getSchemaPath(DocumentBlockDto) },
  })
  items?: DocumentBlockDto[];
  @ApiProperty({ type: Boolean, description: 'True when nextCursor is present.' }) hasMore!: boolean;
  @ApiPropertyOptional({ type: String, nullable: true }) nextCursor?: string | null;
  @ApiProperty({
    type: 'array',
    description: 'Asset references inside the presented content scope.',
    items: {
      type: 'object',
      additionalProperties: false,
      required: ['assetId', 'blockId'],
      properties: { assetId: { type: 'string', format: 'uuid' }, blockId: { type: 'string', minLength: 1 } },
    },
  })
  assetReferences!: { assetId: string; blockId: string }[];
}

export class DocumentContentCompileDto {
  @ApiProperty({ type: 'integer', minimum: 1 }) baseRevision!: number;
  @ApiPropertyOptional({ type: String, description: 'New title; omit to keep the current title.' }) title?: string;
  @ApiPropertyOptional({
    type: 'array',
    maxItems: 20,
    description:
      'Ordered content edits applied to the current snapshot. Omit every blockId in new content; identities are assigned.',
    items: { oneOf: contentEditSchemas },
  })
  edits?: unknown[];
}

export class DocumentContentCompiledDto {
  @ApiProperty({ type: String, format: 'uuid' }) documentId!: string;
  @ApiProperty({ type: 'integer' }) baseRevision!: number;
  @ApiProperty({ type: 'integer' }) contentSchemaVersion!: number;
  @ApiProperty({ type: 'string', nullable: true }) title!: string | null;
  @ApiProperty({ type: 'array', items: { oneOf: operationSchemas } }) operations!: ContentOperation[];
  @ApiProperty({
    type: 'array',
    items: {
      type: 'object',
      additionalProperties: false,
      required: ['editIndex', 'code', 'message'],
      properties: { editIndex: { type: 'integer' }, code: { type: 'string' }, message: { type: 'string' } },
    },
  })
  warnings!: { editIndex: number; code: string; message: string }[];
}
