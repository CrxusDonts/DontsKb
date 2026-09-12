import { parseEditorDocument, type EditorDocument } from '@dontskb/editor';
import type { AgentProposal } from '../domain/agent-state';
import { documentChangeRequestSchema } from '../../knowledge/application/document-changes-service';
import { AgentConflictError } from './agent-errors';

export type ProposalBaseline = { title: string; content: EditorDocument };
export type ProposalRefinementState = {
  proposalId: string;
  status: AgentProposal['status'];
  action: NonNullable<AgentProposal['action']>;
  refinable: boolean;
  reason?: 'page_proposal' | 'document_mismatch' | 'settled' | 'expired' | 'snapshot_unavailable';
};

/** Authoritative refinement state. The application decides it; a model never constructs or passes it. */
export function refinementState(proposal: AgentProposal, documentId?: string): ProposalRefinementState {
  const action = proposal.action ?? 'content';
  const state = { proposalId: proposal.id, status: proposal.status, action };
  if (action !== 'content') return { ...state, refinable: false, reason: 'page_proposal' };
  if (documentId !== undefined && proposal.documentId !== documentId)
    return { ...state, refinable: false, reason: 'document_mismatch' };
  if (!['pending', 'rejected'].includes(proposal.status)) return { ...state, refinable: false, reason: 'settled' };
  if (Date.parse(proposal.expiresAt) <= Date.now()) return { ...state, refinable: false, reason: 'expired' };
  const preview = proposal.preview as { document?: { content?: unknown } };
  if (!preview?.document?.content) return { ...state, refinable: false, reason: 'snapshot_unavailable' };
  return { ...state, refinable: true };
}
export function refinementBaseline(proposal: AgentProposal, documentId?: string): ProposalBaseline | null {
  if (!refinementState(proposal, documentId).refinable) return null;
  const preview = proposal.preview as { document?: { title?: string; content?: unknown } };
  return { title: preview.document?.title ?? '', content: parseEditorDocument(preview.document?.content) };
}
export function refinementSnapshot(proposal: AgentProposal): ProposalBaseline {
  const baseline = refinementBaseline(proposal);
  if (baseline) return baseline;
  const reason = refinementState(proposal).reason;
  throw new AgentConflictError(
    reason === 'page_proposal'
      ? 'Only content proposals support refinement'
      : reason === 'snapshot_unavailable'
        ? 'Proposal snapshot is unavailable'
        : 'Proposal cannot be refined',
  );
}
export function combineRefinement(
  proposal: AgentProposal,
  request: ReturnType<typeof documentChangeRequestSchema.parse>,
) {
  refinementSnapshot(proposal);
  const previous = documentChangeRequestSchema.parse(proposal.request);
  if (request.baseRevision !== proposal.baseRevision || previous.baseRevision !== request.baseRevision)
    throw new AgentConflictError('Proposal revision changed');
  return documentChangeRequestSchema.parse({
    ...request,
    ...(request.title === undefined && previous.title !== undefined ? { title: previous.title } : {}),
    operations: [...previous.operations, ...request.operations],
  });
}
