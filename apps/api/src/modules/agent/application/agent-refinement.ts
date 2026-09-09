import { ConflictException } from '@nestjs/common';
import { parseEditorDocument } from '@dontskb/editor';
import type { AgentProposal } from '../domain/agent-state';
import { documentChangeRequestSchema } from '../../knowledge/application/document-changes-service';

export function refinementSnapshot(proposal: AgentProposal) {
 if (proposal.action && proposal.action !== 'content') throw new ConflictException('Only content proposals support refinement');
 if (!['pending', 'rejected'].includes(proposal.status) || Date.parse(proposal.expiresAt) <= Date.now()) throw new ConflictException('Proposal cannot be refined');
 const preview = proposal.preview as { document?: { title?: string; content?: unknown } };
 if (!preview?.document?.content) throw new ConflictException('Proposal snapshot is unavailable');
 return { title: preview.document.title ?? '', content: parseEditorDocument(preview.document.content) };
}
export function combineRefinement(proposal: AgentProposal, request: ReturnType<typeof documentChangeRequestSchema.parse>) {
 refinementSnapshot(proposal);
 const previous = documentChangeRequestSchema.parse(proposal.request);
 if (request.baseRevision !== proposal.baseRevision || previous.baseRevision !== request.baseRevision) throw new ConflictException('Proposal revision changed');
 return documentChangeRequestSchema.parse({ ...request, ...(request.title === undefined && previous.title !== undefined ? {title:previous.title} : {}), operations:[...previous.operations,...request.operations] });
}
