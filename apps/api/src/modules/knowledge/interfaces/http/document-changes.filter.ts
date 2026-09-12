import { ContentOperationError } from '@dontskb/editor';
import { Catch, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import { BlockNotFoundError, IdempotencyConflictError } from '../../application/document-changes-errors';

@Catch(ContentOperationError, IdempotencyConflictError, BlockNotFoundError)
export class DocumentChangesFilter implements ExceptionFilter {
  catch(error: ContentOperationError | IdempotencyConflictError | BlockNotFoundError, host: ArgumentsHost): void {
    const status = error instanceof IdempotencyConflictError ? 409 : error instanceof BlockNotFoundError ? 404 : 400;
    const code =
      error instanceof ContentOperationError
        ? error.code
        : error instanceof IdempotencyConflictError
          ? 'IDEMPOTENCY_CONFLICT'
          : 'BLOCK_NOT_FOUND';
    host
      .switchToHttp()
      .getResponse()
      .status(status)
      .type('application/problem+json')
      .json({
        type: `https://dontskb.local/problems/${code.toLowerCase().replaceAll('_', '-')}`,
        title: 'Document changes failed',
        status,
        code,
        detail: error.message,
        ...(error instanceof ContentOperationError ? { operationIndex: error.operationIndex } : {}),
        ...(error instanceof ContentOperationError && error.issues !== undefined ? { issues: error.issues } : {}),
        ...('blockId' in error && error.blockId !== undefined ? { blockId: error.blockId } : {}),
      });
  }
}
