import { randomBytes } from 'node:crypto';
import {
  AgentHarness,
  type AgentHarnessTool,
  type AgentMessage,
  MemorySessionRepo,
  reduceLaneSnapshot,
  type Session,
  TODO_CONTEXT,
  withAbortSignal,
} from '@earendil-works/pi-agent-core';
import {
  type ApiStreamOptions,
  createModels,
  createProvider,
  type Model,
  type ProviderStreams,
  type SimpleStreamOptions,
  Type,
} from '@earendil-works/pi-ai';
import { streamSimple } from '@earendil-works/pi-ai/api/openai-responses';
import { safeProviderFetch } from '../../settings/infrastructure/safe-provider-fetch';
import { AgentEngine } from '../application/agent-engine';
import { AgentExecutionError } from '../application/agent-execution-error';
import type { AgentObservation } from '../application/agent-observer';
import { agentPolicyVersion, agentSystemPrompt } from '../application/agent-policy';
import { summarizeToolInput, summarizeToolResult } from '../application/agent-step-summary';
import { boundedToolResult, createRepeatedFailureGuard, describeToolFailure } from '../application/agent-tool-failure';
import { modelUsage } from './pi-agent-usage';
import { createWorkMethodTool, workMethodSkills } from './pi-work-methods';

export interface PiSessionProvider {
  open(
    conversationId: string,
    owner: { runId: string; leaseOwner: string; fencingToken: number },
    checkOwner: () => Promise<void>,
  ): Promise<Session>;
}

class MemoryPiSessionProvider implements PiSessionProvider {
  private readonly repo = new MemorySessionRepo();
  private readonly metadata = new Map<string, Session['metadata']>();

  async open(conversationId: string) {
    const existing = this.metadata.get(conversationId);
    if (existing) return this.repo.open(existing, TODO_CONTEXT);
    const session = await this.repo.create({ id: conversationId }, TODO_CONTEXT);
    this.metadata.set(conversationId, session.metadata);
    return session;
  }
}

function createHarnessModel(input: Parameters<AgentEngine['execute']>[0]): Model<'openai-responses'> {
  return {
    id: input.model.id,
    name: input.model.name,
    api: 'openai-responses',
    provider: 'dontskb',
    baseUrl: input.model.baseUrl,
    reasoning: input.model.supportsReasoning,
    input: input.model.supportsImages ? ['text', 'image'] : ['text'],
    contextWindow: input.model.contextWindow,
    maxTokens: input.model.maxOutputTokens,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  };
}

function createHarnessModels(
  input: Parameters<AgentEngine['execute']>[0],
  model: Model<'openai-responses'>,
  beforeRequest: () => Promise<void>,
) {
  const safeStream = (
    selected: Model<'openai-responses'>,
    context: Parameters<typeof streamSimple>[1],
    options?: ApiStreamOptions<'openai-responses'> | SimpleStreamOptions,
  ) =>
    streamSimple(selected, context, {
      ...options,
      maxTokens: selected.maxTokens,
      maxRetryDelayMs: 0,
      fetch: async (url, init) => {
        const signal = init?.signal ? AbortSignal.any([input.signal, init.signal]) : input.signal;
        return safeProviderFetch(url instanceof Request ? url.url : url, { ...init, signal });
      },
    } as SimpleStreamOptions);
  const api: ProviderStreams = {
    stream: (selected, context, options) =>
      safeStream(selected as Model<'openai-responses'>, context, options as ApiStreamOptions<'openai-responses'>),
    streamSimple: (selected, context, options) => safeStream(selected as Model<'openai-responses'>, context, options),
  };
  const models = createModels();
  models.setProvider(
    createProvider({
      id: 'dontskb',
      name: 'DontsKb',
      baseUrl: model.baseUrl,
      auth: {
        apiKey: {
          name: 'DontsKb model credential',
          resolve: async () => {
            await beforeRequest();
            return { auth: { apiKey: await input.getApiKey() } };
          },
        },
      },
      models: [model],
      api,
    }),
  );
  return models;
}

function createHarnessTools(
  input: Parameters<AgentEngine['execute']>[0],
  beforeTool: () => Promise<void>,
): AgentHarnessTool<undefined>[] {
  const failures = createRepeatedFailureGuard();
  const tools: AgentHarnessTool<undefined>[] = input.tools.map(tool => ({
    name: tool.name,
    label: tool.name,
    description: tool.description,
    parameters: Type.Unsafe({
      type: 'object',
      properties: tool.properties,
      required: tool.required,
      additionalProperties: false,
    }),
    replay: tool.replay,
    executionMode: 'sequential',
    execute: async (_toolCallId, args, _update, _toolContext, invocation) => {
      try {
        await beforeTool();
        const result = await tool.execute(args as Record<string, unknown>, { invocationId: invocation.invocationId });
        return {
          content: [{ type: 'text', text: boundedToolResult(result) }],
          details: { invocationId: invocation.invocationId },
        };
      } catch (error) {
        const failure = failures.record(tool.name, args, describeToolFailure(error));
        throw new Error(JSON.stringify({ error: failure }));
      }
    },
  }));
  const workMethod = createWorkMethodTool();
  tools.push({
    ...workMethod,
    execute: async (...args) => {
      await beforeTool();
      return workMethod.execute(...args);
    },
  });
  return tools;
}

function assistantText(message: AgentMessage) {
  return message.role === 'assistant'
    ? message.content
        .filter(part => part.type === 'text')
        .map(part => part.text)
        .join('')
    : '';
}

export class PiAgentEngine extends AgentEngine {
  constructor(private readonly sessions: PiSessionProvider = new MemoryPiSessionProvider()) {
    super();
  }

  async execute(input: Parameters<AgentEngine['execute']>[0]) {
    const context = withAbortSignal(input.signal, TODO_CONTEXT);
    const session = await this.sessions.open(
      input.conversationId,
      { runId: input.runId, leaseOwner: input.leaseOwner, fencingToken: input.fencingToken },
      input.check,
    );
    const model = createHarnessModel(input);
    const models = createHarnessModels(input, model, async () => {
      await input.check();
      await input.reserveBudget('model');
    });
    const tools = createHarnessTools(input, async () => {
      await input.check();
      await input.reserveBudget('tool');
    });
    const { harness } = await AgentHarness.create(
      {
        session,
        models,
        model,
        tools,
        toolExecution: 'sequential',
        systemPrompt: agentSystemPrompt,
        resources: { skills: workMethodSkills },
        streamOptions: { maxRetries: 0, maxRetryDelayMs: 0 },
        compaction: {
          enabled: true,
          reserveTokens: Math.max(2048, model.maxTokens),
          keepRecentTokens: Math.max(4096, model.maxTokens * 2),
        },
      },
      context,
    );
    const lane = await harness.lane('main', context);
    let modelCallIndex = 0;
    let persistenceFailure: AgentExecutionError | undefined;
    const modelSteps = new Map<string, { observation: AgentObservation; startedAt: number }>();
    const toolSteps = new Map<string, { observation: AgentObservation; startedAt: number; args: unknown }>();
    const emit = async (type: string, payload: Record<string, unknown>) => {
      try {
        await input.emit(type, payload);
      } catch {
        persistenceFailure = new AgentExecutionError('persistence_failed');
        throw persistenceFailure;
      }
    };
    const laneWatch = await lane.watch(context);
    let laneSnapshot = laneWatch.snapshot;
    const publishLaneSnapshot = () =>
      emit('lane_snapshot', {
        lane: laneSnapshot.lane,
        tipId: laneSnapshot.tipId,
        operation: laneSnapshot.operation
          ? {
              id: laneSnapshot.operation.id,
              kind: laneSnapshot.operation.kind,
              status: laneSnapshot.operation.status,
              ...(laneSnapshot.operation.retry ? { retry: laneSnapshot.operation.retry } : {}),
            }
          : null,
        queued: laneSnapshot.queues.length,
        faulted: laneSnapshot.faulted,
        usage: laneSnapshot.stats.usage,
      });
    await publishLaneSnapshot();
    laneWatch.start(async event => {
      if (reduceLaneSnapshot(laneSnapshot, event) === 'rebase') laneSnapshot = await laneWatch.resnapshot(context);
      await publishLaneSnapshot();
    });
    const unsubscribe = [
      () => laneWatch.unsubscribe(),
      harness.hooks.on('transform_context', async event => {
        const taskContext = await input.taskContext();
        const messages = structuredClone(event.messages);
        if (input.images?.length) {
          let userIndex = -1;
          for (let index = messages.length - 1; index >= 0; index--) {
            if (messages[index]?.role === 'user') {
              userIndex = index;
              break;
            }
          }
          const userMessage = messages[userIndex];
          if (userMessage?.role === 'user') {
            const content =
              typeof userMessage.content === 'string'
                ? [{ type: 'text' as const, text: userMessage.content }]
                : [...userMessage.content];
            messages[userIndex] = {
              ...userMessage,
              content: [
                ...content,
                ...input.images.map(({ data, mimeType }) => ({ type: 'image' as const, data, mimeType })),
              ],
            };
          }
        }
        return {
          messages,
          systemPrompt: `${event.systemPrompt}\n\nCurrent trusted task state and artifact index:\n${JSON.stringify(taskContext)}`,
        };
      }),
      harness.hooks.on('before_request', async () => {
        await input.check();
        return undefined;
      }),
      harness.hooks.on('before_tool', async () => {
        await input.check();
        return undefined;
      }),
      harness.hooks.on('before_run_end', async event => {
        if (!input.checkResult) return undefined;
        const feedback = await input.checkResult(event.messages);
        if (!feedback) return undefined;
        return { followUp: feedback };
      }),
      harness.events.on('message_start', async event => {
        if (event.message.role !== 'assistant') return;
        const spanId = randomBytes(8).toString('hex');
        const observation = input.observer.begin({
          kind: 'model',
          name: 'model_request',
          traceName: 'agent_run',
          policyVersion: agentPolicyVersion,
          sessionId: input.conversationId,
          runId: input.runId,
          traceId: input.traceId,
          spanId,
          parentSpanId: input.parentSpanId,
          model: model.id,
          modelCallIndex: ++modelCallIndex,
        });
        modelSteps.set(event.runId ?? input.runId, { observation, startedAt: Date.now() });
        await emit('model_status', {
          modelId: model.id,
          status: 'running',
          spanId,
          modelCallIndex,
          inputSummary: { maxOutputTokens: model.maxTokens, toolCount: tools.length },
        });
      }),
      harness.events.on('message_end', async event => {
        if (event.message.role !== 'assistant') return;
        const step = modelSteps.get(event.runId ?? input.runId);
        const text = assistantText(event.message);
        const failed = event.message.stopReason === 'error' || event.message.stopReason === 'aborted';
        step?.observation.end({
          status: failed ? (event.message.stopReason === 'aborted' ? 'cancelled' : 'failed') : 'success',
          usage: modelUsage(event.message.usage),
          output: { stopReason: event.message.stopReason },
        });
        if (step)
          await emit('model_status', {
            modelId: model.id,
            status: failed ? 'failed' : 'completed',
            spanId: step.observation.spanId,
            modelCallIndex,
            durationMs: Date.now() - step.startedAt,
            usage: modelUsage(event.message.usage),
            resultSummary: summarizeToolResult({ text, toolCallCount: 0, stopReason: event.message.stopReason }),
          });
        modelSteps.delete(event.runId ?? input.runId);
      }),
      harness.events.on('tool_start', async event => {
        const observation = input.observer.begin({
          kind: 'tool',
          name: event.toolName,
          traceName: 'agent_run',
          policyVersion: agentPolicyVersion,
          sessionId: input.conversationId,
          runId: input.runId,
          traceId: input.traceId,
          spanId: randomBytes(8).toString('hex'),
          parentSpanId: input.parentSpanId,
          toolCallId: event.toolCallId,
          input: event.args,
        });
        toolSteps.set(event.toolCallId, { observation, startedAt: Date.now(), args: event.args });
        await emit('tool_status', {
          name: event.toolName,
          toolCallId: event.toolCallId,
          spanId: observation.spanId,
          status: 'running',
          inputSummary: summarizeToolInput(event.args),
        });
      }),
      harness.events.on('tool_end', async event => {
        const step = toolSteps.get(event.toolCallId);
        const text = event.result.content
          .filter(part => part.type === 'text')
          .map(part => part.text)
          .join('');
        const value = (() => {
          try {
            return JSON.parse(text);
          } catch {
            return text;
          }
        })();
        const failureCode =
          value &&
          typeof value === 'object' &&
          'error' in value &&
          value.error &&
          typeof value.error === 'object' &&
          'code' in value.error
            ? String(value.error.code)
            : undefined;
        const sources =
          value && typeof value === 'object' && 'sources' in value && Array.isArray(value.sources)
            ? value.sources.slice(0, 20)
            : undefined;
        step?.observation.end({
          status: event.isError ? 'failed' : 'success',
          ...(event.isError ? { errorCode: 'tool_failed' } : { output: value }),
        });
        if (step)
          await emit('tool_status', {
            name: event.toolName,
            toolCallId: event.toolCallId,
            spanId: step.observation.spanId,
            status: event.isError ? 'failed' : 'completed',
            durationMs: Date.now() - step.startedAt,
            turnIndex: modelCallIndex,
            ...(event.isError
              ? { errorCode: failureCode ?? 'tool_failed', ...(failureCode ? { failureCode } : {}) }
              : { resultSummary: summarizeToolResult(value), ...(sources ? { sources } : {}) }),
          });
        toolSteps.delete(event.toolCallId);
      }),
    ];
    let abortSettlement: Promise<unknown> | undefined;
    const requestAbort = () => {
      if (input.signal.reason === 'user')
        abortSettlement = lane.requestAbort(input.runId, TODO_CONTEXT).catch(() => undefined);
    };
    input.signal.addEventListener('abort', requestAbort, { once: true });
    try {
      const existing = await lane.getResult(input.runId, context);
      if (existing) {
        if (existing.status === 'failed') throw new AgentExecutionError('model_failed');
        if (existing.status === 'completed' && existing.tipId) {
          const entry = await lane.findEntry(
            { start: existing.tipId, type: 'message', order: 'newestFirst', limit: 1 },
            context,
          );
          if (entry?.type === 'message') {
            const text = assistantText(entry.message);
            if (text) await emit('assistant_message', { text, recovered: true });
          }
        }
        return;
      }
      let execution = await lane.inspectExecution(context);
      if (execution.current && execution.current.id !== input.runId) {
        // A previous host may have persisted the application cancellation after losing the
        // process that owned Pi's operation. The newly fenced writer settles that orphan
        // before admitting a new operation on the same lane.
        await lane.requestAbort(execution.current.id, TODO_CONTEXT);
        await lane.drive({ operationId: execution.current.id, waitForRetry: true }, TODO_CONTEXT);
        execution = await lane.inspectExecution(TODO_CONTEXT);
        if (execution.current) throw new AgentExecutionError('model_failed');
      }
      if (!execution.current) {
        await lane.setModel({ provider: model.provider, modelId: model.id }, context);
        await lane.setActiveTools(
          tools.map(tool => tool.name),
          context,
        );
        const admission = await lane.accept(
          {
            kind: 'prompt',
            operationId: input.runId,
            prompt: input.prompt,
          },
          context,
        );
        if (!admission.ok) throw new AgentExecutionError('model_failed');
      }
      const driven = await lane.drive({ operationId: input.runId, waitForRetry: true }, context);
      if (!driven.ok || driven.value.kind !== 'settled') throw new AgentExecutionError('model_failed');
      if (driven.value.outcome.status === 'failed') throw new AgentExecutionError('model_failed');
      if (driven.value.outcome.status === 'aborted') throw new AgentExecutionError('model_failed');
      if (driven.value.outcome.tipId) {
        const entry = await lane.findEntry(
          { start: driven.value.outcome.tipId, type: 'message', order: 'newestFirst', limit: 1 },
          context,
        );
        if (entry?.type === 'message') {
          const text = assistantText(entry.message);
          if (text) {
            await emit('text_delta', { text });
            await emit('assistant_message', { text });
          }
        }
      }
      if (persistenceFailure) throw persistenceFailure;
    } finally {
      await abortSettlement;
      for (const stop of unsubscribe) stop();
      input.signal.removeEventListener('abort', requestAbort);
      for (const step of modelSteps.values()) step.observation.end({ status: 'failed', errorCode: 'model_failed' });
      for (const step of toolSteps.values()) step.observation.end({ status: 'failed', errorCode: 'tool_failed' });
      await harness.close(TODO_CONTEXT).catch(() => {});
    }
  }
}
