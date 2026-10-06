import { ApiProperty, ApiPropertyOptional, ApiSchema } from '@nestjs/swagger';
const closedSchema = { additionalProperties: false, description: 'Unknown properties are rejected.' };
@ApiSchema(closedSchema)
export class CaptureSelectionDto {
  @ApiProperty({ type: String, format: 'uuid' }) id!: string;
  @ApiProperty({ type: Number, minimum: 1, maximum: 2147483646 }) baseRevision!: number;
}
@ApiSchema(closedSchema)
export class CaptureBatchDto {
  @ApiProperty({ type: String, format: 'uuid' }) clientOperationId!: string;
  @ApiProperty({ type: [CaptureSelectionDto], minItems: 1, maxItems: 50 }) items!: CaptureSelectionDto[];
  @ApiProperty({ enum: ['archive', 'restore', 'link'] }) action!: 'archive' | 'restore' | 'link';
  @ApiPropertyOptional({ type: String, format: 'uuid' }) documentId?: string;
}
export class CaptureBatchResultItemDto {
  @ApiProperty({ type: String, format: 'uuid' }) id!: string;
  @ApiProperty({ type: Number }) revision!: number;
  @ApiProperty({ enum: ['pending', 'organized', 'archived'] }) organizationState!: 'pending' | 'organized' | 'archived';
}
export class CaptureBatchReceiptDto {
  @ApiProperty({ type: String, format: 'uuid' }) clientOperationId!: string;
  @ApiProperty({ type: [CaptureBatchResultItemDto] }) items!: CaptureBatchResultItemDto[];
}
@ApiSchema(closedSchema)
export class CaptureMergeDto {
  @ApiProperty({ type: String, format: 'uuid' }) clientOperationId!: string;
  @ApiProperty({ type: [CaptureSelectionDto], minItems: 1, maxItems: 50 }) items!: CaptureSelectionDto[];
  @ApiProperty({ type: String, minLength: 1, maxLength: 500 }) title!: string;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) parentId!: string | null;
}
export class CaptureMergePreviewDto extends CaptureMergeDto {
  @ApiProperty({ type: String }) markdown!: string;
  @ApiProperty({ type: String }) digest!: string;
}
@ApiSchema(closedSchema)
export class CaptureMergeCommitDto {
  @ApiProperty({ type: String, format: 'uuid' }) clientOperationId!: string;
  @ApiProperty({ type: String, pattern: '^[a-f0-9]{64}$' }) digest!: string;
}
export class CaptureMergeReceiptDto extends CaptureBatchReceiptDto {
  @ApiProperty({ type: String, format: 'uuid' }) documentId!: string;
  @ApiProperty({ type: String }) webPath!: string;
}
@ApiSchema(closedSchema)
export class CaptureSuggestionRequestDto {
  @ApiProperty({ type: String, format: 'uuid' }) clientOperationId!: string;
}
export class CaptureSuggestionDto {
  @ApiProperty({ type: String, format: 'uuid' }) clientOperationId!: string;
  @ApiProperty({ type: String, format: 'uuid' }) conversationId!: string;
  @ApiProperty({ type: String, format: 'uuid' }) runId!: string;
  @ApiProperty({ type: String }) status!: string;
  @ApiProperty({ type: String, nullable: true }) markdown!: string | null;
}
