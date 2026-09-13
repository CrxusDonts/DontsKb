import type { SaveStatus } from '../documents/save-controller';
import type { AgentProposal } from './agent-types';

export function affectedDocumentIds(proposal: AgentProposal): string[] {
  const affected = proposal.preview.affectedPages;
  const ids = Array.isArray(affected)
    ? affected.flatMap(page =>
        typeof page === 'object' &&
        page !== null &&
        'documentId' in page &&
        typeof page.documentId === 'string' &&
        page.documentId
          ? [page.documentId]
          : [],
      )
    : [];
  return [...new Set([proposal.documentId, ...ids])];
}
export function applicationLockTarget(proposal: AgentProposal, currentDocumentId?: string): string {
  return currentDocumentId && affectedDocumentIds(proposal).includes(currentDocumentId)
    ? currentDocumentId
    : proposal.documentId;
}
export async function canApplyAgentProposal(
  proposal: AgentProposal,
  options: {
    readDraft: (id: string) => Promise<unknown>;
    beforeApply?: ((id: string) => Promise<boolean>) | undefined;
    currentDocumentId?: string | undefined;
    saveStatus?: SaveStatus | undefined;
  },
): Promise<boolean> {
  const ids = affectedDocumentIds(proposal);
  if (
    options.currentDocumentId &&
    ids.includes(options.currentDocumentId) &&
    options.saveStatus &&
    options.saveStatus !== 'saved'
  )
    return false;
  // Check the complete immutable impact scope before starting the confirmed operation.
  for (const id of ids) if (await options.readDraft(id)) return false;
  for (const id of ids) if (options.beforeApply && !(await options.beforeApply(id))) return false;
  return true;
}
