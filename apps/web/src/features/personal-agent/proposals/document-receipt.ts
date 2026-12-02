import type { BackendComponents } from '@dontskb/api-client';

type Proposal = BackendComponents['schemas']['AgentProposal'];
type Delivery = BackendComponents['schemas']['AgentDeliveryItem'];

export function isArticleProposal(proposal: Proposal) {
  return proposal.kind === 'document_edit' || proposal.kind === 'document_create';
}

export function articleReceipt(proposal: Proposal) {
  const receipt = proposal.receipt;
  if (
    !isArticleProposal(proposal) ||
    proposal.status !== 'applied' ||
    receipt?.action !== proposal.kind ||
    !receipt.operationId ||
    !receipt.targetId ||
    (proposal.kind === 'document_edit' && proposal.targetId !== receipt.targetId)
  )
    return undefined;
  return receipt;
}

export function hasArticleReceipt(delivery: Delivery, proposals: Proposal[]) {
  const ref = delivery.ref;
  if (delivery.status !== 'delivered' || ref?.refType !== 'document' || !delivery.receiptOperationId) return false;
  return proposals.some(proposal => {
    const receipt = articleReceipt(proposal);
    return (
      receipt &&
      delivery.kind === receipt.action &&
      receipt.operationId === delivery.receiptOperationId &&
      receipt.targetId === ref.documentId &&
      receipt.revision === ref.revision &&
      (!proposal.deliveryId || proposal.deliveryId === delivery.deliveryId)
    );
  });
}
