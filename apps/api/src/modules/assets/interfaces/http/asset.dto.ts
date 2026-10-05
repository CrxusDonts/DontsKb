import { ApiProperty, ApiSchema } from '@nestjs/swagger';

@ApiSchema({ name: 'UploadAssetDto' })
export class UploadAssetDto {
  @ApiProperty({ type: 'string', format: 'binary' })
  file!: string;
}

export class AssetResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String })
  filename!: string;

  @ApiProperty({ type: String })
  mimeType!: string;

  @ApiProperty({ type: Number })
  size!: number;

  @ApiProperty({ type: String, pattern: '^[0-9a-f]{64}$' })
  sha256!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;
}

export class AssetProblemDetailsDto {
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

export class AssetStorageConfigDto {
  @ApiProperty({
    type: [String],
    description:
      'Private storage origins that must be excluded from HTML preview resource access. Contains no credentials.',
  })
  htmlExcludedOrigins!: string[];

  @ApiProperty({ type: Boolean })
  directUpload!: boolean;
}

export class InitiateAssetUploadDto {
  @ApiProperty({ type: String, maxLength: 1024 })
  filename!: string;
  @ApiProperty({ type: String, maxLength: 255 })
  mimeType!: string;
  @ApiProperty({ type: 'integer', minimum: 1, maximum: 20971520 })
  size!: number;
}

export class AssetUploadGrantDto {
  @ApiProperty({ type: String, format: 'uuid' })
  assetId!: string;
  @ApiProperty({ type: String, format: 'uri' })
  uploadUrl!: string;
  @ApiProperty({ type: String, enum: ['PUT'] })
  method!: 'PUT';
  @ApiProperty({ type: 'object', additionalProperties: { type: 'string' } })
  headers!: Record<string, string>;
  @ApiProperty({ type: String, format: 'date-time' })
  expiresAt!: string;
}

export class AssetAccessRequestDto {
  @ApiProperty({ type: 'array', maxItems: 100, items: { type: 'string', format: 'uuid' } })
  assetIds!: string[];
}

export class AssetAccessDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;
  @ApiProperty({ type: String, description: 'Short-lived S3 GET URL or same-origin protected content path.' })
  url!: string;
  @ApiProperty({ type: String, format: 'date-time' })
  expiresAt!: string;
}

export class AssetAccessBatchDto {
  @ApiProperty({ type: [AssetAccessDto] })
  assets!: AssetAccessDto[];
}
