import type { AgentContext } from '../domain/agent-state';
import type { AgentImage } from './agent-attachments';
import type { AgentObserver } from './agent-observer';
export type EngineModel = {
  id: string;
  name: string;
  baseUrl: string;
  supportsImages: boolean;
  supportsReasoning: boolean;
  contextWindow: number;
  maxOutputTokens: number;
};
export type ToolJsonSchema =
  | { type: 'string'; enum?: readonly string[]; description?: string }
  | { type: 'number'; description?: string }
  | { type: 'integer'; description?: string }
  | { type: 'boolean'; description?: string }
  | {
      type: 'object';
      description?: string;
      additionalProperties?: boolean;
      required?: readonly string[];
      properties?: Record<string, ToolJsonSchema>;
    }
  | { type: 'array'; description?: string; items?: ToolJsonSchema };
export type KnowledgeTool = {
  name: string;
  description: string;
  properties: Record<string, ToolJsonSchema>;
  required: string[];
  replay: 'safe' | 'never';
  execute(args: Record<string, unknown>, execution?: { invocationId: string }): Promise<unknown>;
};
export abstract class AgentEngine {
  abstract execute(input: {
    workMethod?: 'knowledge-answer' | 'content-edit' | 'research-synthesis';
    model: EngineModel;
    getApiKey(): Promise<string>;
    check(): Promise<void>;
    reserveBudget(kind: 'model' | 'tool'): Promise<void>;
    taskContext(): Promise<Record<string, unknown>>;
    prompt: string;
    images?: AgentImage[];
    tools: KnowledgeTool[];
    observer: AgentObserver;
    conversationId: string;
    runId: string;
    leaseOwner: string;
    fencingToken: number;
    traceId: string;
    parentSpanId: string;
    signal: AbortSignal;
    emit(type: string, payload: Record<string, unknown>): Promise<void>;
    checkResult?(messages: unknown[]): Promise<string | undefined>;
  }): Promise<void>;
}
export type SendAgentMessage = {
  mode?: 'auto' | 'ask' | 'edit' | 'research' | undefined;
  editTargetDocumentId?: string | undefined;
  replyToTaskId?: string | undefined;
  refineProposalId?: string | undefined;
  clientOperationId: string;
  text: string;
  modelId?: string | undefined;
  contexts: AgentContext[];
  resumedFrom?: string;
};
