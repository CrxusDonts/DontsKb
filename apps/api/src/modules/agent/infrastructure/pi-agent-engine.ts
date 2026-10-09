import { createHash, randomBytes } from 'node:crypto';
import { BACKGROUND_CONTEXT, withAbortSignal } from '@earendil-works/chord/context';
import {
  type ApiStreamOptions,
  createModels,
  createProvider,
  type Message,
  type Model,
  type ProviderStreams,
  type SimpleStreamOptions,
  Type,
} from '@earendil-works/pi-ai';
import { streamSimple } from '@earendil-works/pi-ai/api/openai-responses';
import {
  createRegistry,
  type Cursor,
  defineExtension,
  type EntryRecord,
  GenerationTask,
  Harness,
  hook,
  LiveDoc,
  MemoryStorage,
  type SnapshotEvent,
  type Storage,
  section,
  type ToolRegistration,
  watchEvents,
} from '@earendil-works/pi-durable';
import { safeProviderFetch } from '../../../platform/http/safe-provider-fetch';
import { AgentEngine } from '../application/agent-engine';
import { AgentExecutionError } from '../application/agent-execution-error';
import type { AgentObservation } from '../application/agent-observer';
import { agentPolicyVersion, agentSystemPrompt } from '../application/agent-policy';
import { summarizeToolInput, summarizeToolResult } from '../application/agent-step-summary';
import { boundedToolResult, createRepeatedFailureGuard, describeToolFailure } from '../application/agent-tool-failure';
import { modelUsage } from './pi-agent-usage';
import { availableWorkMethods, createWorkMethodTool, type WorkMethodName } from './pi-work-methods';

export interface PiStorageProvider {
  open(
    conversationId: string,
    owner: { runId: string; leaseOwner: string; fencingToken: number },
    checkOwner: () => Promise<void>,
  ): Promise<Storage>;
}

class MemoryPiStorageProvider implements PiStorageProvider {
  private readonly stores = new Map<string, MemoryStorage>();

  async open(conversationId: string): Promise<Storage> {
    let storage = this.stores.get(conversationId);
    if (!storage) {
      storage = new MemoryStorage();
      this.stores.set(conversationId, storage);
    }
    // A Harness owns its open handle, while this provider owns the retained memory backing it.
    let closed = false;
    return new Proxy(storage, {
      get(target, key) {
        if (key === 'close')
          return async () => {
            closed = true;
          };
        const value = Reflect.get(target, key);
        if (typeof value !== 'function') return value;
        return (...args: unknown[]) => {
          if (closed) return Promise.reject(new Error('Storage is closed'));
          return value.apply(target, args);
        };
      },
    });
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
): ToolRegistration[] {
  const failures = createRepeatedFailureGuard();
  const tools: ToolRegistration[] = input.tools.map(tool => ({
    name: tool.name,
    description: tool.description,
    parameters: Type.Unsafe({
      type: 'object',
      properties: tool.properties,
      required: tool.required,
      additionalProperties: false,
    }),
    replay: tool.replay === 'safe' ? 'safe' : 'unsafe',
    executionMode: 'sequential',
    execute: async (args, api) => {
      try {
        await beforeTool();
        const invocationId = `${input.conversationId}:${api.taskId}`;
        const result = await tool.execute(args as Record<string, unknown>, { invocationId });
        return {
          content: [{ type: 'text', text: boundedToolResult(result) }],
          details: { invocationId },
        };
      } catch (error) {
        const failure = failures.record(tool.name, args, describeToolFailure(error));
        return { isError: true, content: [{ type: 'text', text: JSON.stringify({ error: failure }) }] };
      }
    },
  }));
  const workMethod = createWorkMethodTool(input.workMethod);
  tools.push({
    ...workMethod,
    execute: async (...args) => {
      await beforeTool();
      return workMethod.execute(args[0] as { name: WorkMethodName }, args[1], args[2]);
    },
  });
  return tools;
}

function assistantText(message: Message) {
  return message.role === 'assistant'
    ? message.content
        .filter(part => part.type === 'text')
        .map(part => part.text)
        .join('')
    : '';
}

export class PiAgentEngine extends AgentEngine {
  constructor(private readonly storage: PiStorageProvider = new MemoryPiStorageProvider()) {
    super();
  }

  async execute(input: Parameters<AgentEngine['execute']>[0]) {
    const failureController = new AbortController();
    const context = withAbortSignal(AbortSignal.any([input.signal, failureController.signal]), BACKGROUND_CONTEXT);
    const check = async () => {
      failureController.signal.throwIfAborted();
      await input.check();
    };
    const storage = await this.storage.open(
      input.conversationId,
      { runId: input.runId, leaseOwner: input.leaseOwner, fencingToken: input.fencingToken },
      input.check,
    );
    const model = createHarnessModel(input);
    const reserveBudget = async (kind: 'model' | 'tool') => {
      try {
        await check();
        await input.reserveBudget(kind);
      } catch (error) {
        // Infrastructure limits are fatal; a tool-error result must not turn them into another model turn.
        failureController.abort(error);
        throw error;
      }
    };
    const models = createHarnessModels(input, model, () => reserveBudget('model'));
    const tools = createHarnessTools(input, () => reserveBudget('tool'));
    let responsePhase: 'generating' | 'checking' | 'repairing' = 'generating';
    const textBlocks = new Map<number, string>();
    let liveText = '';
    const seedText = (message: Message) => {
      textBlocks.clear();
      if (message.role === 'assistant')
        message.content.forEach((part, index) => {
          if (part.type === 'text') textBlocks.set(index, part.text);
        });
      liveText = assistantText(message);
    };
    const registry = createRegistry();
    let conversation: Awaited<ReturnType<Harness['root']>>;
    registry.install(
      defineExtension({
        name: 'dontskb',
        tools,
        sections: [
          section('dontskb_policy', () => agentSystemPrompt, { tag: false }),
          section(
            'dontskb_work_methods',
            () =>
              `Trusted work methods available through load_work_method:\n${JSON.stringify(availableWorkMethods(input.workMethod).map(({ name, description, version }) => ({ name, description, version })))}`,
          ),
        ],
        hooks: [
          hook(GenerationTask, {
            beforeRequest: async request => {
              await check();
              const messages = structuredClone([...request.messages]);
              if (input.images?.length) {
                for (let index = messages.length - 1; index >= 0; index--) {
                  const user = messages[index];
                  if (user?.role !== 'user') continue;
                  const content =
                    typeof user.content === 'string'
                      ? [{ type: 'text' as const, text: user.content }]
                      : [...user.content];
                  messages[index] = {
                    ...user,
                    content: [
                      ...content,
                      ...input.images.map(({ data, mimeType }) => ({ type: 'image' as const, data, mimeType })),
                    ],
                  };
                  break;
                }
              }
              // Hook replacements affect this attempt only; private image bytes and changing trusted state stay out of the transcript.
              messages.push({
                role: 'system',
                content: `Current trusted task state and artifact index:\n${JSON.stringify(await input.taskContext())}`,
                timestamp: Date.now(),
              });
              return { messages };
            },
            onYield: async (answer, api, hookContext) => {
              if (!input.checkResult) return undefined;
              responsePhase = 'checking';
              await emit('response_phase', { phase: responsePhase });
              try {
                await check();
                // Recovery reuses feedback without consuming another repair. A changed accepted answer needs a fresh boundary.
                const key = 'dontskb.boundary';
                const signature = createHash('sha256')
                  .update(JSON.stringify({ content: answer.content, stopReason: answer.stopReason }))
                  .digest('hex');
                let result = await api.memo<{ feedback: string | null; signature: string }>(key, hookContext);
                if (!result) {
                  // Model compaction can remove the prompt and verified tool replies. Validate the
                  // immutable transcript of this admitted input, not the active model context or old inputs.
                  const current = await storage.submissionByRequest(conversation.id, input.runId, hookContext);
                  if (current?.type !== 'input' || current.entry === undefined)
                    throw new AgentExecutionError('persistence_failed');
                  const entries: EntryRecord[] = [];
                  let cursor: Cursor | undefined;
                  for (let pageIndex = 0; pageIndex < 4; pageIndex++) {
                    const page = await conversation.entries({ minEntryId: current.entry }, 256, cursor, hookContext);
                    entries.push(...page.items);
                    cursor = page.next;
                    if (!cursor) break;
                  }
                  if (cursor) throw new AgentExecutionError('context_budget_exceeded');
                  if (!entries.some(entry => entry.id === current.entry))
                    throw new AgentExecutionError('persistence_failed');
                  const messages = entries.reverse().flatMap(entry => entry.model ?? []);
                  const feedback = await input.checkResult([...messages, answer]);
                  result = await api.memo(key, { feedback: feedback ?? null, signature }, hookContext);
                }
                if (result.feedback) {
                  responsePhase = 'repairing';
                  await emit('response_phase', { phase: responsePhase });
                  return { continue: result.feedback };
                }
                if (result.signature !== signature)
                  return {
                    continue:
                      'The final answer changed while resuming. Re-check the current trusted task state and validate the answer before finishing.',
                  };
                return undefined;
              } catch (error) {
                failureController.abort(error);
                // Hooks swallow throws. An admitted final-boundary commit must keep this input pending for validation on recovery.
                return {
                  continue:
                    'Completion validation was interrupted. Re-check the current trusted task state and provide a validated final answer.',
                };
              }
            },
          }),
        ],
      }),
    );
    const harness = await Harness.open(
      storage,
      {
        models,
        registry,
        // Durable reports extension failures and then continues. The application requires trusted context and completion checks.
        onReport: error => {
          failureController.abort(error);
        },
        settings: {
          toolExecution: 'sequential',
          stream: { maxRetries: 0, maxRetryDelayMs: 0 },
          retry: { enabled: false, maxRetries: 0 },
          compaction: {
            enabled: true,
            reserveTokens: Math.max(2048, model.maxTokens),
            keepRecentTokens: Math.max(4096, model.maxTokens * 2),
            backgroundTokens: 0,
          },
        },
      },
      context,
    );
    let modelCallIndex = 0;
    let persistenceFailure: AgentExecutionError | undefined;
    let modelStep: { observation: AgentObservation; startedAt: number } | undefined;
    const toolSteps = new Map<string, { observation: AgentObservation; startedAt: number }>();
    const emit = async (type: string, payload: Record<string, unknown>) => {
      try {
        await input.emit(type, payload);
      } catch {
        persistenceFailure = new AgentExecutionError('persistence_failed');
        throw persistenceFailure;
      }
    };
    let resolveDelivery: () => void = () => {};
    const delivered = new Promise<void>(resolve => {
      resolveDelivery = resolve;
    });
    let events: Awaited<ReturnType<typeof watchEvents>> | undefined;
    let abortSettlement: Promise<unknown> | undefined;
    const requestAbort = () => {
      if (input.signal.reason === 'user')
        abortSettlement = conversation.abort(BACKGROUND_CONTEXT).catch(() => undefined);
    };
    try {
      conversation = await harness.root(context);
      const previous = await storage.submissionByRequest(conversation.id, input.runId, context);
      if (!previous) {
        const live = await harness.snapshot(LiveDoc, conversation.id, context);
        // A different application run has already been cancelled after its host disappeared.
        if (live?.run) await conversation.abort(BACKGROUND_CONTEXT);
      }
      await conversation.configure({ model: { provider: model.provider, modelId: model.id }, tools }, context);
      events = await watchEvents(harness, conversation.id, context);
      const publishSnapshot = (snapshot: SnapshotEvent) =>
        emit('conversation_snapshot', {
          conversationId: input.conversationId,
          busy: snapshot.run !== undefined,
          queued: snapshot.inbox.length,
          usage: snapshot.usage,
        });
      await publishSnapshot(events.snapshot);
      const partial = events.snapshot.generation?.message;
      if (partial && previous?.status !== 'done') {
        seedText(partial);
        await emit('text_replace', { text: liveText });
        await emit('response_phase', { phase: responsePhase });
      }
      events.start(async batch => {
        for (const event of batch) {
          if (event.type === 'snapshot') {
            await publishSnapshot(event);
            const current = await storage.submissionByRequest(conversation.id, input.runId, BACKGROUND_CONTEXT);
            // A slow observer can lose an entire batch, including message_start.
            // Pi replaces those frames with this authoritative committed view.
            // Restore only this admitted input's generation/candidate; never
            // borrow an assistant answer from an earlier application run.
            const ownsGeneration = current?.type === 'input' && event.run?.inputs.includes(current.id);
            const candidate =
              ownsGeneration && event.generation?.message
                ? event.generation.message
                : current?.type === 'input' && current.status === 'done'
                  ? event.entries.find(entry => entry.id === current.answer)?.model?.[0]
                  : current?.entry !== undefined && (ownsGeneration || current.status === 'unanswered')
                    ? event.entries
                        .filter(entry => entry.id > current.entry!)
                        .flatMap(entry => entry.model ?? [])
                        .filter(message => message.role === 'assistant')
                        .at(-1)
                    : undefined;
            if (candidate) {
              const previousText = liveText;
              seedText(candidate);
              if (liveText !== previousText) await emit('text_replace', { text: liveText });
              await emit('response_phase', { phase: responsePhase });
            }
            if (current?.status === 'done' || current?.status === 'unanswered') resolveDelivery();
          } else if (event.type === 'message_update') {
            for (const change of event.changes) {
              if (change.type === 'text_delta')
                textBlocks.set(change.contentIndex, (textBlocks.get(change.contentIndex) ?? '') + change.delta);
              else if (change.type === 'text_start' || change.type === 'block') {
                if (change.block.type === 'text') textBlocks.set(change.contentIndex, change.block.text);
                else textBlocks.delete(change.contentIndex);
              } else if (change.type === 'message') {
                const previousText = liveText;
                seedText(change.message);
                liveText = previousText;
              }
            }
            const text = [...textBlocks]
              .sort(([a], [b]) => a - b)
              .map(([, part]) => part)
              .join('');
            if (text !== liveText) {
              await emit(text.startsWith(liveText) ? 'text_delta' : 'text_replace', {
                text: text.startsWith(liveText) ? text.slice(liveText.length) : text,
              });
              liveText = text;
            }
          } else if (event.type === 'message_start' && event.message.role === 'assistant') {
            seedText(event.message);
            await emit('text_replace', { text: liveText });
            await emit('response_phase', { phase: responsePhase });
            const observation = input.observer.begin({
              kind: 'model',
              name: 'model_request',
              traceName: 'agent_run',
              policyVersion: agentPolicyVersion,
              sessionId: input.conversationId,
              runId: input.runId,
              traceId: input.traceId,
              spanId: randomBytes(8).toString('hex'),
              parentSpanId: input.parentSpanId,
              model: model.id,
              modelCallIndex: ++modelCallIndex,
            });
            modelStep = { observation, startedAt: Date.now() };
            await emit('model_status', {
              modelId: model.id,
              status: 'running',
              spanId: observation.spanId,
              modelCallIndex,
              turnIndex: modelCallIndex,
              inputSummary: { maxOutputTokens: model.maxTokens, toolCount: tools.length },
            });
          } else if (event.type === 'message_end') {
            const message = event.entry.model?.[0];
            if (message?.role !== 'assistant') continue;
            const step = modelStep;
            const failed = message.stopReason === 'error' || message.stopReason === 'aborted';
            step?.observation.end({
              status: failed ? (message.stopReason === 'aborted' ? 'cancelled' : 'failed') : 'success',
              usage: modelUsage(message.usage),
              output: { stopReason: message.stopReason },
            });
            if (step)
              await emit('model_status', {
                modelId: model.id,
                status: failed ? 'failed' : 'completed',
                spanId: step.observation.spanId,
                modelCallIndex,
                turnIndex: modelCallIndex,
                ...(!failed && message.content.some(part => part.type === 'toolCall') && assistantText(message).trim()
                  ? {
                      commentary: assistantText(message).slice(0, 16000),
                      commentaryTruncated: assistantText(message).length > 16000,
                    }
                  : {}),
                durationMs: Date.now() - step.startedAt,
                usage: modelUsage(message.usage),
                resultSummary: summarizeToolResult({
                  text: assistantText(message),
                  toolCallCount: message.content.filter(part => part.type === 'toolCall').length,
                  stopReason: message.stopReason,
                }),
              });
            modelStep = undefined;
          } else if (event.type === 'tool_execution_start') {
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
            toolSteps.set(event.toolCallId, { observation, startedAt: Date.now() });
            await emit('tool_status', {
              name: event.toolName,
              toolCallId: event.toolCallId,
              spanId: observation.spanId,
              status: 'running',
              turnIndex: modelCallIndex,
              inputSummary: summarizeToolInput(event.args),
            });
          } else if (event.type === 'tool_execution_end') {
            const step = toolSteps.get(event.toolCallId);
            const result = event.entry?.model?.[0];
            const failed = result?.role !== 'toolResult' || result.isError;
            const text =
              result?.role === 'toolResult'
                ? result.content
                    .filter(part => part.type === 'text')
                    .map(part => part.text)
                    .join('')
                : '';
            let value: unknown;
            try {
              value = JSON.parse(text);
            } catch {
              value = text;
            }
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
              status: failed ? 'failed' : 'success',
              ...(failed ? { errorCode: 'tool_failed' } : { output: value }),
            });
            if (step)
              await emit('tool_status', {
                name: event.toolName,
                toolCallId: event.toolCallId,
                spanId: step.observation.spanId,
                status: failed ? 'failed' : 'completed',
                durationMs: Date.now() - step.startedAt,
                turnIndex: modelCallIndex,
                ...(failed
                  ? { errorCode: failureCode ?? 'tool_failed', ...(failureCode ? { failureCode } : {}) }
                  : { resultSummary: summarizeToolResult(value), ...(sources ? { sources } : {}) }),
              });
            toolSteps.delete(event.toolCallId);
          } else if (
            event.type === 'submission' &&
            event.record.requestId === input.runId &&
            (event.record.status === 'done' || event.record.status === 'unanswered')
          )
            resolveDelivery();
        }
      });
      input.signal.addEventListener('abort', requestAbort, { once: true });
      const submission = await conversation.submit(
        { type: 'input', content: input.prompt, requestId: input.runId, whenBusy: 'reject' },
        context,
      );
      const observerClosed = events.closed.then(end => {
        if (end.reason === 'listener_error') throw persistenceFailure ?? new AgentExecutionError('persistence_failed');
        if (end.reason === 'cancelled') throw context.abortSignal?.reason;
        throw new AgentExecutionError('model_failed');
      });
      const settled = await Promise.race([submission.wait(context), observerClosed]);
      if (previous?.status !== 'done' && previous?.status !== 'unanswered')
        await Promise.race([delivered, observerClosed]);
      if (persistenceFailure) throw persistenceFailure;
      if (settled.status !== 'done' || settled.type !== 'input') throw new AgentExecutionError('model_failed');
      const answer = await conversation.commit(tx => tx.entry(settled.answer), context);
      const message = answer?.model?.[0];
      const text = message ? assistantText(message) : '';
      if (text) {
        if (previous?.status === 'done') await emit('assistant_message', { text, recovered: true });
        else {
          await emit('assistant_message', { text });
        }
      }
    } finally {
      input.signal.removeEventListener('abort', requestAbort);
      await abortSettlement;
      await events?.stop();
      modelStep?.observation.end({ status: 'failed', errorCode: 'model_failed' });
      for (const step of toolSteps.values()) step.observation.end({ status: 'failed', errorCode: 'tool_failed' });
      await harness.close(BACKGROUND_CONTEXT).catch(() => {});
    }
  }
}
