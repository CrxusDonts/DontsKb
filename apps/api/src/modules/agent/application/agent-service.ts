import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { parseEditorDocument } from '@dontskb/editor';
import type { ActorContext, DocumentId } from '@dontskb/shared';
import { DocumentChangesService } from '../../knowledge/application/document-changes-service';
import { DocumentService } from '../../knowledge/application/document-service';
import { SearchService } from '../../search/application/search-service';
import { SettingsService } from '../../settings/application/settings-service';
import type { SettingsInput } from '../../settings/domain/settings';
import {
  type AgentModelBinding,
  type AgentRun,
  type AgentState,
  hasAgentEditCapability,
  isActive,
} from '../domain/agent-state';
import type { AgentAttachments } from './agent-attachments';
import { projectAgentContexts } from './agent-content-view';
import { AgentEngine, type SendAgentMessage } from './agent-engine';
import { AgentConflictError, AgentUnauthorizedError, InvalidAgentRequestError } from './agent-errors';
import { AgentExecutionError } from './agent-execution-error';
import { resolveAgentInteraction } from './agent-interaction';
import { type AgentObserver, type AgentRunOutcome, noopAgentObserver } from './agent-observer';
import { AgentPageOperations } from './agent-page-operations';
import { agentPolicyVersion } from './agent-policy';
import { buildAgentTurnPrompt } from './agent-prompt';
import { AgentProposalService } from './agent-proposal-service';
import { publicProposal, publicRun } from './agent-public-state';
import { refinementSnapshot } from './agent-refinement';
import type { AgentRelations } from './agent-relations';
import { AgentStore } from './agent-store';
import { checkAgentTaskBoundary, finalAssistantText, projectAgentTaskProposalStatus } from './agent-task-completion';
import { createAgentTools } from './agent-tools';
import type { AgentNetwork } from './network-tools';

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
class ModelConfigurationChangedError extends Error {}

function initialTaskContract(refinement: boolean) {
  return refinement
    ? {
        delivery: 'proposal' as const,
        structured: true,
        criteria: [
          '交付物直接满足用户当前修改范围',
          '至少生成一份属于当前任务的待确认建议稿',
          '未取得正式写入回执前不声称内容已保存',
        ],
      }
    : {
        delivery: 'answer' as const,
        structured: false,
        criteria: [
          '回答或交付物直接满足用户当前请求',
          '事实与引用来自本次实际读取的材料',
          '任何正文修改都以待确认建议稿交付',
        ],
      };
}

export class AgentService {
  private readonly owner = randomUUID();
  private stopping = false;
  private readonly admissions = new Set<Promise<unknown>>();
  private shutdown?: Promise<void>;
  private readonly running = new Map<string, { controller: AbortController; done: Promise<void> }>();
  constructor(
    private readonly store: AgentStore,
    private readonly engine: AgentEngine,
    private readonly settings: SettingsService,
    private readonly documents: DocumentService,
    private readonly changes: DocumentChangesService,
    private readonly search: SearchService,
    private readonly proposals: AgentProposalService,
    private readonly observerFor: (workspaceId: string) => Promise<AgentObserver> = async () => noopAgentObserver,
    private readonly network?: AgentNetwork,
    private readonly attachments?: AgentAttachments,
    private readonly pageOperations?: AgentPageOperations,
    private readonly relations?: AgentRelations,
  ) {}
  private async recover(actor: ActorContext, id: string) {
    const before = await this.store.readControl(actor, id);
    const authorizations = new Map(
      await Promise.all(
        before.runs
          .filter(run => isActive(run.status) || run.status === 'queued')
          .map(async run => [run.sessionId, await this.store.authorize(actor, run.sessionId)] as const),
      ),
    );
    const stopped = await this.store.mutateControl(actor, id, (state, emit) => {
      const stopped: string[] = [];
      const settled: string[] = [];
      const now = Date.now();
      for (const run of state.runs) {
        if (!isActive(run.status) && run.status !== 'queued') continue;
        if (
          authorizations.get(run.sessionId) === false &&
          !state.proposals.some(proposal => proposal.runId === run.id && proposal.status === 'executing')
        ) {
          run.status = 'cancelled';
          run.errorCode = 'session_revoked';
          stopped.push(run.id);
          emit('run_status', run.id, { status: run.status, errorCode: run.errorCode });
        } else if (run.status === 'running' && Date.parse(run.leaseExpiresAt) <= now) {
          run.status = 'interrupted';
          run.errorCode = 'worker_interrupted';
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
          settled.push(run.id);
          emit('run_status', run.id, { status: 'completed' });
        }
      for (const run of state.runs)
        if (stopped.includes(run.id) || settled.includes(run.id) || run.status === 'waiting_confirmation')
          projectAgentTaskProposalStatus(state, run.id);
      return stopped;
    });
    for (const runId of stopped) this.running.get(runId)?.controller.abort('host');
    await this.startNext(actor, id);
  }
  async snapshot(actor: ActorContext, id: string) {
    await this.recover(actor, id);
    const state = await this.store.readSnapshot(actor, id);
    return {
      ...state,
      runs: state.runs.map(publicRun),
      proposals: state.proposals.map(publicProposal),
      artifacts: state.artifacts,
    };
  }
  /** Internal background polling must address its operation, independent of the UI message window. */
  async captureEnrichmentState(
    actor: ActorContext,
    id: string,
    operationId: string,
    runId?: string | null,
    recover = true,
  ) {
    if (recover) await this.recover(actor, id);
    const state = await this.store.readControl(actor, id, {
      clientOperationId: operationId,
      ...(runId ? { runId } : {}),
      includeActive: false,
      includeProposals: false,
      includeArtifacts: true,
    });
    return { runs: state.runs.map(publicRun), tasks: state.tasks, artifacts: state.artifacts };
  }
  send(actor: ActorContext, sessionId: string, id: string, input: SendAgentMessage) {
    return this.admit(() => this.sendAccepted(actor, sessionId, id, input));
  }
  /** Internal application capability; HTTP message inputs cannot select this scope. */
  sendCaptureEnrichment(actor: ActorContext, sessionId: string, id: string, input: SendAgentMessage) {
    return this.admit(() => this.sendAccepted(actor, sessionId, id, input, 'capture_enrichment'));
  }
  private async sendAccepted(
    actor: ActorContext,
    sessionId: string,
    id: string,
    input: SendAgentMessage,
    toolScope?: 'capture_enrichment',
  ) {
    this.assertNotStopping();
    if (!(await this.store.authorize(actor, sessionId))) throw new AgentUnauthorizedError();
    await this.recover(actor, id);
    const existing = (
      await this.store.readControl(actor, id, {
        clientOperationId: input.clientOperationId,
        includeActive: false,
        includeProposals: false,
      })
    ).runs.find(run => run.clientOperationId === input.clientOperationId);
    if (existing) return publicRun(existing);
    if (input.replyToTaskId && input.refineProposalId)
      throw new InvalidAgentRequestError('Choose a clarification reply or a proposal refinement');
    const continuationState = input.replyToTaskId
      ? await this.store.readControl(actor, id, { taskId: input.replyToTaskId, includeActive: false })
      : input.resumedFrom
        ? await this.store.readControl(actor, id, { runId: input.resumedFrom, includeActive: false })
        : undefined;
    const replyTask = input.replyToTaskId
      ? continuationState?.tasks.find(task => task.id === input.replyToTaskId)
      : undefined;
    if (input.replyToTaskId && (!replyTask?.question || replyTask.status !== 'waiting_input'))
      throw new AgentConflictError('This clarification is no longer awaiting a reply');
    const continuationRun = input.replyToTaskId
      ? continuationState?.runs.find(run => run.id === replyTask?.runId)
      : continuationState?.runs.find(run => run.id === input.resumedFrom);
    if (input.replyToTaskId && (!continuationRun || ['running', 'queued'].includes(continuationRun.status)))
      throw new AgentConflictError('Wait until the question is ready before replying');
    const refinement = input.refineProposalId
      ? (
          await this.store.readControl(actor, id, { proposalId: input.refineProposalId, includeActive: false })
        ).proposals.find(item => item.id === input.refineProposalId)
      : undefined;
    if (input.refineProposalId && !refinement) throw new AgentConflictError('Proposal is not in this conversation');
    const proposed = refinement ? refinementSnapshot(refinement) : undefined;
    const refinementRun = refinement
      ? (
          await this.store.readControl(actor, id, {
            runId: refinement.runId,
            includeActive: false,
            includeProposals: false,
          })
        ).runs.find(run => run.id === refinement.runId)
      : undefined;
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
        // Server-created capture materials are frozen text, independent of formal pages.
        // Keep ordinary client draft/selection authorization on its existing document path.
        if (toolScope === 'capture_enrichment' && context.kind === 'draft' && !context.documentId) {
          if (context.content !== undefined) parseEditorDocument(context.content);
          return { ...context };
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
    const inherited = continuationRun ?? refinementRun;
    if (inherited && input.mode && inherited.interaction && input.mode !== inherited.interaction.mode)
      throw new InvalidAgentRequestError('A continuation cannot change its capability mode');
    if (
      inherited &&
      input.editTargetDocumentId &&
      input.editTargetDocumentId !== (inherited.interaction?.documentId ?? refinement?.documentId)
    )
      throw new InvalidAgentRequestError('A continuation cannot change its edit target');
    const interaction = inherited
      ? inherited.interaction
      : toolScope
        ? undefined
        : await resolveAgentInteraction({
            mode: input.mode,
            contexts,
            editTargetDocumentId: input.editTargetDocumentId,
            actor,
            documents: this.documents,
          });
    if (
      hasAgentEditCapability(interaction) &&
      inherited &&
      (await this.documents.get(actor, interaction.documentId as DocumentId)).revision !== interaction.baseRevision
    )
      throw new AgentConflictError('Article changed; start a new editing request');
    if (contexts.some(c => c.parseStatus === 'image') && !selectedModel?.supportsImages)
      throw new InvalidAgentRequestError('Selected model does not support images');
    if (contexts.filter(c => c.parseStatus === 'image').reduce((size, c) => size + (c.size ?? 0), 0) > 10_000_000)
      throw new InvalidAgentRequestError('Image attachments exceed 10 MB total');
    if (JSON.stringify(contexts).length > 150_000) throw new InvalidAgentRequestError('Attached context is too large');
    const run = await this.store.mutate(
      actor,
      id,
      (state, emit) => {
        this.assertNotStopping();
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
          emit('proposal', current.runId, {
            proposalId: current.id,
            status: 'rejected',
            documentId: current.documentId,
          });
          const previousRun = state.runs.find(item => item.id === current.runId);
          if (previousRun?.status === 'waiting_confirmation') {
            previousRun.status = 'completed';
            emit('run_status', previousRun.id, { status: 'completed' });
          }
        } else if (
          (interaction?.mode === 'edit' &&
            state.proposals.some(proposal => ['pending', 'executing'].includes(proposal.status))) ||
          (!interaction && !toolScope && state.runs.some(run => run.status === 'waiting_confirmation'))
        )
          throw new AgentConflictError('Confirm, reject or explicitly refine the pending proposal before editing');
        if (input.replyToTaskId) {
          const current = state.tasks.find(task => task.id === input.replyToTaskId);
          if (
            !current?.question ||
            current.status !== 'waiting_input' ||
            current.question.id !== replyTask?.question?.id
          )
            throw new AgentConflictError('This clarification has already been answered');
          if (state.runs.some(run => run.id === current.runId && ['running', 'queued'].includes(run.status)))
            throw new AgentConflictError('Wait until the question is ready before replying');
        }
        const now = new Date().toISOString();
        const taskContract = initialTaskContract(interaction?.mode === 'edit' || Boolean(input.refineProposalId));
        const requestMessageId = randomUUID();
        const resumedTask = input.replyToTaskId
          ? state.tasks.find(task => task.id === input.replyToTaskId)
          : input.resumedFrom
            ? state.tasks.find(task => task.id === state.runs.find(item => item.id === input.resumedFrom)?.taskId)
            : undefined;
        const run: AgentRun = {
          id: randomUUID(),
          taskId: resumedTask?.id ?? '',
          conversationId: id,
          clientOperationId: input.clientOperationId,
          sessionId,
          status: state.runs.some(run => run.status === 'running') ? 'queued' : 'running',
          modelId: modelId!,
          modelBinding: binding,
          ...(toolScope ? { toolScope } : {}),
          ...(interaction ? { interaction: structuredClone(interaction) } : {}),
          networkEnabled: !toolScope && Boolean(config.tavily?.enabled && config.tavily.apiKey),
          traceId: randomBytes(16).toString('hex'),
          createdAt: now,
          leaseOwner: this.owner,
          leaseExpiresAt: new Date(Date.now() + 30000).toISOString(),
          fencingToken: 1,
          modelRequests: 0,
          toolCalls: 0,
          ...(input.resumedFrom ? { resumedFrom: input.resumedFrom } : {}),
        };
        if (!run.taskId) run.taskId = run.id;
        state.runs.push(run);
        state.messages.push({
          id: requestMessageId,
          runId: run.id,
          role: 'user',
          text: input.text,
          contexts,
          createdAt: now,
        });
        if (resumedTask) {
          resumedTask.runId = run.id;
          resumedTask.status = 'active';
          delete resumedTask.result;
          delete resumedTask.check;
          delete resumedTask.question;
          resumedTask.repairCount = 0;
          resumedTask.updatedAt = now;
        } else
          state.tasks.push({
            id: run.id,
            runId: run.id,
            requestMessageId,
            goal: input.text,
            goalRevision: 1,
            delivery: taskContract.delivery,
            structured: taskContract.structured,
            criteria: taskContract.criteria,
            progress: [],
            status: 'active',
            modelRequests: 0,
            toolCalls: 0,
            repairCount: 0,
            createdAt: now,
            updatedAt: now,
          });
        if (state.messages.length === 1 && state.conversation.title === '新对话')
          state.conversation.title = input.text.slice(0, 60);
        emit('run_status', run.id, { status: run.status });
        return run;
      },
      {
        clientOperationId: input.clientOperationId,
        ...(input.resumedFrom ? { runId: input.resumedFrom } : {}),
        ...(input.refineProposalId ? { proposalId: input.refineProposalId } : {}),
      },
    );
    if (run.status === 'running' && run.leaseOwner === this.owner && !this.running.has(run.id))
      await this.launch(actor, id, run);
    return publicRun(run);
  }
  private async launch(actor: ActorContext, id: string, run: AgentRun) {
    if (this.stopping) {
      // A transaction already admitted before the fence may commit afterwards.
      await this.store.mutateControl(
        actor,
        id,
        (state, emit) => {
          const current = state.runs.find(item => item.id === run.id);
          if (!current || current.status !== 'running' || current.leaseOwner !== this.owner) return;
          current.status = 'interrupted';
          current.errorCode = 'worker_interrupted';
          const task = state.tasks.find(item => item.id === current.taskId);
          if (task) {
            task.status = 'blocked';
            task.updatedAt = new Date().toISOString();
          }
          emit('run_status', run.id, { status: current.status, errorCode: current.errorCode });
        },
        { runId: run.id, includeActive: false, includeProposals: false },
      );
      return;
    }
    const controller = new AbortController();
    const done = this.execute(actor, id, run, controller)
      .catch(() => {})
      .finally(() => {
        if (this.running.get(run.id)?.controller === controller) this.running.delete(run.id);
      });
    this.running.set(run.id, { controller, done });
  }
  private async execute(actor: ActorContext, id: string, run: AgentRun, controller: AbortController) {
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort('timeout');
    }, 300_000);
    timeout.unref();
    let renewing = false;
    let renewal: Promise<void> | undefined;
    const heartbeat = setInterval(() => {
      if (renewing) return;
      renewing = true;
      renewal = this.check(actor, id, run, controller.signal)
        .catch(() => controller.abort('host'))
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
      const state = await this.store.read(actor, id, {
        runId: run.id,
        taskId: run.taskId,
        runIds: run.resumedFrom ? [run.resumedFrom] : [],
        includeActive: false,
      });
      const message = state.messages.find(m => m.runId === run.id && m.role === 'user')!;
      const task = state.tasks.find(item => item.id === run.taskId)!;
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
      const enginePrompt = `${buildAgentTurnPrompt({ message, contexts: contextOutput, resumed: run.resumedFrom !== undefined, interaction: run.interaction })}\n\nCurrent task contract (trusted application state):\n${JSON.stringify(
        {
          taskId: task.id,
          goal: task.goal,
          goalRevision: task.goalRevision,
          delivery: task.delivery,
          criteria: task.criteria,
          progress: task.progress,
          structured: task.structured,
        },
      )}`;
      await this.engine.execute({
        ...(run.interaction && run.interaction.mode !== 'auto'
          ? {
              workMethod:
                run.interaction.mode === 'edit'
                  ? ('content-edit' as const)
                  : run.interaction.mode === 'research'
                    ? ('research-synthesis' as const)
                    : ('knowledge-answer' as const),
            }
          : {}),
        model: { ...model, baseUrl: connection.baseUrl },
        images,
        prompt: enginePrompt,
        getApiKey: async () => {
          const current = await this.settings.getRuntime(actor.workspaceId);
          const c = current.connections.find(c => c.id === connection.id);
          const m = c?.models.find(m => m.id === model.id);
          if (!c?.enabled || !m?.enabled || !c.apiKey || !sameBinding(modelBinding(c, m), run.modelBinding))
            throw new ModelConfigurationChangedError();
          return c.apiKey;
        },
        check: () => this.check(actor, id, run, controller.signal),
        reserveBudget: kind =>
          this.store.mutateControl(
            actor,
            id,
            state => {
              const currentRun = this.assertLease(state, run);
              const task = state.tasks.find(item => item.id === run.taskId);
              if (!task) throw new AgentExecutionError('model_failed');
              if (kind === 'model') {
                if ((currentRun.modelRequests ?? 0) >= (run.toolScope ? 6 : 12))
                  throw new AgentExecutionError('model_budget_exceeded');
                currentRun.modelRequests = (currentRun.modelRequests ?? 0) + 1;
                task.modelRequests++;
              } else {
                if ((currentRun.toolCalls ?? 0) >= (run.toolScope ? 16 : 32))
                  throw new AgentExecutionError('model_budget_exceeded');
                currentRun.toolCalls = (currentRun.toolCalls ?? 0) + 1;
                task.toolCalls++;
              }
              task.updatedAt = new Date().toISOString();
            },
            { runId: run.id, includeActive: false, includeProposals: false },
          ),
        taskContext: async () => {
          const current = await this.store.readControl(actor, id, {
            runId: run.id,
            includeActive: false,
            includeProposals: false,
            includeArtifacts: true,
          });
          const currentTask = current.tasks.find(item => item.id === run.taskId);
          return {
            interaction: run.interaction,
            task: currentTask,
            artifacts: current.artifacts.filter(item => item.taskId === run.taskId),
          };
        },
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
        leaseOwner: run.leaseOwner,
        fencingToken: run.fencingToken,
        traceId: run.traceId,
        parentSpanId: observation.spanId,
        signal: controller.signal,
        emit: async (type, payload) => {
          await this.store.emitRunEvent(actor, id, run, type, payload);
          if (type === 'assistant_message') finalAnswer = String(payload.text);
          if (type === 'tool_status' && payload.status === 'failed') failedSteps++;
        },
        checkResult: async messages => {
          return this.store.mutateControl(
            actor,
            id,
            state => {
              this.assertLease(state, run);
              const task = state.tasks.find(item => item.id === run.taskId);
              if (!task) throw new AgentExecutionError('model_failed');
              const taskRunIds = new Set(state.runs.filter(item => item.taskId === task.id).map(item => item.id));
              const decision = checkAgentTaskBoundary({
                task,
                messages,
                requireCitations:
                  run.interaction?.mode === 'auto' ||
                  run.interaction?.mode === 'ask' ||
                  run.interaction?.mode === 'research',
                citationTurnPrompt: enginePrompt,
                proposalFacts: state.proposals
                  .filter(proposal => taskRunIds.has(proposal.runId))
                  .map(proposal => ({
                    id: proposal.id,
                    status: proposal.status,
                    hasReceipt: proposal.receipt !== undefined,
                  })),
              });
              const boundaryKey = createHash('sha256')
                .update(
                  JSON.stringify({
                    goalRevision: task.goalRevision,
                    messages: messages.at(-1) ?? null,
                    result: task.result ?? null,
                  }),
                )
                .digest('hex');
              const repeatedBoundary = task.check?.boundaryKey === boundaryKey;
              task.check = {
                goalRevision: task.goalRevision,
                boundaryKey,
                hasFinalDelivery: Boolean(finalAssistantText(messages)),
                status: decision.kind === 'complete' && decision.status !== 'blocked' ? 'satisfied' : 'incomplete',
                ...(task.check?.blocker ? { blocker: task.check.blocker } : {}),
                ...(decision.kind === 'repair' ? { feedback: decision.feedback } : {}),
                checkedAt: new Date().toISOString(),
              };
              task.updatedAt = task.check.checkedAt;
              if (decision.kind === 'complete') {
                task.status = decision.status;
                return undefined;
              }
              if (repeatedBoundary) return task.status === 'blocked' ? undefined : decision.feedback;
              if (task.repairCount >= 2) {
                task.status = 'blocked';
                return undefined;
              }
              task.repairCount++;
              return decision.feedback;
            },
            { runId: run.id, taskId: run.taskId, includeActive: false },
          );
        },
      });
      const outcome = await this.store
        .mutateControl(
          actor,
          id,
          (state, emit) => {
            if (controller.signal.aborted) throw new AgentUnauthorizedError();
            const current = this.assertLease(state, run);
            current.status = state.proposals.some(p => p.runId === run.id && p.status === 'pending')
              ? 'waiting_confirmation'
              : 'completed';
            projectAgentTaskProposalStatus(state, run.id);
            emit('run_status', run.id, { status: current.status });
            return {
              status: current.status,
              proposals: state.proposals
                .filter(p => p.runId === run.id)
                .map(p => ({ proposalId: p.id, summary: p.summary, status: p.status })),
            };
          },
          { runId: run.id, taskId: run.taskId, includeActive: false },
        )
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
      const sessionRevoked = (await this.store.authorize(actor, run.sessionId).catch(() => undefined)) === false;
      const userCancelled = sessionRevoked || (controller.signal.aborted && controller.signal.reason === 'user');
      const hostInterrupted = controller.signal.aborted && !timedOut && !userCancelled;
      await this.store
        .mutateControl(
          actor,
          id,
          (state, emit) => {
            const current = state.runs.find(r => r.id === run.id);
            if (!current || current.status !== 'running' || current.leaseOwner !== this.owner) return;
            current.status = timedOut
              ? 'failed'
              : userCancelled
                ? 'cancelled'
                : hostInterrupted
                  ? 'interrupted'
                  : 'failed';
            current.errorCode = timedOut
              ? 'timeout'
              : userCancelled
                ? sessionRevoked
                  ? 'session_revoked'
                  : 'cancelled'
                : hostInterrupted
                  ? 'worker_interrupted'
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
            projectAgentTaskProposalStatus(state, current.id);
          },
          { runId: run.id, taskId: run.taskId, includeActive: false },
        )
        .catch(() => {});
      contextObservation?.end({ status: 'failed', errorCode: 'context_failed' });
      observation.end({
        input: question ? { question } : undefined,
        status: timedOut ? 'failed' : userCancelled ? 'cancelled' : 'failed',
        errorCode: timedOut
          ? 'timeout'
          : userCancelled
            ? 'cancelled'
            : error instanceof AgentExecutionError
              ? error.code
              : 'model_failed',
      });
    } finally {
      clearTimeout(timeout);
      clearInterval(heartbeat);
      await renewal;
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
  private startNext(actor: ActorContext, id: string) {
    if (this.stopping) return Promise.resolve();
    return this.admit(() => this.startNextAccepted(actor, id));
  }
  private async startNextAccepted(actor: ActorContext, id: string) {
    if (this.stopping) return;
    const before = await this.store.readControl(actor, id);
    const authorizations = new Map(
      await Promise.all(
        before.runs
          .filter(run => run.status === 'queued')
          .map(async run => [run.sessionId, await this.store.authorize(actor, run.sessionId)] as const),
      ),
    );
    const next = await this.store.mutateControl(actor, id, (state, emit) => {
      if (this.stopping) return null;
      if (state.runs.some(run => run.status === 'running')) return null;
      for (const run of state.runs.filter(run => run.status === 'queued')) {
        const authorized = authorizations.get(run.sessionId);
        if (authorized === undefined) continue;
        if (!authorized) {
          run.status = 'cancelled';
          run.errorCode = 'session_revoked';
          projectAgentTaskProposalStatus(state, run.id);
          emit('run_status', run.id, { status: run.status, errorCode: run.errorCode });
          continue;
        }
        const hasPendingDecision = state.proposals.some(proposal => ['pending', 'executing'].includes(proposal.status));
        if (hasPendingDecision && (run.interaction?.mode === 'edit' || (!run.interaction && !run.toolScope))) continue;
        run.status = 'running';
        run.leaseOwner = this.owner;
        run.leaseExpiresAt = new Date(Date.now() + 30000).toISOString();
        run.fencingToken++;
        emit('run_status', run.id, { status: 'running' });
        return run;
      }
      return null;
    });
    if (next) await this.launch(actor, id, next);
  }
  async cancel(actor: ActorContext, runId: string) {
    const id = await this.store.findRun(actor, runId);
    const before = await this.store.readControl(actor, id, { runId });
    const run = before.runs.find(item => item.id === runId)!;
    if (before.proposals.some(proposal => proposal.runId === runId && proposal.status === 'executing'))
      throw new AgentConflictError('A document operation is executing; verify its result before stopping');
    const active = this.running.get(runId);
    if (run.status === 'running' && active) {
      active.controller.abort('user');
      await active.done;
    } else {
      await this.store.mutateControl(
        actor,
        id,
        (state, emit) => {
          const current = state.runs.find(item => item.id === runId)!;
          if (!isActive(current.status) && current.status !== 'queued') return;
          current.status = 'cancelled';
          state.proposals
            .filter(p => p.runId === runId && p.status === 'pending')
            .forEach(p => {
              p.status = 'expired';
            });
          projectAgentTaskProposalStatus(state, current.id);
          emit('run_status', runId, { status: 'cancelled' });
        },
        { runId, includeActive: false },
      );
    }
    await this.startNext(actor, id);
    return this.snapshot(actor, id);
  }
  async taskArtifact(
    actor: ActorContext,
    conversationId: string,
    taskId: string,
    artifactId: string,
    revision: number,
  ) {
    const artifact = await this.store.readTaskArtifact(actor, conversationId, taskId, artifactId, revision);
    if (!artifact) throw new AgentConflictError('Task artifact is unavailable');
    return artifact;
  }
  resume(actor: ActorContext, sessionId: string, runId: string, operationId: string) {
    return this.admit(() => this.resumeAccepted(actor, sessionId, runId, operationId));
  }
  private async resumeAccepted(actor: ActorContext, sessionId: string, runId: string, operationId: string) {
    this.assertNotStopping();
    const id = await this.store.findRun(actor, runId);
    await this.recover(actor, id);
    const target = await this.store.readControl(actor, id, { runId, includeActive: false, includeProposals: false });
    const state = await this.store.read(actor, id, {
      taskId: target.runs.find(run => run.id === runId)!.taskId,
      includeActive: false,
      includeProposals: false,
    });
    const previous = state.runs.find(r => r.id === runId)!;
    const task = state.tasks.find(item => item.id === previous.taskId);
    const latestTaskRun = [...state.runs].reverse().find(item => item.taskId === previous.taskId);
    if (task?.check?.blocker?.needsNewInteraction)
      throw new AgentConflictError('Start a new editing request using the current saved article');
    const blockedContinuation =
      task?.status === 'blocked' && latestTaskRun?.id === previous.id && previous.status === 'completed';
    if (
      latestTaskRun?.id !== previous.id ||
      task?.status === 'completed' ||
      (!['failed', 'cancelled', 'interrupted'].includes(previous.status) && !blockedContinuation)
    )
      throw new AgentConflictError('Only ended runs may be resumed');
    const original = state.messages.find(message => message.runId === runId && message.role === 'user');
    // Resend the user's own words verbatim. Resume guidance is prompt scaffolding that buildAgentTurnPrompt
    // derives from resumedFrom, so it never enters the persisted transcript or stacks across retries.
    return this.sendAccepted(
      actor,
      sessionId,
      id,
      {
        clientOperationId: operationId,
        text: original?.text ?? '',
        contexts: original?.contexts ?? [],
        modelId: previous.modelId,
        resumedFrom: runId,
      },
      previous.toolScope,
    );
  }
  async decide(
    actor: ActorContext,
    sessionId: string,
    proposalId: string,
    digest: string,
    accept: boolean,
    clientOperationId?: string,
  ) {
    return this.admit(() =>
      this.proposals.decide(actor, sessionId, proposalId, digest, accept, clientOperationId, id =>
        this.startNext(actor, id),
      ),
    );
  }
  private admit<T>(operation: () => Promise<T>): Promise<T> {
    if (this.stopping) return Promise.reject(new AgentConflictError('Agent worker is stopping'));
    const pending = operation();
    this.admissions.add(pending);
    void pending.finally(() => this.admissions.delete(pending)).catch(() => {});
    return pending;
  }
  private assertNotStopping() {
    if (this.stopping) throw new AgentConflictError('Agent worker is stopping');
  }
  // Nest waits for module destruction before invoking any database shutdown hooks.
  onModuleDestroy() {
    if (this.shutdown) return this.shutdown;
    this.stopping = true;
    const active = [...this.running.values()];
    for (const { controller } of active) controller.abort('shutdown');
    this.shutdown = (async () => {
      let timeout: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          Promise.allSettled([...active.map(run => run.done), ...this.admissions]),
          new Promise<void>(resolve => {
            timeout = setTimeout(resolve, 10_000);
          }),
        ]);
      } finally {
        if (timeout) clearTimeout(timeout);
      }
    })();
    return this.shutdown;
  }
  onApplicationShutdown() {
    return this.onModuleDestroy();
  }
}
