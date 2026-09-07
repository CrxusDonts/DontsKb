import { InvalidDocumentTitleError } from '../../domain/document-title';
import { BadRequestException, Catch, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';

import { DocumentNotFoundError, DocumentTreeCycleError, DocumentVersionNotFoundError, InvalidDocumentMoveError, InvalidTagNameError, RevisionConflictError, TooManyDocumentTagsError } from '../../application/knowledge-errors';
import { AssetNotFoundError } from '../../../assets/domain/asset';

type KnowledgeHttpError = InvalidDocumentTitleError | AssetNotFoundError | BadRequestException | DocumentNotFoundError | DocumentVersionNotFoundError | DocumentTreeCycleError | InvalidDocumentMoveError | InvalidTagNameError | RevisionConflictError | TooManyDocumentTagsError;

@Catch(InvalidDocumentTitleError, AssetNotFoundError, BadRequestException, DocumentNotFoundError, DocumentVersionNotFoundError, DocumentTreeCycleError, InvalidDocumentMoveError, InvalidTagNameError, RevisionConflictError, TooManyDocumentTagsError)
export class ProblemDetailsFilter implements ExceptionFilter<KnowledgeHttpError> {
  catch(exception: KnowledgeHttpError, host: ArgumentsHost): void {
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

    if (exception instanceof InvalidDocumentTitleError) {
      response.status(400).type('application/problem+json').json({
        type: 'https://dontskb.local/problems/invalid-request',
        title: 'Invalid request',
        status: 400,
        code: 'INVALID_REQUEST',
        detail: exception.message,
      });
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

    if (exception instanceof DocumentTreeCycleError) {
      response.status(400).type('application/problem+json').json({
        type: 'https://dontskb.local/problems/document-tree-cycle',
        title: 'Document tree cycle',
        status: 400,
        code: 'DOCUMENT_TREE_CYCLE',
        detail: exception.message,
      });
      return;
    }

    if (exception instanceof InvalidDocumentMoveError) {
      response.status(400).type('application/problem+json').json({
        type: 'https://dontskb.local/problems/invalid-document-move',
        title: 'Invalid document move',
        status: 400,
        code: 'INVALID_DOCUMENT_MOVE',
        detail: exception.message,
      });
      return;
    }

    if (exception instanceof InvalidTagNameError || exception instanceof TooManyDocumentTagsError) {
      response.status(400).type('application/problem+json').json({
        type: 'https://dontskb.local/problems/invalid-tag-request',
        title: 'Invalid tag request',
        status: 400,
        code: 'INVALID_TAG_REQUEST',
        detail: exception.message,
      });
      return;
    }

    if (exception instanceof AssetNotFoundError) {
      response.status(404).type('application/problem+json').json({
        type: 'https://dontskb.local/problems/asset-not-found',
        title: 'Asset not found',
        status: 404,
        code: 'ASSET_NOT_FOUND',
        detail: exception.message,
      });
      return;
    }

    if (exception instanceof DocumentVersionNotFoundError) {
      response.status(404).type('application/problem+json').json({
        type: 'https://dontskb.local/problems/document-version-not-found',
        title: 'Document version not found',
        status: 404,
        code: 'DOCUMENT_VERSION_NOT_FOUND',
        detail: exception.message,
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
