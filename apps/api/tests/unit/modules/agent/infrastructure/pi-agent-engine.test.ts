import { randomBytes } from 'node:crypto';
import { beforeEach, expect, it, vi } from 'vitest';
import { createAssistantMessageEventStream, type AssistantMessage } from '@earendil-works/pi-ai';
import type { AgentEngine } from '../../../../../src/modules/agent/application/agent-engine';
import type { AgentObservationEnd, AgentObservationStart } from '../../../../../src/modules/agent/application/agent-observer';
const provider = vi.hoisted(() => ({ stream: vi.fn() }));
vi.mock('@earendil-works/pi-ai/api/openai-responses', () => ({ streamSimple: provider.stream }));
import { PiAgentEngine } from '../../../../../src/modules/agent/infrastructure/pi-agent-engine';
function response(content: AssistantMessage['content'], reason: AssistantMessage['stopReason'] = 'stop') {
 const message: AssistantMessage = { role: 'assistant', content, api: 'openai-responses', provider: 'openai', model: 'test', timestamp: Date.now(), stopReason: reason, usage: { input: 10, output: 2, cacheRead: 5, cacheWrite: 0, totalTokens: 17, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
 const stream = createAssistantMessageEventStream(); stream.push({ type: 'done', reason: reason as 'stop', message }); stream.end(message); return stream;
}
function fixture() {
 const spans: Array<{ start: AgentObservationStart; end?: AgentObservationEnd | undefined }> = [];
 const emit = vi.fn(async (_type: string, _payload: Record<string, unknown>) => {});
 const execute = vi.fn(async () => ({ text: 'Result' }));
 const input: Parameters<AgentEngine['execute']>[0] = { model: { id: 'test', name: 'Test', baseUrl: 'https://example.test', supportsImages: false, supportsReasoning: false, contextWindow: 32000, maxOutputTokens: 1000 }, getApiKey: async () => 'fake-test', check: async () => {}, prompt: 'Read', history: [], tools: [{ name: 'read', description: 'Read', properties: { id: { type: 'string' } }, required: ['id'], execute }], conversationId: 'conversation', runId: 'run', traceId: 'a'.repeat(32), parentSpanId: 'b'.repeat(16), signal: new AbortController().signal, emit, checkpoint: vi.fn(async () => {}), observer: { begin(start) { const entry = { start, end: undefined as AgentObservationEnd | undefined }; spans.push(entry); return { traceId: start.traceId, spanId: start.spanId ?? randomBytes(8).toString('hex'), end(result) { entry.end ??= result; } }; }, shutdown: async () => {} } };
 return { input, spans, emit, execute };
}
beforeEach(() => provider.stream.mockReset());
it('groups real Pi turns and tool IDs, including input/output and cached usage', async () => {
 const f = fixture(); provider.stream.mockImplementationOnce(() => response([{ type: 'toolCall', id: 'call-1', name: 'read', arguments: { id: 'doc' } }], 'toolUse')).mockImplementationOnce(() => response([{ type: 'text', text: 'Answer' }]));
 await new PiAgentEngine().execute(f.input);
 const turns = f.spans.filter(s => s.start.kind === 'turn'); const models = f.spans.filter(s => s.start.kind === 'model'); const tool = f.spans.find(s => s.start.kind === 'tool')!;
 expect(turns).toHaveLength(2); expect(models).toHaveLength(2);
 expect(tool.start).toMatchObject({ turnIndex: 1, toolCallId: 'call-1', parentSpanId: turns[0]!.start.spanId });
 expect(models[0]!.start.parentSpanId).toBe(tool.start.parentSpanId);
 expect(tool.end).toMatchObject({ status: 'success', output: { text: 'Result' } });
 expect(models[0]!.end?.usage).toMatchObject({ inputTokens: 15, cacheReadTokens: 5, totalTokens: 17 });
 expect(f.spans.every(s => s.end)).toBe(true);
 expect(f.emit).toHaveBeenCalledWith('model_status', expect.objectContaining({ resultSummary: expect.objectContaining({ excerpt: 'Answer', toolCallCount: 0 }) }));
 expect(f.emit.mock.calls.filter(([type]) => type === 'tool_status')).toHaveLength(2);
 expect(f.emit).toHaveBeenCalledWith('tool_status', expect.objectContaining({ status: 'completed', resultSummary: { excerpt: 'Result', truncated: false } }));
 expect(f.emit).toHaveBeenCalledWith('model_status', expect.objectContaining({ status: 'running', inputSummary: expect.objectContaining({ toolCount: 1, maxOutputTokens: 1000 }) }));
});
it('records tool validation failure without invoking its handler', async () => {
 const f = fixture(); provider.stream.mockImplementationOnce(() => response([{ type: 'toolCall', id: 'bad', name: 'read', arguments: {} }], 'toolUse')).mockImplementationOnce(() => response([{ type: 'text', text: 'Cannot read' }]));
 await new PiAgentEngine().execute(f.input);
 expect(f.execute).not.toHaveBeenCalled(); expect(f.spans.find(s => s.start.kind === 'tool')?.end).toMatchObject({ status: 'failed', errorCode: 'invalid_arguments' });
});
it('does not reclassify a successful tool when storing its event fails', async () => {
 const f = fixture(); provider.stream.mockImplementationOnce(() => response([{ type: 'toolCall', id: 'call-1', name: 'read', arguments: { id: 'doc' } }], 'toolUse'));
 f.emit.mockImplementation(async (type, payload) => { if (type === 'tool_status' && payload.status === 'completed') throw new Error('private database error'); });
 await expect(new PiAgentEngine().execute(f.input)).rejects.toThrow('persistence_failed');
 expect(f.execute).toHaveBeenCalledTimes(1); expect(f.spans.find(s => s.start.kind === 'tool')?.end?.status).toBe('success');
 expect(f.spans.find(s => s.start.kind === 'turn')?.end).toMatchObject({ status: 'failed', errorCode: 'persistence_failed' });
});
it('closes a tool observation if its starting event cannot be persisted', async () => {
 const f = fixture(); provider.stream.mockImplementationOnce(() => response([{ type: 'toolCall', id: 'call-1', name: 'read', arguments: { id: 'doc' } }], 'toolUse'));
 f.emit.mockImplementation(async (type) => { if (type === 'tool_status') throw new Error('database'); });
 await expect(new PiAgentEngine().execute(f.input)).rejects.toThrow('persistence_failed');
 expect(f.execute).not.toHaveBeenCalled(); expect(f.spans.every(s => s.end)).toBe(true);

});
