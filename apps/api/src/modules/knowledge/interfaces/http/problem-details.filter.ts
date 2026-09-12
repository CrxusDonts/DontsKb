import { InvalidDocumentTitleError } from '../../domain/document-title';
import { BadRequestException, Catch, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';

import {
  DocumentNotFoundError,
  DocumentTreeCycleError,
  DocumentVersionNotFoundError,
  InvalidDocumentMoveError,
  InvalidTagNameError,
  RevisionConflictError,
  TooManyDocumentTagsError,
} from '../../application/knowledge-errors';
import { ContentProtocolError } from '../../application/content-protocol-errors';
import { AssetNotFoundError } from '../../../assets/domain/asset';

type KnowledgeHttpError =
  | InvalidDocumentTitleError
  | AssetNotFoundError
  | BadRequestException
  | DocumentNotFoundError
  | DocumentVersionNotFoundError
  | DocumentTreeCycleError
  | InvalidDocumentMoveError
  | InvalidTagNameError
  | RevisionConflictError
  | TooManyDocumentTagsError
  | ContentProtocolError;

@Catch(
  InvalidDocumentTitleError,
  AssetNotFoundError,
  BadRequestException,
  DocumentNotFoundError,
  DocumentVersionNotFoundError,
  DocumentTreeCycleError,
  InvalidDocumentMoveError,
  InvalidTagNameError,
  RevisionConflictError,
  TooManyDocumentTagsError,
  ContentProtocolError,
)
export class ProblemDetailsFilter implements ExceptionFilter<KnowledgeHttpError> {
  catch(exception: KnowledgeHttpError, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<{
      status(status: number): { type(contentType: string): { json(body: object): void } };
    }>();

    if (exception instanceof BadRequestException) {
      const problem = exception.getResponse();
      response
        .status(exception.getStatus())
        .type('application/problem+json')
        .json(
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

    if (exception instanceof ContentProtocolError) {
      const detail = exception.detail ?? {};
      const reason = typeof detail.reason === 'string' ? detail.reason : undefined;
      const status =
        exception.code === 'not_found'
          ? 404
          : exception.code === 'revision_conflict' || exception.code === 'ambiguous_target'
            ? 409
            : 400;
      const code =
        exception.code === 'invalid_arguments'
          ? 'INVALID_REQUEST'
          : exception.code === 'not_found'
            ? 'BLOCK_NOT_FOUND'
            : exception.code === 'revision_conflict'
              ? 'DOCUMENT_REVISION_CONFLICT'
              : exception.code.toUpperCase();
      const title =
        exception.code === 'invalid_arguments'
          ? 'Invalid request'
          : exception.code === 'not_found'
            ? 'Block not found'
            : exception.code === 'revision_conflict'
              ? 'Document revision conflict'
              : exception.code === 'result_too_large'
                ? 'Result too large'
                : exception.code === 'content_invalid'
                  ? 'Invalid content'
                  : 'Ambiguous target';
      const message =
        typeof detail.message === 'string'
          ? detail.message
          : reason === 'no_match'
            ? 'The text to replace was not found in this block.'
            : exception.code === 'not_found'
              ? 'The referenced block does not exist.'
              : exception.code === 'revision_conflict'
                ? 'The content changed since this cursor was issued; restart reading from the first page.'
                : exception.code === 'result_too_large'
                  ? 'A single block exceeds the page size limit; read a narrower blockId.'
                  : exception.code === 'content_invalid'
                    ? 'The content in this edit is invalid.'
                    : exception.code === 'ambiguous_target'
                      ? 'The edit matches more than one location; narrow it to one target.'
                      : 'The request arguments are invalid.';
      response
        .status(status)
        .type('application/problem+json')
        .json({
          type: `https://dontskb.local/problems/${code.toLowerCase().replaceAll('_', '-')}`,
          title,
          status,
          code,
          detail: message,
          ...(typeof detail.issueCount === 'number' ? { issueCount: detail.issueCount } : {}),
          ...(Array.isArray(detail.issues) ? { issues: detail.issues } : {}),
          ...(typeof detail.editIndex === 'number' ? { editIndex: detail.editIndex } : {}),
          ...(typeof detail.blockId === 'string' ? { blockId: detail.blockId } : {}),
        });
      return;
    }

    if (exception instanceof RevisionConflictError) {
      response
        .status(409)
        .type('application/problem+json')
        .json({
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
