import { ApiProperty, ApiSchema } from '@nestjs/swagger';
import type { CaptureEnrichmentStatus } from '../../application/capture-enrichment-ports';
export class CaptureEnrichmentSummaryDto {
  @ApiProperty({ enum: ['pending', 'extracting', 'summarizing', 'ready', 'unavailable', 'skipped'] })
  status!: CaptureEnrichmentStatus;
  @ApiProperty({ type: String, nullable: true }) title!: string | null;
  @ApiProperty({ type: String, nullable: true }) summary!: string | null;
  @ApiProperty({ type: String, nullable: true }) errorCode!: string | null;
}
export class CaptureExtractedBodyDto {
  @ApiProperty({ type: String, maxLength: 40000 }) text!: string;
  @ApiProperty({ type: String, format: 'uri' }) url!: string;
  @ApiProperty({ type: String, format: 'date-time' }) fetchedAt!: string;
  @ApiProperty({ enum: ['tavily'] }) provider!: 'tavily';
  @ApiProperty({ type: Boolean }) truncated!: boolean;
}
export class CaptureAiResultDto {
  @ApiProperty({ type: String, maxLength: 300 }) title!: string;
  @ApiProperty({ type: String, maxLength: 2000 }) summary!: string;
  @ApiProperty({ type: [String], minItems: 1, maxItems: 5 }) suggestions!: string[];
  @ApiProperty({ type: String, nullable: true, maxLength: 1000 }) limitations!: string | null;
}
export class CaptureEnrichmentDto extends CaptureEnrichmentSummaryDto {
  @ApiProperty({ type: CaptureExtractedBodyDto, nullable: true }) body!: CaptureExtractedBodyDto | null;
  @ApiProperty({ type: CaptureAiResultDto, nullable: true }) result!: CaptureAiResultDto | null;
  @ApiProperty({ type: String, format: 'date-time' }) updatedAt!: string;
}
const closedSchema = { additionalProperties: false, description: 'Unknown properties are rejected.' };
@ApiSchema(closedSchema)
export class CaptureEnrichmentRetryDto {
  @ApiProperty({ type: String, format: 'uuid' }) clientOperationId!: string;
}

export class CaptureEnrichmentStateDto {
  @ApiProperty({ type: CaptureEnrichmentDto, nullable: true }) enrichment!: CaptureEnrichmentDto | null;
}
