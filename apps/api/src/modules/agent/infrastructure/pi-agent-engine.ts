import { z } from 'zod';
import { summarizeToolInput, summarizeToolResult } from '../application/agent-step-summary';
import { randomBytes } from 'node:crypto';
import { Agent, type AgentMessage, type AgentTool } from '@earendil-works/pi-agent-core';
import { createAssistantMessageEventStream, Type, type AssistantMessage, type Model } from '@earendil-works/pi-ai';
import { streamSimple } from '@earendil-works/pi-ai/api/openai-responses';
import { agentSystemPrompt, agentPolicyVersion } from '../application/agent-policy';
import {
  AgentToolFailure,
  boundedToolResult,
  createRepeatedFailureGuard,
  describeToolFailure,
  failureFacts,
  parseToolArguments,
} from '../application/agent-tool-failure';
import { compactAgentContext } from '../application/agent-context-compaction';
import { AgentExecutionError } from '../application/agent-execution-error';
import type { AgentObservation, AgentObservationEnd } from '../application/agent-observer';
import { AgentEngine } from '../application/agent-engine';
import { safeProviderFetch } from '../../settings/infrastructure/safe-provider-fetch';
import { modelUsage } from './pi-agent-usage';

type Step = {
  observation: AgentObservation;
  startedAt: number;
  turnIndex: number;
  parentSpanId: string;
  modelCallIndex: number;
  firstTokenAt?: number;
};
/** Tracing records what the model was asked, not the private payloads it was asked with. */
function latestMessage(message: AgentMessage | undefined) {
  if (!message) return undefined;
  if (message.role === 'toolResult')
    return { role: message.role, toolName: message.toolName, isError: message.isError };
  if (message.role === 'assistant')
    return {
      role: message.role,
      toolCalls: message.content.filter(part => part.type === 'toolCall').map(part => part.name),
    };
  return { role: message.role };
}
export class PiAgentEngine extends AgentEngine {
  async execute(input: Parameters<AgentEngine['execute']>[0]) {
    const model: Model<'openai-responses'> = {
      id: input.model.id,
      name: input.model.name,
      api: 'openai-responses',
      provider: 'openai',
      baseUrl: input.model.baseUrl,
      reasoning: input.model.supportsReasoning,
      input: input.model.supportsImages ? ['text', 'image'] : ['text'],
      contextWindow: input.model.contextWindow,
      maxTokens: input.model.maxOutputTokens,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    };
    const trace = {
      sessionId: input.conversationId,
      runId: input.runId,
      traceId: input.traceId,
      traceName: 'agent_run',
      policyVersion: agentPolicyVersion,
    };
    let turnIndex = 0;
    let modelCalls = 0;
    let toolCalls = 0;
    let turn: AgentObservation | undefined;
    let modelStep: Step | undefined;
    let terminal: AgentObservationEnd = { status: 'success' };
    let streamFailure: AgentExecutionError | undefined;
    const activeTools = new Map<string, Step>();
    const toolResults = new Map<string, { text?: string; failure?: ReturnType<typeof describeToolFailure> }>();
    // Scoped to this run: a failure recorded earlier must not pre-emptively block the same call now.
    const failures = createRepeatedFailureGuard();
    const rejectedCalls = new Map<string, ReturnType<typeof describeToolFailure>>();
    const callArguments = new Map<string, unknown>();
    const normalizeResults = (messages: AgentMessage[]): AgentMessage[] =>
      messages.map(message => {
        const failure = message.role === 'toolResult' ? rejectedCalls.get(message.toolCallId) : undefined;
        return failure && message.role === 'toolResult'
          ? { ...message, content: [{ type: 'text' as const, text: JSON.stringify({ error: failure }) }] }
          : message;
      });
    const emit = async (type: string, payload: Record<string, unknown>) => {
      try {
        await input.emit(type, payload);
      } catch {
        streamFailure = new AgentExecutionError('persistence_failed');
        throw streamFailure;
      }
    };
    const identity = (step: Step) => ({
      spanId: step.observation.spanId,
      parentSpanId: step.parentSpanId,
      turnIndex: step.turnIndex,
      modelCallIndex: step.modelCallIndex,
    });
    const newStep = (observation: AgentObservation): Step => ({
      observation,
      startedAt: Date.now(),
      turnIndex,
      parentSpanId: turn?.spanId ?? input.parentSpanId,
      modelCallIndex: modelCalls,
    });
    // Pi lifecycle events own tool observations, including schema failures that never call execute.
    const tools: AgentTool[] = input.tools.map(tool => ({
      name: tool.name,
      label: tool.name,
      description: tool.description,
      parameters: Type.Unsafe({
        type: 'object',
        properties: tool.properties,
        required: tool.required,
        additionalProperties: false,
      }),
      execute: async (toolCallId, args: unknown) => {
        try {
          await input.check();
          if (++toolCalls > 32) throw new Error('Tool budget exhausted');
          const text = boundedToolResult(await tool.execute(args as Record<string, unknown>));
          toolResults.set(toolCallId, { text });
          return { content: [{ type: 'text', text }], details: {} };
        } catch (error) {
          const failure = failures.record(tool.name, args, describeToolFailure(error));
          toolResults.set(toolCallId, { failure });
          throw new Error(JSON.stringify({ error: failure }));
        }
      },
    }));
    const agent = new Agent({
      initialState: { model, messages: input.history as AgentMessage[], tools, systemPrompt: agentSystemPrompt },
      toolExecution: 'sequential',
      // Applied to the outgoing request only, so the transcript and its checkpoint keep every payload.
      transformContext: async messages => compactAgentContext(normalizeResults(messages)),
      streamFn: async (_model, context, options) => {
        try {
          await input.check();
          if (++modelCalls > 12) throw new AgentExecutionError('model_budget_exceeded');
          const contextCharacters = JSON.stringify(context, (key, value: unknown) =>
            key === 'data' && typeof value === 'string' && value.length > 1000 ? '[image]' : value,
          ).length;
          if (contextCharacters > Math.max(4096, (model.contextWindow - model.maxTokens - 2048) * 2))
            throw new AgentExecutionError('context_budget_exceeded');
          const latest = latestMessage(context.messages[context.messages.length - 1]);
          modelStep = newStep(
            input.observer.begin({
              ...trace,
              kind: 'model',
              spanId: randomBytes(8).toString('hex'),
              name: 'model_request',
              parentSpanId: turn?.spanId ?? input.parentSpanId,
              model: model.id,
              turnIndex,
              modelCallIndex: modelCalls,
              input: {
                messageCount: context.messages.length,
                toolCount: context.tools?.length ?? 0,
                systemPromptCharacters: context.systemPrompt?.length ?? 0,
                contextCharacters,
                maxOutputTokens: model.maxTokens,
                ...(latest === undefined ? {} : { latestMessage: latest }),
              },
            }),
          );
          await emit('model_status', {
            modelId: model.id,
            status: 'running',
            ...identity(modelStep),
            inputSummary: {
              messageCount: context.messages.length,
              toolCount: context.tools?.length ?? 0,
              maxOutputTokens: model.maxTokens,
            },
          });
          return streamSimple(model, context, {
            ...options,
            apiKey: await input.getApiKey(),
            maxTokens: model.maxTokens,
            fetch: async (url, init) =>
              safeProviderFetch(url instanceof Request ? url.url : url, { ...init, signal: input.signal }),
            maxRetryDelayMs: 0,
          });
        } catch (error) {
          streamFailure = error instanceof AgentExecutionError ? error : new AgentExecutionError('model_failed');
          const stream = createAssistantMessageEventStream();
          const message: AssistantMessage = {
            role: 'assistant',
            content: [],
            api: model.api,
            provider: model.provider,
            model: model.id,
            timestamp: Date.now(),
            stopReason: input.signal.aborted ? 'aborted' : 'error',
            errorMessage: 'Agent request could not proceed',
            usage: {
              input: 0,
              output: 0,
              cacheRead: 0,
              cacheWrite: 0,
              totalTokens: 0,
              cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
            },
          };
          stream.push({ type: 'error', reason: input.signal.aborted ? 'aborted' : 'error', error: message });
          stream.end(message);
          return stream;
        }
      },
    });
    const abort = () => agent.abort();
    input.signal.addEventListener('abort', abort, { once: true });
    const checkpoint = async () => {
      const messages = structuredClone(normalizeResults(agent.state.messages));
      for (const message of messages)
        if ('content' in message && Array.isArray(message.content))
          for (const part of message.content)
            if (part.type === 'image') {
              const image = input.imageReferences?.find(image => image.data === part.data);
              if (!image) throw new Error('Untracked image in checkpoint');
              part.data = `agent-asset:${image.assetId}`;
            }
      try {
        await input.checkpoint(messages);
      } catch {
        streamFailure = new AgentExecutionError('persistence_failed');
        throw streamFailure;
      }
    };
    let delta = '';
    let lastFlush = Date.now();
    const flush = async () => {
      if (delta) {
        const text = delta;
        delta = '';
        await emit('text_delta', { text });
        lastFlush = Date.now();
      }
    };
    const unsubscribe = agent.subscribe(async event => {
      if (event.type === 'turn_start') {
        turnIndex++;
        turn = input.observer.begin({
          ...trace,
          kind: 'turn',
          name: 'agent_turn',
          spanId: randomBytes(8).toString('hex'),
          parentSpanId: input.parentSpanId,
          turnIndex,
        });
      }
      if (event.type === 'message_update' && event.assistantMessageEvent.type === 'text_delta') {
        if (modelStep && event.assistantMessageEvent.delta && modelStep.firstTokenAt === undefined)
          modelStep.firstTokenAt = Date.now();
        delta += event.assistantMessageEvent.delta;
        if (delta.length >= 256 || Date.now() - lastFlush > 300) await flush();
      }
      if (event.type === 'message_end' && event.message.role === 'assistant') {
        const message = event.message;
        const step = modelStep;
        const failed = message.stopReason === 'error' || message.stopReason === 'aborted';
        const result: AgentObservationEnd = {
          status:
            message.stopReason === 'error' ? 'failed' : message.stopReason === 'aborted' ? 'cancelled' : 'success',
          ...(failed
            ? { errorCode: streamFailure?.code ?? (message.stopReason === 'aborted' ? 'cancelled' : 'model_failed') }
            : {}),
          usage: modelUsage(message.usage),
          ...(step?.firstTokenAt ? { firstTokenAt: step.firstTokenAt } : {}),
          output: { content: message.content.filter(part => part.type !== 'thinking'), stopReason: message.stopReason },
        };
        step?.observation.end(result);
        modelStep = undefined;
        if (failed) terminal = result;
        await flush();
        if (step)
          await emit('model_status', {
            modelId: model.id,
            ...identity(step),
            status: failed ? result.status : 'completed',
            durationMs: Date.now() - step.startedAt,
            resultSummary: summarizeToolResult({
              text: message.content
                .filter(part => part.type === 'text')
                .map(part => part.text)
                .join(''),
              toolCallCount: message.content.filter(part => part.type === 'toolCall').length,
              stopReason: message.stopReason,
            }),
            usage: result.usage,
            ...(result.errorCode ? { errorCode: result.errorCode } : {}),
            ...(step.firstTokenAt ? { timeToFirstTokenMs: step.firstTokenAt - step.startedAt } : {}),
          });
        if (!failed) {
          const text = message.content
            .filter(part => part.type === 'text')
            .map(part => part.text)
            .join('');
          if (text) await emit('assistant_message', { text });
        }
      }
      if (event.type === 'tool_execution_start') {
        callArguments.set(event.toolCallId, event.args);
        const step = newStep(
          input.observer.begin({
            ...trace,
            kind: 'tool',
            name: event.toolName,
            spanId: randomBytes(8).toString('hex'),
            parentSpanId: turn?.spanId ?? input.parentSpanId,
            turnIndex,
            modelCallIndex: modelCalls,
            toolCallId: event.toolCallId,
            input: event.args,
            ...(typeof event.args?.view === 'string' && ['markdown', 'outline', 'blocks'].includes(event.args.view)
              ? { view: event.args.view }
              : {}),
            ...(typeof (event.args?.documentId ?? event.args?.contextId) === 'string' &&
            /^(?:[a-f0-9-]{36}|context-[a-f0-9]{24})$/.test(event.args.documentId ?? event.args.contextId)
              ? { targetId: event.args.documentId ?? event.args.contextId }
              : {}),
          }),
        );
        activeTools.set(event.toolCallId, step);
        await emit('tool_status', {
          name: event.toolName,
          inputSummary: summarizeToolInput(event.args),
          status: 'running',
          toolCallId: event.toolCallId,
          ...identity(step),
        });
      }
      if (event.type === 'tool_execution_end') {
        const step = activeTools.get(event.toolCallId);
        if (!step) return;
        const captured = toolResults.get(event.toolCallId);
        let failure = event.isError ? captured?.failure : undefined;
        if (event.isError && !failure) {
          const tool = tools.find(tool => tool.name === event.toolName);
          let error: unknown = new AgentToolFailure(
            input.signal.aborted ? 'cancelled' : tool ? 'tool_failed' : 'not_found',
          );
          if (tool) {
            try {
              parseToolArguments(
                z.fromJSONSchema(tool.parameters as Parameters<typeof z.fromJSONSchema>[0]),
                callArguments.get(event.toolCallId),
              );
            } catch (validationError) {
              error = validationError;
            }
          }
          failure = failures.record(event.toolName, callArguments.get(event.toolCallId), describeToolFailure(error));
          rejectedCalls.set(event.toolCallId, failure);
        }
        callArguments.delete(event.toolCallId);
        const value: unknown = captured?.text ? JSON.parse(captured.text) : undefined;
        const proposalId =
          value && typeof value === 'object' && 'proposalId' in value && typeof value.proposalId === 'string'
            ? value.proposalId
            : undefined;
        step.observation.end({
          status: failure ? 'failed' : 'success',
          ...(failure
            ? { errorCode: failure.code, errorFacts: failureFacts(failure), output: { error: failure } }
            : { output: value }),
          ...(captured?.text ? { resultCharacters: captured.text.length } : {}),
          ...(proposalId ? { proposalId } : {}),
          ...(value && typeof value === 'object' && 'nextCursor' in value
            ? { hasMore: Boolean(value.nextCursor) }
            : {}),
        });
        activeTools.delete(event.toolCallId);
        toolResults.delete(event.toolCallId);
        await emit('tool_status', {
          name: event.toolName,
          ...(!failure ? { resultSummary: summarizeToolResult(value) } : {}),
          status: failure ? 'failed' : 'completed',
          toolCallId: event.toolCallId,
          ...identity(step),
          ...(captured?.text ? { resultCharacters: captured.text.length } : {}),
          durationMs: Date.now() - step.startedAt,
          ...(failure
            ? {
                errorCode: failure.code,
                retryable: failure.retryable,
                ...(failure.detail ? { failureDetail: failure.detail } : {}),
              }
            : {}),
          ...(proposalId ? { proposalId } : {}),
          ...(typeof value === 'object' && value !== null && 'sources' in value ? { sources: value.sources } : {}),
          ...(event.toolName === 'search_knowledge' && typeof value === 'object' && value !== null && 'items' in value
            ? { sources: value.items }
            : {}),
        });
      }
      if (event.type === 'turn_end') {
        if (
          event.message.role === 'assistant' &&
          event.message.stopReason !== 'error' &&
          event.message.stopReason !== 'aborted'
        )
          await checkpoint();
        turn?.end({ status: terminal.status, ...(terminal.errorCode ? { errorCode: terminal.errorCode } : {}) });
        turn = undefined;
      }
    });
    try {
      if (input.signal.aborted) throw new Error('Cancelled');
      await agent.prompt(
        input.prompt,
        input.images?.map(({ data, mimeType }) => ({ type: 'image' as const, data, mimeType })),
      );
      await flush();
      if (streamFailure) throw streamFailure;
      if (agent.state.errorMessage) throw new AgentExecutionError('model_failed');
      await checkpoint();
    } catch (error) {
      terminal = {
        status: input.signal.aborted ? 'cancelled' : 'failed',
        errorCode: input.signal.aborted
          ? 'cancelled'
          : error instanceof AgentExecutionError
            ? error.code
            : 'model_failed',
      };
      throw error;
    } finally {
      modelStep?.observation.end(terminal);
      for (const step of activeTools.values()) step.observation.end(terminal);
      turn?.end(terminal);
      unsubscribe();
      input.signal.removeEventListener('abort', abort);
    }
  }
}
