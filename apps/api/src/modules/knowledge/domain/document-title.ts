export class InvalidDocumentTitleError extends Error {
  constructor() {
    super('Document title must contain between 1 and 500 characters after trimming.');
    this.name = 'InvalidDocumentTitleError';
  }
}

export function normalizeDocumentTitle(title: string): string {
  const normalized = title.trim();
  if (normalized.length === 0 || normalized.length > 500) throw new InvalidDocumentTitleError();
  return normalized;
}
