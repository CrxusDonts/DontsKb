import type { EditorBlock, EditorDocument } from '@dontskb/editor';
import type { AgentProposal } from './agent-types';

function object(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}
/** A changed block is a valid navigation anchor only for the confirmed, currently saved version. */
export function appliedChangeTarget(
  proposal: AgentProposal,
  current: {
    id?: string | undefined;
    revision?: number | undefined;
    saved: boolean;
    content?: EditorDocument | undefined;
  },
): string | undefined {
  if (
    proposal.status !== 'applied' ||
    (proposal.action && proposal.action !== 'content') ||
    !current.saved ||
    current.id !== proposal.documentId ||
    !current.content
  )
    return;
  const receipt = object(proposal.receipt);
  const document = object(receipt?.document);
  if (
    document?.id !== proposal.documentId ||
    typeof document.revision !== 'number' ||
    document.revision !== current.revision
  )
    return;
  if (!Array.isArray(receipt?.changedBlockIds)) return;
  const ids = new Set<string>();
  const visit = (node: EditorBlock) => {
    if (typeof node.attrs?.blockId === 'string') ids.add(node.attrs.blockId);
    node.content?.forEach(visit);
  };
  visit(current.content);
  return receipt.changedBlockIds.find((id): id is string => typeof id === 'string' && ids.has(id));
}
