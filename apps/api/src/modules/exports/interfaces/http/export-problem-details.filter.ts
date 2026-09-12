import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Catch, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';

import {
  ExportAssetIntegrityError,
  ExportAssetMissingError,
  ExportContentVersionError,
  ExportSelectionUnavailableError,
  ExportTooLargeError,
} from '../../application/workspace-export-service';

export class ExportProblemDetailsDto {
  @ApiProperty({ type: String })
  type!: string;

  @ApiProperty({ type: String })
  title!: string;

  @ApiProperty({ type: Number })
  status!: number;

  @ApiProperty({ type: String })
  code!: string;

  @ApiPropertyOptional({ type: String })
  detail?: string;
}

type ExportHttpError =
  | ExportTooLargeError
  | ExportAssetMissingError
  | ExportAssetIntegrityError
  | ExportContentVersionError
  | ExportSelectionUnavailableError;

@Catch(
  ExportTooLargeError,
  ExportAssetMissingError,
  ExportAssetIntegrityError,
  ExportContentVersionError,
  ExportSelectionUnavailableError,
)
export class ExportProblemDetailsFilter implements ExceptionFilter<ExportHttpError> {
  catch(exception: ExportHttpError, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<{
      status(status: number): { type(contentType: string): { json(body: object): void } };
    }>();

    if (exception instanceof ExportTooLargeError) {
      this.respond(response, 413, 'export-too-large', 'Export too large', 'EXPORT_TOO_LARGE', exception.message);
      return;
    }
    if (exception instanceof ExportSelectionUnavailableError) {
      this.respond(
        response,
        404,
        'export-selection-unavailable',
        'Export selection unavailable',
        'EXPORT_SELECTION_UNAVAILABLE',
        exception.message,
      );
      return;
    }
    if (exception instanceof ExportAssetMissingError) {
      this.respond(
        response,
        422,
        'export-asset-missing',
        'Export asset missing',
        'EXPORT_ASSET_MISSING',
        exception.message,
      );
      return;
    }
    if (exception instanceof ExportAssetIntegrityError) {
      this.respond(
        response,
        422,
        'export-asset-integrity',
        'Export asset integrity failure',
        'EXPORT_ASSET_INTEGRITY',
        exception.message,
      );
      return;
    }
    this.respond(
      response,
      422,
      'export-content-version',
      'Unsupported export content version',
      'EXPORT_CONTENT_VERSION_UNSUPPORTED',
      exception.message,
    );
  }

  private respond(
    response: { status(status: number): { type(contentType: string): { json(body: object): void } } },
    status: number,
    slug: string,
    title: string,
    code: string,
    detail: string,
  ): void {
    response
      .status(status)
      .type('application/problem+json')
      .json({
        type: `https://dontskb.local/problems/${slug}`,
        title,
        status,
        code,
        detail,
      });
  }
}
