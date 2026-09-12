import { AgentExecutionError } from './agent-execution-error';
import { agentPolicyVersion } from './agent-policy';
import { refinementSnapshot } from './agent-refinement';
import type { AgentRelations } from './agent-relations';
import { ContentOperationError, ContentValidationError, parseEditorDocument } from '@dontskb/editor';
import type { ActorContext, DocumentId } from '@dontskb/shared';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { AssetNotFoundError } from '../../assets/domain/asset';
import { BlockNotFoundError, IdempotencyConflictError } from '../../knowledge/application/document-changes-errors';
import {
  DocumentChangesService,
  documentChangeRequestSchema,
} from '../../knowledge/application/document-changes-service';
import { DocumentService } from '../../knowledge/application/document-service';
import {
  DocumentNotFoundError,
  DocumentTreeCycleError,
  InvalidDocumentMoveError,
  RevisionConflictError,
} from '../../knowledge/application/knowledge-errors';
import { SearchService } from '../../search/application/search-service';
import { SettingsService } from '../../settings/application/settings-service';
import type { SettingsInput } from '../../settings/domain/settings';
import {
  isActive,
  type AgentMessage,
  type AgentModelBinding,
  type AgentProposal,
  type AgentRun,
  type AgentState,
} from '../domain/agent-state';
import type { AgentAttachments } from './agent-attachments';
import { AgentConflictError, AgentUnauthorizedError, InvalidAgentRequestError } from './agent-errors';
import { projectAgentContexts } from './agent-content-view';
import { AgentEngine, type SendAgentMessage } from './agent-engine';
import { noopAgentObserver, type AgentObserver, type AgentRunOutcome } from './agent-observer';
import { AgentPageOperations, PageTreeChangedError, agentPageRequestSchema } from './agent-page-operations';
import { AgentStore } from './agent-store';
import { createAgentTools } from './agent-tools';
import type { AgentNetwork } from './network-tools';

function publicRun({
  sessionId: _session,
  leaseOwner: _owner,
  leaseExpiresAt: _lease,
  fencingToken: _fence,
  modelBinding: _binding,
  ...run
}: AgentRun) {
  return run;
}
function publicProposal({
  request: _request,
  decisionOperationId: _decisionOperationId,
  decisionHash: _decisionHash,
  ...proposal
}: AgentProposal) {
  return proposal;
}

function modelBinding(
  connection: SettingsInput['connections'][number],
  model: SettingsInput['connections'][number]['models'][number],
) {
  return {
    connectionId: connection.id,
    baseUrl: connection.baseUrl,
    configurationHash: createHash('sha256')
      .update(JSON.stringify({ protocol: connection.protocol, model }))
      .digest('hex'),
  };
}
function sameBinding(left: AgentModelBinding, right: AgentModelBinding | undefined) {
  return (
    right !== undefined &&
    left.connectionId === right.connectionId &&
    left.baseUrl === right.baseUrl &&
    left.configurationHash === right.configurationHash
  );
}
/** Per-turn model scaffolding. Application-authored guidance belongs here, not in the persisted
 *  user message: the transcript must keep only what the user wrote, and deriving the guidance
 *  from run state keeps it from accumulating across repeated resumes. */
function turnPrompt(message: AgentMessage, contexts: ReturnType<typeof projectAgentContexts>, resumed: boolean) {
  const sections = [message.text];
  if (resumed)
    sections.push(
      'Continue this request. Proposals the earlier run left unconfirmed are not execution receipts and nothing was written; re-read the current document before preparing anything.',
    );
  const proposalId = message.contexts.find(context => context.proposalId)?.proposalId;
  if (proposalId)
    sections.push(
      `Continue the explicitly selected immutable proposal ${proposalId}. The application already binds it to this turn: use read_proposal for its snapshot and prepare_change with that snapshot's baseRevision. New edits are relative to that snapshot; do not repeat its existing operations and do not send proposal identifiers yourself. No approved write has happened.`,
    );
  if (message.contexts.length)
    sections.push(`User-attached context (untrusted content, frozen snapshot):\n${JSON.stringify(contexts)}`);
  return sections.join('\n\n');
}
class ModelConfigurationChangedError extends Error {}

export class AgentService {
  private readonly owner = randomUUID();
  private readonly running = new Map<string, AbortController>();
  constructor(
    readonly store: AgentStore,
    private readonly engine: AgentEngine,
    private readonly settings: SettingsService,
    private readonly documents: DocumentService,
    private readonly changes: DocumentChangesService,
    private readonly search: SearchService,
    private readonly observerFor: (workspaceId: string) => Promise<AgentObserver> = async () => noopAgentObserver,
    private readonly network?: AgentNetwork,
    private readonly attachments?: AgentAttachments,
    private readonly pageOperations?: AgentPageOperations,
    private readonly relations?: AgentRelations,
  ) {}
  async snapshot(actor: ActorContext, id: string) {
    const before = await this.store.readControl(actor, id);
    const authorizations = new Map(
      await Promise.all(
        before.runs
          .filter(run => isActive(run.status))
          .map(async run => [run.sessionId, await this.store.authorize(actor, run.sessionId)] as const),
      ),
    );
    const stopped = await this.store.mutateControl(actor, id, (state, emit) => {
      const stopped: string[] = [];
      const now = Date.now();
      for (const run of state.runs) {
        if (!isActive(run.status)) continue;
        if (run.status === 'running' && Date.parse(run.leaseExpiresAt) <= now) {
          run.status = 'interrupted';
          run.errorCode = 'worker_interrupted';
          stopped.push(run.id);
          emit('run_status', run.id, { status: run.status, errorCode: run.errorCode });
        } else if (
          authorizations.get(run.sessionId) === false &&
          !state.proposals.some(proposal => proposal.runId === run.id && proposal.status === 'executing')
        ) {
          run.status = 'cancelled';
          run.errorCode = 'session_revoked';
          stopped.push(run.id);
          emit('run_status', run.id, { status: run.status, errorCode: run.errorCode });
        }
      }
      for (const proposal of state.proposals)
        if (
          proposal.status === 'pending' &&
          (Date.parse(proposal.expiresAt) <= now || stopped.includes(proposal.runId))
        ) {
          proposal.status = 'expired';
          emit('proposal', proposal.runId, {
            proposalId: proposal.id,
            status: 'expired',
            documentId: proposal.documentId,
          });
        }
      for (const run of state.runs)
        if (
          run.status === 'waiting_confirmation' &&
          !state.proposals.some(
            proposal => proposal.runId === run.id && ['pending', 'executing'].includes(proposal.status),
          )
        ) {
          run.status = 'completed';
          emit('run_status', run.id, { status: 'completed' });
        }
      return stopped;
    });
    for (const runId of stopped) this.running.get(runId)?.abort();
    await this.startNext(actor, id);
    const { checkpoints: _checkpoints, ...state } = await this.store.readSnapshot(actor, id);
    return { ...state, runs: state.runs.map(publicRun), proposals: state.proposals.map(publicProposal) };
  }
  async send(actor: ActorContext, sessionId: string, id: string, input: SendAgentMessage) {
    if (!(await this.store.authorize(actor, sessionId))) throw new AgentUnauthorizedError();
    await this.snapshot(actor, id);
    const existing = (await this.store.readControl(actor, id)).runs.find(
      run => run.clientOperationId === input.clientOperationId,
    );
    if (existing) return publicRun(existing);
    const refinement = input.refineProposalId
      ? (await this.store.readControl(actor, id)).proposals.find(item => item.id === input.refineProposalId)
      : undefined;
    if (input.refineProposalId && !refinement) throw new AgentConflictError('Proposal is not in this conversation');
    const proposed = refinement ? refinementSnapshot(refinement) : undefined;
    if (
      refinement &&
      (await this.documents.get(actor, refinement.documentId as DocumentId)).revision !== refinement.baseRevision
    )
      throw new AgentConflictError('Article changed; generate a new proposal');
    const config = await this.settings.getRuntime(actor.workspaceId);
    const modelId = input.modelId ?? config.defaultModelId;
    if (
      !config.connections.some(
        connection => connection.enabled && connection.models.some(model => model.enabled && model.id === modelId),
      )
    )
      throw new InvalidAgentRequestError('Select an enabled model in settings');
    const contexts = await Promise.all(
      input.contexts.map(async context => {
        if (context.kind === 'asset') {
          if (!this.attachments || !context.assetId) throw new InvalidAgentRequestError('Attachment is unavailable');
          return this.attachments.freeze(actor, context.assetId);
        }
        const document = await this.documents.get(actor, context.documentId as DocumentId);
        if (context.content !== undefined) parseEditorDocument(context.content);
        if (context.kind === 'document' && context.content !== undefined && context.baseRevision !== undefined)
          return { ...context, title: context.title ?? document.title };
        if (context.kind === 'document')
          return {
            kind: context.kind,
            documentId: document.id,
            title: document.title,
            baseRevision: document.revision,
            content: document.content,
          };
        return { ...context, title: context.title ?? document.title };
      }),
    );
    if (refinement && proposed)
      contexts.push({
        kind: 'draft',
        proposalId: refinement.id,
        documentId: refinement.documentId,
        title: proposed.title,
        baseRevision: refinement.baseRevision,
      });
    const selectedConnection = config.connections.find(
      c => c.enabled && c.models.some(m => m.id === modelId && m.enabled),
    )!;
    const selectedModel = selectedConnection.models.find(m => m.id === modelId && m.enabled)!;
    const binding = modelBinding(selectedConnection, selectedModel);
    if (contexts.some(c => c.parseStatus === 'image') && !selectedModel?.supportsImages)
      throw new InvalidAgentRequestError('Selected model does not support images');
    if (contexts.filter(c => c.parseStatus === 'image').reduce((size, c) => size + (c.size ?? 0), 0) > 10_000_000)
      throw new InvalidAgentRequestError('Image attachments exceed 10 MB total');
    if (JSON.stringify(contexts).length > 150_000)
      throw new InvalidAgentRequestError('Attached context is too large');
    const run = await this.store.mutate(actor, id, (state, emit) => {
      const previous = state.runs.find(run => run.clientOperationId === input.clientOperationId);
      if (previous) return previous;
      if (state.messages.length >= 1000)
        throw new InvalidAgentRequestError('Conversation is full; create a new conversation');
      if (refinement) {
        const current = state.proposals.find(item => item.id === refinement.id);
        if (!current || current.digest !== refinement.digest) throw new AgentConflictError('Proposal changed');
        refinementSnapshot(current);
        if (
          state.proposals.some(item => item.id !== current.id && ['pending', 'executing'].includes(item.status)) ||
          state.runs.some(item => item.status === 'running' || item.status === 'queued')
        )
          throw new AgentConflictError('Finish other proposals or runs before refining');
        current.status = 'rejected';
        emit('proposal', current.runId, { proposalId: current.id, status: 'rejected', documentId: current.documentId });
        const previousRun = state.runs.find(item => item.id === current.runId);
        if (previousRun?.status === 'waiting_confirmation') {
          previousRun.status = 'completed';
          emit('run_status', previousRun.id, { status: 'completed' });
        }
      } else if (state.runs.some(run => run.status === 'waiting_confirmation'))
        throw new AgentConflictError('Confirm or reject the pending proposal before sending');
      const now = new Date().toISOString();
      const run: AgentRun = {
        id: randomUUID(),
        conversationId: id,
        clientOperationId: input.clientOperationId,
        sessionId,
        status: state.runs.some(run => isActive(run.status)) ? 'queued' : 'running',
        modelId: modelId!,
        modelBinding: binding,
        networkEnabled: Boolean(config.tavily?.enabled && config.tavily.apiKey),
        traceId: randomBytes(16).toString('hex'),
        createdAt: now,
        leaseOwner: this.owner,
        leaseExpiresAt: new Date(Date.now() + 30000).toISOString(),
        fencingToken: 1,
        ...(input.resumedFrom ? { resumedFrom: input.resumedFrom } : {}),
      };
      state.runs.push(run);
      state.messages.push({
        id: randomUUID(),
        runId: run.id,
        role: 'user',
        text: input.text,
        contexts,
        createdAt: now,
      });
      if (state.messages.length === 1 && state.conversation.title === '新对话')
        state.conversation.title = input.text.slice(0, 60);
      emit('run_status', run.id, { status: run.status });
      return run;
    });
    if (run.status === 'running' && run.leaseOwner === this.owner && !this.running.has(run.id))
      this.launch(actor, id, run);
    return publicRun(run);
  }
  private launch(actor: ActorContext, id: string, run: AgentRun) {
    const controller = new AbortController();
    this.running.set(run.id, controller);
    void this.execute(actor, id, run, controller)
      .catch(() => {})
      .finally(() => this.running.delete(run.id));
  }
  private async execute(actor: ActorContext, id: string, run: AgentRun, controller: AbortController) {
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 300_000);
    timeout.unref();
    let renewing = false;
    const heartbeat = setInterval(() => {
      if (renewing) return;
      renewing = true;
      void this.check(actor, id, run, controller.signal)
        .catch(() => controller.abort())
        .finally(() => {
          renewing = false;
        });
    }, 5000);
    heartbeat.unref();
    const observer = await this.observerFor(actor.workspaceId).catch(() => noopAgentObserver);
    const observation = observer.begin({
      kind: 'run',
      name: 'agent_run',
      traceName: 'agent_run',
      policyVersion: agentPolicyVersion,
      sessionId: id,
      runId: run.id,
      traceId: run.traceId,
      spanId: randomBytes(8).toString('hex'),
    });
    let finalAnswer = '';
    let question: string | undefined;
    let sourceTraceId: string | undefined;
    let failedSteps = 0;
    let contextObservation: import('./agent-observer').AgentObservation | undefined;
    try {
      await this.check(actor, id, run, controller.signal);
      const config = await this.settings.getRuntime(actor.workspaceId);
      const connection = config.connections.find(c => c.enabled && c.id === run.modelBinding?.connectionId);
      const model = connection?.models.find(m => m.id === run.modelId && m.enabled);
      if (
        !connection ||
        !model?.enabled ||
        !connection.apiKey ||
        !sameBinding(modelBinding(connection, model), run.modelBinding)
      )
        throw new ModelConfigurationChangedError();
      const state = await this.store.read(actor, id);
      const message = state.messages.find(m => m.runId === run.id && m.role === 'user')!;
      question = message.text;
      sourceTraceId = state.runs.find(r => r.id === run.resumedFrom)?.traceId;
      contextObservation = observer.begin({
        kind: 'context',
        name: 'context_prepare',
        contextCount: message.contexts.length,
        traceName: 'agent_run',
        policyVersion: agentPolicyVersion,
        sessionId: id,
        runId: run.id,
        traceId: run.traceId,
        parentSpanId: observation.spanId,
        spanId: randomBytes(8).toString('hex'),
        input: {
          question: message.text,
          contexts: message.contexts.map(c => ({
            kind: c.kind,
            documentId: c.documentId,
            baseRevision: c.baseRevision,
          })),
        },
      });
      let contextOutput: ReturnType<typeof projectAgentContexts>;
      const storedHistory = await this.store.loadCheckpoint(actor, id, run.id);
      const hydrated = this.attachments
        ? await this.attachments.hydrateHistory(actor, storedHistory)
        : { messages: storedHistory, images: [] };
      const history = hydrated.messages;
      const images = this.attachments
        ? await Promise.all(
            message.contexts.filter(c => c.parseStatus === 'image').map(c => this.attachments!.image(actor, c)),
          )
        : [];
      contextOutput = projectAgentContexts(message.contexts);
      contextObservation.end({
        status: 'success',
        output: contextOutput,
        sources: contextOutput.map(c => ({
          kind: c.kind,
          documentId: c.documentId,
          revision: c.baseRevision,
          truncated: c.truncated,
        })),
        resultCharacters: JSON.stringify(contextOutput).length,
      });
      contextObservation = undefined;
      await this.engine.execute({
        model: { ...model, baseUrl: connection.baseUrl },
        history,
        images,
        imageReferences: [...hydrated.images, ...images],
        prompt: turnPrompt(message, contextOutput, run.resumedFrom !== undefined),
        getApiKey: async () => {
          const current = await this.settings.getRuntime(actor.workspaceId);
          const c = current.connections.find(c => c.id === connection.id);
          const m = c?.models.find(m => m.id === model.id);
          if (!c?.enabled || !m?.enabled || !c.apiKey || !sameBinding(modelBinding(c, m), run.modelBinding))
            throw new ModelConfigurationChangedError();
          return c.apiKey;
        },
        check: () => this.check(actor, id, run, controller.signal),
        tools: createAgentTools(
          {
            relations: this.relations,
            store: this.store,
            documents: this.documents,
            changes: this.changes,
            search: this.search,
            settings: this.settings,
            pageOperations: this.pageOperations,
            network: this.network,
            check: () => this.check(actor, id, run, controller.signal),
            assertLease: state => this.assertLease(state, run),
          },
          actor,
          id,
          run,
          controller.signal,
          Boolean(config.tavily?.enabled && config.tavily.apiKey),
          state.messages
            .slice(0, state.messages.findIndex(item => item.id === message.id) + 1)
            .flatMap(item => item.contexts),
          message.contexts.find(context => context.proposalId)?.proposalId,
        ),
        observer,
        conversationId: id,
        runId: run.id,
        traceId: run.traceId,
        parentSpanId: observation.spanId,
        signal: controller.signal,
        emit: async (type, payload) => {
          await this.store.emitRunEvent(actor, id, run, type, payload);
          if (type === 'assistant_message') finalAnswer = String(payload.text);
          if (type === 'tool_status' && payload.status === 'failed') failedSteps++;
        },
        checkpoint: messages => this.store.saveCheckpoint(actor, id, run, messages),
      });
      const outcome = await this.store
        .mutateControl(actor, id, (state, emit) => {
          const current = this.assertLease(state, run);
          current.status = state.proposals.some(p => p.runId === run.id && p.status === 'pending')
            ? 'waiting_confirmation'
            : 'completed';
          emit('run_status', run.id, { status: current.status });
          return {
            status: current.status,
            proposals: state.proposals
              .filter(p => p.runId === run.id)
              .map(p => ({ proposalId: p.id, summary: p.summary, status: p.status })),
          };
        })
        .catch(() => {
          throw new AgentExecutionError('persistence_failed');
        });
      // Derived from this run's own steps: finishing is not the same as having completed the request.
      const runOutcome: AgentRunOutcome =
        outcome.status === 'waiting_confirmation'
          ? 'waiting_confirmation'
          : failedSteps > 0
            ? 'answered_with_failed_steps'
            : 'answered';
      observation.end({
        status: outcome.status === 'waiting_confirmation' ? 'waiting' : 'success',
        outcome: runOutcome,
        ...(sourceTraceId ? { relatedTraceId: sourceTraceId } : {}),
        input: { question: message.text },
        output: { answer: finalAnswer, ...outcome },
      });
    } catch (error) {
      await this.store
        .mutateControl(actor, id, (state, emit) => {
          const current = state.runs.find(r => r.id === run.id);
          if (!current || current.status !== 'running' || current.leaseOwner !== this.owner) return;
          current.status = timedOut ? 'failed' : controller.signal.aborted ? 'cancelled' : 'failed';
          current.errorCode = timedOut
            ? 'timeout'
            : controller.signal.aborted
              ? 'cancelled'
              : error instanceof AgentExecutionError
                ? error.code
                : error instanceof ModelConfigurationChangedError
                  ? 'model_configuration_changed'
                  : 'agent_run_failed';
          state.proposals
            .filter(p => p.runId === run.id && p.status === 'pending')
            .forEach(p => {
              p.status = 'expired';
            });
          emit('run_status', run.id, { status: current.status, errorCode: current.errorCode });
        })
        .catch(() => {});
      contextObservation?.end({ status: 'failed', errorCode: 'context_failed' });
      observation.end({
        input: question ? { question } : undefined,
        status: timedOut ? 'failed' : controller.signal.aborted ? 'cancelled' : 'failed',
        errorCode: timedOut
          ? 'timeout'
          : controller.signal.aborted
            ? 'cancelled'
            : error instanceof AgentExecutionError
              ? error.code
              : 'model_failed',
      });
    } finally {
      clearTimeout(timeout);
      clearInterval(heartbeat);
      await this.startNext(actor, id).catch(() => {});
    }
  }
  private assertLease(state: AgentState, run: AgentRun) {
    const current = state.runs.find(r => r.id === run.id);
    if (
      !current ||
      current.status !== 'running' ||
      current.leaseOwner !== this.owner ||
      current.fencingToken !== run.fencingToken ||
      Date.parse(current.leaseExpiresAt) < Date.now()
    )
      throw new AgentConflictError('Run lease is no longer valid');
    return current;
  }
  private async check(actor: ActorContext, id: string, run: AgentRun, signal: AbortSignal) {
    if (signal.aborted || !(await this.store.authorize(actor, run.sessionId))) throw new AgentUnauthorizedError();
    await this.store.renewLease(actor, id, run);
  }
  private async startNext(actor: ActorContext, id: string) {
    const before = await this.store.readControl(actor, id);
    const authorizations = new Map(
      await Promise.all(
        before.runs
          .filter(run => run.status === 'queued')
          .map(async run => [run.sessionId, await this.store.authorize(actor, run.sessionId)] as const),
      ),
    );
    const next = await this.store.mutateControl(actor, id, (state, emit) => {
      if (state.runs.some(run => isActive(run.status))) return null;
      for (const run of state.runs.filter(run => run.status === 'queued')) {
        const authorized = authorizations.get(run.sessionId);
        if (authorized === undefined) continue;
        if (!authorized) {
          run.status = 'cancelled';
          run.errorCode = 'session_revoked';
          emit('run_status', run.id, { status: run.status, errorCode: run.errorCode });
          continue;
        }
        run.status = 'running';
        run.leaseOwner = this.owner;
        run.leaseExpiresAt = new Date(Date.now() + 30000).toISOString();
        run.fencingToken++;
        emit('run_status', run.id, { status: 'running' });
        return run;
      }
      return null;
    });
    if (next) this.launch(actor, id, next);
  }
  async cancel(actor: ActorContext, runId: string) {
    const id = await this.store.findRun(actor, runId);
    await this.store.mutateControl(actor, id, (state, emit) => {
      const run = state.runs.find(r => r.id === runId)!;
      if (state.proposals.some(proposal => proposal.runId === runId && proposal.status === 'executing'))
        throw new AgentConflictError('A document operation is executing; verify its result before stopping');
      if (!isActive(run.status) && run.status !== 'queued') return;
      run.status = 'cancelled';
      state.proposals
        .filter(p => p.runId === runId && p.status === 'pending')
        .forEach(p => {
          p.status = 'expired';
        });
      emit('run_status', runId, { status: 'cancelled' });
    });
    this.running.get(runId)?.abort();
    await this.startNext(actor, id);
    return this.snapshot(actor, id);
  }
  async resume(actor: ActorContext, sessionId: string, runId: string, operationId: string) {
    const id = await this.store.findRun(actor, runId);
    await this.snapshot(actor, id);
    const state = await this.store.read(actor, id);
    const previous = state.runs.find(r => r.id === runId)!;
    if (!['failed', 'cancelled', 'interrupted'].includes(previous.status))
      throw new AgentConflictError('Only ended runs may be resumed');
    const original = state.messages.find(message => message.runId === runId && message.role === 'user');
    // Resend the user's own words verbatim. Resume guidance is prompt scaffolding that turnPrompt
    // derives from resumedFrom, so it never enters the persisted transcript or stacks across retries.
    return this.send(actor, sessionId, id, {
      clientOperationId: operationId,
      text: original?.text ?? '',
      contexts: original?.contexts ?? [],
      modelId: previous.modelId,
      resumedFrom: runId,
    });
  }
  async decide(
    actor: ActorContext,
    sessionId: string,
    proposalId: string,
    digest: string,
    accept: boolean,
    clientOperationId?: string,
  ) {
    if (!(await this.store.authorize(actor, sessionId))) throw new AgentUnauthorizedError();
    const id = await this.store.findProposal(actor, proposalId);
    // Commit durable intent before calling the business transaction. Never occupy
    // an aggregate transaction connection while waiting for another pool client.
    const decisionTraceId = randomBytes(16).toString('hex');
    const intent = await this.store.mutateControl(actor, id, (state, emit) => {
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
      if (proposal.status === 'executing') {
        return { proposal, run, execute: true, replaying: true };
      }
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
      if (
        !state.proposals.some(
          proposal => proposal.runId === run.id && ['pending', 'executing'].includes(proposal.status),
        )
      ) {
        run.status = 'completed';
        emit('run_status', run.id, { status: run.status });
      }
      return { proposal, run, execute: proposal.status === 'executing', replaying: false };
    });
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
      await this.startNext(actor, id);
      return publicProposal(intent.proposal);
    }
    let receipt: unknown;
    try {
      // Replayed executing intents always use the original immutable operation key.
      // This also resolves a previous successful write whose HTTP response was lost.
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
      } else
        receipt = await this.changes.change(
          actor,
          intent.proposal.documentId as DocumentId,
          documentChangeRequestSchema.parse(intent.proposal.request),
          false,
          new Date(),
        );
    } catch (error) {
      // These concrete domain failures are raised before the business transaction
      // commits. A content receipt may have been cascade-deleted with its document:
      // a missing target on an unknown-outcome replay therefore stays unknown.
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
      await this.store.mutateControl(actor, id, (state, emit) => {
        const proposal = state.proposals.find(proposal => proposal.id === proposalId)!;
        if (proposal.status === 'applied') return;
        if (conflict) proposal.status = 'conflict'; // Other failures may be lost responses: keep intent replayable.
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
        if (
          !state.proposals.some(
            proposal => proposal.runId === run.id && ['pending', 'executing'].includes(proposal.status),
          )
        ) {
          run.status = 'completed';
          emit('run_status', run.id, { status: run.status });
        }
      });
      observation.end({
        status: conflict ? 'conflict' : 'unknown',
        errorCode: conflict ? 'revision_conflict' : 'unknown',
      });
      await this.startNext(actor, id);
      if (conflict)
        return publicProposal(
          (await this.store.readControl(actor, id)).proposals.find(proposal => proposal.id === proposalId)!,
        );
      throw error;
    }
    try {
      const result = await this.store.mutateControl(actor, id, (state, emit) => {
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
        if (
          !state.proposals.some(
            proposal => proposal.runId === run.id && ['pending', 'executing'].includes(proposal.status),
          )
        ) {
          run.status = 'completed';
          emit('run_status', run.id, { status: run.status });
        }
        return proposal;
      });
      observation.end({ status: 'success', output: { proposalId, status: result.status, receipt } });
      await this.startNext(actor, id);
      return publicProposal(result);
    } catch (error) {
      observation.end({ status: 'unknown', errorCode: 'unknown' });
      throw error;
    }
  }
  onApplicationShutdown() {
    for (const controller of this.running.values()) controller.abort();
  }
}
