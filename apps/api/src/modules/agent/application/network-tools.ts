import type { KnowledgeTool } from './agent-engine';
export abstract class AgentNetwork {
  abstract search(
    query: string,
    config: {
      apiKey: string;
      searchDepth: string;
      maxResults: number;
      includeDomains: string[];
      excludeDomains: string[];
    },
    signal: AbortSignal,
  ): Promise<unknown>;
  abstract extract(url: string, apiKey: string, signal: AbortSignal): Promise<unknown>;
}
export type AgentNetworkTool = KnowledgeTool;
