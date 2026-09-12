import {
  BadRequestException,
  Catch,
  PayloadTooLargeException,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';

import {
  AssetFileRequiredError,
  AssetNotFoundError,
  AssetTooLargeError,
  InvalidAssetContentError,
  InvalidAssetIdError,
  UnsupportedAssetTypeError,
} from '../../domain/asset';
import { AssetStorageError, DirectUploadUnavailableError } from '../../domain/asset-upload';

type AssetHttpError =
  | AssetStorageError
  | DirectUploadUnavailableError
  | AssetFileRequiredError
  | AssetNotFoundError
  | AssetTooLargeError
  | BadRequestException
  | InvalidAssetContentError
  | InvalidAssetIdError
  | UnsupportedAssetTypeError
  | PayloadTooLargeException;

@Catch(
  AssetStorageError,
  DirectUploadUnavailableError,
  AssetFileRequiredError,
  BadRequestException,
  AssetNotFoundError,
  AssetTooLargeError,
  InvalidAssetContentError,
  InvalidAssetIdError,
  UnsupportedAssetTypeError,
  PayloadTooLargeException,
)
export class AssetProblemDetailsFilter implements ExceptionFilter<AssetHttpError> {
  catch(exception: AssetHttpError, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<{
      status(status: number): { type(contentType: string): { json(body: object): void } };
    }>();

    if (exception instanceof AssetStorageError) {
      this.respond(
        response,
        503,
        'asset-storage-unavailable',
        'Asset storage unavailable',
        'ASSET_STORAGE_UNAVAILABLE',
        exception.message,
      );
      return;
    }
    if (exception instanceof DirectUploadUnavailableError) {
      this.respond(
        response,
        409,
        'asset-direct-upload-unavailable',
        'Direct upload unavailable',
        'ASSET_DIRECT_UPLOAD_UNAVAILABLE',
        exception.message,
      );
      return;
    }
    if (exception instanceof AssetNotFoundError) {
      this.respond(response, 404, 'asset-not-found', 'Asset not found', 'ASSET_NOT_FOUND', exception.message);
      return;
    }
    if (exception instanceof AssetTooLargeError || exception instanceof PayloadTooLargeException) {
      this.respond(
        response,
        413,
        'asset-too-large',
        'Asset too large',
        'ASSET_TOO_LARGE',
        'The asset exceeds the 20 MiB upload limit.',
      );
      return;
    }
    if (exception instanceof UnsupportedAssetTypeError) {
      this.respond(
        response,
        415,
        'asset-unsupported-type',
        'Unsupported asset type',
        'ASSET_UNSUPPORTED_TYPE',
        exception.message,
      );
      return;
    }
    if (exception instanceof AssetFileRequiredError) {
      this.respond(
        response,
        400,
        'asset-file-required',
        'Asset file required',
        'ASSET_FILE_REQUIRED',
        exception.message,
      );
      return;
    }
    if (exception instanceof InvalidAssetIdError) {
      this.respond(response, 400, 'invalid-asset-id', 'Invalid asset id', 'INVALID_ASSET_ID', exception.message);
      return;
    }
    if (exception instanceof BadRequestException) {
      this.respond(
        response,
        400,
        'invalid-asset-multipart',
        'Invalid asset multipart request',
        'ASSET_INVALID_MULTIPART',
        exception.message,
      );
      return;
    }
    this.respond(
      response,
      400,
      'invalid-asset-content',
      'Invalid asset content',
      'ASSET_INVALID_CONTENT',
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
