import { ApiProperty, ApiPropertyOptional, ApiSchema, OmitType } from '@nestjs/swagger';
import { CaptureEnrichmentSummaryDto } from './capture-enrichment.dto';
import type { CaptureDetail, CaptureReceipt } from '../../application/capture-ports';

const closedSchema = { additionalProperties: false, description: 'Unknown properties are rejected.' };
@ApiSchema(closedSchema)
export class BrowserCapturePreviewDto {
  @ApiPropertyOptional({ type: String, maxLength: 300 }) title?: string;
  @ApiPropertyOptional({ type: String, maxLength: 2000 }) description?: string;
  @ApiPropertyOptional({ type: String, maxLength: 200 }) siteName?: string;
}
@ApiSchema(closedSchema)
export class CreateCaptureDto {
  @ApiProperty({ type: String, format: 'uuid' }) clientOperationId!: string;
  @ApiProperty({ type: String, maxLength: 20000 }) rawText!: string;
  @ApiProperty({ enum: ['web', 'cli', 'extension'] }) source!: 'web' | 'cli' | 'extension';
  @ApiPropertyOptional({ type: String, format: 'uri', maxLength: 4096 }) sourceUrl?: string;
  @ApiPropertyOptional({ type: String, maxLength: 300 }) userTitle?: string;
  @ApiPropertyOptional({ type: String, maxLength: 10000 }) note?: string;
  @ApiPropertyOptional({ type: 'array', items: { type: 'string', format: 'uuid' }, maxItems: 20 }) assetIds?: string[];
  @ApiPropertyOptional({ type: BrowserCapturePreviewDto }) browserPreview?: BrowserCapturePreviewDto;
}
@ApiSchema(closedSchema)
export class CaptureRevisionDto {
  @ApiProperty({ type: Number, minimum: 1, maximum: 2147483646 }) baseRevision!: number;
}
@ApiSchema(closedSchema)
export class UpdateCaptureDto extends CaptureRevisionDto {
  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 300 }) userTitle?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 10000 }) note?: string | null;
}
export class CaptureReceiptDto implements CaptureReceipt {
  @ApiProperty({ type: String, format: 'uuid' }) captureId!: string;
  @ApiProperty({ type: Number }) revision!: number;
  @ApiProperty({ enum: ['pending', 'ready', 'unavailable'] }) previewStatus!: CaptureReceipt['previewStatus'];
  @ApiProperty({
    type: Boolean,
    description: 'Whether another active capture with the same source URL existed at creation.',
  })
  duplicateUrl!: boolean;
  @ApiProperty({ type: String }) webPath!: string;
}
export class CaptureDocumentLinkDto {
  @ApiProperty({ type: String, format: 'uuid' }) documentId!: string;
  @ApiProperty({ type: String }) title!: string;
  @ApiProperty({ enum: ['active', 'trashed'] }) status!: 'active' | 'trashed';
}
@ApiSchema(closedSchema)
export class LinkCaptureDocumentsDto {
  @ApiProperty({ type: 'array', items: { type: 'string', format: 'uuid' }, minItems: 1, maxItems: 50 })
  documentIds!: string[];
}
@ApiSchema(closedSchema)
export class PreviewCaptureDocumentDto extends CaptureRevisionDto {
  @ApiPropertyOptional({ type: String, minLength: 1, maxLength: 500 }) title?: string;
  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true }) parentId?: string | null;
}
export class CaptureDocumentPreviewDto {
  @ApiProperty({ type: String, format: 'uuid' }) captureId!: string;
  @ApiProperty({ type: Number }) captureRevision!: number;
  @ApiProperty({ type: String }) title!: string;
  @ApiProperty({ type: String }) markdown!: string;
  @ApiProperty({ type: String, nullable: true }) parentId!: string | null;
  @ApiProperty({ type: String, nullable: true }) sourceUrl!: string | null;
  @ApiProperty({ type: String }) digest!: string;
  @ApiProperty({ type: String, format: 'uuid' }) clientOperationId!: string;
}
@ApiSchema(closedSchema)
export class CreateCaptureDocumentDto extends CaptureRevisionDto {
  @ApiProperty({ type: String, minLength: 1, maxLength: 500 }) title!: string;
  @ApiProperty({ type: String, maxLength: 250000 }) markdown!: string;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) parentId!: string | null;
  @ApiProperty({ type: String, pattern: '^[a-f0-9]{64}$' }) digest!: string;
  @ApiProperty({ type: String, format: 'uuid' }) clientOperationId!: string;
}
export class CaptureDocumentReceiptDto {
  @ApiProperty({ type: String, format: 'uuid' }) captureId!: string;
  @ApiProperty({ type: String, format: 'uuid' }) documentId!: string;
  @ApiProperty({ type: Number }) captureRevision!: number;
  @ApiProperty({ type: String }) webPath!: string;
}
export class CaptureOrganizationDto {
  @ApiProperty({ type: Number, minimum: 0, description: 'Currently active linked pages.' })
  linkedDocumentCount!: number;
  @ApiProperty({
    type: Number,
    minimum: 0,
    description: 'Active linked pages with a matching persisted successful generation receipt.',
  })
  generatedDocumentCount!: number;
  @ApiProperty({ type: Number, minimum: 0 }) trashedDocumentCount!: number;
}
export class CaptureDetailDto extends OmitType(CreateCaptureDto, [
  'browserPreview',
  'userTitle',
  'note',
  'sourceUrl',
  'assetIds',
] as const) {
  @ApiPropertyOptional({ type: CaptureEnrichmentSummaryDto, nullable: true })
  enrichment?: CaptureEnrichmentSummaryDto | null;
  @ApiProperty({ enum: ['pending', 'organized', 'archived'] }) organizationState!: CaptureDetail['organizationState'];
  @ApiProperty({ enum: ['pending', 'organized'], nullable: true }) archivedFrom!: CaptureDetail['archivedFrom'];
  @ApiPropertyOptional({
    type: CaptureOrganizationDto,
    description: 'Present on list and detail results. Trashed linked pages do not count as organized.',
  })
  organization?: CaptureOrganizationDto;
  @ApiPropertyOptional({ type: [CaptureDocumentLinkDto] }) documentLinks?: CaptureDocumentLinkDto[];
  @ApiProperty({ type: String, format: 'uuid' }) id!: string;
  @ApiProperty({ type: String, format: 'uuid' }) workspaceId!: string;
  @ApiProperty({ type: String, format: 'uuid' }) actorId!: string;
  @ApiProperty({ enum: ['note', 'link', 'quote', 'image'] }) kind!: CaptureDetail['kind'];
  @ApiProperty({ type: String, nullable: true }) sourceUrl!: string | null;
  @ApiProperty({ type: String, nullable: true }) userTitle!: string | null;
  @ApiProperty({ type: String, nullable: true }) note!: string | null;
  @ApiProperty({ type: String }) displayTitle!: string;
  @ApiProperty({ type: String, nullable: true }) previewTitle!: string | null;
  @ApiProperty({ type: String, nullable: true }) previewDescription!: string | null;
  @ApiProperty({ type: String, nullable: true }) previewSiteName!: string | null;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) previewImageAssetId!: string | null;
  @ApiProperty({ enum: ['pending', 'ready', 'unavailable'] }) previewStatus!: CaptureDetail['previewStatus'];
  @ApiProperty({ type: Number, nullable: true }) previewSourceRevision!: number | null;
  @ApiProperty({ type: Number }) revision!: number;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) trashedAt!: string | null;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt!: string;
  @ApiProperty({ type: String, format: 'date-time' }) updatedAt!: string;
  @ApiProperty({ type: 'array', items: { type: 'string', format: 'uuid' } }) assetIds!: string[];
}
export class CapturePageDto {
  @ApiProperty({ type: [CaptureDetailDto] }) items!: CaptureDetailDto[];
  @ApiProperty({ type: String, nullable: true }) nextCursor!: string | null;
}
export function toHttpCapture(capture: CaptureDetail): CaptureDetailDto {
  return {
    ...capture,
    trashedAt: capture.trashedAt?.toISOString() ?? null,
    createdAt: capture.createdAt.toISOString(),
    updatedAt: capture.updatedAt.toISOString(),
  };
}
