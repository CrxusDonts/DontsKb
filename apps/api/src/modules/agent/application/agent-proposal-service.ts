import { ContentOperationError, ContentValidationError } from '@dontskb/editor';
import type { ActorContext, DocumentId } from '@dontskb/shared';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { AssetNotFoundError } from '../../assets/domain/asset';
import { BlockNotFoundError, IdempotencyConflictError } from '../../knowledge/application/document-changes-errors';
import {
  DocumentChangesService,
  documentChangeRequestSchema,
} from '../../knowledge/application/document-changes-service';
import {
  DocumentNotFoundError,
  DocumentTreeCycleError,
  InvalidDocumentMoveError,
  RevisionConflictError,
} from '../../knowledge/application/knowledge-errors';
import type { AgentProposal } from '../domain/agent-state';
import { AgentConflictError, AgentUnauthorizedError } from './agent-errors';
import { agentPageRequestSchema, AgentPageOperations, PageTreeChangedError } from './agent-page-operations';
import { noopAgentObserver, type AgentObserver } from './agent-observer';
import { AgentStore } from './agent-store';
import { projectAgentTaskProposalStatus } from './agent-task-completion';

function publicProposal({
  request: _request,
  decisionOperationId: _decisionOperationId,
  decisionHash: _decisionHash,
  ...proposal
}: AgentProposal) {
  return proposal;
}

export class AgentProposalService {
  constructor(
    private readonly store: AgentStore,
    private readonly changes: DocumentChangesService,
    private readonly observerFor: (workspaceId: string) => Promise<AgentObserver> = async () => noopAgentObserver,
    private readonly pageOperations?: AgentPageOperations,
  ) {}

  async decide(
    actor: ActorContext,
    sessionId: string,
    proposalId: string,
    digest: string,
    accept: boolean,
    clientOperationId: string | undefined,
    continueConversation: (conversationId: string) => Promise<void>,
  ) {
    if (!(await this.store.authorize(actor, sessionId))) throw new AgentUnauthorizedError();
    const id = await this.store.findProposal(actor, proposalId);
    // Persist intent before entering the document transaction. Retrying the same
    // operation can then reconcile a response lost after the write committed.
    const decisionTraceId = randomBytes(16).toString('hex');
    const intent = await this.store.mutateControl(
      actor,
      id,
      (state, emit) => {
        const proposal = state.proposals.find(proposal => proposal.id === proposalId)!;
        if (proposal.digest !== digest) throw new AgentConflictError('Proposal digest does not match');
        const run = state.runs.find(run => run.id === proposal.runId)!;
        if (proposal.status === 'executing' && !accept)
          throw new AgentConflictError('An executing operation must be reconciled before rejection');
        const operationId = clientOperationId ?? proposal.decisionOperationId ?? randomUUID();
        const decisionHash = createHash('sha256').update(JSON.stringify({ proposalId, digest, accept })).digest('hex');
        if (proposal.decisionOperationId !== undefined) {
          if (proposal.decisionOperationId !== operationId || proposal.decisionHash !== decisionHash)
            throw new AgentConflictError('Decision operation does not match the original request');
          if (proposal.status !== 'executing') return { proposal, run, execute: false, replaying: true };
        }
        if (proposal.status === 'applied') return { proposal, run, execute: false, replaying: false };
        if (proposal.status === 'executing') return { proposal, run, execute: true, replaying: true };
        if (proposal.status !== 'pending' || run.status !== 'waiting_confirmation')
          throw new AgentConflictError('Proposal is no longer pending');
        proposal.decisionOperationId = operationId;
        proposal.decisionHash = decisionHash;
        if (Date.parse(proposal.expiresAt) <= Date.now()) proposal.status = 'expired';
        else if (!accept) proposal.status = 'rejected';
        else proposal.status = 'executing';
        emit('proposal', run.id, {
          proposalId,
          status: proposal.status,
          documentId: proposal.documentId,
          traceId: decisionTraceId,
          sourceTraceId: run.traceId,
          action: accept ? 'confirm' : 'reject',
        });
        if (!state.proposals.some(item => item.runId === run.id && ['pending', 'executing'].includes(item.status))) {
          run.status = 'completed';
          emit('run_status', run.id, { status: run.status });
        }
        projectAgentTaskProposalStatus(state, run.id);
        return { proposal, run, execute: proposal.status === 'executing', replaying: false };
      },
      { proposalId, includeActive: false },
    );
    const observer = await this.observerFor(actor.workspaceId).catch(() => noopAgentObserver);
    const observation = observer.begin({
      kind: 'application',
      name: accept ? 'confirm_document_change' : 'reject_document_change',
      sessionId: id,
      runId: intent.run.id,
      traceId: decisionTraceId,
      traceName: 'proposal_decision',
      proposalId,
      input: { action: accept ? 'confirm' : 'reject', proposalId, baseRevision: intent.proposal.baseRevision },
      relatedTraceId: intent.run.traceId,
      spanId: randomBytes(8).toString('hex'),
    });
    if (!intent.execute) {
      observation.end({
        status:
          intent.proposal.status === 'applied'
            ? 'success'
            : intent.proposal.status === 'expired'
              ? 'expired'
              : 'rejected',
      });
      await continueConversation(id);
      return publicProposal(intent.proposal);
    }
    let receipt: unknown;
    try {
      if (!(await this.store.authorize(actor, sessionId))) throw new AgentUnauthorizedError();
      if (intent.proposal.action && intent.proposal.action !== 'content') {
        if (!this.pageOperations) throw new Error('Page operations unavailable');
        const payload = intent.proposal.request as {
          operationKey: string;
          pageRequest: unknown;
          treeFingerprint: string;
        };
        receipt = await this.pageOperations.apply(
          actor,
          payload.operationKey,
          agentPageRequestSchema.parse(payload.pageRequest),
          payload.treeFingerprint,
        );
      } else {
        receipt = await this.changes.change(
          actor,
          intent.proposal.documentId as DocumentId,
          documentChangeRequestSchema.parse(intent.proposal.request),
          false,
          new Date(),
        );
      }
    } catch (error) {
      const pageOperation = Boolean(intent.proposal.action && intent.proposal.action !== 'content');
      const conflict =
        error instanceof RevisionConflictError ||
        error instanceof PageTreeChangedError ||
        error instanceof AssetNotFoundError ||
        error instanceof InvalidDocumentMoveError ||
        error instanceof DocumentTreeCycleError ||
        error instanceof ContentOperationError ||
        error instanceof ContentValidationError ||
        error instanceof BlockNotFoundError ||
        error instanceof IdempotencyConflictError ||
        (error instanceof DocumentNotFoundError && (!intent.replaying || pageOperation));
      await this.store.mutateControl(
        actor,
        id,
        (state, emit) => {
          const proposal = state.proposals.find(proposal => proposal.id === proposalId)!;
          if (proposal.status === 'applied') return;
          if (conflict) proposal.status = 'conflict';
          const run = state.runs.find(run => run.id === proposal.runId)!;
          run.errorCode = conflict ? 'revision_conflict' : 'write_outcome_unknown';
          emit('proposal', run.id, {
            proposalId,
            status: proposal.status,
            outcome: conflict ? 'conflict' : 'unknown',
            documentId: proposal.documentId,
            traceId: decisionTraceId,
            sourceTraceId: intent.run.traceId,
            action: accept ? 'confirm' : 'reject',
          });
          if (!state.proposals.some(item => item.runId === run.id && ['pending', 'executing'].includes(item.status))) {
            run.status = 'completed';
            emit('run_status', run.id, { status: run.status });
          }
          projectAgentTaskProposalStatus(state, run.id);
        },
        { proposalId, includeActive: false },
      );
      observation.end({
        status: conflict ? 'conflict' : 'unknown',
        errorCode: conflict ? 'revision_conflict' : 'unknown',
      });
      await continueConversation(id);
      if (conflict)
        return publicProposal(
          (await this.store.readControl(actor, id, { proposalId, includeActive: false })).proposals.find(
            proposal => proposal.id === proposalId,
          )!,
        );
      throw error;
    }
    try {
      const result = await this.store.mutateControl(
        actor,
        id,
        (state, emit) => {
          const proposal = state.proposals.find(proposal => proposal.id === proposalId)!;
          if (proposal.status === 'applied') return proposal;
          proposal.receipt = receipt;
          proposal.status = 'applied';
          const run = state.runs.find(run => run.id === proposal.runId)!;
          delete run.errorCode;
          emit('proposal', run.id, {
            proposalId,
            status: 'applied',
            documentId: proposal.documentId,
            traceId: decisionTraceId,
            sourceTraceId: intent.run.traceId,
            action: 'confirm',
            outcome: 'applied',
          });
          if (!state.proposals.some(item => item.runId === run.id && ['pending', 'executing'].includes(item.status))) {
            run.status = 'completed';
            emit('run_status', run.id, { status: run.status });
          }
          projectAgentTaskProposalStatus(state, run.id);
          return proposal;
        },
        { proposalId, includeActive: false },
      );
      observation.end({ status: 'success', output: { proposalId, status: result.status, receipt } });
      await continueConversation(id);
      return publicProposal(result);
    } catch (error) {
      observation.end({ status: 'unknown', errorCode: 'unknown' });
      throw error;
    }
  }
}
