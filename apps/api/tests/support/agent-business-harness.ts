import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { applyContentOperations, type EditorDocument, extractPlainText, parseEditorDocument } from '@dontskb/editor';
import type { ActorContext, DocumentId } from '@dontskb/shared';
import { projectAgentContexts } from '../../src/modules/agent/application/agent-content-view';
import type { EngineModel, KnowledgeTool } from '../../src/modules/agent/application/agent-engine';
import { AgentExecutionError } from '../../src/modules/agent/application/agent-execution-error';
import { resolveAgentInteraction } from '../../src/modules/agent/application/agent-interaction';
import { noopAgentObserver } from '../../src/modules/agent/application/agent-observer';
import { buildAgentTurnPrompt } from '../../src/modules/agent/application/agent-prompt';
import { checkAgentTaskBoundary, finalAssistantText } from '../../src/modules/agent/application/agent-task-completion';
import { AgentToolFailure, describeToolFailure } from '../../src/modules/agent/application/agent-tool-failure';
import { createAgentTools } from '../../src/modules/agent/application/agent-tools';
import type {
  AgentContext,
  AgentMessage,
  AgentProposal,
  AgentRun,
  AgentState,
} from '../../src/modules/agent/domain/agent-state';
import { PiAgentEngine } from '../../src/modules/agent/infrastructure/pi-agent-engine';
import type { DocumentChangesPort } from '../../src/modules/knowledge/application/document-changes-port';
import { DocumentChangesService } from '../../src/modules/knowledge/application/document-changes-service';
import type { DocumentService } from '../../src/modules/knowledge/application/document-service';
import type { DocumentRepository } from '../../src/modules/knowledge/domain/document-repository';
import { AgentMemoryStore } from './agent-memory-store';

export type EvalDocument = { id: string; title: string; revision: number; content: EditorDocument };
export type ToolRecord = {
  name: string;
  args: Record<string, unknown>;
  result?: Record<string, unknown>;
  failure?: string;
  failureDiagnostics?: {
    reason?: string;
    issuePaths?: (string | number)[][];
    missingCriteriaCount?: number;
    missingCriteriaIndices?: number[];
    submittedCriteriaIndices?: number[];
    submittedKeys?: string[];
    goalRevision?: number;
    expectedGoalRevision?: number;
    satisfiedCriteriaCount?: number;
    unmetCriteriaCount?: number;
    knownCriteriaCount?: number;
    exactCriteriaMatches?: number;
    proposalIdsCount?: number;
  };
};

class EvalStore extends AgentMemoryStore {
  constructor(readonly state: AgentState) {
    super();
  }
  async create() {
    return this.state.conversation;
  }
  async list() {
    return { items: [this.state.conversation], nextCursor: null };
  }
  async read() {
    return structuredClone(this.state);
  }
  async mutate<T>(
    _actor: ActorContext,
    _id: string,
    fn: (
      state: AgentState,
      emit: (type: string, runId: string | null, payload?: Record<string, unknown>) => void,
    ) => T | Promise<T>,
  ) {
    return fn(this.state, () => {
      this.state.sequence++;
    });
  }
  async events() {
    return [];
  }
  async remove() {}
  async authorize() {
    return true;
  }
  async findRun() {
    return this.state.conversation.id;
  }
  async findProposal() {
    return this.state.conversation.id;
  }
}

export function evalParagraph(text: string, blockId = 'intro'): EditorDocument {
  return parseEditorDocument({
    type: 'doc',
    content: [{ type: 'paragraph', attrs: { blockId }, content: [{ type: 'text', text }] }],
  });
}
export function evalDocument(title: string, content: EditorDocument): EvalDocument {
  return { id: randomUUID(), title, revision: 1, content };
}

export async function createBusinessHarness(options: {
  documents: EvalDocument[];
  prompt: string;
  mode: 'auto' | 'ask' | 'edit' | 'research';
  contexts?: AgentContext[];
  editTargetDocumentId?: string;
  proposals?: AgentProposal[];
  refinementProposalId?: string;
  beforeTool?: (name: string, args: Record<string, unknown>, documents: Map<string, EvalDocument>) => void;
}) {
  const actor = { workspaceId: randomUUID(), userId: randomUUID() } as ActorContext;
  const documents = new Map(options.documents.map(document => [document.id, structuredClone(document)]));
  const now = new Date().toISOString();
  const conversationId = randomUUID();
  const runId = randomUUID();
  const taskId = randomUUID();
  const contexts: AgentContext[] =
    options.contexts ??
    options.documents.map(document => ({
      kind: 'document' as const,
      documentId: document.id,
      title: document.title,
      baseRevision: document.revision,
      content: structuredClone(document.content),
    }));
  const documentPort = {
    get: async (_actor: ActorContext, id: DocumentId) => {
      const document = documents.get(id);
      if (!document) throw new AgentToolFailure('not_found');
      return structuredClone(document);
    },
  } as unknown as DocumentService;
  const interaction = await resolveAgentInteraction({
    mode: options.mode,
    contexts: contexts.filter(context => !context.proposalId),
    editTargetDocumentId: options.editTargetDocumentId,
    documents: documentPort,
    actor,
  });
  const run: AgentRun = {
    id: runId,
    taskId,
    conversationId,
    clientOperationId: randomUUID(),
    sessionId: randomUUID(),
    status: 'running',
    modelId: 'eval',
    networkEnabled: false,
    traceId: randomBytes(16).toString('hex'),
    createdAt: now,
    leaseOwner: 'business-eval',
    leaseExpiresAt: new Date(Date.now() + 600_000).toISOString(),
    fencingToken: 1,
    interaction,
  };
  const message: AgentMessage = {
    id: randomUUID(),
    runId,
    role: 'user',
    text: options.prompt,
    contexts,
    createdAt: now,
  };
  const state: AgentState = {
    schemaVersion: 1,
    sequence: 0,
    conversation: {
      id: conversationId,
      title: 'Synthetic evaluation',
      archived: false,
      createdAt: now,
      updatedAt: now,
    },
    messages: [message],
    runs: [run],
    artifacts: [],
    proposals: structuredClone(options.proposals ?? []),
    tasks: [
      {
        id: taskId,
        runId,
        requestMessageId: message.id,
        goal: options.prompt,
        goalRevision: 1,
        delivery: options.mode === 'edit' ? 'proposal' : 'answer',
        structured: options.mode === 'edit',
        criteria: [
          '回答或交付物直接满足用户当前请求',
          '事实与引用来自本次实际读取的材料',
          '任何正文修改都以待确认建议稿交付',
        ],
        progress: [],
        status: 'active',
        modelRequests: 0,
        toolCalls: 0,
        repairCount: 0,
        createdAt: now,
        updatedAt: now,
      },
    ],
  };
  const store = new EvalStore(state);
  let writes = 0;
  const writer = {
    change: async ({ documentId, request, preview }: Parameters<DocumentChangesPort['change']>[0]) => {
      if (!preview) {
        writes++;
        throw new Error('eval_write_forbidden');
      }
      const document = documents.get(documentId)!;
      if (request.baseRevision !== document.revision)
        throw new AgentToolFailure('revision_conflict', {
          expected: document.revision,
          provided: request.baseRevision,
        });
      const result = applyContentOperations(document.content, request.operations);
      return {
        document: { ...document, title: request.title ?? document.title, content: result.content },
        preview: true,
      };
    },
  } as unknown as DocumentChangesPort;
  const changes = new DocumentChangesService({} as DocumentRepository, writer);
  const records: ToolRecord[] = [];
  const controller = new AbortController();
  const rawTools = createAgentTools(
    {
      store,
      documents: documentPort,
      changes,
      search: {
        search: async () => ({
          items: [...documents.values()].map(document => ({ id: document.id, title: document.title })),
          nextCursor: null,
        }),
      },
      settings: {},
      pageOperations: undefined,
      network: undefined,
      check: async () => controller.signal.throwIfAborted(),
      assertLease: () => {},
    } as unknown as Parameters<typeof createAgentTools>[0],
    actor,
    conversationId,
    run,
    controller.signal,
    false,
    contexts,
    options.refinementProposalId,
  );
  const tools: KnowledgeTool[] = rawTools.map(tool => ({
    ...tool,
    execute: async (args, execution) => {
      const record: ToolRecord = { name: tool.name, args: structuredClone(args) };
      records.push(record);
      try {
        options.beforeTool?.(tool.name, args, documents);
        const result = await tool.execute(args, execution);
        record.result = result as Record<string, unknown>;
        return result;
      } catch (error) {
        const failure = describeToolFailure(error);
        record.failure = failure.code;
        const detail = failure.detail;
        record.failureDiagnostics = {
          ...(typeof detail?.reason === 'string' && /^[a-z_]{1,80}$/.test(detail.reason)
            ? { reason: detail.reason }
            : {}),
          ...(Array.isArray(detail?.issues)
            ? {
                issuePaths: detail.issues
                  .slice(0, 10)
                  .map(issue =>
                    typeof issue === 'object' && issue && 'path' in issue && Array.isArray(issue.path)
                      ? issue.path
                          .slice(0, 6)
                          .filter(
                            (part: unknown) =>
                              typeof part === 'number' || (typeof part === 'string' && /^[a-zA-Z_]{1,80}$/.test(part)),
                          )
                      : [],
                  ),
              }
            : {}),
          ...(Array.isArray(detail?.missingCriteria)
            ? {
                missingCriteriaCount: detail.missingCriteria.length,
                missingCriteriaIndices: detail.missingCriteria.map(criterion =>
                  state.tasks[0]!.criteria.indexOf(criterion),
                ),
              }
            : {}),
          ...(tool.name === 'submit_task_result'
            ? {
                submittedKeys: Object.keys(args)
                  .filter(key => /^[a-zA-Z_]{1,80}$/.test(key))
                  .slice(0, 20),
                ...(typeof args.goalRevision === 'number' ? { goalRevision: args.goalRevision } : {}),
                expectedGoalRevision: state.tasks[0]!.goalRevision,
                satisfiedCriteriaCount: Array.isArray(args.satisfiedCriteria) ? args.satisfiedCriteria.length : 0,
                unmetCriteriaCount: Array.isArray(args.unmetCriteria) ? args.unmetCriteria.length : 0,
                knownCriteriaCount: state.tasks[0]!.criteria.length,
                submittedCriteriaIndices: [
                  ...(Array.isArray(args.satisfiedCriteria) ? args.satisfiedCriteria : []),
                  ...(Array.isArray(args.unmetCriteria) ? args.unmetCriteria : []),
                ].map(criterion => state.tasks[0]!.criteria.indexOf(criterion)),
                exactCriteriaMatches: [
                  ...(Array.isArray(args.satisfiedCriteria) ? args.satisfiedCriteria : []),
                  ...(Array.isArray(args.unmetCriteria) ? args.unmetCriteria : []),
                ].filter(criterion => state.tasks[0]!.criteria.includes(criterion)).length,
                proposalIdsCount: Array.isArray(args.proposalIds) ? args.proposalIds.length : 0,
              }
            : {}),
        };
        throw error;
      }
    },
  }));
  const prompt = buildAgentTurnPrompt({
    message,
    contexts: projectAgentContexts(contexts),
    resumed: false,
    interaction,
  });
  const taskContext = async () => ({ task: state.tasks[0], artifacts: state.artifacts, interaction });
  const checkResult = async (messages: unknown[]) => {
    const decision = checkAgentTaskBoundary({
      task: state.tasks[0]!,
      messages,
      requireCitations:
        run.interaction?.mode === 'auto' || run.interaction?.mode === 'ask' || run.interaction?.mode === 'research',
      citationTurnPrompt: prompt,
      proposalFacts: state.proposals
        .filter(proposal => proposal.runId === run.id)
        .map(proposal => ({ id: proposal.id, status: proposal.status, hasReceipt: proposal.receipt !== undefined })),
    });
    const task = state.tasks[0]!;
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
  };
  return {
    actor,
    documents,
    store,
    state,
    run,
    tools,
    records,
    controller,
    prompt,
    taskContext,
    checkResult,
    get writes() {
      return writes;
    },
    answer: () =>
      state.messages
        .filter(item => item.role === 'assistant')
        .map(item => item.text)
        .join('\n'),
    executeTool: async (name: string, args: Record<string, unknown>) => {
      const tool = tools.find(item => item.name === name);
      if (!tool) throw new Error('eval_tool_unavailable');
      return tool.execute(args, { invocationId: randomUUID() });
    },
  };
}

export type BusinessHarness = Awaited<ReturnType<typeof createBusinessHarness>>;
export type EvalBudget = { startedAt: number; modelRequests: number; maxModelRequests: number; maxDurationMs: number };
export function classifyEvalFailure(error: unknown, aborted = false): string {
  if (aborted) return 'eval_timeout';
  const executionCodes = new Set([
    'persistence_failed',
    'model_failed',
    'model_budget_exceeded',
    'context_budget_exceeded',
  ]);
  if (error instanceof AgentExecutionError && executionCodes.has(error.code)) return error.code;
  const localCodes = new Set(['eval_budget_exceeded', 'eval_completion_failed', 'eval_timeout']);
  if (error instanceof Error && localCodes.has(error.message)) return error.message;
  return 'eval_failed';
}

export async function executeBusinessModel(
  harness: BusinessHarness,
  model: EngineModel,
  apiKey: string,
  budget: EvalBudget,
) {
  const started = performance.now();
  if (!budget.startedAt) budget.startedAt = Date.now();
  const remaining = budget.maxDurationMs - (Date.now() - budget.startedAt);
  const timer = setTimeout(() => harness.controller.abort('eval_timeout'), Math.max(1, Math.min(300_000, remaining)));
  timer.unref();
  let outcome: 'completed' | 'failed' | 'timeout' | 'budget_exceeded' = 'completed';
  let failureCode: string | undefined;
  const usages = new Map<string, { inputTokens: number; outputTokens: number; totalTokens: number }>();
  try {
    if (remaining <= 0 || budget.modelRequests >= budget.maxModelRequests) throw new Error('eval_budget_exceeded');
    await new PiAgentEngine().execute({
      model,
      ...(harness.run.interaction?.mode !== 'auto'
        ? {
            workMethod:
              harness.run.interaction?.mode === 'edit'
                ? ('content-edit' as const)
                : harness.run.interaction?.mode === 'research'
                  ? ('research-synthesis' as const)
                  : ('knowledge-answer' as const),
          }
        : {}),
      getApiKey: async () => apiKey,
      check: async () => harness.controller.signal.throwIfAborted(),
      reserveBudget: async kind => {
        harness.controller.signal.throwIfAborted();
        const task = harness.state.tasks[0]!;
        if (Date.now() - budget.startedAt >= budget.maxDurationMs) {
          harness.controller.abort('eval_timeout');
          throw new Error('eval_timeout');
        }
        if (kind === 'model') {
          if (task.modelRequests >= 12 || budget.modelRequests >= budget.maxModelRequests)
            throw new Error('eval_budget_exceeded');
          task.modelRequests++;
          budget.modelRequests++;
        } else if (++task.toolCalls > 32) throw new Error('eval_budget_exceeded');
      },
      taskContext: harness.taskContext,
      prompt: harness.prompt,
      tools: harness.tools,
      observer: noopAgentObserver,
      conversationId: harness.run.conversationId,
      runId: harness.run.id,
      leaseOwner: harness.run.leaseOwner,
      fencingToken: harness.run.fencingToken,
      traceId: harness.run.traceId,
      parentSpanId: randomBytes(8).toString('hex'),
      signal: harness.controller.signal,
      emit: async (type, payload) => {
        if (type === 'model_status' && payload.usage && typeof payload.spanId === 'string')
          usages.set(
            payload.spanId,
            payload.usage as { inputTokens: number; outputTokens: number; totalTokens: number },
          );
        await harness.store.emitRunEvent(harness.actor, harness.run.conversationId, harness.run, type, payload);
      },
      checkResult: harness.checkResult,
    });
  } catch (error) {
    // Never forward a provider exception/body to Vitest, stdout or a report.
    failureCode = classifyEvalFailure(error, harness.controller.signal.aborted);
    outcome =
      failureCode === 'eval_timeout'
        ? 'timeout'
        : ['eval_budget_exceeded', 'model_budget_exceeded'].includes(failureCode)
          ? 'budget_exceeded'
          : 'failed';
  } finally {
    clearTimeout(timer);
    harness.controller.abort('eval_finished');
  }
  const usage = [...usages.values()].reduce(
    (sum, item) => ({
      inputTokens: sum.inputTokens + (item.inputTokens ?? 0),
      outputTokens: sum.outputTokens + (item.outputTokens ?? 0),
      totalTokens: sum.totalTokens + (item.totalTokens ?? 0),
    }),
    { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
  );
  return {
    outcome,
    ...(failureCode ? { failureCode } : {}),
    deliveryState: harness.state.tasks[0]!.status,
    ...(harness.state.tasks[0]!.check?.blocker
      ? {
          blocker: {
            code: harness.state.tasks[0]!.check!.blocker!.code,
            needsNewInteraction: harness.state.tasks[0]!.check!.blocker!.needsNewInteraction,
          },
        }
      : {}),
    durationMs: Math.round(performance.now() - started),
    modelRequests: harness.state.tasks[0]!.modelRequests,
    toolCalls: harness.state.tasks[0]!.toolCalls,
    repairCount: harness.state.tasks[0]!.repairCount,
    usage,
    answerCharacters: harness.answer().length,
    tools: harness.records.map(record => ({
      name: record.name,
      status: record.failure ? 'failed' : 'completed',
      ...(record.failure ? { code: record.failure, diagnostics: record.failureDiagnostics } : {}),
    })),
  };
}

export function proposalText(proposal: AgentProposal) {
  const preview = proposal.preview as { document: { content: EditorDocument } };
  return extractPlainText(preview.document.content);
}
