import type { ContentOperation, ContentValidationIssue, EditorBlock } from '@dontskb/editor';
import { ApiProperty, ApiPropertyOptional, getSchemaPath } from '@nestjs/swagger';
import { DocumentResponseDto, ProblemDetailsDto } from './document.dto';

export class ContentMarkDto {
  @ApiProperty({ type: String }) type!: string;
  @ApiPropertyOptional({ type: Object, additionalProperties: true }) attrs?: Record<string, unknown>;
}

export class ContentBlockDto {
  @ApiProperty({ type: String }) type!: string;
  @ApiPropertyOptional({ type: Object, additionalProperties: true }) attrs?: Record<string, unknown>;
  @ApiPropertyOptional({ type: () => [ContentBlockDto] }) content?: ContentBlockDto[];
  @ApiPropertyOptional({ type: String }) text?: string;
  @ApiPropertyOptional({ type: [ContentMarkDto] }) marks?: ContentMarkDto[];
}

const id = { type: 'string' as const, minLength: 1 };
const nullableId = { ...id, nullable: true };
const blockArray = { type: 'array' as const, items: { $ref: getSchemaPath(ContentBlockDto) } };
const operation = (type: string, properties: Record<string, object>) => ({
  type: 'object' as const,
  additionalProperties: false,
  required: ['type', ...Object.keys(properties)],
  properties: { type: { type: 'string' as const, enum: [type] }, ...properties },
});
export const operationSchemas = [
  operation('insertBlocks', {
    parentBlockId: nullableId,
    beforeBlockId: nullableId,
    blocks: { ...blockArray, minItems: 1 },
  }),
  operation('replaceBlockContent', { blockId: id, content: blockArray }),
  operation('updateBlockAttributes', { blockId: id, attributes: { type: 'object', additionalProperties: true } }),
  operation('moveBlocks', {
    blockIds: { type: 'array', minItems: 1, items: id },
    parentBlockId: nullableId,
    beforeBlockId: nullableId,
  }),
  operation('deleteBlocks', { blockIds: { type: 'array', minItems: 1, items: id } }),
  operation('replaceImage', { blockId: id, assetId: { type: 'string', format: 'uuid' } }),
  operation('replaceDiagram', {
    blockId: id,
    sourceAssetId: { type: 'string', format: 'uuid' },
    previewAssetId: { type: 'string', format: 'uuid' },
  }),
];

export class DocumentChangeDto {
  @ApiProperty({ type: 'integer', minimum: 1 }) baseRevision!: number;
  @ApiProperty({ type: String, format: 'uuid' }) idempotencyKey!: string;
  @ApiProperty({
    type: 'array',
    minItems: 0,
    maxItems: 100,
    description: 'Up to 100 operations; an empty array requires title.',
    items: { oneOf: operationSchemas },
  })
  operations!: ContentOperation[];
  @ApiPropertyOptional({ type: String }) title?: string;
}
export class ContentBlockChangeDto {
  @ApiProperty({ type: String }) blockId!: string;
  @ApiProperty({
    type: 'array',
    items: { type: 'string', enum: ['inserted', 'deleted', 'moved', 'text', 'attributes', 'resources'] },
  })
  changes!: ('inserted' | 'deleted' | 'moved' | 'text' | 'attributes' | 'resources')[];
}
export class ContentChangeSummaryDto {
  @ApiProperty({ type: Boolean }) titleChanged!: boolean;
  @ApiProperty({ type: [ContentBlockChangeDto] }) blocks!: ContentBlockChangeDto[];
}
export class DocumentChangeResponseDto {
  @ApiPropertyOptional({
    type: ContentChangeSummaryDto,
    description: 'Net snapshot changes. Legacy idempotent receipts may omit this field.',
  })
  summary?: ContentChangeSummaryDto;
  @ApiProperty({ type: DocumentResponseDto }) document!: DocumentResponseDto;
  @ApiProperty({ type: [String] }) changedBlockIds!: string[];
  @ApiProperty({ type: Boolean }) replayed!: boolean;
  @ApiProperty({ type: Boolean }) preview!: boolean;
}
export class DocumentBlockDto {
  @ApiProperty({ type: String }) blockId!: string;
  @ApiProperty({ type: String, nullable: true }) parentBlockId!: string | null;
  @ApiProperty({ type: ContentBlockDto }) block!: EditorBlock;
}
export class DocumentBlocksResponseDto {
  @ApiProperty({ type: String, format: 'uuid' }) documentId!: string;
  @ApiProperty({ type: 'integer' }) revision!: number;
  @ApiProperty({ type: 'integer' }) contentSchemaVersion!: number;
  @ApiProperty({ type: [DocumentBlockDto] }) items!: DocumentBlockDto[];
}
export class ContentValidationIssueDto implements ContentValidationIssue {
  @ApiProperty({ type: String, description: 'Content validation issue code.' }) code!: ContentValidationIssue['code'];
  @ApiProperty({
    type: 'array',
    items: { oneOf: [{ type: 'string' }, { type: 'integer' }] },
    description: 'Field path in the validated document; numbers identify array indexes.',
  })
  path!: (string | number)[];
  @ApiPropertyOptional({ type: String, description: 'Stable block identity when available.' }) blockId?: string;
  @ApiProperty({ type: String, description: 'Human-readable validation explanation.' }) message!: string;
}
export class DocumentChangesProblemDto extends ProblemDetailsDto {
  @ApiPropertyOptional({
    type: [ContentValidationIssueDto],
    description: 'Content issues for invalid input or final document content.',
  })
  issues?: ContentValidationIssueDto[];
  @ApiPropertyOptional({
    type: 'integer',
    description: 'Zero-based operation index; -1 identifies invalid input content.',
  })
  operationIndex?: number;
  @ApiPropertyOptional({ type: String }) blockId?: string;
}
