import { Catch, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';

import { DocumentNotFoundError, RevisionConflictError } from '../../application/knowledge-errors';

@Catch(DocumentNotFoundError, RevisionConflictError)
export class ProblemDetailsFilter implements ExceptionFilter<DocumentNotFoundError | RevisionConflictError> {
  catch(exception: DocumentNotFoundError | RevisionConflictError, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<{
      status(status: number): { json(body: object): void };
    }>();

    if (exception instanceof RevisionConflictError) {
      response.status(409).json({
        type: 'https://dontskb.local/problems/document-revision-conflict',
        title: 'Document revision conflict',
        status: 409,
        code: 'DOCUMENT_REVISION_CONFLICT',
        detail: `The document changed after revision ${exception.expectedRevision}.`,
      });
      return;
    }

    response.status(404).json({
      type: 'https://dontskb.local/problems/document-not-found',
      title: 'Document not found',
      status: 404,
      code: 'DOCUMENT_NOT_FOUND',
      detail: exception.message,
    });
  }
}
