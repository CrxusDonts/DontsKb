export { RevisionConflictError } from '../domain/document';
export { DocumentTreeCycleError } from '../domain/document-tree';

export class DocumentNotFoundError extends Error {
  constructor(id: string) {
    super(`Document ${id} was not found.`);
    this.name = 'DocumentNotFoundError';
  }
}

export class DocumentVersionNotFoundError extends Error {
  constructor(id: string) {
    super(`Document version ${id} was not found.`);
    this.name = 'DocumentVersionNotFoundError';
  }
}

export class InvalidDocumentMoveError extends Error {
  constructor(beforeDocumentId: string) {
    super(`Document ${beforeDocumentId} is not a sibling in the target location.`);
    this.name = 'InvalidDocumentMoveError';
  }
}

export class InvalidTagNameError extends Error {
  constructor() {
    super('Tag names must contain between 1 and 64 Unicode code points.');
    this.name = 'InvalidTagNameError';
  }
}

export class TooManyDocumentTagsError extends Error {
  constructor(limit: number) {
    super(`A document can have at most ${limit} tags.`);
    this.name = 'TooManyDocumentTagsError';
  }
}
