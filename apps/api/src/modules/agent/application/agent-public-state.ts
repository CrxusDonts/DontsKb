import type { AgentProposal, AgentRun } from '../domain/agent-state';
export function publicRun({
  toolScope: _scope,
  sessionId: _session,
  leaseOwner: _owner,
  leaseExpiresAt: _lease,
  fencingToken: _fence,
  modelBinding: _binding,
  ...run
}: AgentRun) {
  return run;
}
export function publicProposal({
  request: _request,
  decisionOperationId: _decisionOperationId,
  decisionHash: _decisionHash,
  ...proposal
}: AgentProposal) {
  return proposal;
}
