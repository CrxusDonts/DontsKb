import { BadRequestException, Catch, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';

import { DocumentNotFoundError, RevisionConflictError } from '../../application/knowledge-errors';

@Catch(BadRequestException, DocumentNotFoundError, RevisionConflictError)
export class ProblemDetailsFilter implements ExceptionFilter<BadRequestException | DocumentNotFoundError | RevisionConflictError> {
  catch(exception: BadRequestException | DocumentNotFoundError | RevisionConflictError, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<{
      status(status: number): { type(contentType: string): { json(body: object): void } };
    }>();

    if (exception instanceof BadRequestException) {
      const problem = exception.getResponse();
      response.status(exception.getStatus()).type('application/problem+json').json(
        typeof problem === 'string'
          ? {
            type: 'https://dontskb.local/problems/invalid-request',
            title: 'Invalid request',
            status: exception.getStatus(),
            code: 'INVALID_REQUEST',
            detail: problem,
          }
          : problem,
      );
      return;
    }

    if (exception instanceof RevisionConflictError) {
      response.status(409).type('application/problem+json').json({
        type: 'https://dontskb.local/problems/document-revision-conflict',
        title: 'Document revision conflict',
        status: 409,
        code: 'DOCUMENT_REVISION_CONFLICT',
        detail: `The document changed after revision ${exception.expectedRevision}.`,
      });
      return;
    }

    response.status(404).type('application/problem+json').json({
      type: 'https://dontskb.local/problems/document-not-found',
      title: 'Document not found',
      status: 404,
      code: 'DOCUMENT_NOT_FOUND',
      detail: exception.message,
    });
  }
}
