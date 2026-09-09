import { agentSystemPrompt, agentPolicyVersion } from '../application/agent-policy';
import { boundedToolResult, describeToolFailure } from '../application/agent-tool-failure';
import { modelUsage } from './pi-agent-usage';
import type { AgentObservation } from '../application/agent-observer';
import { randomBytes } from 'node:crypto';
import { Agent, type AgentMessage, type AgentTool } from '@earendil-works/pi-agent-core';
import { createAssistantMessageEventStream, Type, type AssistantMessage, type Model } from '@earendil-works/pi-ai';
import { streamSimple } from '@earendil-works/pi-ai/api/openai-responses';
import { safeProviderFetch } from '../../settings/infrastructure/safe-provider-fetch';
import { AgentEngine } from '../application/agent-engine';
export class PiAgentEngine extends AgentEngine {
 async execute(input: Parameters<AgentEngine['execute']>[0]) {
  const model: Model<'openai-responses'> = { id: input.model.id, name: input.model.name, api: 'openai-responses', provider: 'openai', baseUrl: input.model.baseUrl, reasoning: input.model.supportsReasoning, input: input.model.supportsImages ? ['text', 'image'] : ['text'], contextWindow: input.model.contextWindow, maxTokens: input.model.maxOutputTokens, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
  let modelCalls = 0; let toolCalls = 0; let modelStep: { spanId: string; startedAt: number; attempt: number; firstTokenAt?: number } | undefined;
  const tools: AgentTool[] = input.tools.map(tool => ({ name: tool.name, label: tool.name, description: tool.description,
    parameters: Type.Unsafe({ type: 'object', properties: tool.properties, required: tool.required, additionalProperties: false }),
    execute: async (_id, args: unknown) => {
      await input.check(); if (++toolCalls > 32) throw new Error('Tool budget exhausted');
      const startedAt = Date.now();
      const observation = input.observer.begin({ kind: 'tool', spanId: randomBytes(8).toString('hex'), name: tool.name, sessionId: input.conversationId, runId: input.runId, traceId: input.traceId, parentSpanId: input.parentSpanId });
      await input.emit('tool_status', { name: tool.name, status: 'running', spanId: observation.spanId });
      try { const value = await tool.execute(args as Record<string, unknown>); const text = boundedToolResult(value);
        observation.end({ status: 'success', resultCharacters: text.length }); await input.emit('tool_status', { name: tool.name, status: 'completed', spanId: observation.spanId, durationMs: Date.now() - startedAt, ...(typeof value === 'object' && value !== null && 'sources' in value ? { sources: value.sources } : {}), ...(tool.name === 'search_knowledge' && typeof value === 'object' && value !== null && 'items' in value ? { sources: value.items } : {}) });
        return { content: [{ type: 'text', text }], details: {} };
      } catch (error) { const failure = describeToolFailure(error); observation.end({ status: 'failed', errorCode: failure.code }); await input.emit('tool_status', { name: tool.name, status: 'failed', spanId: observation.spanId, durationMs: Date.now() - startedAt, errorCode: failure.code, retryable: failure.retryable }); throw new Error(JSON.stringify({ error: failure })); }
    },
  }));
  const agent = new Agent({ initialState: { model, messages: input.history as AgentMessage[], tools, systemPrompt: agentSystemPrompt }, toolExecution: 'sequential',
   streamFn: async (_model, context, options) => {
    let observation: AgentObservation | undefined;
    try {
    await input.check(); if (++modelCalls > 12) throw new Error('Model budget exhausted');
    if (JSON.stringify(context, (key, value: unknown) => key === 'data' && typeof value === 'string' && value.length > 1000 ? '[image]' : value).length > Math.max(4096, (model.contextWindow - model.maxTokens - 2048) * 2)) throw new Error('Context budget exceeded; start a new conversation or remove context.');
    observation = input.observer.begin({ kind: 'model', spanId: randomBytes(8).toString('hex'), name: 'model_request', sessionId: input.conversationId, runId: input.runId, traceId: input.traceId, parentSpanId: input.parentSpanId, model: model.id, attempt: modelCalls, policyVersion: agentPolicyVersion });
    modelStep = { spanId: observation.spanId, startedAt: Date.now(), attempt: modelCalls };
    await input.emit('model_status', { modelId: model.id, status: 'running', spanId: modelStep.spanId, attempt: modelCalls });
    const stream = streamSimple(model, context, { ...options, apiKey: await input.getApiKey(), maxTokens: model.maxTokens,
     fetch: async (url, init) => safeProviderFetch(url instanceof Request ? url.url : url, { ...init, signal: input.signal }), maxRetryDelayMs: 0 });
    const step = modelStep; const currentObservation = observation;
    void stream.result().then(message => { currentObservation.end({ status: message.stopReason === 'aborted' ? 'cancelled' : message.stopReason === 'error' ? 'failed' : 'success', ...(message.stopReason === 'error' ? { errorCode: 'model_failed' as const } : {}), usage: modelUsage(message.usage), ...(step.firstTokenAt ? { firstTokenAt: step.firstTokenAt } : {}) }); });
    return stream;
    } catch {
     observation?.end({ status: input.signal.aborted ? 'cancelled' : 'failed', errorCode: input.signal.aborted ? 'cancelled' : 'model_failed' });
     const stream = createAssistantMessageEventStream();
     const message: AssistantMessage = { role: 'assistant', content: [], api: model.api, provider: model.provider, model: model.id, timestamp: Date.now(), stopReason: input.signal.aborted ? 'aborted' : 'error', errorMessage: 'Agent request could not proceed', usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
     stream.push({ type: 'error', reason: input.signal.aborted ? 'aborted' : 'error', error: message }); stream.end(message); return stream;
    }
   },
  });
  const abort = () => agent.abort(); input.signal.addEventListener('abort', abort, { once: true });
  const checkpoint = async () => {
   const messages = structuredClone(agent.state.messages);
   for (const message of messages) if ('content' in message && Array.isArray(message.content)) for (const part of message.content) if (part.type === 'image') {
    const image = input.imageReferences?.find(image => image.data === part.data);
    if (!image) throw new Error('Untracked image in checkpoint');
    part.data = `agent-asset:${image.assetId}`;
   }
   await input.checkpoint(messages);
  };
  let delta = ''; let lastFlush = Date.now();
  const flush = async () => { if (delta) { const text = delta; delta = ''; await input.emit('text_delta', { text }); lastFlush = Date.now(); } };
  const unsubscribe = agent.subscribe(async event => {
   if (event.type === 'message_update' && event.assistantMessageEvent.type === 'text_delta') { if (modelStep && modelStep.firstTokenAt === undefined) modelStep.firstTokenAt = Date.now(); delta += event.assistantMessageEvent.delta; if (delta.length >= 256 || Date.now() - lastFlush > 300) await flush(); }
   if (event.type === 'message_end' && event.message.role === 'assistant') {
    await flush(); const message = event.message;
    if (modelStep) await input.emit('model_status', { modelId: model.id, spanId: modelStep.spanId, attempt: modelStep.attempt, status: message.stopReason === 'error' ? 'failed' : message.stopReason === 'aborted' ? 'cancelled' : 'completed', durationMs: Date.now() - modelStep.startedAt, ...(message.stopReason === 'error' || message.stopReason === 'aborted' ? {} : { usage: modelUsage(message.usage), ...(modelStep.firstTokenAt ? { timeToFirstTokenMs: modelStep.firstTokenAt - modelStep.startedAt } : {}) }) });
    if (message.stopReason === 'error' || message.stopReason === 'aborted') return;
    const text = message.content.filter(part => part.type === 'text').map(part => part.text).join('');
    if (text) await input.emit('assistant_message', { text });
   }
   if (event.type === 'turn_end' && event.message.role === 'assistant' && event.message.stopReason !== 'error' && event.message.stopReason !== 'aborted') await checkpoint();
  });
  try { if (input.signal.aborted) throw new Error('Cancelled'); await agent.prompt(input.prompt, input.images?.map(({ data, mimeType }) => ({ type: 'image' as const, data, mimeType }))); await flush(); if (agent.state.errorMessage) throw new Error('Model request failed'); await checkpoint(); }
  finally { unsubscribe(); input.signal.removeEventListener('abort', abort); }
 }
}
