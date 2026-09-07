import { ApiProperty } from '@nestjs/swagger';

export class ImportUploadDto {
  @ApiProperty({ type: 'array', items: { type: 'string', format: 'binary' } })
  files!: string[];
}

export class ImportWarningDto {
  @ApiProperty({ type: String })
  path!: string;

  @ApiProperty({ type: String })
  message!: string;
}

export class ImportPreviewDocumentDto {
  @ApiProperty({ type: String })
  path!: string;

  @ApiProperty({ type: String })
  title!: string;

  @ApiProperty({ type: String, nullable: true })
  parentPath!: string | null;

  @ApiProperty({ type: [String] })
  tags!: readonly string[];
}

export class ImportPreviewDto {
  @ApiProperty({ type: [ImportPreviewDocumentDto] })
  documents!: ImportPreviewDocumentDto[];

  @ApiProperty({ type: Number })
  assetCount!: number;

  @ApiProperty({ type: [ImportWarningDto] })
  warnings!: ImportWarningDto[];
}

export class ImportedDocumentDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String })
  title!: string;

  @ApiProperty({ type: String })
  path!: string;
}

export class ImportCommitDto {
  @ApiProperty({ type: [ImportedDocumentDto] })
  documents!: ImportedDocumentDto[];

  @ApiProperty({ type: [ImportWarningDto] })
  warnings!: ImportWarningDto[];
}

export class ImportProblemDetailsDto {
  @ApiProperty({ type: String })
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
