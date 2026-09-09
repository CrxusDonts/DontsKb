import type { AgentImage } from './agent-attachments';
import type { AgentContext } from '../domain/agent-state';
import type { AgentObserver } from './agent-observer';
export type EngineModel = { id: string; name: string; baseUrl: string; supportsImages: boolean; supportsReasoning: boolean; contextWindow: number; maxOutputTokens: number };
export type KnowledgeTool = { name: string; description: string; properties: Record<string, { type: string; description?: string }>; required: string[]; execute(args: Record<string, unknown>): Promise<unknown> };
export abstract class AgentEngine {
 abstract execute(input: { model: EngineModel; getApiKey(): Promise<string>; check(): Promise<void>; prompt: string; images?: AgentImage[]; imageReferences?: AgentImage[]; history: unknown[]; tools: KnowledgeTool[]; observer: AgentObserver; conversationId: string; runId: string; traceId: string; parentSpanId: string; signal: AbortSignal; emit(type: string, payload: Record<string, unknown>): Promise<void>; checkpoint(messages: unknown[]): Promise<void> }): Promise<void>;
}
export type SendAgentMessage = { refineProposalId?: string | undefined; clientOperationId: string; text: string; modelId?: string | undefined;  contexts: AgentContext[]; resumedFrom?: string };
