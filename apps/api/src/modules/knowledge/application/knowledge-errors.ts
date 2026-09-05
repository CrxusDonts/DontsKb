export { RevisionConflictError } from '../domain/document';
export { DocumentTreeCycleError } from '../domain/document-tree';

export class DocumentNotFoundError extends Error {
  constructor(id: string) {
    super(`Document ${id} was not found.`);
    this.name = 'DocumentNotFoundError';
  }
}

export class InvalidDocumentMoveError extends Error {
  constructor(beforeDocumentId: string) {
    super(`Document ${beforeDocumentId} is not a sibling in the target location.`);
    this.name = 'InvalidDocumentMoveError';
  }
}
