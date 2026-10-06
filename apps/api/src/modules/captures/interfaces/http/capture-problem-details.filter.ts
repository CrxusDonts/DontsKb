import { type ArgumentsHost, Catch, type ExceptionFilter } from '@nestjs/common';
import {
  CaptureAccessDeniedError,
  CaptureAssetNotFoundError,
  CaptureNotFoundError,
  CaptureOperationConflictError,
  CaptureRevisionConflictError,
  InvalidCaptureRequestError,
} from '../../application/capture-service';

@Catch(
  CaptureAccessDeniedError,
  CaptureAssetNotFoundError,
  CaptureNotFoundError,
  CaptureOperationConflictError,
  CaptureRevisionConflictError,
  InvalidCaptureRequestError,
)
export class CaptureProblemDetailsFilter implements ExceptionFilter<Error> {
  catch(error: Error, host: ArgumentsHost): void {
    const [status, code, title]: [number, string, string] =
      error instanceof CaptureOperationConflictError
        ? [409, 'CAPTURE_OPERATION_CONFLICT', 'Capture operation conflict']
        : error instanceof CaptureRevisionConflictError
          ? [409, 'CAPTURE_REVISION_CONFLICT', 'Capture revision conflict']
          : error instanceof CaptureNotFoundError
            ? [404, 'CAPTURE_NOT_FOUND', 'Capture not found']
            : error instanceof CaptureAssetNotFoundError
              ? [404, 'ASSET_NOT_FOUND', 'Asset not found']
              : error instanceof CaptureAccessDeniedError
                ? [403, 'CAPTURE_ACCESS_DENIED', 'Workspace access denied']
                : [400, 'INVALID_REQUEST', 'Invalid capture request'];
    const response = host
      .switchToHttp()
      .getResponse<{ status(code: number): { type(value: string): { json(body: object): void } } }>();
    response
      .status(status)
      .type('application/problem+json')
      .json({
        type: `https://dontskb.local/problems/${code.toLowerCase().replaceAll('_', '-')}`,
        status,
        code,
        title,
        detail: error instanceof InvalidCaptureRequestError && error.message ? error.message : title,
      });
  }
}
